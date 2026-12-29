import { isRpcClientError, layerRemoteHttpClient } from "@t3tools/client-runtime/rpc";
import { isLinkedThreadWorking } from "@t3tools/client-runtime/linked-thread";
import { applyShellStreamEvent } from "@t3tools/client-runtime/state/shell";
import {
  applyThreadStreamItem,
  initialThreadStreamState,
  MAX_TEXT_DELTA_RESYNCS,
  THREAD_SUBSCRIPTION_RETRY_DELAY,
} from "@t3tools/client-runtime/state/thread-stream";
import { turnItemDetailRevision } from "@t3tools/client-runtime/work-log/item-detail";
import {
  CommandId,
  MessageId,
  ProjectId,
  RuntimeRequestId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import {
  ORCHESTRATION_V2_WS_METHODS,
  type OrchestrationV2Command,
  type OrchestrationV2ShellSnapshot,
  type OrchestrationV2ThreadProjection,
  type OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as References from "effect/References";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";

import { makeAccounts, toAccounts } from "./accounts.ts";
import { type Client, errorMessage, openSession } from "./connection.ts";
import {
  toApprovals,
  toProviderDecision,
  toRequestNotices,
  toSubagentNotices,
} from "./requests.ts";
import { type Catalog, toModelChoice, toModels, toProjects, toThreads } from "./shell.ts";
import { needsDetail, toTimelineItem } from "./timeline.ts";
import type {
  Backend,
  BackendState,
  ConnectionStatus,
  ModelChoice,
  OpenThread,
  TimelineItem,
} from "./types.ts";

export type * from "./types.ts";

const NEW_THREAD_RUNTIME_MODE: RuntimeMode = "approval-required";
const FRAME_MS = 34;
const MAX_RETRY_DELAY_MS = 15_000;
/** Older tool rows keep their one-line summary, so a long thread does not fetch every output. */
const DETAILED_ROWS = 60;

const modelSelection = (model: ModelChoice) => ({
  instanceId: ProviderInstanceId.make(model.providerId),
  model: model.model,
});

const newCommandId = () => CommandId.make(crypto.randomUUID());

/** Keeps a result while its input is the same object, so unchanged slices keep their identity. */
function memoLast<Input, Output>(compute: (input: Input) => Output) {
  let last: { readonly input: Input; readonly output: Output } | undefined;
  return (input: Input) => {
    if (last?.input !== input) last = { input, output: compute(input) };
    return last.output;
  };
}

export function createBackend(options: {
  readonly origin: string;
  readonly token: string;
}): Backend {
  const origin = options.origin.replace(/\/+$/u, "");
  const listeners = new Set<() => void>();
  const selectedThread = Effect.runSync(SubscriptionRef.make<ThreadId | null>(null));

  let client: Client | null = null;
  let connection: ConnectionStatus = { phase: "connecting" };
  let catalog: Catalog | null = null;
  let shell: OrchestrationV2ShellSnapshot | null = null;
  let openThreadId: ThreadId | null = null;
  let projection: OrchestrationV2ThreadProjection | null = null;
  let threadError: string | null = null;
  let details = new Map<
    string,
    { readonly revision: string; readonly item: OrchestrationV2TurnItem | null }
  >();
  let loadingDetails = false;
  let disposed = false;

  const projectsOf = memoLast(toProjects);
  const threadsOf = memoLast(toThreads);
  const modelsOf = memoLast(toModels);
  const accountsOf = memoLast(toAccounts);
  const rows = new WeakMap<OrchestrationV2TurnItem, TimelineItem | null>();

  const detailed = (item: OrchestrationV2TurnItem) => {
    const detail = details.get(item.id);
    return detail?.item && detail.revision === turnItemDetailRevision(item) ? detail.item : item;
  };

  const timelineRow = (source: OrchestrationV2TurnItem) => {
    const item = detailed(source);
    let row = rows.get(item);
    if (row === undefined) {
      row = toTimelineItem(item);
      rows.set(item, row);
    }
    return row;
  };

  const viewThread = (): OpenThread | null => {
    if (openThreadId === null) return null;
    const failure: ReadonlyArray<TimelineItem> =
      threadError === null
        ? []
        : [{ kind: "notice", id: "thread-error", level: "error", text: threadError }];
    if (projection === null) {
      return { id: openThreadId, items: failure, approvals: [], working: false, model: null };
    }
    const approvals = toApprovals(projection);
    return {
      id: openThreadId,
      items: [
        ...projection.visibleTurnItems.flatMap(({ item }) => timelineRow(item) ?? []),
        ...toRequestNotices(projection, approvals),
        ...toSubagentNotices(shell?.threads ?? [], openThreadId),
        ...failure,
      ],
      approvals,
      working: isLinkedThreadWorking(projection),
      model: toModelChoice(projection.thread.modelSelection, catalog),
    };
  };

  const view = (): BackendState => ({
    connection,
    projects: shell === null ? [] : projectsOf(shell.projects),
    threads: shell === null ? [] : threadsOf(shell.threads),
    models: catalog === null ? [] : modelsOf(catalog),
    openThread: viewThread(),
    accounts: catalog === null ? [] : accountsOf(catalog),
    setup: accounts.view(),
  });

  let publishedAt = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const publish = () => {
    timer = null;
    publishedAt = performance.now();
    state = view();
    for (const listener of listeners) listener();
    void loadDetails();
  };

  const changed = () => {
    if (disposed || timer !== null) return;
    timer = setTimeout(publish, Math.max(0, publishedAt + FRAME_MS - performance.now()));
  };

  const run = async <A, E>(use: (client: Client) => Effect.Effect<A, E>): Promise<A> => {
    if (client === null) throw new Error("Not connected to the T3 Code server.");
    const exit = await Effect.runPromiseExit(
      use(client).pipe(
        Effect.timeoutOrElse({
          duration: "60 seconds",
          orElse: () => Effect.fail(new Error("The server did not answer within 60 seconds.")),
        }),
        Effect.provideService(References.MinimumLogLevel, "None"),
      ),
    );
    if (Exit.isSuccess(exit)) return exit.value;
    // The server may have accepted a command whose answer was lost, so nothing is sent twice.
    if (isRpcClientError(Cause.squash(exit.cause))) {
      throw new Error(
        "The connection was lost before the server answered. Check the thread before trying again.",
      );
    }
    throw new Error(errorMessage(exit.cause));
  };

  const accounts = makeAccounts({ run, getCatalog: () => catalog, changed });
  let state = view();

  const dispatch = async (command: OrchestrationV2Command) => {
    await run((client) => client[ORCHESTRATION_V2_WS_METHODS.dispatchCommand](command));
  };

  const nextMissingDetail = () =>
    projection?.visibleTurnItems
      .slice(-DETAILED_ROWS)
      .findLast(
        ({ item }) =>
          needsDetail(item) && details.get(item.id)?.revision !== turnItemDetailRevision(item),
      );

  const loadDetails = async () => {
    if (loadingDetails) return;
    loadingDetails = true;
    for (let row = nextMissingDetail(); row && client !== null; row = nextMissingDetail()) {
      const { item, sourceThreadId } = row;
      const store = details;
      const detail = await run((client) =>
        client[ORCHESTRATION_V2_WS_METHODS.getTurnItem]({
          threadId: sourceThreadId,
          itemId: item.id,
        }),
      ).catch(() => ({ item: null }));
      // A failed read is remembered too, so it is not retried on every frame.
      store.set(item.id, { revision: turnItemDetailRevision(item), item: detail.item });
      changed();
    }
    loadingDetails = false;
  };

  const followCatalog = (client: Client) =>
    client[WS_METHODS.subscribeServerConfig]({
      omitKeybindings: true,
      workspaceSnapshotsOnDemand: true,
      providerCatalogsOnDemand: true,
    }).pipe(
      Stream.runForEach((event) =>
        Effect.sync(() => {
          if (event.type === "snapshot") {
            catalog = { providers: event.config.providers, settings: event.config.settings };
          } else if (event.type === "providerStatuses" && catalog !== null) {
            catalog = { ...catalog, providers: event.payload.providers };
          } else if (event.type === "settingsUpdated" && catalog !== null) {
            catalog = { ...catalog, settings: event.payload.settings };
          } else {
            return;
          }
          accounts.catalogChanged();
          changed();
        }),
      ),
    );

  const followShell = (client: Client, onSnapshot: () => void) =>
    client[ORCHESTRATION_V2_WS_METHODS.subscribeShell]({}).pipe(
      Stream.runForEach((item) =>
        Effect.sync(() => {
          if (item.kind === "snapshot") {
            // One with resolved roots only fills in repository identities, which are not shown.
            if (item.resolvedRepositoryIdentityRoots !== undefined) return;
            shell = item.snapshot;
            onSnapshot();
          } else if ("sequence" in item && shell !== null) {
            shell = applyShellStreamEvent(shell, item);
          }
          changed();
        }),
      ),
    );

  const followThread = Effect.fnUntraced(function* (client: Client, threadId: ThreadId) {
    // Failed reads get another chance on a new connection.
    details = new Map([...details].filter(([, detail]) => detail.item !== null));
    for (let resyncs = 0; ; resyncs += 1) {
      let thread = initialThreadStreamState;
      yield* client[ORCHESTRATION_V2_WS_METHODS.subscribeThread]({
        threadId,
        acceptTextDeltas: resyncs < MAX_TEXT_DELTA_RESYNCS,
      }).pipe(
        // A text delta that does not fit the text before it needs a new snapshot.
        Stream.takeWhile((item) => {
          // The switch to another thread is asynchronous, so a late item can still arrive.
          if (threadId !== openThreadId) return false;
          const next = applyThreadStreamItem(thread, item);
          if (item.kind === "text-delta" && item.sequence > thread.sequence && next === thread) {
            return false;
          }
          thread = next;
          projection = thread.projection ?? projection;
          threadError = null;
          changed();
          return true;
        }),
        Stream.runDrain,
      );
      yield* Effect.sleep(THREAD_SUBSCRIPTION_RETRY_DELAY);
    }
  });

  const followSelectedThread = (client: Client) =>
    SubscriptionRef.changes(selectedThread).pipe(
      Stream.switchMap((threadId) =>
        threadId === null
          ? Stream.empty
          : Stream.fromEffect(
              followThread(client, threadId).pipe(
                // A lost socket ends the session; any other failure is this thread's alone.
                Effect.catchCause((cause) =>
                  Cause.hasInterrupts(cause) || isRpcClientError(Cause.squash(cause))
                    ? Effect.failCause(cause)
                    : Effect.sync(() => {
                        if (threadId !== openThreadId) return;
                        threadError = errorMessage(cause);
                        changed();
                      }),
                ),
              ),
            ),
      ),
      Stream.runDrain,
    );

  let failures = 0;
  const session = Effect.gen(function* () {
    const opened = yield* openSession(origin, options.token);
    yield* Effect.addFinalizer(() => Effect.sync(() => (client = null)));
    yield* Effect.raceAllFirst([
      followCatalog(opened.client),
      followShell(opened.client, () => {
        client = opened.client;
        connection = { phase: "connected", serverLabel: opened.label };
        failures = 0;
      }),
      followSelectedThread(opened.client),
      accounts.follow(opened.client),
    ]);
  }).pipe(Effect.scoped);

  const fiber = Effect.runFork(
    Effect.gen(function* () {
      for (;;) {
        const exit = yield* Effect.exit(session);
        connection = {
          phase: "disconnected",
          reason: Exit.isFailure(exit)
            ? errorMessage(exit.cause)
            : "The server closed the connection.",
        };
        changed();
        yield* Effect.sleep(Math.min(500 * 2 ** failures++, MAX_RETRY_DELAY_MS));
      }
    }).pipe(
      Effect.provide(layerRemoteHttpClient(globalThis.fetch)),
      // Effect logs to stdout, which belongs to the terminal UI.
      Effect.provideService(References.MinimumLogLevel, "None"),
    ),
  );

  const select = (threadId: ThreadId | null) => {
    if (threadId === openThreadId && threadError === null) return;
    openThreadId = threadId;
    projection = null;
    threadError = null;
    details = new Map();
    Effect.runSync(SubscriptionRef.set(selectedThread, threadId));
    changed();
  };

  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    openThread: (threadId) => select(ThreadId.make(threadId)),
    closeThread: () => select(null),
    startThread: async ({ projectId, text, model }) => {
      const threadId = ThreadId.make(crypto.randomUUID());
      await run((client) =>
        client[ORCHESTRATION_V2_WS_METHODS.launchThread]({
          commandId: newCommandId(),
          creationSource: "web",
          threadId,
          projectId: ProjectId.make(projectId),
          // Shown until the server has generated a better one.
          title: text.trim().replace(/\s+/gu, " ").slice(0, 60) || "New thread",
          generateTitle: true,
          modelSelection: modelSelection(model),
          runtimeMode: NEW_THREAD_RUNTIME_MODE,
          interactionMode: "default",
          workspaceStrategy: { type: "root" },
          initialMessage: { text, attachments: [] },
        }),
      );
      select(threadId);
      return threadId;
    },
    sendMessage: (threadId, text) =>
      dispatch({
        type: "message.dispatch",
        commandId: newCommandId(),
        createdBy: "user",
        creationSource: "web",
        threadId: ThreadId.make(threadId),
        messageId: MessageId.make(crypto.randomUUID()),
        text,
        attachments: [],
        deliveryIntent: "auto",
        dispatchMode: { type: "start_immediately" },
      }),
    setModel: (threadId, model) =>
      dispatch({
        type: "thread.model-selection.set",
        commandId: newCommandId(),
        threadId: ThreadId.make(threadId),
        modelSelection: modelSelection(model),
      }),
    interrupt: (threadId) =>
      dispatch({
        type: "thread.stop",
        commandId: newCommandId(),
        threadId: ThreadId.make(threadId),
      }),
    respondToApproval: async (threadId, requestId, decision) =>
      dispatch({
        type: "runtime-request.respond",
        commandId: newCommandId(),
        threadId: ThreadId.make(threadId),
        requestId: RuntimeRequestId.make(requestId),
        decision: toProviderDecision(projection, requestId, decision),
      }),
    openSetup: accounts.open,
    closeSetup: accounts.close,
    installAgent: accounts.install,
    signIn: accounts.signIn,
    answerSignIn: accounts.answer,
    signOut: accounts.signOut,
    dispose: async () => {
      disposed = true;
      if (timer !== null) clearTimeout(timer);
      listeners.clear();
      await Effect.runPromise(Fiber.interrupt(fiber));
    },
  };
}
