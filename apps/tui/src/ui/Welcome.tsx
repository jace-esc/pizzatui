import { TextAttributes } from "@opentui/core";
import { type ReactNode, useMemo } from "react";
import packageJson from "../../package.json" with { type: "json" };
import type { ModelChoice, ProjectSummary, ThreadSummary } from "../backend/types.ts";
import { formatAge } from "./format.ts";
import { type Art, banner, mascot, oven, wholePizza } from "./pizzaArt.ts";
import { sanitizeLine } from "./sanitize.ts";
import { color } from "./theme.ts";
import { useGitBranch } from "./useGitBranch.ts";

// The smallest terminal each scene fits in, with the input box and status line below it.
const SCENES = [
  { name: "banner", width: 78, height: 24 },
  { name: "mascot", width: 60, height: 16 },
  { name: "whole", width: 78, height: 22 },
  { name: "oven", width: 78, height: 24 },
] as const;
type Scene = (typeof SCENES)[number]["name"] | "text";

/** Counts through the scenes from `turn`, skipping those that do not fit. */
export function chooseScene(turn: number, width: number, height: number): Scene {
  const start = turn % SCENES.length;
  const scene = [...SCENES.slice(start), ...SCENES.slice(0, start)].find(
    (candidate) => width >= candidate.width && height >= candidate.height,
  );
  return scene?.name ?? "text";
}

const ART = { banner, mascot, whole: wholePizza, oven };

function Picture({ art }: { art: Art }) {
  return (
    <box flexShrink={0} marginRight={3}>
      {art.map((line, row) => (
        <text key={row} height={1} wrapMode="none" selectable={false}>
          {line.map((span, index) => (
            <span
              key={index}
              {...(span.fg ? { fg: span.fg } : {})}
              {...(span.bg ? { bg: span.bg } : {})}
            >
              {span.text}
            </span>
          ))}
        </text>
      ))}
    </box>
  );
}

function Line(props: { tint?: "text" | "muted"; children: ReactNode }) {
  return (
    <text fg={color[props.tint ?? "muted"]} height={1} wrapMode="none" truncate>
      {props.children}
    </text>
  );
}

const Name = ({ note }: { note?: string }) => (
  <text fg={color.text} height={1} wrapMode="none" truncate>
    <span attributes={TextAttributes.BOLD}>pizzaTUI</span>
    <span fg={color.muted}>{` ${packageJson.version}${note ? ` · ${note}` : ""}`}</span>
  </text>
);

/** Cuts from the front: the end of a path says most, and the branch comes right after it. */
export const shortenPath = (path: string, width: number) =>
  path.length > width ? `…${path.slice(1 - width)}` : path;

function Recent(props: {
  threads: ReadonlyArray<ThreadSummary>;
  onOpen: (thread: ThreadSummary) => void;
}) {
  if (props.threads.length === 0) return <Line>No chats here yet. Say something below.</Line>;
  const now = Date.now();
  return (
    <box>
      <text fg={color.error} height={1} wrapMode="none" truncate>
        Recent<span fg={color.muted}> · click to open</span>
      </text>
      {props.threads.map((thread) => (
        <box
          key={thread.id}
          flexDirection="row"
          justifyContent="space-between"
          height={1}
          onMouseDown={(event) => {
            // Otherwise the transcript starts a text selection.
            event.stopPropagation();
            event.preventDefault();
            props.onOpen(thread);
          }}
        >
          <text fg={color.text} wrapMode="none" truncate flexShrink={1} selectable={false}>
            {sanitizeLine(thread.title) || "Untitled"}
          </text>
          <text fg={color.muted} flexShrink={0} marginLeft={2} selectable={false}>
            {formatAge(thread.updatedAt, now)}
          </text>
        </box>
      ))}
    </box>
  );
}

const HINT = "/threads all chats   /model switch model   /help shortcuts";

/** The opening screen. `turn` decides which picture it shows. */
export function Welcome(props: {
  turn: number;
  width: number;
  height: number;
  project: ProjectSummary | null;
  /** What to say in place of the project when there is none. */
  status: string;
  cwd: string;
  model: ModelChoice | null;
  threads: ReadonlyArray<ThreadSummary>;
  onOpen: (thread: ThreadSummary) => void;
}) {
  const { project } = props;
  const scene = chooseScene(props.turn, props.width, props.height);
  const art = useMemo(() => (scene === "text" ? null : ART[scene]()), [scene]);
  const branch = useGitBranch(project?.path ?? null);
  const title = project ? sanitizeLine(project.title) : props.status;
  const home = process.env.HOME;
  const fullPath = sanitizeLine(project?.path ?? props.cwd);
  const path = shortenPath(
    home && fullPath.startsWith(`${home}/`) ? `~${fullPath.slice(home.length)}` : fullPath,
    Math.max(20, props.width - 56),
  );
  const place = branch ? `${path} · ${sanitizeLine(branch)}` : path;
  const recent = props.threads
    .filter((thread) => project === null || thread.projectId === project.id)
    .slice(0, 3);
  const picture = art ? <Picture art={art} /> : null;

  if (scene === "banner") {
    return (
      <box marginTop={1} marginLeft={1}>
        {picture}
        <Name note="asks before changes" />
        <text fg={color.text} height={1} wrapMode="none" truncate>
          <span attributes={TextAttributes.BOLD}>{title}</span>
          <span fg={color.muted}>{`  ${place}`}</span>
        </text>
        <box marginTop={1} width={60}>
          <Recent threads={recent} onOpen={props.onOpen} />
        </box>
        <box marginTop={1}>
          <Line>{HINT}</Line>
        </box>
      </box>
    );
  }

  const about = (
    <box>
      <Name />
      <box marginTop={1}>
        <text fg={color.text} attributes={TextAttributes.BOLD} height={1} wrapMode="none" truncate>
          {title}
        </text>
        <Line>{place}</Line>
        <Line>asks before changes</Line>
      </box>
      <box marginTop={1}>
        <Recent threads={recent} onOpen={props.onOpen} />
      </box>
    </box>
  );

  if (scene === "whole") {
    return (
      <box marginTop={1} flexDirection="row">
        {picture}
        <box flexGrow={1} flexShrink={1} flexBasis={0} maxWidth={60} marginTop={1}>
          {about}
          <box marginTop={1}>
            <Line>/threads all chats</Line>
            <Line>/model switch model</Line>
          </box>
        </box>
      </box>
    );
  }

  if (scene === "oven") {
    return (
      <box marginTop={1}>
        <box flexDirection="row">
          {picture}
          <box flexGrow={1} flexShrink={1} flexBasis={0} maxWidth={60} marginTop={1}>
            <box border borderColor={color.muted} paddingLeft={1} paddingRight={1}>
              {about}
            </box>
          </box>
        </box>
        <box marginTop={1} marginLeft={1}>
          <Line>{HINT}</Line>
        </box>
      </box>
    );
  }

  const last = recent[0];
  const info = (
    <box flexGrow={1} flexShrink={1} flexBasis={0} marginTop={art ? 1 : 0}>
      <Name />
      <Line tint="text">
        {title}
        <span
          fg={color.muted}
        >{` · ${props.model ? sanitizeLine(props.model.label) : "no model"}`}</span>
      </Line>
      <Line>{place}</Line>
      <Line>asks before changes</Line>
      {last ? (
        <box
          onMouseDown={(event) => {
            event.stopPropagation();
            event.preventDefault();
            props.onOpen(last);
          }}
        >
          <Line>
            Last: <span fg={color.text}>{sanitizeLine(last.title) || "Untitled"}</span>
            {` · ${formatAge(last.updatedAt, Date.now())}`}
          </Line>
        </box>
      ) : null}
    </box>
  );
  return (
    <box marginTop={1} marginLeft={1}>
      <box flexDirection="row">
        {picture}
        {info}
      </box>
      <box marginTop={1}>
        <Line>{HINT}</Line>
      </box>
    </box>
  );
}
