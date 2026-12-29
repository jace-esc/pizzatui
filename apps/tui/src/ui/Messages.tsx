import { type RGBA, TextAttributes } from "@opentui/core";
import { memo } from "react";
import { GUTTER_ID } from "./clipboard.ts";
import { sanitize } from "./sanitize.ts";
import { color, useSyntaxStyle } from "./theme.ts";

const TABLE_OPTIONS = { widthMode: "content", cellPaddingX: 1, borderColor: color.muted } as const;

export const UserMessage = memo(function UserMessage(props: {
  text: string;
  background: RGBA;
  pending?: boolean;
}) {
  return (
    <box flexDirection="row" marginTop={1} backgroundColor={props.background}>
      <text fg={color.muted} id={GUTTER_ID} width={2} flexShrink={0}>
        {">"}
      </text>
      <text fg={props.pending ? color.muted : color.text} flexShrink={1} flexGrow={1}>
        {sanitize(props.text)}
      </text>
    </box>
  );
});

export const AssistantMessage = memo(function AssistantMessage(props: {
  text: string;
  streaming: boolean;
}) {
  const syntaxStyle = useSyntaxStyle();
  const text = sanitize(props.text);
  if (!text.trim()) return null;
  return (
    <box flexDirection="row" marginTop={1}>
      <text fg={color.text} id={GUTTER_ID} width={2} flexShrink={0}>
        ●
      </text>
      <markdown
        content={text}
        streaming={props.streaming}
        syntaxStyle={syntaxStyle}
        fg={color.text}
        tableOptions={TABLE_OPTIONS}
        flexGrow={1}
        flexShrink={1}
      />
    </box>
  );
});

export const Reasoning = memo(function Reasoning(props: { text: string }) {
  const text = sanitize(props.text).trim();
  if (!text) return null;
  return (
    <box flexDirection="row" marginTop={1}>
      <text fg={color.muted} id={GUTTER_ID} width={2} flexShrink={0}>
        ∴
      </text>
      <text fg={color.muted} attributes={TextAttributes.ITALIC} flexGrow={1} flexShrink={1}>
        {text}
      </text>
    </box>
  );
});

export const Notice = memo(function Notice(props: { level: "info" | "error"; text: string }) {
  const tint = props.level === "error" ? color.error : color.muted;
  return (
    <box flexDirection="row" marginTop={1}>
      <text fg={tint} id={GUTTER_ID} width={2} flexShrink={0}>
        {props.level === "error" ? "✗" : "·"}
      </text>
      <text fg={tint} flexGrow={1} flexShrink={1}>
        {sanitize(props.text)}
      </text>
    </box>
  );
});
