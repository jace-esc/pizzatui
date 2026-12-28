import { type ScrollBoxRenderable, TextAttributes } from "@opentui/core";
import { flushSync, useKeyboard } from "@opentui/react";
import { useRef, useState } from "react";
import type { ApprovalDecision, ApprovalRequest } from "../backend/types.ts";
import { revealControls } from "./sanitize.ts";
import { color } from "./theme.ts";

const CHOICES: ReadonlyArray<{ decision: ApprovalDecision; label: string }> = [
  { decision: "allow", label: "Allow once" },
  { decision: "allow-for-session", label: "Allow for this session" },
  { decision: "deny", label: "Deny" },
];

/** How long the keyboard must be quiet before a key counts as an answer. */
export const QUIET_MS = 300;

/** Mount one per request (`key={request.id}`), so that every request gets its own quiet period. */
export function ApprovalPrompt(props: {
  request: ApprovalRequest;
  waiting: number;
  width: number;
  maxDetailRows: number;
  /** Resolves to false when the answer did not reach the server and may be given again. */
  onDecide: (decision: ApprovalDecision) => Promise<boolean>;
  onInterrupt: () => void;
}) {
  // Nothing is highlighted at first: Enter alone never answers.
  const [selected, setSelected] = useState<number | null>(null);
  const [answering, setAnswering] = useState(false);
  const [mountedAt] = useState(Date.now);
  const lastEarlyKey = useRef(mountedAt);
  const answered = useRef(false);
  const detailRef = useRef<ScrollBoxRenderable>(null);

  const decide = async (index: number) => {
    const choice = CHOICES[index];
    if (!choice || answered.current) return;
    answered.current = true;
    setSelected(index);
    setAnswering(true);
    if (await props.onDecide(choice.decision)) return;
    answered.current = false;
    setAnswering(false);
  };

  const ready = useRef(false);
  useKeyboard((key) => {
    if (key.defaultPrevented) return;
    key.preventDefault();
    if (!ready.current) {
      const now = Date.now();
      // Someone still typing keeps pushing the moment back, so a long word cannot run into an answer.
      if (now - lastEarlyKey.current < QUIET_MS) {
        lastEarlyKey.current = now;
        return;
      }
      ready.current = true;
    }
    if (key.name === "escape") props.onInterrupt();
    else if (key.name === "pageup") detailRef.current?.scrollBy(-0.5, "viewport");
    else if (key.name === "pagedown") detailRef.current?.scrollBy(0.5, "viewport");
    else if (key.ctrl || key.meta) return;
    else if (key.name === "up")
      flushSync(() => setSelected((at) => Math.max(0, (at ?? CHOICES.length) - 1)));
    else if (key.name === "down")
      flushSync(() => setSelected((at) => Math.min(CHOICES.length - 1, (at ?? -1) + 1)));
    else if (key.name === "return" || key.name === "kpenter") {
      if (selected !== null) void decide(selected);
    } else if (/^[1-3]$/.test(key.name)) void decide(Number(key.name) - 1);
  });

  const detail = revealControls(props.request.detail).trimEnd();
  const inner = Math.max(1, props.width - 6);
  const rows = detail
    .split("\n")
    .reduce((sum, line) => sum + Math.max(1, Math.ceil(Bun.stringWidth(line) / inner)), 0);
  const overflows = rows > props.maxDetailRows;

  return (
    <box
      marginTop={1}
      flexShrink={0}
      border
      borderStyle="rounded"
      borderColor={color.warning}
      paddingLeft={1}
      paddingRight={1}
    >
      <text fg={color.text} attributes={TextAttributes.BOLD}>
        {revealControls(props.request.title)}
      </text>
      {detail ? (
        <scrollbox
          ref={detailRef}
          height={Math.min(rows, props.maxDetailRows)}
          scrollX={false}
          marginLeft={1}
        >
          <text fg={color.text} wrapMode="char">
            {detail}
          </text>
        </scrollbox>
      ) : null}
      {overflows ? (
        <text fg={color.warning}>{`${rows} lines: pgup/pgdn to read all of it`}</text>
      ) : null}
      <box marginTop={1}>
        {CHOICES.map((choice, index) => {
          const active = index === selected;
          return (
            <text key={choice.decision} fg={active ? color.accent : color.text} height={1}>
              {`${active ? "❯" : " "} ${index + 1}. ${choice.label}`}
            </text>
          );
        })}
      </box>
      <text fg={color.muted} wrapMode="none" truncate>
        {answering
          ? "Sending your answer…"
          : `1-3 or ↑↓ and enter · esc interrupts${props.waiting > 0 ? ` · ${props.waiting} more waiting` : ""}`}
      </text>
    </box>
  );
}
