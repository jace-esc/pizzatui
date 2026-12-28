import { type InputRenderable, TextAttributes } from "@opentui/core";
import { flushSync, useKeyboard } from "@opentui/react";
import { useRef, useState } from "react";
import { color } from "./theme.ts";

export interface PickerRow {
  readonly key: string;
  readonly group?: string;
  readonly label: string;
  readonly detail: string;
  readonly tint?: (typeof color)[keyof typeof color];
  /** Dims the row. It can still be picked, to explain why it is not available. */
  readonly dim?: boolean;
  readonly onPick: () => void;
}

const matches = (row: PickerRow, words: ReadonlyArray<string>) => {
  const haystack = `${row.label} ${row.detail} ${row.group ?? ""}`.toLowerCase();
  return words.every((word) => haystack.includes(word));
};

/** Takes the input box's place. The rows are already sanitized by the caller. */
export function Picker(props: {
  title: string;
  rows: ReadonlyArray<PickerRow>;
  empty: string;
  initialFilter: string;
  maxRows: number;
  onClose: () => void;
}) {
  const input = useRef<InputRenderable>(null);
  const [filter, setFilter] = useState(props.initialFilter);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = props.rows.filter((row) => matches(row, words));
  // Tracking the key instead of an index keeps the choice still while the server reorders the list.
  const selected = Math.max(
    0,
    rows.findIndex((row) => row.key === selectedKey),
  );

  const move = (step: number) => {
    const next = rows[Math.min(rows.length - 1, Math.max(0, selected + step))];
    // Keys can arrive several per read, faster than React's own batching would commit them.
    flushSync(() => setSelectedKey(next?.key ?? null));
  };

  useKeyboard((key) => {
    if (key.defaultPrevented) return;
    if (key.name === "up" || (key.ctrl && key.name === "p")) move(-1);
    else if (key.name === "down" || (key.ctrl && key.name === "n")) move(1);
    else if (key.name === "pageup") move(-props.maxRows);
    else if (key.name === "pagedown") move(props.maxRows);
    else if (key.name === "escape") props.onClose();
    else if (key.name === "return" || key.name === "kpenter") rows[selected]?.onPick();
    else return;
    key.preventDefault();
  });

  const lines = rows.flatMap((row, index) => {
    const heading =
      row.group && row.group !== rows[index - 1]?.group
        ? [{ heading: row.group, key: row.group }]
        : [];
    return [...heading, { row, key: row.key }];
  });
  const selectedLine = lines.findIndex((line) => line.key === rows[selected]?.key);
  const top = Math.max(
    0,
    Math.min(selectedLine - Math.floor(props.maxRows / 2), lines.length - props.maxRows),
  );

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
      <box flexDirection="row" height={1}>
        <text fg={color.accent} attributes={TextAttributes.BOLD} flexShrink={0} marginRight={2}>
          {props.title}
        </text>
        <input
          ref={input}
          focused
          value={props.initialFilter}
          onInput={(value) => flushSync(() => setFilter(value))}
          placeholder="type to filter"
          placeholderColor={color.muted}
          textColor={color.text}
          focusedTextColor={color.text}
          flexGrow={1}
        />
      </box>
      {lines.slice(top, top + props.maxRows).map((line) => {
        if ("heading" in line) {
          return (
            <text key={`group:${line.key}`} fg={color.muted} height={1}>
              {line.heading}
            </text>
          );
        }
        const active = line.row === rows[selected];
        return (
          <box key={line.key} flexDirection="row" height={1}>
            <text fg={color.accent} width={2} flexShrink={0}>
              {active ? "❯" : " "}
            </text>
            <text
              fg={active ? color.accent : line.row.dim ? color.muted : color.text}
              wrapMode="none"
              truncate
              flexGrow={1}
              flexShrink={1}
            >
              {line.row.label}
            </text>
            <text
              fg={line.row.tint ?? color.muted}
              wrapMode="none"
              truncate
              marginLeft={2}
              flexShrink={0}
              maxWidth="50%"
            >
              {line.row.detail}
            </text>
          </box>
        );
      })}
      {rows.length === 0 ? (
        <text fg={color.muted}>{props.rows.length === 0 ? props.empty : "Nothing matches."}</text>
      ) : null}
      <text fg={color.muted} wrapMode="none" truncate>
        ↑↓ choose · enter select · esc close
      </text>
    </box>
  );
}
