import { TextAttributes } from "@opentui/core";
import { flushSync, useKeyboard } from "@opentui/react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { AgentAccount, AgentSetup } from "../backend/types.ts";
import type { OpenPage } from "./browser.ts";
import { accountName } from "./pickerRows.ts";
import { sanitize, sanitizeLine } from "./sanitize.ts";
import { SignInFields } from "./SignInFields.tsx";
import { color } from "./theme.ts";

type Tint = keyof typeof color;

export function Panel(props: { title: string; hint: string; children: ReactNode }) {
  return (
    <box
      marginTop={1}
      flexShrink={0}
      border
      borderStyle="rounded"
      borderColor={color.muted}
      paddingLeft={1}
      paddingRight={1}
    >
      <text fg={color.accent} attributes={TextAttributes.BOLD} height={1} wrapMode="none" truncate>
        {props.title}
      </text>
      {props.children}
      <text fg={color.muted} marginTop={1} wrapMode="none" truncate>
        {props.hint}
      </text>
    </box>
  );
}

const Say = (props: { tint?: Tint; children: string }) => (
  <text fg={color[props.tint ?? "text"]}>{props.children}</text>
);

const isEnter = (name: string) => name === "return" || name === "kpenter";

/** Takes one agent from not installed to signed in. The server decides what comes next. */
export function LoginPanel(props: {
  account: AgentAccount;
  setup: AgentSetup;
  /** Null when the browser is on another machine. */
  openPage: OpenPage | null;
  onInstall: () => void;
  onSignIn: (methodId: string, sameMachine: boolean) => void;
  onAnswer: (values: Readonly<Record<string, string>>) => void;
  onCopy: (text: string) => void;
  onChooseModel: () => void;
  onClose: () => void;
}) {
  const { account, setup } = props;
  const [selected, setSelected] = useState(0);
  const [methodId, setMethodId] = useState<string | null>(null);
  const [elsewhere, setElsewhere] = useState(props.openPage === null);
  const opened = useRef<string | null>(null);

  const { phase, methods, url } = setup;
  const name = accountName(account);
  const mustInstall = account.step === "install";
  const resting = phase === "idle" || phase === "failed";
  const choosing =
    resting && !mustInstall && account.step !== "checking" && account.step !== "unavailable";
  const canSwitch = phase === "waiting" && url !== null && !elsewhere && setup.fields.length === 0;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the browser is outside React, and the link arrives from the server
  useEffect(() => {
    if (url === null || elsewhere || opened.current === url) return;
    opened.current = url;
    props.openPage?.(url);
  });

  const start = (id: string, away: boolean) => {
    flushSync(() => {
      setMethodId(id);
      setElsewhere(away);
    });
    props.onSignIn(id, !away);
  };

  useKeyboard((key) => {
    if (key.defaultPrevented) return;
    const method = methods[/^[1-9]$/.test(key.name) ? Number(key.name) - 1 : selected];
    if (key.name === "escape") props.onClose();
    else if (url !== null && key.ctrl && key.name === "y") props.onCopy(url);
    else if (canSwitch && key.name === "tab" && methodId !== null) start(methodId, true);
    else if (canSwitch && url !== null && isEnter(key.name)) props.openPage?.(url);
    else if (phase === "succeeded" && isEnter(key.name)) props.onChooseModel();
    else if (resting && mustInstall && isEnter(key.name)) props.onInstall();
    else if (choosing && key.name === "up") {
      flushSync(() => setSelected((at) => Math.max(0, at - 1)));
    } else if (choosing && key.name === "down") {
      flushSync(() => setSelected((at) => Math.min(methods.length - 1, at + 1)));
    } else if (choosing && method && (isEnter(key.name) || /^[1-9]$/.test(key.name))) {
      start(method.id, props.openPage === null);
    } else return;
    key.preventDefault();
  });

  const problem =
    phase === "failed" && setup.message ? <Say tint="error">{sanitize(setup.message)}</Say> : null;

  if (phase === "succeeded") {
    return (
      <Panel title={`Signed in to ${name}`} hint="enter choose a model · esc close">
        <Say>{account.account ? `Account: ${sanitizeLine(account.account)}` : "All set."}</Say>
        {setup.message ? <Say tint="warning">{sanitize(setup.message)}</Say> : null}
      </Panel>
    );
  }
  if (phase === "waiting") {
    const hint = [
      ...(setup.fields.length > 0 ? ["enter send"] : canSwitch ? ["enter open again"] : []),
      ...(url ? ["ctrl+y copy link"] : []),
      ...(canSwitch ? ["tab use another device"] : []),
      "esc cancel",
    ];
    return (
      <Panel title={`Sign in to ${name}`} hint={hint.join(" · ")}>
        {url ? (
          <>
            <Say>
              {elsewhere
                ? "Open this page in a browser on any device, and sign in there:"
                : "Finish the sign-in in your browser. If no page opened, use this link:"}
            </Say>
            <text fg={color.accent} wrapMode="char">
              <a href={url}>{sanitizeLine(url)}</a>
            </text>
          </>
        ) : null}
        {setup.userCode ? (
          <text fg={color.text} marginTop={1}>
            Enter this code there: <b>{sanitizeLine(setup.userCode)}</b>
          </text>
        ) : null}
        {setup.message ? <Say tint="error">{sanitize(setup.message)}</Say> : null}
        <SignInFields
          key={setup.fields.map((field) => field.name).join()}
          fields={setup.fields}
          onAnswer={props.onAnswer}
        />
      </Panel>
    );
  }
  if (!resting || account.step === "checking") {
    const doing =
      phase === "installing"
        ? `Installing ${account.agent}…${setup.percent === null ? "" : ` ${setup.percent}%`}`
        : phase === "starting"
          ? "Starting the sign-in…"
          : phase === "verifying"
            ? "Checking the sign-in…"
            : `Checking ${account.agent}…`;
    return (
      <Panel title={`Sign in to ${name}`} hint="esc cancel">
        <Say>{sanitizeLine(doing)}</Say>
        {phase === "verifying" ? (
          <Say tint="muted">
            Still here after half a minute? The code may be wrong: press esc and start again.
          </Say>
        ) : null}
      </Panel>
    );
  }
  if (mustInstall) {
    return (
      <Panel title={`Sign in to ${name}`} hint="enter install · esc close">
        <Say>{`${sanitizeLine(account.agent)} is not installed yet.`}</Say>
        {account.installNote ? <Say tint="muted">{sanitize(account.installNote)}</Say> : null}
        {problem}
      </Panel>
    );
  }
  if (!choosing) {
    return (
      <Panel title={`Sign in to ${name}`} hint="esc close">
        <Say tint="error">
          {sanitize(setup.message ?? account.message ?? "This agent cannot be set up here.")}
        </Say>
      </Panel>
    );
  }
  return (
    <Panel title={`Sign in to ${name}`} hint="↑↓ choose · enter sign in · esc close">
      {account.step === "signed-in" ? (
        <Say tint="muted">
          {`Already signed in${account.account ? ` (${sanitizeLine(account.account)})` : ""}. Signing in again replaces that and stops chats that are using it.`}
        </Say>
      ) : null}
      {problem}
      {methods.length === 0 && !problem ? <Say tint="muted">Loading…</Say> : null}
      {methods.map((method, index) => (
        <text
          key={method.id}
          fg={index === selected ? color.accent : color.text}
          height={1}
          wrapMode="none"
          truncate
        >
          {`${index === selected ? "❯" : " "} ${index + 1}. ${sanitizeLine(method.name)}`}
          {method.description ? (
            <span fg={color.muted}>{`  ${sanitizeLine(method.description)}`}</span>
          ) : null}
        </text>
      ))}
    </Panel>
  );
}

export function LogoutPanel(props: {
  account: AgentAccount;
  busy: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { account, busy } = props;
  useKeyboard((key) => {
    if (key.defaultPrevented) return;
    if (key.name === "escape") props.onClose();
    else if (isEnter(key.name) && !busy) props.onConfirm();
    else return;
    key.preventDefault();
  });
  const shared = { claudeAgent: "claude", codex: "codex" }[account.providerId];
  return (
    <Panel
      title={`Sign out of ${accountName(account)}?`}
      hint={busy ? "esc close" : "enter sign out · esc stay signed in"}
    >
      {account.account ? <Say>{`Account: ${sanitizeLine(account.account)}`}</Say> : null}
      <Say tint="muted">
        {`${busy ? "Signing out…" : "Chats that are using it stop. Their history is kept."}${
          shared && !busy ? ` This also signs out the ${shared} command on this computer.` : ""
        }`}
      </Say>
    </Panel>
  );
}
