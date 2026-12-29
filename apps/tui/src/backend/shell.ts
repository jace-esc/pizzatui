import { listProviderModels } from "@t3tools/client-runtime/provider-models";
import {
  isProviderSnapshotPickerReady,
  resolveProviderInstanceDisplayName,
} from "@t3tools/client-runtime/state/provider-instance-display";
import { presentThreadShell } from "@t3tools/client-runtime/state/models";
import { resolveThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { OrchestrationProjectShell } from "@t3tools/contracts/orchestrationProject";
import {
  isListedThreadLineage,
  type OrchestrationV2ThreadShell,
} from "@t3tools/contracts/orchestrationV2";
import { isProviderAvailable, type ServerProvider } from "@t3tools/contracts/server";
import type { ServerSettings } from "@t3tools/contracts/settings";
import { resolveModelPreferences } from "@t3tools/shared/serverSettings";

import type { ModelChoice, ProjectSummary, ThreadStatus, ThreadSummary } from "./types.ts";

export interface Catalog {
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly settings: ServerSettings;
}

// Only keys the presented shell, which this client never reads back.
const ENVIRONMENT = EnvironmentId.make("bunkertui");

export const toProjects = (
  projects: ReadonlyArray<OrchestrationProjectShell>,
): ReadonlyArray<ProjectSummary> =>
  projects
    .filter((project) => !project.archivedAt)
    .map(({ id, title, workspaceRoot }) => ({ id, title, path: workspaceRoot }));

function threadStatus(shell: OrchestrationV2ThreadShell): ThreadStatus {
  const thread = presentThreadShell(ENVIRONMENT, shell);
  switch (resolveThreadListStatus(thread)) {
    case "approval":
    case "input":
    case "action":
    case "request":
      return "needs-input";
    case "preparing":
    case "working":
      return "working";
    case "waiting":
      // The turn ended and only background work, such as a pull request watch, is left.
      return thread.runtime?.status === "idle" ? "idle" : "working";
    case "failed":
    case "limited":
      return "failed";
    default:
      return "idle";
  }
}

export const toThreads = (
  threads: ReadonlyArray<OrchestrationV2ThreadShell>,
): ReadonlyArray<ThreadSummary> =>
  threads
    .filter((thread) => isListedThreadLineage(thread.lineage) && thread.deletedAt === null)
    .map((thread) => ({
      id: thread.id,
      projectId: thread.projectId,
      title: thread.title,
      status: threadStatus(thread),
      updatedAt: thread.updatedAt.epochMilliseconds,
    }))
    .sort((left, right) => right.updatedAt - left.updatedAt);

export function toModels({ providers, settings }: Catalog): ReadonlyArray<ModelChoice> {
  const preferences = resolveModelPreferences(settings).providerModelPreferences;
  return providers
    .filter(
      (provider) =>
        provider.enabled &&
        isProviderAvailable(provider) &&
        isProviderSnapshotPickerReady(provider),
    )
    .flatMap((provider) =>
      listProviderModels(
        {
          models: provider.models,
          hiddenModels: preferences[provider.instanceId]?.hiddenModels ?? [],
          modelOrder: preferences[provider.instanceId]?.modelOrder ?? [],
          favoriteModels: [],
        },
        new Map(),
        "",
      )
        .rows.filter((row) => !row.hidden)
        .map(({ model }) => ({
          providerId: provider.instanceId,
          providerLabel: resolveProviderInstanceDisplayName(provider),
          model: model.slug,
          label: model.name,
        })),
    );
}

/** A thread can use a model that is hidden, retired or from a provider that is now off. */
export function toModelChoice(selection: ModelSelection, catalog: Catalog | null): ModelChoice {
  const provider = catalog?.providers.find(({ instanceId }) => instanceId === selection.instanceId);
  const model = provider?.models.find(
    ({ slug, aliases }) => slug === selection.model || aliases?.includes(selection.model),
  );
  return {
    providerId: selection.instanceId,
    providerLabel: provider ? resolveProviderInstanceDisplayName(provider) : selection.instanceId,
    model: selection.model,
    label: model?.name ?? selection.model,
  };
}
