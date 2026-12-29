import type { KeyBinding, TextareaRenderable } from "@opentui/core";
import { flushSync, useKeyboard } from "@opentui/react";
import { type RefObject, useRef, useState } from "react";
import { GUTTER_ID } from "./clipboard.ts";
import { type Command, matchCommands, parseCommand } from "./commands.ts";
import { color } from "./theme.ts";

const KEY_BINDINGS: KeyBinding[] = [
  { name: "return", action: "submit" },
  { name: "kpenter", action: "submit" },
  { name: "return", shift: true, action: "newline" },
  { name: "kpenter", shift: true, action: "newline" },
  { name: "return", meta: true, action: "newline" },
  { name: "linefeed", action: "newline" },
  { name: "j", ctrl: true, action: "newline" },
];

/** Stays mounted while hidden, so an approval or a picker leaves the draft, cursor and undo alone. */
export function Composer(props: {
  inputRef: RefObject<TextareaRenderable | null>;
  hidden: boolean;
  maxRows: number;
  history: ReadonlyArray<string>;
  /** Returns whether the message was taken; a refused one stays in the box. */
  onSend: (text: string) => boolean;
  onCommand: (command: Command, argument: string) => boolean;
}) {
  const { inputRef } = props;
  const [text, setText] = useState("");
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [dismissedAt, setDismissedAt] = useState<string | null>(null);
  const recall = useRef<{ index: number; shown: string; draft: string } | null>(null);

  const popup = (value: string) => {
    const commands = value === dismissedAt ? [] : matchCommands(value);
    const index = Math.max(
      0,
      commands.findIndex((command) => command.name === selectedName),
    );
    return { commands, index, selected: commands[index] };
  };

  const recallHistory = (step: -1 | 1): boolean => {
    const input = inputRef.current;
    if (!input) return false;
    const row = input.visualCursor.visualRow + input.scrollY;
    if (step === -1 ? row > 0 : row < input.virtualLineCount - 1) return false;
    // An edited entry is a new draft, not a place in the history.
    const at = recall.current?.shown === input.plainText ? recall.current : null;
    const index = (at?.index ?? props.history.length) + step;
    if (index < 0 || index > props.history.length || (step === 1 && !at)) return false;
    const draft = at?.draft ?? input.plainText;
    const shown = props.history[index] ?? draft;
    recall.current = index === props.history.length ? null : { index, shown, draft };
    input.replaceText(shown);
    input.gotoBufferEnd();
    // A recalled "/command" must not open the popup, which would take over the arrow keys.
    flushSync(() => setDismissedAt(shown));
    return true;
  };

  const submit = () => {
    const input = inputRef.current;
    if (!input) return;
    const value = input.plainText;
    const { selected } = popup(value);
    const parsed = selected ? { command: selected, argument: "" } : parseCommand(value);
    if (parsed) {
      if (props.onCommand(parsed.command, parsed.argument)) input.clear();
      return;
    }
    const cursor = input.cursorOffset;
    if (cursor > 0 && input.getTextRange(cursor - 1, cursor) === "\\") {
      input.deleteCharBackward();
      input.newLine();
      return;
    }
    if (value.trim() && props.onSend(value.trimEnd())) {
      recall.current = null;
      input.clear();
    }
  };

  useKeyboard((key) => {
    if (props.hidden || key.defaultPrevented || key.ctrl || key.meta || key.shift) return;
    const value = inputRef.current?.plainText ?? "";
    const { commands, index, selected } = popup(value);
    const step = key.name === "up" ? -1 : key.name === "down" ? 1 : 0;
    if (selected && step) {
      const next = commands[(index + step + commands.length) % commands.length];
      flushSync(() => setSelectedName(next?.name ?? null));
    } else if (selected && key.name === "tab") {
      inputRef.current?.replaceText(`/${selected.name}`);
      inputRef.current?.gotoBufferEnd();
    } else if (selected && key.name === "escape") {
      flushSync(() => setDismissedAt(value));
    } else if (!step || !recallHistory(step)) {
      return;
    }
    key.preventDefault();
  });

  const { commands, selected } = popup(text);
  return (
    <box visible={!props.hidden} flexShrink={0}>
      <box
        marginTop={1}
        border
        borderStyle="rounded"
        borderColor={color.muted}
        flexDirection="row"
        paddingLeft={1}
        paddingRight={1}
      >
        <text fg={color.text} id={GUTTER_ID} width={2} flexShrink={0}>
          {">"}
        </text>
        <textarea
          ref={inputRef}
          focused={!props.hidden}
          flexGrow={1}
          flexShrink={1}
          minHeight={1}
          maxHeight={props.maxRows}
          wrapMode="word"
          keyBindings={KEY_BINDINGS}
          placeholder="Ask for something, or type / for commands"
          placeholderColor={color.muted}
          textColor={color.text}
          focusedTextColor={color.text}
          onContentChange={() => setText(inputRef.current?.plainText ?? "")}
          onSubmit={submit}
        />
      </box>
      {commands.map((command) => (
        <text
          key={command.name}
          fg={command === selected ? color.accent : color.muted}
          wrapMode="none"
          truncate
          height={1}
          paddingLeft={2}
        >
          {`/${command.name}`.padEnd(12)}
          {command.description}
        </text>
      ))}
    </box>
  );
}
