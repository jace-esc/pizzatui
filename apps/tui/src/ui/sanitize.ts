// Matched in order: OSC/DCS/SOS/PM/APC strings with their payload, CSI sequences, other two-part escapes.
const ESCAPE_SEQUENCE =
  /(?:\x1b[\]PX^_]|[\x90\x98\x9d-\x9f])[^\x07\x1b\x9c\n]*(?:\x07|\x1b\\|\x9c)?|(?:\x1b\[|\x9b)[0-?]*[ -/]*[@-~]?|\x1b[ -/]*[0-~]?/g;

// C0 (except tab and newline), DEL, C1, and the bidi controls that can make text read as something it is not.
const CONTROL = /[\x00-\x08\x0b-\x1f\x7f-\x9f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/;
const CONTROLS = new RegExp(CONTROL, "g");

/** Removes everything a terminal could act on. Use for all text that did not come from this app. */
export function sanitize(text: string): string {
  const plain = CONTROL.test(text)
    ? text.replace(ESCAPE_SEQUENCE, "").replace(/\r\n?/g, "\n").replace(CONTROLS, "")
    : text;
  return plain.includes("\t") ? plain.replaceAll("\t", "    ") : plain;
}

export function sanitizeLine(text: string): string {
  return sanitize(text)
    .replace(/\s*\n\s*/g, " ")
    .trim();
}

/** Shows control characters instead of removing them: an approval must not hide what would really run. */
export function revealControls(text: string): string {
  return text
    .replaceAll("\r\n", "\n")
    .replaceAll("\t", "    ")
    .replace(CONTROLS, (char) => {
      const code = char.charCodeAt(0);
      if (code < 0x20) return String.fromCharCode(0x2400 + code);
      return code === 0x7f ? "\u2421" : `<U+${code.toString(16).toUpperCase().padStart(4, "0")}>`;
    });
}
