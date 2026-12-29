import type { InputRenderable } from "@opentui/core";
import { flushSync, useKeyboard, usePaste } from "@opentui/react";
import { useRef, useState } from "react";
import type { SignInField } from "../backend/types.ts";
import { color } from "./theme.ts";

const graphemes = (text: string) => [...new Intl.Segmenter().segment(text)].map((s) => s.segment);

/** Never draws the secret, so it cannot be read, selected or copied off the screen. */
function SecretInput(props: { onSubmit: (value: string) => void }) {
  // Several keys can arrive before React draws again.
  const value = useRef("");
  const [length, setLength] = useState(0);
  const set = (next: string) => {
    value.current = next;
    flushSync(() => setLength(graphemes(next).length));
  };
  usePaste((event) => {
    event.preventDefault();
    set(value.current + new TextDecoder().decode(event.bytes).replace(/\s+/gu, ""));
  });
  useKeyboard((key) => {
    if (key.defaultPrevented) return;
    if (key.name === "return" || key.name === "kpenter") props.onSubmit(value.current);
    else if (key.name === "backspace") set(graphemes(value.current).slice(0, -1).join(""));
    else if (key.ctrl && key.name === "u") set("");
    else if (!key.ctrl && !key.meta && /^[\x21-\x7e]+$/.test(key.sequence)) {
      set(value.current + key.sequence);
    } else return;
    key.preventDefault();
  });
  return (
    <text fg={length === 0 ? color.muted : color.text} height={1} wrapMode="none" truncate>
      {length === 0
        ? "Paste it here. It stays hidden."
        : `${"•".repeat(Math.min(length, 24))} ${length} characters`}
    </text>
  );
}

/** Asks for one thing after another. Mount again (`key`) to start over. */
export function SignInFields(props: {
  fields: ReadonlyArray<SignInField>;
  onAnswer: (values: Readonly<Record<string, string>>) => void;
}) {
  const [values, setValues] = useState<Readonly<Record<string, string>>>({});
  const input = useRef<InputRenderable>(null);
  const field = props.fields.find(({ name }) => !(name in values));

  const submit = (text: string) => {
    const value = text.trim();
    if (!field || !value) return;
    const next = { ...values, [field.name]: value };
    if (props.fields.every(({ name }) => name in next)) props.onAnswer(next);
    else setValues(next);
  };

  useKeyboard((key) => {
    if (key.defaultPrevented || !field || field.secret) return;
    if (key.name !== "return" && key.name !== "kpenter") return;
    key.preventDefault();
    submit(input.current?.value ?? "");
  });

  if (!field) return null;
  return (
    <box marginTop={1} flexDirection="row">
      <text fg={color.accent} flexShrink={0} marginRight={1}>
        {`${field.label}:`}
      </text>
      {field.secret ? (
        <SecretInput key={field.name} onSubmit={submit} />
      ) : (
        <input
          key={field.name}
          ref={input}
          focused
          placeholder="paste it here"
          placeholderColor={color.muted}
          textColor={color.text}
          focusedTextColor={color.text}
          flexGrow={1}
        />
      )}
    </box>
  );
}
