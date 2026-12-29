import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { copyNotice, createCopyText } from "./clipboard.ts";

// PATH holds only this folder, so a real clipboard tool can never run.
let bin = "";
let osc52: string[] = [];
beforeEach(() => {
  bin = mkdtempSync(join(tmpdir(), "bunker-clip-"));
  osc52 = [];
});
afterEach(() => rmSync(bin, { recursive: true, force: true }));

const stub = (
  name: string,
  script = `echo "$@" > "${bin}/${name}.args"; /bin/cat > "${bin}/${name}.in"`,
) => {
  writeFileSync(join(bin, name), `#!/bin/sh\n${script}\n`);
  chmodSync(join(bin, name), 0o755);
};
const received = (name: string) =>
  existsSync(join(bin, `${name}.in`)) ? readFileSync(join(bin, `${name}.in`)) : null;
const copier = (
  env: Record<string, string>,
  platform: NodeJS.Platform = "linux",
  timeout = 1000,
) => {
  const copy = createCopyText({ PATH: bin, ...env }, platform, timeout);
  return (text: string, accepted = true) =>
    copy(text, (value) => {
      osc52.push(value);
      return accepted;
    });
};

const ALL = ["wl-copy", "xclip", "xsel", "pbcopy", "clip.exe"];
const DESKTOP = { WAYLAND_DISPLAY: "wayland-0", DISPLAY: ":0" };
const routes: Array<[string, Record<string, string>, NodeJS.Platform, string | null, boolean]> = [
  ["Wayland", DESKTOP, "linux", "wl-copy", false],
  ["X11", { DISPLAY: ":0" }, "linux", "xclip", false],
  ["macOS", {}, "darwin", "pbcopy", false],
  ["WSL", { ...DESKTOP, WSL_DISTRO_NAME: "Fedora" }, "linux", "clip.exe", false],
  ["no display", {}, "linux", null, true],
  ["SSH", { SSH_TTY: "/dev/pts/1" }, "linux", null, true],
  ["SSH with a display", { ...DESKTOP, SSH_CONNECTION: "a 1 b 2" }, "linux", "wl-copy", true],
];
for (const [name, env, platform, tool, sends] of routes) {
  test(`${name} copies through ${[tool, sends && "OSC 52"].filter(Boolean).join(" and ")}`, async () => {
    for (const each of ALL) stub(each);
    expect(await copier(env, platform)("text")).toBe(sends ? "sent" : "copied");
    expect(ALL.filter(received)).toEqual(tool ? [tool] : []);
    expect(osc52).toEqual(sends ? ["text"] : []);
  });
}

test("the text goes through stdin byte for byte and never into the arguments", async () => {
  stub("wl-copy");
  const text = `$(id) 'é' 👍\n${"x".repeat(300_000)}`;
  await copier(DESKTOP)(text);
  expect(received("wl-copy")?.toString()).toBe(text);
  expect(readFileSync(join(bin, "wl-copy.args"), "utf8")).toBe("--type text/plain\n");
});

test("a missing or failing tool falls back to the next one, then to OSC 52, then says so", async () => {
  stub("wl-copy", "exit 1");
  stub("xsel");
  expect(await copier(DESKTOP)("one")).toBe("copied");
  expect(received("xsel")?.toString()).toBe("one");
  stub("xsel", "exit 1");
  expect(await copier(DESKTOP)("two")).toBe("sent");
  expect(await copier(DESKTOP)("three", false)).toBe("failed");
});

test("a tool that hangs is given up on, and one that leaves a process behind is not waited for", async () => {
  stub("wl-copy", "exec /bin/sleep 5");
  expect(await copier(DESKTOP, "linux", 100)("text", false)).toBe("failed");
  stub("wl-copy", "/bin/sleep 2 &");
  const started = Date.now();
  expect(await copier(DESKTOP)("text")).toBe("copied");
  expect(Date.now() - started).toBeLessThan(1000);
});

test("the last of several quick copies wins", async () => {
  stub(
    "wl-copy",
    `read -r line; [ "$line" = slow ] && /bin/sleep 0.2; echo "$line" > "${bin}/wl-copy.in"`,
  );
  const copy = copier(DESKTOP);
  await Promise.all([copy("slow\n"), copy("fast\n")]);
  expect(received("wl-copy")?.toString()).toBe("fast\n");
});

test("the notice claims only what is known", () => {
  expect(copyNotice("copied", "👍")).toBe("Copied 1 character");
  expect(copyNotice("copied", "two")).toBe("Copied 3 characters");
  expect(copyNotice("sent", "two")).toBe("Sent to the terminal's clipboard");
  expect(copyNotice("failed", "two")).toStartWith("Could not copy");
});
