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

/**
 * Where an agent stands. `unsure` is one that cannot tell whether it is signed in until it is used,
 * and `off` one that has not been turned on, so nothing else is known about it.
 */
export type AccountStep =
  | "off"
  | "checking"
  | "install"
  | "signed-out"
  | "unsure"
  | "signed-in"
  | "unavailable";

export interface AgentAccount {
  readonly providerId: string;
  /** Whose models it offers, such as "OpenAI". */
  readonly name: string;
  /** The program behind it, such as "Codex". */
  readonly agent: string;
  readonly step: AccountStep;
  readonly account: string | null;
  readonly message: string | null;
  /** Said before an install that runs the vendor's own script. */
  readonly installNote: string | null;
}

export interface SignInMethod {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
}

export interface SignInField {
  readonly name: string;
  readonly label: string;
  readonly secret: boolean;
}

/** The install and sign-in this client has under way for one agent. */
export interface AgentSetup {
  readonly providerId: string;
  readonly phase:
    | "idle"
    | "checking"
    | "installing"
    | "starting"
    | "waiting"
    | "verifying"
    | "succeeded"
    | "failed";
  readonly message: string | null;
  /** How much of an install is downloaded, when known. */
  readonly percent: number | null;
  readonly methods: ReadonlyArray<SignInMethod>;
  /** The page to open while waiting. */
  readonly url: string | null;
  /** To be typed on that page. */
  readonly userCode: string | null;
  /** To be typed here. */
  readonly fields: ReadonlyArray<SignInField>;
}

export interface BackendState {
  readonly connection: ConnectionStatus;
  readonly projects: ReadonlyArray<ProjectSummary>;
  /** Most recently updated first. */
  readonly threads: ReadonlyArray<ThreadSummary>;
  readonly models: ReadonlyArray<ModelChoice>;
  readonly openThread: OpenThread | null;
  readonly accounts: ReadonlyArray<AgentAccount>;
  readonly setup: AgentSetup | null;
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
  /** Starts setting up an agent, and turns it on if needed. What goes wrong shows in `setup`. */
  readonly openSetup: (providerId: string) => Promise<void>;
  /** Also cancels an install or sign-in that is still under way. */
  readonly closeSetup: () => void;
  readonly installAgent: () => Promise<void>;
  /** `sameMachine`: the browser runs where the server does, so the page can report back to it. */
  readonly signIn: (methodId: string, sameMachine: boolean) => Promise<void>;
  readonly answerSignIn: (values: Readonly<Record<string, string>>) => Promise<void>;
  readonly signOut: (providerId: string) => Promise<void>;
  readonly dispose: () => Promise<void>;
}
