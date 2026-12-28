import { type CliRenderer, RGBA, SyntaxStyle, type ThemeMode } from "@opentui/core";
import { useRenderer } from "@opentui/react";
import { useSyncExternalStore } from "react";

// The terminal's own foreground and ANSI colors follow the user's theme, so they stay readable on
// dark and light backgrounds. The fixed grays sit in the middle of the range for the same reason.
export const color = {
  text: RGBA.defaultForeground(),
  muted: RGBA.fromIndex(244),
  accent: RGBA.fromIndex(6),
  success: RGBA.fromIndex(2),
  warning: RGBA.fromIndex(3),
  error: RGBA.fromIndex(1),
};

const USER_BACKGROUND = { dark: RGBA.fromIndex(236), light: RGBA.fromIndex(254) };
const NO_BACKGROUND = RGBA.fromInts(0, 0, 0, 0);

/** Transparent until the terminal reports its theme, because the wrong shade would hide the text. */
export function userBackground(mode: ThemeMode | null): RGBA {
  return mode ? USER_BACKGROUND[mode] : NO_BACKGROUND;
}

export function useThemeMode(): ThemeMode | null {
  const renderer = useRenderer();
  return useSyncExternalStore(
    (listener) => {
      renderer.on("theme_mode", listener);
      return () => renderer.off("theme_mode", listener);
    },
    () => renderer.themeMode,
  );
}

const styles = new WeakMap<CliRenderer, SyntaxStyle>();

export function useSyntaxStyle(): SyntaxStyle {
  const renderer = useRenderer();
  const existing = styles.get(renderer);
  if (existing) return existing;
  const style = SyntaxStyle.fromStyles(
    {
      default: { fg: color.text },
      keyword: { fg: RGBA.fromIndex(5) },
      string: { fg: color.success },
      number: { fg: color.warning },
      boolean: { fg: color.warning },
      constant: { fg: color.warning },
      comment: { fg: color.muted, italic: true },
      function: { fg: RGBA.fromIndex(4) },
      type: { fg: color.accent },
      conceal: { fg: color.muted },
      "markup.heading": { fg: color.text, bold: true },
      "markup.strong": { bold: true },
      "markup.italic": { italic: true },
      "markup.strikethrough": { strikethrough: true },
      "markup.raw": { fg: color.accent },
      "markup.raw.block": { fg: color.text },
      "markup.list": { fg: color.muted },
      "markup.quote": { fg: color.muted, italic: true },
      "markup.link": { fg: RGBA.fromIndex(4) },
      "markup.link.label": { fg: RGBA.fromIndex(4) },
      "markup.link.url": { fg: RGBA.fromIndex(4), underline: true },
    },
    renderer.nativeScene,
  );
  styles.set(renderer, style);
  return style;
}
