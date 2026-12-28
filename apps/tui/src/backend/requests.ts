import { derivePendingThreadRequests } from "@t3tools/client-runtime/state/thread-requests";
import type {
  OrchestrationV2ThreadProjection,
  OrchestrationV2ThreadShell,
} from "@t3tools/contracts/orchestrationV2";
import type { ProviderApprovalDecision } from "@t3tools/contracts/providerPolicy";

import type { ApprovalDecision, ApprovalRequest, TimelineItem } from "./types.ts";

type Projection = Pick<OrchestrationV2ThreadProjection, "runtimeRequests" | "turnItems">;

const TITLES = {
  command: "Run this command?",
  "file-read": "Read this file?",
  "file-change": "Change this file?",
  "mcp-elicitation": "Allow this request?",
  permission: "Grant this permission?",
} as const;

const DECISIONS = {
  allow: "accept",
  "allow-for-session": "acceptForSession",
  deny: "decline",
} as const satisfies Record<ApprovalDecision, ProviderApprovalDecision>;

export const toApprovals = (projection: Projection): ReadonlyArray<ApprovalRequest> =>
  derivePendingThreadRequests(projection)
    .approvals.filter(({ responseCapability }) => responseCapability === "live")
    .map(({ requestId, requestKind, appName, detail, reason }) => ({
      id: requestId,
      title: appName ? `${appName}: ${TITLES[requestKind]}` : TITLES[requestKind],
      detail: [detail, reason].filter(Boolean).join("\n"),
    }));

/** Throws when the request offers a fixed set of answers without this one. */
export function toProviderDecision(
  projection: Projection | null,
  requestId: string,
  decision: ApprovalDecision,
): ProviderApprovalDecision {
  const answer = DECISIONS[decision];
  const options =
    projection &&
    derivePendingThreadRequests(projection).approvals.find(
      (approval) => approval.requestId === requestId,
    )?.options;
  if (options && !options.some((option) => option.decision === answer)) {
    throw new Error(
      `This request cannot be answered with "${decision}". It offers: ${options.map(({ label }) => label).join(", ")}.`,
    );
  }
  return answer;
}

/** Pending requests that have to be answered in another client. */
export function toRequestNotices(
  projection: Projection,
  approvals: ReadonlyArray<ApprovalRequest>,
): ReadonlyArray<TimelineItem> {
  const answerable = new Set(approvals.map(({ id }) => id));
  return projection.runtimeRequests
    .filter((request) => request.status === "pending" && !answerable.has(request.id))
    .map((request) => {
      const item = projection.turnItems.findLast(
        (candidate) =>
          candidate.type === "user_input_request" && candidate.requestId === request.id,
      );
      const questions =
        item?.type === "user_input_request"
          ? item.questions.map(({ question }) => question).join("\n")
          : "The agent is waiting for an answer.";
      return {
        kind: "notice",
        id: request.id,
        level: "info",
        text: `${questions}\nAnswer this in another T3 Code client.`,
      };
    });
}

/** A subagent asks on its own unlisted thread, while this one only looks busy. */
export const toSubagentNotices = (
  threads: ReadonlyArray<OrchestrationV2ThreadShell>,
  parentThreadId: string,
): ReadonlyArray<TimelineItem> =>
  threads
    .filter(
      ({ lineage, pendingRuntimeRequest }) =>
        lineage.relationshipToParent === "subagent" &&
        lineage.parentThreadId === parentThreadId &&
        pendingRuntimeRequest !== null,
    )
    .map((thread) => ({
      kind: "notice",
      id: `subagent-request:${thread.id}`,
      level: "info",
      text: `The subagent "${thread.title}" is waiting for an answer. Answer it in another T3 Code client.`,
    }));
