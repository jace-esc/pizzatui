import { createTestRenderer } from "@opentui/core/testing";
import { createRoot } from "@opentui/react";
import { afterEach, expect, test } from "bun:test";
import { App } from "./App.tsx";
import { QUIET_MS } from "./ApprovalPrompt.tsx";
import { FakeBackend } from "./fakeBackend.ts";

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
});

async function start(backend = new FakeBackend({ stepMs: 0 }), cwd = "/work/storefront/src") {
  const setup = await createTestRenderer({
    width: 80,
    height: 40,
    exitOnCtrlC: false,
    autoFocus: false,
  });
  let quits = 0;
  createRoot(setup.renderer).render(<App backend={backend} cwd={cwd} onQuit={() => quits++} />);
  cleanup = async () => {
    await backend.dispose();
    await setup.dispose();
  };
  const screen = async () => {
    await setup.renderOnce();
    return setup.captureCharFrame();
  };
  const until = async (check: (frame: string) => boolean) => {
    const deadline = Date.now() + 3000;
    for (;;) {
      const frame = await screen();
      if (check(frame)) return frame;
      if (Date.now() > deadline) throw new Error(`The screen never got there:\n${frame}`);
      await Bun.sleep(5);
    }
  };
  const shows = (text: string) => until((frame) => frame.includes(text));
  const send = async (text: string) => {
    await setup.mockInput.typeText(text);
    setup.mockInput.pressEnter();
  };
  await shows("BunkerTUI");
  return { backend, keys: setup.mockInput, screen, until, shows, send, quits: () => quits };
}

const calls = (backend: FakeBackend, name: string) =>
  backend.calls.filter((call) => call[0] === name);

test("the first message starts a thread in the project of the cwd and the reply streams in", async () => {
  const app = await start(undefined, "/work/storefront/services/api/src");
  await app.send("hang on");
  await app.until(
    (frame) => frame.includes("This takes a while.") && frame.includes("esc to interrupt"),
  );
  expect(calls(app.backend, "startThread")).toEqual([["startThread", "p-api", "hang on", "opus"]]);

  await app.send("hang again");
  await app.until((frame) => frame.split("This takes a while.").length === 3);
  const id = app.backend.getState().openThread?.id;
  expect(calls(app.backend, "sendMessage")).toEqual([["sendMessage", id, "hang again"]]);
  expect((await app.screen()).split("> hang on")).toHaveLength(2);
});

test("a cwd outside every project asks for one", async () => {
  const app = await start(undefined, "/work/storefront-old");
  await app.shows("❯ storefront ");
  await app.keys.typeText("dot");
  await app.until((frame) => !frame.includes("services/api"));
  app.keys.pressEnter();
  await app.until(
    (frame) => frame.includes("dotfiles · Opus") && !frame.includes("type to filter"),
  );
});

test("a failed send gives the text back and shows the error", async () => {
  const app = await start();
  app.backend.failNext = "The provider is not signed in.";
  await app.send("hello");
  await app.shows("The provider is not signed in.");
  expect(await app.screen()).toContain("│ > hello");
  app.keys.pressEnter();
  await app.shows("I'll look at how");
  expect(calls(app.backend, "startThread")).toHaveLength(2);
});

test("keys pressed as an approval appears do not answer it, and the draft survives", async () => {
  const app = await start();
  await app.send("go");
  await app.keys.typeText("my draft");
  await app.shows("Allow once");
  app.keys.pressKey("1");
  await Bun.sleep(QUIET_MS / 2);
  app.keys.pressEnter();
  app.keys.pressKey("1");
  await Bun.sleep(QUIET_MS + 50);
  expect(calls(app.backend, "respondToApproval")).toHaveLength(0);

  app.keys.pressEnter();
  await app.screen();
  expect(calls(app.backend, "respondToApproval")).toHaveLength(0);
  app.keys.pressArrow("down");
  await app.shows("❯ 1. Allow once");
  app.keys.pressArrow("down");
  app.keys.pressEnter();
  await app.shows("│ > my draft");
  expect(calls(app.backend, "respondToApproval")[0]?.[3]).toBe("allow-for-session");
});

test("an approval shows control characters instead of hiding them", async () => {
  const app = await start();
  await app.send("hang");
  await app.shows("esc to interrupt");
  const id = app.backend.getState().openThread?.id ?? "";
  app.backend.patchThread(id, {
    approvals: [{ id: "x", title: "Run", detail: "rm -rf /\x1b[2K\recho safe" }],
  });
  await app.shows("rm -rf /␛[2K␍echo safe");
  await Bun.sleep(QUIET_MS + 50);
  app.keys.pressKey("3");
  await app.shows("esc to interrupt");
  expect(calls(app.backend, "respondToApproval")).toEqual([["respondToApproval", id, "x", "deny"]]);
});

test("slash popup filters, completes and opens the thread picker, which filters and opens a thread", async () => {
  const app = await start();
  await app.keys.typeText("/");
  await app.shows("/project");
  await app.keys.typeText("res");
  await app.until((frame) => frame.includes("/threads") && !frame.includes("/project"));
  app.keys.pressEnter();
  await app.until(
    (frame) => frame.includes("needs input · 4m ago") && frame.includes("Trim the zsh"),
  );
  await app.keys.typeText("icon");
  await app.until((frame) => !frame.includes("Trim the zsh"));
  app.keys.pressEnter();
  await app.shows("Every icon button now has a label.");
  expect(calls(app.backend, "openThread")).toEqual([["openThread", "t-a11y"]]);

  app.keys.pressArrow("up");
  await app.shows("│ > Label the icon buttons in the header");
  app.keys.pressArrow("down");
  await app.send("/new");
  await app.until((frame) => frame.includes("/work/storefront") && !frame.includes("Every icon"));
});

test("the model picker applies to the next thread, then to the open one", async () => {
  const app = await start();
  await app.send("/model codex");
  await app.shows("Model for the next conversation");
  app.keys.pressEnter();
  await app.shows("storefront · GPT Codex");
  await app.send("hang");
  await app.shows("esc to interrupt");
  expect(calls(app.backend, "startThread")[0]?.[3]).toBe("gpt-codex");
  await app.send("/model sonnet");
  await app.shows("❯ Sonnet");
  app.keys.pressEnter();
  await app.shows("storefront · Sonnet");
});

test("a provider without models gets a placeholder that explains itself and changes nothing", async () => {
  const app = await start();
  await app.send("/model");
  // The fake server has Codex models, so only the other two need a placeholder.
  const picker = await app.shows("Gemini models");
  expect(picker).toContain("Grok models");
  expect(picker).not.toContain("GPT models");
  await app.keys.typeText("grok");
  await app.until((frame) => !frame.includes("Gemini models"));
  app.keys.pressEnter();
  await app.shows("Grok is not set up yet.");
  expect(await app.screen()).toContain("storefront · Opus");
});

test("escape interrupts a running turn, but only closes an open popup", async () => {
  const app = await start();
  await app.send("hang");
  await app.shows("esc to interrupt");
  await app.keys.typeText("/");
  await app.shows("/project");
  app.keys.pressEscape();
  await app.until((frame) => !frame.includes("/project"));
  expect(calls(app.backend, "interrupt")).toHaveLength(0);
  app.keys.pressEscape();
  await app.shows("· Interrupted");
  expect(await app.screen()).not.toContain("esc to interrupt");
});

test("ctrl+c clears the input first and quits only when pressed twice", async () => {
  const app = await start();
  await app.keys.typeText("draft");
  app.keys.pressCtrlC();
  await app.shows("Ask for something");
  expect(app.quits()).toBe(0);
  app.keys.pressCtrlC();
  await app.shows("Press Ctrl+C again to quit");
  expect(app.quits()).toBe(0);
  app.keys.pressCtrlC();
  expect(app.quits()).toBe(1);
});

test("shift+enter, ctrl+j, a trailing backslash and paste add lines without sending", async () => {
  const app = await start();
  await app.keys.typeText("one\\");
  app.keys.pressEnter();
  await app.keys.typeText("two");
  app.keys.pressKey("LINEFEED");
  await app.keys.pasteBracketedText("three\nfour");
  const frame = await app.shows("four");
  expect(frame).toMatch(/> one +│\n│ {3}two +│\n│ {3}three +│\n│ {3}four/);
  expect(app.backend.calls).toHaveLength(0);
});

test("while disconnected the reason shows and a message is refused but kept", async () => {
  const app = await start();
  await app.send("/threads icon");
  await app.shows("❯ Label");
  app.keys.pressEnter();
  await app.shows("Every icon button");
  app.backend.update({
    connection: { phase: "disconnected", reason: "The server\x1b[2J closed the socket" },
  });
  await app.shows("Disconnected: The server closed the socket");
  await app.send("are you there");
  await app.shows("nothing was sent");
  const frame = await app.screen();
  expect(frame).toContain("Every icon button");
  expect(frame).toContain("│ > are you there");
  expect(calls(app.backend, "sendMessage")).toHaveLength(0);
});

test("ctrl+o shows and hides the whole tool output, and escape sequences never reach the screen", async () => {
  const app = await start();
  await app.send("hang");
  await app.shows("esc to interrupt");
  const id = app.backend.getState().openThread?.id ?? "";
  app.backend.put(id, {
    kind: "tool",
    id: "evil",
    name: "Bash",
    summary: "cat \x1b]0;owned\x07notes",
    status: "completed",
    output: "l1\nl2\nl3\n\x1b[31ml4\x9b2J\x1b]52;c;aGk=\x07 end",
  });
  app.backend.put(id, {
    kind: "assistant",
    id: "md",
    text: "entity &#27;[2J &#x9b;1m done",
    streaming: false,
  });
  const short = await app.shows("+1 line (ctrl+o to expand)");
  expect(short).toContain("● Bash(cat notes)");
  app.keys.pressKey("o", { ctrl: true });
  const full = await app.shows("l4 end");
  expect(full).not.toMatch(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/);
  app.keys.pressKey("o", { ctrl: true });
  await app.until((frame) => !frame.includes("l4 end"));
});
