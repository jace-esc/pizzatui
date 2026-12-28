import { expect, test } from "bun:test";
import { parseDiff } from "./diffLines.ts";
import { projectForPath } from "./projects.ts";
import { sanitize } from "./sanitize.ts";

test("sanitize removes whole sequences, not only the escape character", () => {
  expect(sanitize("a\x1b[1;31mb\x1b[0m\x1b]8;;http://x\x1b\\link\x1b]8;;\x1b\\")).toBe("ablink");
  expect(sanitize("a\x1bP1$r\x1b\\b\x1b7c\x1b(Bd\x9b31me\x07\x00\x7f")).toBe("abcde");
  expect(sanitize("10%\r20%\r\ndone\ttab")).toBe("10%\n20%\ndone    tab");
  expect(sanitize("user\u202egnp.exe")).toBe("usergnp.exe");
  expect(sanitize("half \x1b[3")).toBe("half ");
  expect(sanitize("open \x1b]0;title\nstill here")).toBe("open \nstill here");
  expect(sanitize("日本 🎉 naïve")).toBe("日本 🎉 naïve");
});

test("parseDiff numbers lines, names files only when there are several, and accepts headerless input", () => {
  const one = parseDiff(
    "--- a/x.sql\n+++ b/x.sql\n@@ -3,2 +3,2 @@\n--- old comment\n+++ new\n same\n",
  );
  expect(one).toEqual({
    added: 1,
    removed: 1,
    lines: [
      { kind: "remove", number: 3, text: "-- old comment" },
      { kind: "add", number: 3, text: "++ new" },
      { kind: "context", number: 4, text: "same" },
    ],
  });
  const two = parseDiff(
    "--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n--- a/y\n+++ b/y\n@@ -1 +1 @@\n-c\n+d\n",
  );
  expect(two.lines.filter((line) => line.kind === "file").map((line) => line.text)).toEqual([
    "x",
    "y",
  ]);
  expect(parseDiff("+a\n-b").added).toBe(1);
});

test("projectForPath takes the longest whole-segment match", () => {
  const project = (path: string) => ({ id: path, title: path, path });
  const projects = [project("/w/a"), project("/w/a/b"), project("/w/abc/")];
  expect(projectForPath(projects, "/w/a/b/c")?.id).toBe("/w/a/b");
  expect(projectForPath(projects, "/w/abc")?.id).toBe("/w/abc/");
  expect(projectForPath(projects, "/w/abcd")).toBeNull();
});
