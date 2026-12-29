import { getProviderClient } from "@t3tools/client-runtime/provider-clients";
import {
  isProviderInstallActive,
  providerNeedsInstall,
  vendorInstallerNote,
} from "@t3tools/client-runtime/provider-install";
import { withProviderEnabled } from "@t3tools/client-runtime/provider-instance-settings";
import { isProviderSignInActive } from "@t3tools/client-runtime/provider-sign-in";
import { isRpcClientError } from "@t3tools/client-runtime/rpc";
import { isProviderCheckPending } from "@t3tools/client-runtime/state/provider-instance-display";
import {
  type ProviderInstanceConfig,
  ProviderInstanceId,
} from "@t3tools/contracts/providerInstance";
import type { ProviderAuthState, ProviderInstallState } from "@t3tools/contracts/providerSetup";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import { isProviderAvailable, type ServerProvider } from "@t3tools/contracts/server";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { mSource } from "gt-i18n";

import { type Client, errorMessage } from "./connection.ts";
import type { Catalog } from "./shell.ts";
import type { AccountStep, AgentAccount, AgentSetup, SignInField } from "./types.ts";

/** T3 Code keeps the older `cursor` id for Grok Build. */
const AGENTS: ReadonlyArray<{ readonly driver: string; readonly name: string }> = [
  { driver: "claudeAgent", name: "Claude" },
  { driver: "codex", name: "OpenAI" },
  { driver: "cursor", name: "Grok" },
  { driver: "antigravity", name: "Gemini" },
];

const KEY_METHOD = "pizzatui:key";
const CALLBACK_FIELD = "callback";
const CHECK_TIMEOUT_MS = 60_000;
const INSTALL_CHECK_TIMEOUT_MS = 20_000;

/** An agent that takes its key from an environment variable has no sign-in method for it. */
const keyVariable = (provider: ServerProvider) => getProviderClient(provider.driver)?.signInKey;

const toName = ({ driver }: ServerProvider) =>
  AGENTS.find((agent) => agent.driver === driver)?.name ?? driver;

const hasKey = (instance: ProviderInstanceConfig | undefined, name: string | undefined) =>
  name !== undefined && instance?.environment?.some((variable) => variable.name === name) === true;

/** Grok counts as installed while its first check runs, which T3 Code's own test does not expect. */
const isChecking = (provider: ServerProvider) =>
  isProviderCheckPending(provider) ||
  (provider.driver === "cursor" &&
    provider.status === "warning" &&
    provider.auth.status === "unknown");

function accountStep(provider: ServerProvider): AccountStep {
  if (!isProviderAvailable(provider)) return "unavailable";
  if (!provider.enabled) return "off";
  if (provider.auth.status === "authenticated") return "signed-in";
  if (isChecking(provider)) return "checking";
  if (providerNeedsInstall(provider)) return "install";
  if (!provider.installed || provider.setup?.canAuthenticate !== true) return "unavailable";
  return provider.auth.status === "unauthenticated" ? "signed-out" : "unsure";
}

export const toAccounts = ({ providers }: Catalog): ReadonlyArray<AgentAccount> =>
  AGENTS.flatMap(({ driver, name }) =>
    providers
      .filter((provider) => provider.driver === driver)
      .map((provider) => {
        const agent = getProviderClient(provider.driver)?.label ?? driver;
        const note = vendorInstallerNote(provider, null);
        return {
          providerId: provider.instanceId,
          name:
            provider.instanceId === driver ? name : `${name} (${provider.displayName ?? "extra"})`,
          agent,
          step: accountStep(provider),
          account: provider.auth.email ?? provider.auth.label ?? null,
          message: provider.unavailableReason ?? provider.message ?? null,
          installNote: note === null ? null : mSource(note),
        };
      }),
  );

interface KeyEntry {
  readonly phase: "waiting" | "verifying" | "succeeded" | "failed";
  readonly message: string | null;
}

/** What is known about the one agent being set up. */
interface Setup {
  readonly providerId: ProviderInstanceId;
  auth: ProviderAuthState | null;
  install: ProviderInstallState | null;
  /** Only what this client started is shown: the server keeps the end of earlier attempts. */
  flowId: string | null;
  installId: string | null;
  /** A request is under way that the server's own state does not show yet. */
  busy: "starting" | "installing" | "checking" | null;
  problem: string | null;
  /** The server takes an OpenAI key as it is, so a wrong one shows only in the first chat. */
  unchecked: boolean;
  key: KeyEntry | null;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

const readField = (values: Readonly<Record<string, string>>, name: string) =>
  values[name]?.trim() ?? "";

export function makeAccounts(options: {
  readonly run: <A, E>(use: (client: Client) => Effect.Effect<A, E>) => Promise<A>;
  readonly getCatalog: () => Catalog | null;
  readonly changed: () => void;
}) {
  const { run, getCatalog, changed } = options;
  const selected = Effect.runSync(SubscriptionRef.make<ProviderInstanceId | null>(null));
  const waiting = new Set<() => void>();
  let current: Setup | null = null;

  const catalogChanged = () => {
    for (const look of [...waiting]) look();
  };

  const update = (setup: Setup, change: Partial<Setup>) => {
    Object.assign(setup, change);
    if (setup === current) changed();
  };

  const providerOf = (id: string) =>
    getCatalog()?.providers.find((provider) => provider.instanceId === id);

  const require = (id: string) => {
    const provider = providerOf(id);
    const settings = getCatalog()?.settings;
    if (!provider || !settings) throw new Error("This agent is no longer available.");
    const instance = settings.providerInstances[provider.instanceId] ?? {
      driver: provider.driver,
    };
    return { provider, instance };
  };

  /** Resolves when the agent is as wanted, or with how it stands when that takes too long. */
  const waitFor = (
    id: string,
    wanted: (provider: ServerProvider) => boolean,
    timeoutMs = CHECK_TIMEOUT_MS,
  ) =>
    new Promise<ServerProvider | undefined>((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        waiting.delete(look);
        resolve(providerOf(id));
      };
      const look = () => {
        const provider = providerOf(id);
        if (provider && wanted(provider)) finish();
      };
      const timer = setTimeout(finish, timeoutMs);
      waiting.add(look);
      look();
    });

  /** The next finished check after a change to the agent's settings. */
  const nextCheck = (id: string, before: ServerProvider) =>
    waitFor(
      id,
      (provider) =>
        provider.checkedAt !== before.checkedAt &&
        !["off", "checking"].includes(accountStep(provider)),
    );

  const save = (providerId: ProviderInstanceId, instance: ProviderInstanceConfig) =>
    run((client) =>
      client[WS_METHODS.serverUpdateSettings]({
        patch: {},
        providerInstanceMutation: { operation: "upsert", instanceId: providerId, instance },
      }),
    );

  /** Saves the key, or removes it, and resolves with what the server then makes of the agent. */
  const saveKey = async (id: string, value: string | null) => {
    const { provider, instance } = require(id);
    const name = keyVariable(provider)?.name;
    if (!name) throw new Error("This agent does not take an API key here.");
    const others = (instance.environment ?? []).filter((variable) => variable.name !== name);
    const environment = value === null ? others : [...others, { name, value, sensitive: true }];
    const checked = nextCheck(id, provider);
    await save(provider.instanceId, withProviderEnabled({ ...instance, environment }, true));
    return checked;
  };

  const storedKey = (id: string) => {
    const { provider, instance } = require(id);
    return hasKey(instance, keyVariable(provider)?.name);
  };

  const cancelFlow = (id: ProviderInstanceId, flowId: string) =>
    run((client) => client[WS_METHODS.providerAuthCancel]({ instanceId: id, flowId })).catch(
      // It can end by itself first, which is what was asked for.
      () => {},
    );

  const cancelInstall = (id: ProviderInstanceId, operationId: string) =>
    run((client) =>
      client[WS_METHODS.providerInstallCancel]({ instanceId: id, operationId }),
    ).catch(() => {});

  const own = {
    auth: (setup: Setup) =>
      setup.flowId !== null && setup.auth?.flowId === setup.flowId ? setup.auth : null,
    install: (setup: Setup) =>
      setup.installId !== null && setup.install?.operationId === setup.installId
        ? setup.install
        : null,
  };

  const close = () => {
    const setup = current;
    if (setup === null) return;
    current = null;
    Effect.runSync(SubscriptionRef.set(selected, null));
    if (setup.flowId !== null && isProviderSignInActive(own.auth(setup))) {
      void cancelFlow(setup.providerId, setup.flowId);
    }
    if (setup.installId !== null && isProviderInstallActive(own.install(setup))) {
      void cancelInstall(setup.providerId, setup.installId);
    }
    catalogChanged();
    changed();
  };

  const open = async (id: string) => {
    close();
    const { provider, instance } = require(id);
    const setup: Setup = {
      providerId: provider.instanceId,
      ...{ auth: null, install: null, flowId: null, installId: null },
      ...{ busy: null, problem: null, unchecked: false, key: null },
    };
    current = setup;
    Effect.runSync(SubscriptionRef.set(selected, provider.instanceId));
    changed();
    if (provider.enabled) return;
    // An agent reports whether it is installed and signed in only while it is on.
    try {
      update(setup, { busy: "checking" });
      const checked = nextCheck(id, provider);
      await save(provider.instanceId, withProviderEnabled(instance, true));
      await checked;
    } catch (error) {
      update(setup, { problem: messageOf(error) });
    } finally {
      update(setup, { busy: null });
    }
  };

  const install = async () => {
    const setup = current;
    if (setup === null || setup.busy !== null) return;
    update(setup, { busy: "installing", problem: null });
    try {
      const { providerId: instanceId } = setup;
      const started = await run((client) =>
        client[WS_METHODS.providerInstallStart]({ instanceId }),
      );
      const { operationId } = started;
      if (setup !== current) {
        if (operationId !== null) void cancelInstall(instanceId, operationId);
        return;
      }
      // The stream can be ahead of this answer.
      const newest = setup.install?.operationId === operationId ? setup.install : started;
      update(setup, { installId: operationId, install: newest });
      await new Promise<void>((resolve) => {
        const look = () => {
          if (setup === current && isProviderInstallActive(own.install(setup))) return;
          waiting.delete(look);
          resolve();
        };
        waiting.add(look);
        look();
      });
      const ended = own.install(setup);
      if (setup !== current || ended?.phase === "cancelled") return;
      if (ended?.phase === "failed") throw new Error(ended.message ?? "The install failed.");
      update(setup, { busy: "checking" });
      await run((client) => client[WS_METHODS.serverRefreshProviders]({ instanceId, fresh: true }));
      // The answer can be older than the install: an agent takes up a new program in its own time.
      const provider = await waitFor(
        instanceId,
        (candidate) => !["install", "checking"].includes(accountStep(candidate)),
        INSTALL_CHECK_TIMEOUT_MS,
      );
      if (provider && accountStep(provider) === "install") {
        throw new Error("The install finished, but the server cannot find the program.");
      }
    } catch (error) {
      update(setup, { problem: messageOf(error) });
    } finally {
      update(setup, { busy: null });
    }
  };

  const signIn = async (methodId: string, sameMachine: boolean) => {
    const setup = current;
    if (setup === null || setup.busy !== null) return;
    if (methodId === KEY_METHOD) {
      return update(setup, { problem: null, key: { phase: "waiting", message: null } });
    }
    const previous = isProviderSignInActive(own.auth(setup)) ? setup.flowId : null;
    update(setup, { busy: "starting", problem: null, key: null, flowId: null, unchecked: false });
    try {
      const { providerId: instanceId } = setup;
      if (previous !== null) await cancelFlow(instanceId, previous);
      // A saved key takes the place of any other sign-in.
      if (storedKey(instanceId)) await saveKey(instanceId, null);
      const started = await run((client) =>
        client[WS_METHODS.providerAuthStart]({
          instanceId,
          methodId,
          callbackMode: sameMachine ? "server" : "client",
        }),
      );
      if (setup !== current) {
        if (started.flowId !== null) void cancelFlow(instanceId, started.flowId);
        return;
      }
      // The stream can be ahead of this answer.
      const newest = setup.auth?.flowId === started.flowId ? setup.auth : started;
      update(setup, { flowId: started.flowId, auth: newest });
    } catch (error) {
      update(setup, { problem: messageOf(error) });
    } finally {
      update(setup, { busy: null });
    }
  };

  const answerWithKey = async (setup: Setup, key: string) => {
    const { providerId } = setup;
    update(setup, { key: { phase: "verifying", message: null } });
    try {
      const provider = await saveKey(providerId, key);
      if (provider?.auth.status === "authenticated") {
        return update(setup, { key: { phase: "succeeded", message: null } });
      }
      const reason = provider?.message ?? "The server did not check it in time.";
      // One that does not work would block the browser sign-in too.
      await saveKey(providerId, null);
      throw new Error(
        `${provider ? toName(provider) : "The agent"} did not accept this key: ${reason}`,
      );
    } catch (error) {
      update(setup, { key: { phase: "failed", message: messageOf(error) } });
    }
  };

  const answer = async (values: Readonly<Record<string, string>>) => {
    const setup = current;
    if (setup === null) return;
    if (setup.key?.phase === "waiting") return answerWithKey(setup, readField(values, "key"));
    const { providerId: instanceId, flowId } = setup;
    const interaction = own.auth(setup)?.interaction;
    if (!interaction || flowId === null) return;
    const unchecked =
      interaction.type === "credentials" && interaction.fields.some((field) => field.secret);
    update(setup, { problem: null, unchecked });
    try {
      if (interaction.type === "credentials") {
        await run((client) =>
          client[WS_METHODS.providerAuthRespond]({
            ...{ instanceId, flowId, interactionId: interaction.id },
            response: { type: "credentials", values },
          }),
        );
      } else if (interaction.type === "browser") {
        const callbackUrl = readField(values, CALLBACK_FIELD);
        await run((client) =>
          client[WS_METHODS.providerAuthComplete]({ instanceId, flowId, callbackUrl }),
        );
      }
    } catch (error) {
      update(setup, { problem: messageOf(error) });
    }
  };

  const signOut = async (id: string) => {
    const instanceId = ProviderInstanceId.make(id);
    // Without the key, an older browser sign-in would count again, so that ends as well.
    if (storedKey(id)) await saveKey(id, null);
    await run((client) => client[WS_METHODS.providerAuthLogout]({ instanceId }));
  };

  const fieldsOf = (auth: ProviderAuthState | null): ReadonlyArray<SignInField> => {
    const interaction = auth?.interaction;
    if (interaction?.type === "credentials") return interaction.fields;
    if (interaction?.type !== "browser" || !interaction.acceptsCallback) return [];
    return [
      {
        name: CALLBACK_FIELD,
        label:
          interaction.callbackKind === "code"
            ? "Code from the page"
            : "Address of the page you end up on",
        secret: false,
      },
    ];
  };

  const view = (): AgentSetup | null => {
    const setup = current;
    if (setup === null) return null;
    const provider = providerOf(setup.providerId);
    const key = provider && keyVariable(provider);
    const auth = own.auth(setup);
    const install = own.install(setup);
    const methods = [
      ...(setup.auth?.methods ?? []).map(({ id, name, description }) => ({
        ...{ id, name, description },
      })),
      ...(key ? [{ id: KEY_METHOD, name: "API key", description: null }] : []),
    ];
    const base = {
      providerId: setup.providerId,
      // Gemini has one way in and does not list it.
      methods:
        methods.length === 0 && setup.auth !== null && provider?.driver === "antigravity"
          ? [{ id: "google", name: "Google account", description: null }]
          : methods,
      ...{ url: null, userCode: null, fields: [], percent: null },
    };
    if (setup.key !== null) {
      const fields = [{ name: "key", label: `${key?.label ?? "API key"}`, secret: true }];
      return {
        ...base,
        ...setup.key,
        fields: setup.key.phase === "waiting" ? fields : [],
      };
    }
    if (setup.busy !== null) {
      const downloading = install?.phase === "downloading" && install.totalBytes;
      return {
        ...base,
        phase: setup.busy,
        message: null,
        percent: downloading ? Math.floor((install.downloadedBytes / downloading) * 100) : null,
      };
    }
    const phase = auth === null || auth.phase === "cancelled" ? "idle" : auth.phase;
    const interaction = auth?.interaction;
    return {
      ...base,
      phase: phase === "idle" && setup.problem !== null ? "failed" : phase,
      message:
        setup.problem ??
        (phase === "failed"
          ? (auth?.message ?? null)
          : phase === "succeeded" && setup.unchecked
            ? "The key was saved but not checked. If it is wrong, your first message will say so."
            : null),
      url: auth?.authorizationUrl ?? null,
      userCode: interaction?.type === "deviceCode" ? interaction.userCode : null,
      fields: fieldsOf(auth),
    };
  };

  const follow = (client: Client) =>
    SubscriptionRef.changes(selected).pipe(
      Stream.switchMap((instanceId) => {
        const setup = current;
        if (instanceId === null || setup === null) return Stream.empty;
        const installs =
          providerOf(instanceId)?.setup?.canInstall === true
            ? client[WS_METHODS.providerInstallSubscribe]({ instanceId }).pipe(
                Stream.map((install) => ({ install })),
              )
            : Stream.empty;
        return client[WS_METHODS.providerAuthSubscribe]({ instanceId }).pipe(
          Stream.map((auth) => ({ auth })),
          Stream.merge(installs),
          Stream.tap((change) =>
            Effect.sync(() => {
              update(setup, change);
              catalogChanged();
            }),
          ),
          Stream.catchCause((cause) =>
            Cause.hasInterrupts(cause) || isRpcClientError(Cause.squash(cause))
              ? Stream.failCause(cause)
              : Stream.fromEffectDrain(
                  Effect.sync(() => update(setup, { problem: errorMessage(cause) })),
                ),
          ),
        );
      }),
      Stream.runDrain,
    );

  return { open, close, install, signIn, answer, signOut, view, follow, catalogChanged };
}
