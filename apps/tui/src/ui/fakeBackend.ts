import type {
  AgentAccount,
  AgentSetup,
  ApprovalDecision,
  ApprovalRequest,
  Backend,
  BackendState,
  ConnectionStatus,
  ModelChoice,
  OpenThread,
  ProjectSummary,
  ThreadStatus,
  ThreadSummary,
  TimelineItem,
} from "../backend/types.ts";

const PROJECTS: ReadonlyArray<ProjectSummary> = [
  { id: "p-web", title: "storefront", path: "/work/storefront" },
  { id: "p-api", title: "storefront-api", path: "/work/storefront/services/api" },
  { id: "p-dot", title: "dotfiles", path: "/home/user/dotfiles" },
];

const MODELS: ReadonlyArray<ModelChoice> = [
  { providerId: "claudeAgent", providerLabel: "Claude", model: "opus", label: "Opus" },
  { providerId: "claudeAgent", providerLabel: "Claude", model: "sonnet", label: "Sonnet" },
  { providerId: "codex", providerLabel: "Codex", model: "gpt-codex", label: "GPT Codex" },
];

const ACCOUNTS: ReadonlyArray<AgentAccount> = (
  [
    ["claudeAgent", "Claude", "Claude", "signed-in"],
    ["codex", "OpenAI", "Codex", "install"],
    ["cursor", "Grok", "Grok Build", "off"],
    ["antigravity", "Gemini", "Antigravity", "off"],
  ] as const
).map(([providerId, name, agent, step]) => ({
  ...{ providerId, name, agent, step, message: null },
  account: step === "signed-in" ? "demo@example.com" : null,
  installNote: step === "install" ? "Runs the maker's installer." : null,
}));

const SIGN_IN_METHODS = [
  { id: "browser", name: "Browser account", description: "Use your plan." },
  { id: "key", name: "API key", description: null },
];

const DIFF = `diff --git a/src/cart/total.ts b/src/cart/total.ts
--- a/src/cart/total.ts
+++ b/src/cart/total.ts
@@ -8,9 +8,14 @@ import type { CartLine } from "./types.ts";
 
 export function cartTotal(lines: CartLine[]): number {
   let total = 0;
-  for (const line of lines) {
-    total += line.price * line.quantity;
+  for (const { price, quantity } of lines) {
+    if (quantity < 0) {
+      throw new RangeError("quantity must not be negative");
+    }
+    total += price * quantity;
   }
-  return total;
+  // Prices are in cents, so rounding only matters after a discount.
+  return Math.round(total);
 }
 
 export function isEmpty(lines: CartLine[]): boolean {
`;

const ANSWER = `The total was wrong because **negative quantities** were added as they came.

I changed \`cartTotal\` so that it:

1. rejects a negative quantity
2. rounds to whole cents

\`\`\`ts
export function cartTotal(lines: CartLine[]): number {
  return Math.round(sum(lines)); // cents
}
\`\`\`

| Case | Before | After |
| --- | --- | --- |
| \`-1 × 500\` | -500 | RangeError |
| \`3 × 333.4\` | 1000.2 | 1000 |

Do you want a test for the discount path too?`;

const TEST_OUTPUT = Array.from(
  { length: 14 },
  (_, index) => ` ✓ src/cart/case-${index + 1}.test.ts (${index + 2} tests) ${index * 3 + 4}ms`,
).join("\n");

interface StoredThread {
  readonly items: ReadonlyArray<TimelineItem>;
  readonly approvals: ReadonlyArray<ApprovalRequest>;
  readonly working: boolean;
  readonly model: ModelChoice | null;
}

const minutesAgo = (minutes: number) => Date.now() - minutes * 60_000;

/** An in-memory server for the demo and the tests. `stepMs: 0` still streams, one timer turn per step. */
export class FakeBackend implements Backend {
  readonly calls: Array<readonly [name: string, ...args: ReadonlyArray<unknown>]> = [];
  /** Makes the next request reject with this message. */
  failNext: string | null = null;

  #state: BackendState;
  #threads = new Map<string, StoredThread>();
  #listeners = new Set<() => void>();
  #answers = new Map<string, (decision: ApprovalDecision) => void>();
  #runs = new Map<string, AbortController>();
  #stepMs: number;
  #ids = 0;

  constructor(options: { stepMs?: number; connection?: ConnectionStatus } = {}) {
    this.#stepMs = options.stepMs ?? 35;
    this.#state = {
      connection: options.connection ?? { phase: "connected", serverLabel: "demo server" },
      projects: PROJECTS,
      models: MODELS,
      threads: [
        summary("t-checkout", "p-web", "Fix the checkout redirect", "needs-input", 4),
        summary("t-search", "p-api", "Speed up product search", "working", 12),
        summary("t-a11y", "p-web", "Label the icon buttons", "idle", 60 * 5),
        summary("t-migrate", "p-api", "Migrate orders to the new schema", "failed", 60 * 26),
        summary("t-zsh", "p-dot", "Trim the zsh startup time", "idle", 60 * 24 * 9),
      ],
      openThread: null,
      accounts: ACCOUNTS,
      setup: null,
    };
    this.#threads.set("t-a11y", {
      ...EMPTY,
      items: [
        { kind: "user", id: "a1", text: "Label the icon buttons in the header" },
        {
          kind: "assistant",
          id: "a2",
          text: "Every icon button now has a label.",
          streaming: false,
        },
      ],
    });
  }

  getState = () => this.#state;

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };

  update(change: Partial<BackendState>) {
    this.#state = { ...this.#state, ...change };
    for (const listener of this.#listeners) listener();
  }

  /** Replaces parts of a conversation, and of the open one when it is the same. */
  patchThread(id: string, change: Partial<StoredThread>) {
    const next = { ...(this.#threads.get(id) ?? EMPTY), ...change };
    this.#threads.set(id, next);
    const status: ThreadStatus = next.approvals.length
      ? "needs-input"
      : next.working
        ? "working"
        : "idle";
    const known = this.#state.threads.find((thread) => thread.id === id);
    this.update({
      ...(this.#state.openThread?.id === id
        ? { openThread: { id, ...next } satisfies OpenThread }
        : {}),
      ...(known && known.status !== status
        ? {
            threads: [
              { ...known, status, updatedAt: Date.now() },
              ...this.#state.threads.filter((thread) => thread !== known),
            ],
          }
        : {}),
    });
  }

  openThread = (id: string) => {
    this.calls.push(["openThread", id]);
    this.update({ openThread: { id, ...(this.#threads.get(id) ?? EMPTY) } });
  };

  closeThread = () => {
    this.calls.push(["closeThread"]);
    this.update({ openThread: null });
  };

  startThread: Backend["startThread"] = async ({ projectId, text, model }) => {
    await this.#request("startThread", projectId, text, model.model);
    const id = `t-${++this.#ids}`;
    this.#threads.set(id, { ...EMPTY, model });
    this.update({
      threads: [
        summary(id, projectId, text.split("\n")[0] ?? text, "idle", 0),
        ...this.#state.threads,
      ],
      openThread: { id, ...EMPTY, model },
    });
    void this.#run(id, text);
    return id;
  };

  sendMessage: Backend["sendMessage"] = async (id, text) => {
    await this.#request("sendMessage", id, text);
    void this.#run(id, text);
  };

  setModel: Backend["setModel"] = async (id, model) => {
    await this.#request("setModel", id, model.model);
    this.patchThread(id, { model });
  };

  interrupt: Backend["interrupt"] = async (id) => {
    await this.#request("interrupt", id);
    this.#runs.get(id)?.abort();
  };

  respondToApproval: Backend["respondToApproval"] = async (id, requestId, decision) => {
    await this.#request("respondToApproval", id, requestId, decision);
    const approvals = this.#threads.get(id)?.approvals ?? [];
    this.patchThread(id, { approvals: approvals.filter((request) => request.id !== requestId) });
    this.#answers.get(requestId)?.(decision);
  };

  setStep(id: string, step: AgentAccount["step"], account: string | null = null) {
    this.update({
      accounts: this.#state.accounts.map((entry) =>
        entry.providerId === id ? { ...entry, step, account } : entry,
      ),
    });
  }

  patchSetup(change: Partial<AgentSetup>) {
    const { setup } = this.#state;
    if (setup) this.update({ setup: { ...setup, ...change } });
  }

  openSetup: Backend["openSetup"] = async (providerId) => {
    const empty = { message: null, percent: null, url: null, userCode: null, fields: [] };
    this.update({ setup: { providerId, phase: "checking", methods: SIGN_IN_METHODS, ...empty } });
    await this.#request("openSetup", providerId);
    if (this.#state.accounts.find((entry) => entry.providerId === providerId)?.step === "off") {
      this.setStep(providerId, "signed-out");
    }
    this.patchSetup({ phase: "idle" });
  };

  closeSetup = () => {
    if (this.#state.setup === null) return;
    this.calls.push(["closeSetup"]);
    this.update({ setup: null });
  };

  installAgent: Backend["installAgent"] = async () => {
    const id = this.#state.setup?.providerId ?? "";
    this.patchSetup({ phase: "installing", percent: 40 });
    await this.#request("installAgent", id);
    this.setStep(id, "signed-out");
    this.patchSetup({ phase: "idle", percent: null });
  };

  signIn: Backend["signIn"] = async (methodId, sameMachine) => {
    this.patchSetup({ phase: "starting", message: null, url: null, userCode: null, fields: [] });
    await this.#request("signIn", methodId, sameMachine);
    this.patchSetup({
      phase: "waiting",
      ...(methodId === "key"
        ? { fields: [{ name: "key", label: "API key", secret: true }] }
        : { url: "https://example.com/sign-in", userCode: sameMachine ? null : "PIZZA-42" }),
    });
  };

  answerSignIn: Backend["answerSignIn"] = async (values) => {
    this.patchSetup({ phase: "verifying", fields: [] });
    await this.#request("answerSignIn", values);
    this.setStep(this.#state.setup?.providerId ?? "", "signed-in", "demo@example.com");
    this.patchSetup({ phase: "succeeded" });
  };

  signOut: Backend["signOut"] = async (providerId) => {
    await this.#request("signOut", providerId);
    this.setStep(providerId, "signed-out");
  };

  dispose = async () => {
    for (const run of this.#runs.values()) run.abort();
    this.#listeners.clear();
  };

  async #request(...call: [name: string, ...args: ReadonlyArray<unknown>]) {
    this.calls.push(call);
    await Bun.sleep(this.#stepMs);
    const message = this.failNext;
    this.failNext = null;
    if (message) throw new Error(message);
  }

  put(id: string, item: TimelineItem) {
    const items = this.#threads.get(id)?.items ?? [];
    const at = items.findLastIndex((entry) => entry.id === item.id);
    this.patchThread(id, { items: at < 0 ? [...items, item] : items.with(at, item) });
  }

  async #run(id: string, prompt: string) {
    const run = new AbortController();
    this.#runs.set(id, run);
    this.put(id, { kind: "user", id: this.#id("user"), text: prompt });
    this.patchThread(id, { working: true });
    try {
      await this.#script(id, prompt, run.signal);
    } catch {
      this.put(id, { kind: "notice", id: this.#id("notice"), level: "info", text: "Interrupted" });
    }
    this.patchThread(id, { working: false, approvals: [] });
  }

  async #script(id: string, prompt: string, signal: AbortSignal) {
    const step = async (count = 1) => {
      await Bun.sleep(this.#stepMs * count);
      signal.throwIfAborted();
    };
    const say = async (text: string) => {
      const itemId = this.#id("assistant");
      for (let end = 0; end < text.length; end += 7) {
        this.put(id, {
          kind: "assistant",
          id: itemId,
          text: text.slice(0, end + 7),
          streaming: true,
        });
        await step();
      }
      this.put(id, { kind: "assistant", id: itemId, text, streaming: false });
    };

    if (/^hang/.test(prompt)) {
      await say("This takes a while.");
      for (;;) await step(5);
    }
    if (/^fail/.test(prompt)) {
      await say("Let me look.");
      const text =
        "The provider closed the connection: rate limit reached, try again in 5 minutes.";
      this.put(id, { kind: "notice", id: this.#id("notice"), level: "error", text });
      return;
    }

    await step(8);
    this.put(id, {
      kind: "reasoning",
      id: this.#id("reasoning"),
      text: "The total is off for returned items. I should look at how quantities are summed.",
    });
    await step(8);
    await say("I'll look at how the cart total is computed.");

    const search = {
      kind: "tool",
      id: this.#id("tool"),
      name: "Grep",
      summary: "cartTotal src/",
    } as const;
    this.put(id, { ...search, status: "running" });
    await step(15);
    const found = "src/cart/total.ts:9\nsrc/cart/Cart.tsx:41";
    this.put(id, { ...search, status: "completed", output: found });

    const approval = {
      id: this.#id("approval"),
      title: "Edit src/cart/total.ts",
      detail: "Reject negative quantities and round to whole cents.\n+7 -3 in 1 file",
    };
    const answer = new Promise<ApprovalDecision>((resolve, reject) => {
      this.#answers.set(approval.id, resolve);
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
    this.patchThread(id, { approvals: [approval] });
    const decision = await answer;
    const edit = {
      kind: "tool",
      id: this.#id("tool"),
      name: "Edit",
      summary: "src/cart/total.ts",
    } as const;
    if (decision === "deny") {
      this.put(id, { ...edit, status: "failed", output: "Denied by the user" });
      await say("Understood, I left the file alone.");
      return;
    }
    this.put(id, { ...edit, status: "completed", diff: DIFF });
    await step(8);

    const lint = {
      kind: "tool",
      id: this.#id("tool"),
      name: "Bash",
      summary: "bun run lint",
    } as const;
    this.put(id, { ...lint, status: "running" });
    await step(12);
    this.put(id, { ...lint, status: "failed", output: 'error: script "lint" not found' });

    const test = {
      kind: "tool",
      id: this.#id("tool"),
      name: "Bash",
      summary: "bun test src/cart",
    } as const;
    this.put(id, { ...test, status: "running" });
    await step(25);
    this.put(id, { ...test, status: "completed", output: `${TEST_OUTPUT}\n\n 14 files passed` });
    await say(ANSWER);
  }

  #id(prefix: string) {
    return `${prefix}-${++this.#ids}`;
  }
}

const EMPTY: StoredThread = { items: [], approvals: [], working: false, model: MODELS[0] ?? null };

function summary(
  id: string,
  projectId: string,
  title: string,
  status: ThreadStatus,
  minutes: number,
): ThreadSummary {
  return { id, projectId, title, status, updatedAt: minutesAgo(minutes) };
}
