import { MouseButton, type RGBA, type ScrollBoxRenderable } from "@opentui/core";
import { useRenderer } from "@opentui/react";
import type { ReactNode, Ref } from "react";
import type { TimelineItem } from "../backend/types.ts";
import { AssistantMessage, Notice, Reasoning, UserMessage } from "./Messages.tsx";
import { color, userBackground, useThemeMode } from "./theme.ts";
import { ToolCall } from "./ToolCall.tsx";

/** A mounted row costs about 200 KB, so a long history starts with its recent part only. */
const RECENT = 400;
const STEP = 100;

/** Moves in steps, because each move shifts the text of a user who has scrolled up. */
export const hiddenItems = (count: number) =>
  Math.max(0, Math.floor((count - RECENT) / STEP) * STEP);

function Row(props: { item: TimelineItem; expanded: boolean; userBackground: RGBA }) {
  const { item } = props;
  switch (item.kind) {
    case "user":
      return <UserMessage text={item.text} background={props.userBackground} />;
    case "assistant":
      return <AssistantMessage text={item.text} streaming={item.streaming} />;
    case "reasoning":
      return <Reasoning text={item.text} />;
    case "tool":
      return (
        <ToolCall
          name={item.name}
          summary={item.summary}
          status={item.status}
          output={item.output}
          diff={item.diff}
          expanded={props.expanded}
        />
      );
    case "notice":
      return <Notice level={item.level} text={item.text} />;
  }
}

/** The rows are memoized on their text, so an update costs one render however long the transcript is. */
export function Transcript(props: {
  items: ReadonlyArray<TimelineItem>;
  /** Messages the server has not echoed yet. */
  pending: ReadonlyArray<{ key: number; text: string }>;
  expanded: boolean;
  showAll: boolean;
  scrollRef: Ref<ScrollBoxRenderable>;
  children?: ReactNode;
}) {
  const background = userBackground(useThemeMode());
  const renderer = useRenderer();
  const hidden = props.showAll ? 0 : hiddenItems(props.items.length);
  return (
    <scrollbox
      ref={props.scrollRef}
      stickyScroll
      stickyStart="bottom"
      scrollX={false}
      flexGrow={1}
      flexShrink={1}
      minHeight={1}
      contentOptions={{ paddingLeft: 1, paddingRight: 1 }}
      // OpenTUI only starts a selection on text, but drags often start in a margin or a blank line.
      onMouseDown={function (event) {
        const bar = this.verticalScrollBar;
        const row = this.getChildren()[0];
        if (event.button !== MouseButton.LEFT || !row || renderer.getSelection()?.isDragging)
          return;
        if (bar.visible && event.x >= bar.x) return;
        // The start is kept relative to a row, so it moves along when the transcript scrolls.
        row.selectable = true;
        renderer.startSelection(row, event.x, event.y);
        // Otherwise the renderer clears the selection again.
        event.preventDefault();
      }}
      verticalScrollbarOptions={{
        trackOptions: { foregroundColor: color.muted, backgroundColor: "transparent" },
      }}
    >
      {props.children}
      {hidden > 0 ? (
        <text fg={color.muted} marginTop={1}>{`… ${hidden} earlier items (pgup shows them)`}</text>
      ) : null}
      {props.items.slice(hidden).map((item) => (
        <Row
          key={`${item.kind}:${item.id}`}
          item={item}
          expanded={props.expanded}
          userBackground={background}
        />
      ))}
      {props.pending.map((message) => (
        <UserMessage
          key={`pending:${message.key}`}
          text={message.text}
          background={background}
          pending
        />
      ))}
    </scrollbox>
  );
}
