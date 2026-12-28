import { useEffect, useState } from "react";
import { formatElapsed } from "./format.ts";
import { color } from "./theme.ts";

const FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const FRAME_MS = 120;

/** Mounted for as long as the agent works; its own ticking never re-renders the transcript. */
export function Working(props: { phase: "starting" | "working" | "approval" | "interrupting" }) {
  const [startedAt] = useState(Date.now);
  const [now, setNow] = useState(startedAt);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the clock is an external system
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), FRAME_MS);
    return () => clearInterval(timer);
  }, []);

  const elapsed = now - startedAt;
  if (props.phase === "approval") {
    return (
      <text fg={color.warning} marginTop={1} paddingLeft={1} flexShrink={0} height={1}>
        {`● Waiting for your approval (${formatElapsed(elapsed)})`}
      </text>
    );
  }
  const label = { starting: "Starting…", working: "Working…", interrupting: "Interrupting…" }[
    props.phase
  ];
  const hint = props.phase === "working" ? " · esc to interrupt" : "";
  return (
    <text fg={color.muted} marginTop={1} paddingLeft={1} flexShrink={0} height={1}>
      <span
        fg={color.accent}
      >{`${FRAMES[Math.floor(elapsed / FRAME_MS) % FRAMES.length]} ${label}`}</span>
      {` (${formatElapsed(elapsed)}${hint})`}
    </text>
  );
}
