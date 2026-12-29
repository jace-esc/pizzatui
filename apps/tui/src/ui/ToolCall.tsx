import { TextAttributes } from "@opentui/core";
import { memo, useMemo } from "react";
import type { TimelineItem } from "../backend/types.ts";
import { DIFF_ID, GUTTER_ID } from "./clipboard.ts";
import { type DiffLine, parseDiff } from "./diffLines.ts";
import { sanitize, sanitizeLine } from "./sanitize.ts";
import { color } from "./theme.ts";

type Tool = Extract<TimelineItem, { kind: "tool" }>;

const OUTPUT_PREVIEW = 3;
const DIFF_PREVIEW = 12;
/** Even "full" output has a limit: one runaway log must not freeze the terminal. */
const EXPANDED_LINES = 2000;
const LINE_CHARS = 2000;

const STATUS_COLOR = {
  running: color.warning,
  completed: color.success,
  failed: color.error,
} satisfies Record<Tool["status"], unknown>;

export const ToolCall = memo(function ToolCall(props: {
  name: string;
  summary: string;
  status: Tool["status"];
  output: string | undefined;
  diff: string | undefined;
  expanded: boolean;
}) {
  const wrap = props.expanded
    ? ({ wrapMode: "word" } as const)
    : ({ wrapMode: "none", truncate: true } as const);
  return (
    <box marginTop={1}>
      <box flexDirection="row">
        <text fg={STATUS_COLOR[props.status]} id={GUTTER_ID} width={2} flexShrink={0}>
          ●
        </text>
        <text fg={color.text} flexGrow={1} flexShrink={1} {...wrap}>
          <span attributes={TextAttributes.BOLD}>{sanitizeLine(props.name)}</span>
          {`(${sanitizeLine(props.summary)})`}
        </text>
      </box>
      {props.diff ? <Diff diff={props.diff} expanded={props.expanded} /> : null}
      {props.output?.trim() ? (
        <Output text={props.output} status={props.status} expanded={props.expanded} />
      ) : null}
    </box>
  );
});

function Output(props: { text: string; status: Tool["status"]; expanded: boolean }) {
  const lines = useMemo(() => sanitize(props.text).trimEnd().split("\n"), [props.text]);
  const limit = props.expanded ? EXPANDED_LINES : OUTPUT_PREVIEW;
  const hidden = Math.max(0, lines.length - limit);
  // A failure explains itself in its last lines, and a running command's news is there too.
  const fromEnd = props.status !== "completed" && !props.expanded;
  const shown = (fromEnd ? lines.slice(-limit) : lines.slice(0, limit)).map(clip);
  const more = hidden > 0 ? hiddenLabel(hidden, props.expanded, fromEnd) : null;
  return (
    <Branch>
      {more && fromEnd ? <text fg={color.muted}>{more}</text> : null}
      <text
        fg={props.status === "failed" ? color.error : color.muted}
        wrapMode={props.expanded ? "char" : "none"}
        truncate={!props.expanded}
      >
        {shown.join("\n")}
      </text>
      {more && !fromEnd ? <text fg={color.muted}>{more}</text> : null}
    </Branch>
  );
}

const DIFF_STYLE = {
  add: { sign: "+", fg: color.success },
  remove: { sign: "-", fg: color.error },
  context: { sign: " ", fg: color.muted },
  gap: { sign: " ", fg: color.muted },
  file: { sign: " ", fg: color.text },
} satisfies Record<DiffLine["kind"], unknown>;

function Diff(props: { diff: string; expanded: boolean }) {
  const { lines, added, removed } = useMemo(() => parseDiff(sanitize(props.diff)), [props.diff]);
  const shown = lines.slice(0, props.expanded ? EXPANDED_LINES : DIFF_PREVIEW);
  const digits = String(Math.max(1, ...shown.map((line) => line.number ?? 0))).length;
  const hidden = lines.length - shown.length;
  return (
    <Branch>
      <text fg={color.muted}>
        <span fg={color.success}>{`+${added}`}</span> <span fg={color.error}>{`-${removed}`}</span>
      </text>
      <text
        id={DIFF_ID}
        fg={color.muted}
        wrapMode={props.expanded ? "char" : "none"}
        truncate={!props.expanded}
      >
        {shown.map((line, index) => {
          const { sign, fg } = DIFF_STYLE[line.kind];
          const text =
            line.kind === "file"
              ? line.text
              : `${String(line.number ?? "").padStart(digits)} ${sign} ${clip(line.text)}`;
          return (
            <span key={index} fg={fg}>
              {index === shown.length - 1 ? text : `${text}\n`}
            </span>
          );
        })}
      </text>
      {hidden > 0 ? (
        <text fg={color.muted}>{hiddenLabel(hidden, props.expanded, false)}</text>
      ) : null}
    </Branch>
  );
}

const clip = (line: string) => (line.length > LINE_CHARS ? `${line.slice(0, LINE_CHARS)}…` : line);

function hiddenLabel(count: number, expanded: boolean, earlier: boolean) {
  const lines = `… +${count} ${earlier ? "earlier " : ""}${count === 1 ? "line" : "lines"}`;
  return expanded ? `${lines} not shown` : `${lines} (ctrl+o to expand)`;
}

function Branch({ children }: { children: React.ReactNode }) {
  return (
    <box flexDirection="row" paddingLeft={2}>
      <text fg={color.muted} id={GUTTER_ID} width={3} flexShrink={0}>
        ⎿
      </text>
      <box flexGrow={1} flexShrink={1}>
        {children}
      </box>
    </box>
  );
}
