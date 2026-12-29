/**
 * Drives the backend against a running server with a few short Haiku turns:
 * `BUNKERTUI_ORIGIN=… BUNKERTUI_TOKEN=… bun src/backend/smoke.ts [connect|turns]`.
 * `connect` spends no model usage. `BUNKERTUI_PROJECT` picks a project by title.
 */
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { createBackend, type BackendState, type TimelineItem } from "./index.ts";

const { BUNKERTUI_ORIGIN: origin, BUNKERTUI_TOKEN: token, BUNKERTUI_PROJECT: wanted } = process.env;
if (!origin || !token) throw new Error("Set BUNKERTUI_ORIGIN and BUNKERTUI_TOKEN.");

const startedAt = performance.now();
const log = (text: string) =>
  console.log(`${((performance.now() - startedAt) / 1000).toFixed(2).padStart(6)}s ${text}`);

const backend = createBackend({ origin, token });

function until<A>(what: string, seconds: number, pick: (state: BackendState) => A | undefined) {
  return new Promise<A>((resolve, reject) => {
    const check = () => {
      const found = pick(backend.getState());
      if (found === undefined) return;
      clearTimeout(timeout);
      unsubscribe();
      resolve(found);
    };
    const unsubscribe = backend.subscribe(check);
    const timeout = setTimeout(() => {
      unsubscribe();
      const { connection, openThread } = backend.getState();
      reject(
        new Error(`Never saw ${what}: ${JSON.stringify({ connection, openThread }, null, 1)}`),
      );
    }, seconds * 1000);
    check();
  });
}

const rowsAfter = (state: BackendState, seen: ReadonlySet<string>): ReadonlyArray<TimelineItem> =>
  state.openThread?.items.filter((item) => !seen.has(item.id)) ?? [];
const seenRows = () => new Set(backend.getState().openThread?.items.map((item) => item.id));
const idle = (state: BackendState) => (state.openThread?.working === false ? true : undefined);

async function connect() {
  const label = await until("a connection", 15, ({ connection }) =>
    connection.phase === "connected" ? connection.serverLabel : undefined,
  );
  const { projects, models } = await until("projects and models", 15, (state) =>
    state.projects.length > 0 && state.models.length > 0 ? state : undefined,
  );
  const { threads } = backend.getState();
  log(`connected to ${label}`);
  log(`projects: ${projects.map(({ title, path }) => `${title} (${path})`).join(", ")}`);
  log(
    `threads: ${threads.length} ${threads.map(({ title, status }) => `${title} [${status}]`).join(", ")}`,
  );
  log(`models: ${models.map(({ providerId, model }) => `${providerId}/${model}`).join(", ")}`);
}

async function turns() {
  const { projects, models } = backend.getState();
  const project = wanted ? projects.find(({ title }) => title === wanted) : projects[0];
  const model = models.find(({ model }) => model.includes("haiku"));
  if (!project || !model) throw new Error("The smoke test needs a project and a Haiku model.");

  const updatedAt: number[] = [];
  let lastText = "";
  let rewritten = false;
  const growth: number[] = [];
  const stopWatching = backend.subscribe(() => {
    updatedAt.push(performance.now());
    const row = backend.getState().openThread?.items.findLast(({ kind }) => kind === "assistant");
    if (row?.kind !== "assistant" || !row.streaming || row.text === lastText) return;
    rewritten ||= !row.text.startsWith(lastText);
    lastText = row.text;
    growth.push(row.text.length);
  });
  const threadId = await backend.startThread({
    projectId: project.id,
    // By default the server delivers text a paragraph or list item at a time, so prose that
    // happens to be one paragraph would arrive whole.
    text: "Without using tools, quickly write a numbered list of any 40 rivers, each with a sentence about it.",
    model,
  });
  const reply = await until("a finished reply", 40, ({ openThread }) => {
    const row = openThread?.items.findLast(({ kind }) => kind === "assistant");
    return row?.kind === "assistant" && !row.streaming && !openThread?.working ? row : undefined;
  });
  stopWatching();
  log(
    `stream: thread ${threadId} grew through ${growth.join(", ")} to ${reply.text.length} characters`,
  );
  const gaps = updatedAt.slice(1).map((at, index) => at - updatedAt[index]!);
  log(
    `stream: ${updatedAt.length} updates at least ${Math.min(...gaps).toFixed(0)}ms apart, model ${backend.getState().openThread?.model?.label}`,
  );
  if (rewritten) throw new Error("Streamed text was rewritten.");
  if (growth.length < 3) throw new Error("The reply did not stream.");

  const file = NodePath.join(project.path, `smoke-${Date.now()}.txt`);
  let seen = seenRows();
  await backend.sendMessage(
    threadId,
    `Use the Write tool once to create ${file} containing the word ready. Then say done.`,
  );
  const approval = await until("an approval", 40, (state) =>
    // The request arrives just before the item that describes it.
    state.openThread?.approvals.find(({ detail }) => detail !== ""),
  );
  await until("a thread that needs input", 5, ({ threads }) =>
    threads.find(({ id, status }) => id === threadId && status === "needs-input"),
  );
  log(`approval: "${approval.title}" ${JSON.stringify(approval.detail)}`);
  if (!approval.detail.includes(NodePath.basename(file)))
    throw new Error("The approval does not name the file.");
  if (NodeFS.existsSync(file)) throw new Error("The file exists before the approval.");
  await backend.respondToApproval(threadId, approval.id, "allow");
  const tool = await until("a completed tool with its diff", 40, (state) =>
    rowsAfter(state, seen).find(
      (item) => item.kind === "tool" && item.status === "completed" && item.diff !== undefined,
    ),
  );
  log(`approval: ${JSON.stringify(tool)}`);
  log(`approval: file holds ${JSON.stringify(NodeFS.readFileSync(file, "utf8"))}`);
  await until("an idle thread", 40, idle);
  if (backend.getState().openThread?.approvals.length !== 0) throw new Error("An approval stayed.");

  seen = seenRows();
  await backend.sendMessage(
    threadId,
    "Without using tools, quickly write a numbered list of any 200 mountains, each with a sentence about it.",
  );
  await until("the long turn to produce output", 40, (state) =>
    rowsAfter(state, seen).some(({ kind }) => kind === "assistant" || kind === "reasoning")
      ? true
      : undefined,
  );
  if (idle(backend.getState())) throw new Error("The turn ended before the interrupt.");
  log("interrupt: working true");
  await backend.interrupt(threadId);
  await until("an interrupted turn", 20, idle);
  log(
    `interrupt: working false, rows ${JSON.stringify(rowsAfter(backend.getState(), seen)).slice(-220)}`,
  );
}

try {
  await connect();
  if (process.argv[2] !== "connect") await turns();
  log("PASS");
} catch (error) {
  log(`FAIL ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await backend.dispose();
}
