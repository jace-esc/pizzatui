import {
  turnItemIsWithdrawnReply,
  turnItemIsWorkspacePreparation,
} from "@t3tools/client-runtime/state/turn-item-presentation";
import { commandDisplayText } from "@t3tools/client-runtime/work-log/command-label";
import {
  turnItemNeedsDetailFetch,
  turnItemOutputText,
} from "@t3tools/client-runtime/work-log/item-detail";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";

import type { TimelineItem } from "./types.ts";

type TurnItem = OrchestrationV2TurnItem;
type FileChange = Extract<TurnItem, { type: "file_change" }>;

const FILE_VERBS = { create: "Write", edit: "Edit", delete: "Delete", move: "Move" };
/** The input fields that say most about a tool call, best first. */
const SUMMARY_FIELDS = [
  "file_path",
  "path",
  "command",
  "pattern",
  "query",
  "url",
  "description",
  "prompt",
];

const oneLine = (text: string) => text.trim().replace(/\s+/gu, " ").slice(0, 300);

export const isSettled = (item: TurnItem) =>
  item.status === "completed" ||
  item.status === "failed" ||
  item.status === "cancelled" ||
  item.status === "interrupted";

const toolStatus = (item: TurnItem) =>
  item.status === "completed" ? "completed" : isSettled(item) ? "failed" : "running";

/** The stream leaves out command output, large tool inputs and diffs; `getTurnItem` has them. */
export const needsDetail = (item: TurnItem) =>
  isSettled(item) &&
  (item.type === "command_execution" || item.type === "dynamic_tool"
    ? turnItemNeedsDetailFetch(item)
    : item.type === "file_change" && item.status === "completed" && item.diffStr === undefined);

function inputSummary(input: unknown): string | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const fields = new Map(Object.entries(input));
  return SUMMARY_FIELDS.map((key) => fields.get(key)).find(
    (value): value is string => typeof value === "string" && value.trim() !== "",
  );
}

/** Codex records bare hunks for an edit and the whole file for an added or deleted one. */
function unifiedDiff(item: FileChange): string | undefined {
  const recorded = item.diffStr;
  if (!recorded?.trim()) return undefined;
  if (/^(diff --git |--- |Index: )/u.test(recorded)) return recorded;
  const change = item.changes?.[0];
  const added = change?.operation === "add";
  const deleted = change?.operation === "delete";
  const header = `--- ${added ? "/dev/null" : `a/${change?.oldPath ?? item.fileName}`}\n+++ ${deleted ? "/dev/null" : `b/${change?.path ?? item.fileName}`}\n`;
  if (recorded.trimStart().startsWith("@@ ")) return header + recorded.trimStart();
  if (!added && !deleted) return undefined;
  const lines = recorded.replace(/\n$/u, "").split("\n");
  const range = `1,${lines.length}`;
  const sign = added ? "+" : "-";
  return `${header}@@ -${added ? "0,0" : range} +${added ? range : "0,0"} @@\n${lines.map((line) => sign + line).join("\n")}\n`;
}

/** The row for an item, or null for one the timeline leaves out. */
export function toTimelineItem(item: TurnItem): TimelineItem | null {
  if (turnItemIsWithdrawnReply(item) || turnItemIsWorkspacePreparation(item)) return null;
  const { id } = item;
  const notice = (text: string, level: "info" | "error" = "info"): TimelineItem | null =>
    text.trim() === "" ? null : { kind: "notice", id, level, text: text.trim() };
  const tool = (
    name: string,
    summary: string,
    extra: { readonly output?: string | null | undefined; readonly diff?: string | undefined } = {},
  ): TimelineItem => ({
    kind: "tool",
    id,
    name,
    summary: oneLine(summary),
    status: toolStatus(item),
    ...(extra.output ? { output: extra.output } : {}),
    ...(extra.diff ? { diff: extra.diff } : {}),
  });

  switch (item.type) {
    case "user_message": {
      const files = item.attachments.map((attachment) => `[${attachment.name}]`);
      return { kind: "user", id, text: [item.text, ...files].filter(Boolean).join("\n") };
    }
    case "assistant_message":
      return item.text === "" && !item.streaming
        ? null
        : { kind: "assistant", id, text: item.text, streaming: item.streaming };
    case "proposed_plan":
      return { kind: "assistant", id, text: item.markdown, streaming: item.streaming };
    case "reasoning":
      return item.text.trim() === "" ? null : { kind: "reasoning", id, text: item.text };
    case "command_execution":
      return tool("Bash", commandDisplayText(item.input), { output: turnItemOutputText(item) });
    case "file_change":
      return tool(
        FILE_VERBS[item.operation ?? "edit"],
        item.fileName,
        // A failed edit records the provider's error in place of the diff.
        item.status === "failed" ? { output: item.diffStr } : { diff: unifiedDiff(item) },
      );
    case "file_search":
      return tool("Search", item.pattern ?? item.title ?? "", { output: turnItemOutputText(item) });
    case "web_search":
      return tool("Web", item.patterns?.join(", ") || item.title || "", {
        output: turnItemOutputText(item),
      });
    case "dynamic_tool":
      return tool(
        item.toolName?.replace(/^mcp__(.+?)__/u, "$1 ") ?? "Tool",
        inputSummary(item.input) ?? item.title ?? "",
        { output: turnItemOutputText(item) },
      );
    case "subagent":
      return tool("Agent", item.title || item.prompt, { output: item.result ?? item.progress });
    case "todo_list": {
      const done = item.steps.filter((step) => step.status === "completed").length;
      return tool("Todo", `${done}/${item.steps.length} done`, {
        output: item.steps
          .map((step) => `${step.status === "completed" ? "[x]" : "[ ]"} ${step.text}`)
          .join("\n"),
      });
    }
    case "notification":
      return notice(item.summary, item.outcome === "failed" ? "error" : "info");
    case "system_notice":
      return notice(item.message, item.level === "error" ? "error" : "info");
    case "run_interrupt_result":
      return notice(item.message);
    case "compaction":
      return item.status === "failed"
        ? notice("Compacting the context failed.", "error")
        : notice(isSettled(item) ? "Compacted the context." : "Compacting the context…");
    case "error":
      if (item.retry && item.status === "running") {
        return notice(`Retrying after a provider error: ${item.failure.message}`);
      }
      if (item.retry && item.status === "completed") {
        return notice("The provider recovered after a retry.");
      }
      return notice(`${item.title?.trim() || "Provider error"}: ${item.failure.message}`, "error");
    case "handoff":
      return notice(`Continued with ${item.toModel ?? item.toProviderInstanceId}.`);
    case "thread_created":
      return notice(`Started another thread with ${item.targetModel}.`);
    default:
      return null;
  }
}
