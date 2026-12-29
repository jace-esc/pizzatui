import type { Renderable, Selection } from "@opentui/core";

type Env = Record<string, string | undefined>;

/** "sent" went to the terminal, which never says whether it accepted the text. */
export type CopyResult = "copied" | "sent" | "failed";
export type CopyText = (text: string, sendOsc52: (text: string) => boolean) => Promise<CopyResult>;

const TIMEOUT_MS = 2000;

/** The id of the symbols beside messages and tool output, which are not part of the text. */
export const GUTTER_ID = "gutter";
/** The id of diff text, whose lines start with a line number. */
export const DIFF_ID = "diff";

function nativeCommands(env: Env, platform: NodeJS.Platform): string[][] {
  if (platform === "darwin") return [["pbcopy"]];
  return [
    ...(env.WSL_DISTRO_NAME || env.WSL_INTEROP ? [["clip.exe"]] : []),
    // Without a type, wl-copy guesses one from the content.
    ...(env.WAYLAND_DISPLAY ? [["wl-copy", "--type", "text/plain"]] : []),
    ...(env.DISPLAY
      ? [
          ["xclip", "-selection", "clipboard"],
          ["xsel", "--clipboard", "--input"],
        ]
      : []),
  ];
}

async function pipeTo(command: string[], text: string, env: Env, timeout: number) {
  try {
    const child = Bun.spawn(command, {
      // pbcopy reads its input as Mac Roman unless the locale says otherwise.
      env: command[0] === "pbcopy" ? { ...env, LC_CTYPE: "UTF-8" } : env,
      // clip.exe reads UTF-8 as the legacy Windows code page.
      stdin: Buffer.from(text, command[0] === "clip.exe" ? "utf16le" : "utf8"),
      // wl-copy, xclip and xsel leave a process behind that would hold a pipe open.
      stdout: "ignore",
      stderr: "ignore",
    });
    child.unref();
    // Spawn's own timeout option would keep the app from quitting until it is over.
    const timer = setTimeout(() => child.kill("SIGKILL"), timeout);
    timer.unref();
    const code = await child.exited;
    clearTimeout(timer);
    return code === 0;
  } catch {
    return false;
  }
}

export function createCopyText(
  env: Env = process.env,
  platform: NodeJS.Platform = process.platform,
  timeout = TIMEOUT_MS,
): CopyText {
  const copy: CopyText = async (text, sendOsc52) => {
    let native = false;
    for (const command of nativeCommands(env, platform)) {
      native = await pipeTo(command, text, env, timeout);
      if (native) break;
    }
    const remote = Boolean(env.SSH_TTY || env.SSH_CONNECTION);
    if (native && !remote) return "copied";
    try {
      if (sendOsc52(text)) return "sent";
    } catch {
      // The renderer refuses while it is starting or closing.
    }
    return native ? "copied" : "failed";
  };
  // One at a time, so that the last selection is the one that stays on the clipboard.
  let last: Promise<unknown> = Promise.resolve();
  return (text, sendOsc52) => {
    const result = last.then(() => copy(text, sendOsc52));
    last = result;
    return result;
  };
}

export function copyNotice(result: CopyResult, text: string): string {
  if (result === "sent") return "Sent to the terminal's clipboard";
  if (result === "failed") return "Could not copy: no clipboard tool worked";
  const count = [...text].length;
  return `Copied ${count} ${count === 1 ? "character" : "characters"}`;
}

/**
 * The selection as it looks on screen, without gutters, diff line numbers and trailing spaces.
 * Selection.getSelectedText drops the blank lines between blocks and the indentation of nested ones.
 */
export function selectedText(selection: Selection): string {
  const { anchor, focus } = selection;
  const start =
    anchor.y < focus.y || (anchor.y === focus.y && anchor.x <= focus.x) ? anchor : focus;
  const column = (part: Renderable) => (start.y < part.y ? -1 : start.x - part.x);
  const parts = selection.selectedRenderables
    .filter((part) => !part.isDestroyed && part.id !== GUTTER_ID && part.getSelectedText())
    .sort((a, b) => a.y - b.y || a.x - b.x);
  const left = Math.min(...parts.map((part) => part.x));

  let result = "";
  let rowY = 0;
  let bottom = 0;
  for (const [index, part] of parts.entries()) {
    const text = part.getSelectedText();
    const lines = (part.id === DIFF_ID ? withoutNumbers(text, column(part)) : text).split("\n");
    const indent = " ".repeat(part.x - left);
    if (index > 0 && part.y === rowY) {
      result += /\s$/.test(result) ? "" : " ";
    } else {
      if (index > 0) result += part.y > bottom ? "\n\n" : "\n";
      // A drag that starts inside a line starts the copy there too.
      if (index > 0 || column(part) < 0) result += indent;
    }
    result += lines.join(`\n${indent}`);
    rowY = part.y;
    bottom = Math.max(bottom, part.y + part.height);
  }
  return result
    .replace(/[ \t]+$/gm, "")
    .replace(/^\n+/, "")
    .trimEnd();
}

/** Leaves the sign and the code, as in a diff file. */
function withoutNumbers(text: string, startColumn: number): string {
  return text
    .split("\n")
    .map((line, index) =>
      index === 0 && startColumn > 0 ? line : line.replace(/^ *\d+ ([-+ ]) /, "$1"),
    )
    .join("\n");
}
