import { createTestRenderer } from "@opentui/core/testing";
import { createRoot } from "@opentui/react";
import { $ } from "bun";
import { afterEach, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { chooseScene, shortenPath, Welcome } from "./Welcome.tsx";

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
});

test("every launch shows another picture, and small windows get what fits", () => {
  const scenes = (width: number, height: number) =>
    [0, 1, 2, 3, 4].map((turn) => chooseScene(turn, width, height));
  expect(scenes(100, 30)).toEqual(["banner", "mascot", "whole", "oven", "banner"]);
  expect(new Set(scenes(60, 18))).toEqual(new Set(["mascot"]));
  expect(new Set(scenes(40, 12))).toEqual(new Set(["text"]));
});

test("a long path keeps its end", () => {
  expect(shortenPath("~/work/shop", 20)).toBe("~/work/shop");
  expect(shortenPath("/very/long/path/to/storefront", 14)).toBe("…to/storefront");
});

test("each picture shows the branch and opens a recent chat of the project on click", async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "pizzatui-"));
  await $`git init -q -b oven-fix ${folder}`;
  const project = { id: "p", title: "storefront", path: folder };
  const thread = { id: "t", projectId: "p", title: "Mine", status: "idle", updatedAt: 0 } as const;
  const setup = await createTestRenderer({ width: 78, height: 24 });
  cleanup = async () => {
    await setup.dispose();
    fs.rmSync(folder, { recursive: true });
  };
  const opened: string[] = [];
  const root = createRoot(setup.renderer);
  for (const turn of [0, 1, 2, 3]) {
    root.render(
      <Welcome
        key={turn}
        turn={turn}
        width={78}
        height={24}
        project={project}
        status=""
        cwd={folder}
        model={null}
        threads={[{ ...thread, id: "other", projectId: "else", title: "Not mine" }, thread]}
        onOpen={(picked) => opened.push(picked.id)}
      />,
    );
    const deadline = Date.now() + 2000;
    let frame = "";
    while (!frame.includes("oven-fix") && Date.now() < deadline) {
      await Bun.sleep(5);
      await setup.renderOnce();
      frame = setup.captureCharFrame();
    }
    expect(frame).toContain("oven-fix");
    expect(frame).not.toContain("Not mine");
    const lines = frame.split("\n");
    const row = lines.findIndex((line) => line.includes("Mine"));
    await setup.mockMouse.click(lines[row]!.indexOf("Mine"), row);
    expect(opened).toHaveLength(turn + 1);
  }
  expect(new Set(opened)).toEqual(new Set(["t"]));
});
