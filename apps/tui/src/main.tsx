#!/usr/bin/env bun
import * as fs from "node:fs";
import * as path from "node:path";
import * as readline from "node:readline/promises";

import packageJson from "../package.json" with { type: "json" };
import { createBackend } from "./backend/index.ts";
import type { Backend, BackendState } from "./backend/types.ts";
import { addProject, connectToServer, nextWelcomeTurn } from "./server.ts";
import { runApp } from "./ui/index.ts";

const HELP = `pizzaTUI: an unofficial terminal client for T3 Code servers

Usage: pizza [folder]

Uses your running T3 Code server, or starts one. Set T3CODE_HOME to use
another T3 Code data folder.

Not affiliated with or endorsed by T3 Tools, Inc.`;

const CONNECT_TIMEOUT_MS = 20_000;

const waitForState = (
  backend: Backend,
  matches: (state: BackendState) => boolean,
): Promise<boolean> =>
  new Promise((resolve) => {
    const finish = (matched: boolean) => {
      clearTimeout(timer);
      unsubscribe();
      resolve(matched);
    };
    const timer = setTimeout(() => finish(false), CONNECT_TIMEOUT_MS);
    const unsubscribe = backend.subscribe(() => {
      if (matches(backend.getState())) finish(true);
    });
    if (matches(backend.getState())) finish(true);
  });

const contains = (parent: string, child: string) => {
  const relative = path.relative(parent, child);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
};

const main = async () => {
  const [folder] = process.argv.slice(2);
  if (folder === "--help" || folder === "-h") {
    console.log(HELP);
    return;
  }
  if (folder === "--version" || folder === "-v") {
    console.log(packageJson.version);
    return;
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error("pizzaTUI needs an interactive terminal.");
  }
  const cwd = fs.realpathSync(folder ?? process.cwd());
  const backend = createBackend(await connectToServer((text) => console.error(text)));
  try {
    if (!(await waitForState(backend, (state) => state.connection.phase === "connected"))) {
      const { connection } = backend.getState();
      throw new Error(
        connection.phase === "disconnected"
          ? connection.reason
          : "The server did not answer in time.",
      );
    }
    const hasProject = (state: BackendState) =>
      state.projects.some((project) => contains(project.path, cwd));
    if (!hasProject(backend.getState())) {
      const prompt = readline.createInterface({ input: process.stdin, output: process.stdout });
      const answer = await prompt.question(`Add ${cwd} as a T3 Code project? [y/N] `);
      prompt.close();
      if (/^y(es)?$/i.test(answer.trim())) {
        await addProject(cwd);
        await waitForState(backend, hasProject);
      }
    }
    await runApp({ backend, cwd, welcomeTurn: nextWelcomeTurn() });
  } finally {
    await backend.dispose();
  }
};

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
