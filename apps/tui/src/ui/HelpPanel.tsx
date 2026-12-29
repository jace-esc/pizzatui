import { TextAttributes } from "@opentui/core";
import { useKeyboard } from "@opentui/react";
import { COMMANDS } from "./commands.ts";
import { color } from "./theme.ts";

const KEYS = [
  ["enter", "Send"],
  ["shift+enter, ctrl+j", "New line; \\ then enter works too"],
  ["↑ ↓", "Earlier messages"],
  ["esc", "Interrupt or close a popup"],
  ["ctrl+o", "Show all tool output or less"],
  ["pgup pgdn, wheel", "Scroll"],
  ["drag, double-click", "Copy the selected text"],
  ["ctrl+c", "Clear the input; twice to quit"],
] as const;

export function HelpPanel(props: { onClose: () => void }) {
  useKeyboard((key) => {
    if (key.defaultPrevented) return;
    key.preventDefault();
    if (["escape", "return", "q"].includes(key.name)) props.onClose();
  });
  const rows = [
    ...COMMANDS.map((command) => [
      `/${command.name}${"alias" in command ? `, /${command.alias}` : ""}`,
      command.description,
    ]),
    ...KEYS,
  ];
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
      <text fg={color.accent} attributes={TextAttributes.BOLD}>
        Help
      </text>
      {rows.map(([name, description]) => (
        <box key={name} flexDirection="row" height={1}>
          <text fg={color.text} width={22} flexShrink={0}>
            {name}
          </text>
          <text fg={color.muted} wrapMode="none" truncate flexShrink={1}>
            {description}
          </text>
        </box>
      ))}
      <text fg={color.muted}>esc close</text>
    </box>
  );
}
