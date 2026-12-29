import type { ScrollBoxRenderable, TextareaRenderable } from "@opentui/core";
import {
  flushSync,
  useKeyboard,
  useRenderer,
  useSelectionHandler,
  useTerminalDimensions,
} from "@opentui/react";
import { useRef, useState } from "react";
import type {
  AgentAccount,
  ApprovalDecision,
  Backend,
  ModelChoice,
  ThreadSummary,
} from "../backend/types.ts";
import { ApprovalPrompt } from "./ApprovalPrompt.tsx";
import { type OpenPage, systemOpenPage } from "./browser.ts";
import { type CopyText, copyNotice, createCopyText, selectedText } from "./clipboard.ts";
import type { Command, CommandName } from "./commands.ts";
import { Composer } from "./Composer.tsx";
import { errorText } from "./format.ts";
import { HelpPanel } from "./HelpPanel.tsx";
import { LoginPanel, LogoutPanel } from "./LoginPanel.tsx";
import { Picker } from "./Picker.tsx";
import { accountRows, canSignOut, modelRows, projectRows, threadRows } from "./pickerRows.ts";
import { projectForPath } from "./projects.ts";
import { sanitize } from "./sanitize.ts";
import { StatusLine } from "./StatusLine.tsx";
import { color } from "./theme.ts";
import { hiddenItems, Transcript } from "./Transcript.tsx";
import { useBackendState } from "./useBackendState.ts";
import { Welcome } from "./Welcome.tsx";
import { Working } from "./Working.tsx";

const QUIT_WINDOW_MS = 2000;
const COPY_NOTICE_MS = 2000;

const systemCopyText = createCopyText();
const defaultOpenPage = systemOpenPage();

type View = { kind: "new" } | { kind: "starting" } | { kind: "thread"; id: string };
interface Overlay {
  readonly kind: Exclude<CommandName, "new" | "quit">;
  readonly filter: string;
  /** The agent chosen in `/login` or `/logout`. */
  readonly agent?: string;
}
interface Flash {
  readonly level: "info" | "error";
  readonly text: string;
}
interface PendingMessage {
  readonly key: number;
  readonly text: string;
  /** User messages already shown when it was sent; one more means the server has echoed it. */
  readonly after: number;
}

export function App({
  backend,
  cwd,
  onQuit,
  copyText = systemCopyText,
  welcomeTurn = 0,
  openPage = defaultOpenPage,
}: {
  backend: Backend;
  cwd: string;
  onQuit: () => void;
  copyText?: CopyText;
  welcomeTurn?: number;
  openPage?: OpenPage | null;
}) {
  const state = useBackendState(backend);
  const renderer = useRenderer();
  const { width, height } = useTerminalDimensions();
  const [view, setView] = useState<View>({ kind: "new" });
  /** Changes when another conversation is shown, but not when a new one gets its id. */
  const [visit, setVisit] = useState(0);
  const [pickedProjectId, setPickedProjectId] = useState<string | null>(null);
  const [nextModel, setNextModel] = useState<ModelChoice | null>(null);
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const [projectPromptClosed, setProjectPromptClosed] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [flash, setFlash] = useState<Flash | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [interrupting, setInterrupting] = useState(false);
  const [sent, setSent] = useState<ReadonlyArray<string>>([]);
  const [pending, setPending] = useState<ReadonlyArray<PendingMessage>>([]);
  const input = useRef<TextareaRenderable>(null);
  const scroll = useRef<ScrollBoxRenderable>(null);
  const quitArmedAt = useRef(0);
  const messageCount = useRef(0);

  const { connection, projects, threads, models, accounts, setup } = state;
  const thread =
    view.kind === "new" || (view.kind === "thread" && state.openThread?.id !== view.id)
      ? null
      : state.openThread;
  const items = thread?.items ?? [];
  const userTexts = items.flatMap((item) => (item.kind === "user" ? [sanitize(item.text)] : []));
  const unechoed = pending.filter((message) => userTexts.length <= message.after);
  const approval = thread?.approvals[0];
  const working = view.kind === "starting" || thread?.working === true;
  if (interrupting && !working) setInterrupting(false);

  const threadProjectId =
    view.kind === "thread" ? threads.find((entry) => entry.id === view.id)?.projectId : undefined;
  const project =
    projects.find((entry) => entry.id === (threadProjectId ?? pickedProjectId)) ??
    projectForPath(projects, cwd);
  const model = thread ? thread.model : (nextModel ?? models[0] ?? null);

  const mustPickProject =
    view.kind === "new" && !project && projects.length > 0 && !projectPromptClosed;
  const panel: Overlay | null =
    overlay ?? (mustPickProject ? ({ kind: "project", filter: "" } satisfies Overlay) : null);

  const agent = accounts.find((account) => account.providerId === panel?.agent);

  const fail = (error: unknown) => setFlash({ level: "error", text: sanitize(errorText(error)) });
  const refuse = (text: string) => {
    setFlash({ level: "error", text });
    return false;
  };
  const offline = () =>
    connection.phase === "connected"
      ? null
      : connection.phase === "connecting"
        ? "Not connected yet. Your draft is kept."
        : "Not connected, so nothing was sent. Your draft is kept.";

  const closePanel = () => {
    backend.closeSetup();
    flushSync(() => {
      setOverlay(null);
      setProjectPromptClosed(true);
    });
  };

  const goTo = (next: View) => {
    if (next.kind === "thread") backend.openThread(next.id);
    else backend.closeThread();
    setPending([]);
    setFlash(null);
    setVisit((count) => count + 1);
    setShowAll(false);
    setView(next);
  };

  const openThread = (picked: ThreadSummary) => {
    setPickedProjectId(picked.projectId);
    goTo({ kind: "thread", id: picked.id });
  };

  const openLogin = ({ providerId }: AgentAccount) => {
    if (offline()) {
      closePanel();
      return void refuse("Not connected, so you cannot sign in right now.");
    }
    setFlash(null);
    flushSync(() => setOverlay({ kind: "login", filter: "", agent: providerId }));
    backend.openSetup(providerId).catch(fail);
  };

  const signOut = async ({ providerId, name }: AgentAccount) => {
    setSigningOut(true);
    try {
      await backend.signOut(providerId);
      setFlash({ level: "info", text: `Signed out of ${sanitize(name)}.` });
    } catch (error) {
      fail(error);
    }
    setSigningOut(false);
    setOverlay((shown) => (shown?.kind === "logout" ? null : shown));
  };

  const deliver = async (text: string, request: () => Promise<void>) => {
    const message = {
      key: messageCount.current++,
      text,
      after: userTexts.length + unechoed.length,
    };
    setPending([...unechoed, message]);
    setSent((texts) => [...texts, text]);
    setFlash(null);
    scroll.current?.scrollTo(Number.POSITIVE_INFINITY);
    try {
      await request();
    } catch (error) {
      setPending((messages) => messages.filter((entry) => entry !== message));
      const draft = input.current?.plainText;
      input.current?.replaceText(draft ? `${text}\n${draft}` : text);
      input.current?.gotoBufferEnd();
      fail(error);
    }
  };

  const send = (text: string): boolean => {
    const reason = offline();
    if (reason) return refuse(reason);
    if (view.kind === "starting")
      return refuse("The conversation is still starting. Your draft is kept.");
    if (view.kind === "thread") {
      const { id } = view;
      void deliver(text, () => backend.sendMessage(id, text));
      return true;
    }
    if (!project) {
      if (projects.length === 0) return refuse("This server has no projects yet.");
      setOverlay({ kind: "project", filter: "" });
      return false;
    }
    if (!model) return refuse("No agent is signed in yet. Type /login to set one up.");
    setView({ kind: "starting" });
    void deliver(text, async () => {
      try {
        const id = await backend.startThread({ projectId: project.id, text, model });
        setView({ kind: "thread", id });
      } catch (error) {
        setView({ kind: "new" });
        throw error;
      }
    });
    return true;
  };

  const runCommand = (command: Command, argument: string): boolean => {
    if (argument && !("filter" in command))
      return refuse(`/${command.name} takes nothing after it.`);
    if (command.name === "quit") {
      onQuit();
      return true;
    }
    if (view.kind === "starting" && command.name !== "help") {
      return refuse("The conversation is still starting.");
    }
    if (command.name === "new") goTo({ kind: "new" });
    else flushSync(() => setOverlay({ kind: command.name, filter: argument }));
    return true;
  };

  const pickModel = (choice: ModelChoice) => {
    closePanel();
    if (!thread) return setNextModel(choice);
    const reason = offline();
    if (reason) return refuse("Not connected, so the model was not changed.");
    backend.setModel(thread.id, choice).catch(fail);
  };

  const interrupt = () => {
    if (!thread?.working) return;
    setInterrupting(true);
    backend.interrupt(thread.id).catch((error: unknown) => {
      setInterrupting(false);
      fail(error);
    });
  };

  const decide = async (requestId: string, decision: ApprovalDecision): Promise<boolean> => {
    if (!thread) return false;
    if (offline()) return refuse("Not connected, so your answer was not sent.");
    try {
      await backend.respondToApproval(thread.id, requestId, decision);
      return true;
    } catch (error) {
      fail(error);
      return false;
    }
  };

  const pressCtrlC = () => {
    if (panel) return closePanel();
    if (!approval && input.current?.plainText) {
      quitArmedAt.current = 0;
      return input.current.clear();
    }
    if (Date.now() - quitArmedAt.current < QUIT_WINDOW_MS) return onQuit();
    quitArmedAt.current = Date.now();
    const notice: Flash = { level: "info", text: "Press Ctrl+C again to quit" };
    setFlash(notice);
    setTimeout(
      () => setFlash((shown) => (shown === notice ? null : shown)),
      QUIT_WINDOW_MS,
    ).unref();
  };

  const pageUp = () => {
    const box = scroll.current;
    if (!box) return;
    const top = box.getChildren()[1];
    if (box.scrollTop > 0 || showAll || !top || hiddenItems(items.length) === 0) {
      return box.scrollBy(-0.5, "viewport");
    }
    // Holds the row being read in place while the earlier ones are added above it.
    const release = box.anchor(top);
    flushSync(() => setShowAll(true));
    box.afterLayout(release);
  };

  useKeyboard((key) => {
    if (key.defaultPrevented) return;
    if (key.ctrl && key.name === "c") pressCtrlC();
    else if (key.ctrl && key.name === "o") setExpanded((on) => !on);
    else {
      if (flash && !key.ctrl) setFlash(null);
      if (panel || approval) return;
      if (key.name === "pageup") pageUp();
      else if (key.name === "pagedown") scroll.current?.scrollBy(0.5, "viewport");
      else if (key.name === "escape") interrupt();
      else return;
    }
    key.preventDefault();
  });

  const copy = (text: string) => {
    if (!text) return;
    void copyText(text, (value) => renderer.copyToClipboardOSC52(value)).then((result) => {
      const notice: Flash = {
        level: result === "failed" ? "error" : "info",
        text: copyNotice(result, text),
      };
      setFlash((shown) => (shown?.level === "error" ? shown : notice));
      setTimeout(
        () => setFlash((shown) => (shown === notice ? null : shown)),
        COPY_NOTICE_MS,
      ).unref();
    });
  };

  // Mouse reporting takes the terminal's own selection away, so a finished drag copies instead.
  useSelectionHandler((selection) => copy(selectedText(selection)));

  const listRows = Math.max(3, Math.min(12, Math.floor(height / 2) - 4));
  const history = [...new Set([...userTexts, ...sent].reverse())].reverse();
  const threadLoading = view.kind === "thread" && !thread && unechoed.length === 0;

  return (
    <box flexDirection="column" width="100%" height="100%">
      <Transcript
        key={`transcript:${visit}`}
        items={items}
        pending={unechoed}
        expanded={expanded}
        showAll={showAll}
        scrollRef={scroll}
      >
        {view.kind === "new" ? (
          <Welcome
            turn={welcomeTurn}
            width={width}
            height={height}
            project={project}
            status={connection.phase === "connecting" ? "Connecting…" : "No project chosen"}
            cwd={cwd}
            model={model}
            threads={threads}
            onOpen={openThread}
          />
        ) : null}
        {threadLoading ? (
          <text fg={color.muted} marginTop={1}>
            Loading the conversation…
          </text>
        ) : null}
      </Transcript>

      {working ? (
        <Working
          key={`working:${visit}`}
          phase={
            view.kind === "starting"
              ? "starting"
              : approval
                ? "approval"
                : interrupting
                  ? "interrupting"
                  : "working"
          }
        />
      ) : null}
      {connection.phase === "connected" && accounts.length > 0 && models.length === 0 && !panel ? (
        <text fg={color.warning} marginTop={1} paddingLeft={1} paddingRight={1} flexShrink={0}>
          No agent is signed in yet. Type /login to set one up.
        </text>
      ) : null}
      {connection.phase === "disconnected" ? (
        <text fg={color.error} marginTop={1} paddingLeft={1} paddingRight={1} flexShrink={0}>
          {`Disconnected: ${sanitize(connection.reason)}`}
        </text>
      ) : null}
      {flash ? (
        <text
          fg={flash.level === "error" ? color.error : color.muted}
          marginTop={1}
          paddingLeft={1}
          paddingRight={1}
          flexShrink={0}
        >
          {flash.text}
        </text>
      ) : null}

      <Composer
        inputRef={input}
        hidden={panel !== null || approval !== undefined}
        maxRows={Math.max(3, Math.floor(height / 3))}
        history={history}
        onSend={send}
        onCommand={runCommand}
      />
      {panel?.kind === "help" ? <HelpPanel onClose={closePanel} /> : null}
      {panel?.kind === "threads" ? (
        <Picker
          title="Conversations"
          empty="No conversations yet."
          initialFilter={panel.filter}
          maxRows={listRows}
          onClose={closePanel}
          rows={threadRows(threads, projects, project?.id ?? null, (picked) => {
            closePanel();
            openThread(picked);
          })}
        />
      ) : null}
      {panel?.kind === "model" ? (
        <Picker
          title={thread ? "Model" : "Model for the next conversation"}
          empty="No models yet. Type /login to set up an agent."
          initialFilter={panel.filter}
          maxRows={listRows}
          onClose={closePanel}
          rows={modelRows(models, model, pickModel, accounts, openLogin)}
        />
      ) : null}
      {panel?.kind === "login" && !agent ? (
        <Picker
          title="Sign in to"
          empty="This server has none of these agents."
          initialFilter={panel.filter}
          maxRows={listRows}
          onClose={closePanel}
          rows={accountRows(accounts, openLogin)}
        />
      ) : null}
      {panel?.kind === "login" && agent && setup?.providerId === agent.providerId ? (
        <LoginPanel
          key={agent.providerId}
          account={agent}
          setup={setup}
          openPage={openPage}
          onInstall={() => void backend.installAgent()}
          onSignIn={(method, sameMachine) => void backend.signIn(method, sameMachine)}
          onAnswer={(values) => void backend.answerSignIn(values)}
          onCopy={copy}
          onChooseModel={() => {
            closePanel();
            setOverlay({ kind: "model", filter: "" });
          }}
          onClose={closePanel}
        />
      ) : null}
      {panel?.kind === "logout" && !agent ? (
        <Picker
          title="Sign out of"
          empty="No agent is signed in."
          initialFilter={panel.filter}
          maxRows={listRows}
          onClose={closePanel}
          rows={accountRows(accounts.filter(canSignOut), ({ providerId }) =>
            flushSync(() => setOverlay({ kind: "logout", filter: "", agent: providerId })),
          )}
        />
      ) : null}
      {panel?.kind === "logout" && agent ? (
        <LogoutPanel
          account={agent}
          busy={signingOut}
          onConfirm={() => void signOut(agent)}
          onClose={closePanel}
        />
      ) : null}
      {panel?.kind === "project" ? (
        <Picker
          title="Project"
          empty="This server has no projects yet."
          initialFilter={panel.filter}
          maxRows={listRows}
          onClose={closePanel}
          rows={projectRows(projects, project, (picked) => {
            closePanel();
            setPickedProjectId(picked.id);
            goTo({ kind: "new" });
          })}
        />
      ) : null}
      {approval && thread && !panel ? (
        <ApprovalPrompt
          key={approval.id}
          request={approval}
          waiting={thread.approvals.length - 1}
          width={width}
          maxDetailRows={Math.max(3, Math.floor(height / 3))}
          onDecide={(decision) => decide(approval.id, decision)}
          onInterrupt={interrupt}
        />
      ) : null}
      <StatusLine project={project} model={model} connection={connection} />
    </box>
  );
}
