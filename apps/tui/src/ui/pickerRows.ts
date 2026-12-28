import type { ModelChoice, ProjectSummary, ThreadSummary } from "../backend/types.ts";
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

export interface ProviderPlaceholder {
  readonly providerId: string;
  readonly name: string;
  readonly label: string;
  /** The name to look for in T3 Code's provider settings. */
  readonly agent: string;
}

/** Shown until the server offers models from the provider with this id. */
const PLACEHOLDERS: ReadonlyArray<ProviderPlaceholder> = [
  { providerId: "codex", name: "OpenAI", label: "GPT models", agent: "Codex" },
  // T3 Code kept the older provider id when Grok Build took over from Cursor.
  { providerId: "cursor", name: "Grok", label: "Grok models", agent: "Grok Build" },
  { providerId: "antigravity", name: "Gemini", label: "Gemini models", agent: "Antigravity" },
];

export function modelRows(
  models: ReadonlyArray<ModelChoice>,
  current: ModelChoice | null,
  onPick: (model: ModelChoice) => void,
  onPickPlaceholder: (placeholder: ProviderPlaceholder) => void,
): PickerRow[] {
  const groups = Map.groupBy(models, (model) => model.providerId);
  const rows: PickerRow[] = [...groups.values()].flat().map((model) => ({
    key: `${model.providerId}/${model.model}`,
    group: sanitizeLine(model.providerLabel),
    label: sanitizeLine(model.label),
    detail: sameModel(model, current) ? "current" : "",
    onPick: () => onPick(model),
  }));
  const placeholders = PLACEHOLDERS.filter(({ providerId }) => !groups.has(providerId));
  return [
    ...rows,
    ...placeholders.map((placeholder) => ({
      key: `placeholder:${placeholder.providerId}`,
      group: placeholder.name,
      label: placeholder.label,
      detail: "not set up",
      dim: true,
      onPick: () => onPickPlaceholder(placeholder),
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
