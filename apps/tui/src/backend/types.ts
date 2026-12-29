/** The boundary between the server connection and the UI. The UI imports nothing else from T3. */

export type ConnectionStatus =
  | { readonly phase: "connecting" }
  | { readonly phase: "connected"; readonly serverLabel: string }
  | { readonly phase: "disconnected"; readonly reason: string };

export interface ProjectSummary {
  readonly id: string;
  readonly title: string;
  readonly path: string;
}

export type ThreadStatus = "idle" | "working" | "needs-input" | "failed";

export interface ThreadSummary {
  readonly id: string;
  readonly projectId: string;
  readonly title: string;
  readonly status: ThreadStatus;
  /** Epoch milliseconds. */
  readonly updatedAt: number;
}

export interface ModelChoice {
  /** Provider instance id, such as "claudeAgent". */
  readonly providerId: string;
  readonly providerLabel: string;
  readonly model: string;
  readonly label: string;
}

export type TimelineItem =
  | { readonly kind: "user"; readonly id: string; readonly text: string }
  | {
      readonly kind: "assistant";
      readonly id: string;
      readonly text: string;
      readonly streaming: boolean;
    }
  | { readonly kind: "reasoning"; readonly id: string; readonly text: string }
  | {
      readonly kind: "tool";
      readonly id: string;
      /** Short verb or tool name, such as "Bash" or "Edit". */
      readonly name: string;
      /** One line: the command, path or query. */
      readonly summary: string;
      readonly status: "running" | "completed" | "failed";
      readonly output?: string;
      /** Unified diff, when the tool changed files. */
      readonly diff?: string;
    }
  | {
      readonly kind: "notice";
      readonly id: string;
      readonly level: "info" | "error";
      readonly text: string;
    };

export interface ApprovalRequest {
  readonly id: string;
  readonly title: string;
  readonly detail: string;
}

export interface OpenThread {
  readonly id: string;
  readonly items: ReadonlyArray<TimelineItem>;
  readonly approvals: ReadonlyArray<ApprovalRequest>;
  readonly working: boolean;
  readonly model: ModelChoice | null;
}

export interface BackendState {
  readonly connection: ConnectionStatus;
  readonly projects: ReadonlyArray<ProjectSummary>;
  /** Most recently updated first. */
  readonly threads: ReadonlyArray<ThreadSummary>;
  readonly models: ReadonlyArray<ModelChoice>;
  readonly openThread: OpenThread | null;
}

export type ApprovalDecision = "allow" | "allow-for-session" | "deny";

/** Rejected promises carry an Error whose message can be shown to the user as is. */
export interface Backend {
  /** Returns the same object until something changes, for useSyncExternalStore. */
  readonly getState: () => BackendState;
  readonly subscribe: (listener: () => void) => () => void;
  readonly openThread: (threadId: string) => void;
  readonly closeThread: () => void;
  /** Creates a thread, sends the first message, opens it, and resolves with its id. */
  readonly startThread: (input: {
    readonly projectId: string;
    readonly text: string;
    readonly model: ModelChoice;
  }) => Promise<string>;
  readonly sendMessage: (threadId: string, text: string) => Promise<void>;
  readonly setModel: (threadId: string, model: ModelChoice) => Promise<void>;
  readonly interrupt: (threadId: string) => Promise<void>;
  readonly respondToApproval: (
    threadId: string,
    requestId: string,
    decision: ApprovalDecision,
  ) => Promise<void>;
  readonly dispose: () => Promise<void>;
}
