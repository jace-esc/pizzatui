export interface DiffLine {
  readonly kind: "add" | "remove" | "context" | "gap" | "file";
  readonly number?: number;
  readonly text: string;
}

/** Reads any unified diff leniently: agents send partial, multi-file and headerless ones. */
export function parseDiff(diff: string): {
  lines: ReadonlyArray<DiffLine>;
  added: number;
  removed: number;
} {
  const lines: DiffLine[] = [];
  let added = 0;
  let removed = 0;
  let oldLine = 1;
  let newLine = 1;
  let oldLeft = 0;
  let newLeft = 0;
  let hunks = 0;
  for (const raw of diff.replace(/\n$/, "").split("\n")) {
    const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(raw);
    if (hunk) {
      if (hunks++ > 0 && lines.at(-1)?.kind !== "file") lines.push({ kind: "gap", text: "⋯" });
      oldLine = Number(hunk[1]);
      oldLeft = Number(hunk[2] ?? 1);
      newLine = Number(hunk[3]);
      newLeft = Number(hunk[4] ?? 1);
      continue;
    }
    // Only the hunk's own counts tell a removed "-- comment" line from the next file's header.
    const inHunk = oldLeft > 0 || newLeft > 0;
    if (!inHunk && raw.startsWith("+++ ")) {
      const path = raw.slice(4).replace(/^b\//, "").replace(/\t.*$/, "");
      if (path !== "/dev/null") lines.push({ kind: "file", text: path });
      continue;
    }
    if (
      !inHunk &&
      /^(diff |index |--- |(new|deleted) file |(old|new) mode |similarity |rename )/.test(raw)
    ) {
      continue;
    }
    if (raw.startsWith("\\")) continue;
    if (raw.startsWith("+")) {
      added++;
      newLeft--;
      lines.push({ kind: "add", number: newLine++, text: raw.slice(1) });
    } else if (raw.startsWith("-")) {
      removed++;
      oldLeft--;
      lines.push({ kind: "remove", number: oldLine++, text: raw.slice(1) });
    } else {
      oldLeft--;
      newLeft--;
      oldLine++;
      lines.push({ kind: "context", number: newLine++, text: raw.slice(1) });
    }
  }
  const files = lines.filter((line) => line.kind === "file").length;
  return {
    lines: files > 1 ? lines : lines.filter((line) => line.kind !== "file"),
    added,
    removed,
  };
}
