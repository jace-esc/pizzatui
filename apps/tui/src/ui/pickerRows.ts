import type { AgentAccount, ModelChoice, ProjectSummary, ThreadSummary } from "../backend/types.ts";
import { formatAge } from "./format.ts";
import type { PickerRow } from "./Picker.tsx";
import { sanitizeLine } from "./sanitize.ts";
import { color } from "./theme.ts";

const THREAD_STATUS = {
  idle: null,
  working: { label: "working", tint: color.accent },
  "needs-input": { label: "needs input", tint: color.warning },
  failed: { label: "failed", tint: color.error },
} satisfies Record<ThreadSummary["status"], unknown>;

/** The current project's threads come first; within a project the server's order stands. */
export function threadRows(
  threads: ReadonlyArray<ThreadSummary>,
  projects: ReadonlyArray<ProjectSummary>,
  currentProjectId: string | null,
  onPick: (thread: ThreadSummary) => void,
): PickerRow[] {
  const now = Date.now();
  const titles = new Map(projects.map((project) => [project.id, sanitizeLine(project.title)]));
  const groups = Map.groupBy(threads, (thread) => thread.projectId);
  const order = [...groups.keys()].sort(
    (a, b) => Number(b === currentProjectId) - Number(a === currentProjectId),
  );
  return order.flatMap((projectId) =>
    (groups.get(projectId) ?? []).map((thread) => {
      const status = THREAD_STATUS[thread.status];
      const age = formatAge(thread.updatedAt, now);
      return {
        key: thread.id,
        group: titles.get(projectId) ?? "Other",
        label: sanitizeLine(thread.title) || "Untitled",
        detail: status ? `${status.label} · ${age}` : age,
        ...(status ? { tint: status.tint } : {}),
        onPick: () => onPick(thread),
      };
    }),
  );
}

export const sameModel = (a: ModelChoice | null, b: ModelChoice | null) =>
  a?.providerId === b?.providerId && a?.model === b?.model;

const ACCOUNT_STEP = {
  off: "not set up",
  checking: "checking…",
  install: "not installed",
  "signed-out": "not signed in",
  unsure: "may need sign-in",
  "signed-in": "signed in",
  unavailable: "not available",
} satisfies Record<AgentAccount["step"], string>;

export const accountName = ({ name, agent }: AgentAccount) =>
  sanitizeLine(name === agent ? name : `${name} (${agent})`);

export const accountRows = (
  accounts: ReadonlyArray<AgentAccount>,
  onPick: (account: AgentAccount) => void,
): PickerRow[] =>
  accounts.map((account) => ({
    key: account.providerId,
    label: accountName(account),
    detail:
      account.step === "signed-in" && account.account
        ? `signed in · ${sanitizeLine(account.account)}`
        : ACCOUNT_STEP[account.step],
    onPick: () => onPick(account),
  }));

/** Agents there is something to sign out of. One that is unsure may well be signed in. */
export const canSignOut = ({ step }: AgentAccount) => step === "signed-in" || step === "unsure";

export function modelRows(
  models: ReadonlyArray<ModelChoice>,
  current: ModelChoice | null,
  onPick: (model: ModelChoice) => void,
  accounts: ReadonlyArray<AgentAccount>,
  onSetUp: (account: AgentAccount) => void,
): PickerRow[] {
  const groups = Map.groupBy(models, (model) => model.providerId);
  const rows: PickerRow[] = [...groups.values()].flat().map((model) => ({
    key: `${model.providerId}/${model.model}`,
    group: sanitizeLine(model.providerLabel),
    label: sanitizeLine(model.label),
    detail: sameModel(model, current) ? "current" : "",
    onPick: () => onPick(model),
  }));
  return [
    ...rows,
    ...accounts
      .filter(({ providerId }) => !groups.has(providerId))
      .map((account) => ({
        key: `account:${account.providerId}`,
        group: sanitizeLine(account.name),
        label: `Set up ${accountName(account)}`,
        detail: ACCOUNT_STEP[account.step],
        dim: true,
        onPick: () => onSetUp(account),
      })),
  ];
}

export function projectRows(
  projects: ReadonlyArray<ProjectSummary>,
  current: ProjectSummary | null,
  onPick: (project: ProjectSummary) => void,
): PickerRow[] {
  return projects.map((project) => ({
    key: project.id,
    label: sanitizeLine(project.title),
    detail: `${project.id === current?.id ? "current · " : ""}${sanitizeLine(project.path)}`,
    onPick: () => onPick(project),
  }));
}
