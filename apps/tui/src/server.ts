import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

/** The T3 Code release used when no `t3` command is installed. Keep in step with the upstream base. */
const T3_VERSION = "0.1.18";
const START_TIMEOUT_MS = 90_000;
const SESSION_DAYS = 30;

export interface ServerAccess {
  readonly origin: string;
  readonly token: string;
}

const baseDir = path.resolve(process.env.T3CODE_HOME || path.join(os.homedir(), ".t3"));
const stateDir = path.join(
  process.env.XDG_STATE_HOME || path.join(os.homedir(), ".local", "state"),
  "pizzatui",
);
const sessionsPath = path.join(stateDir, "sessions.json");

const t3Command = (args: ReadonlyArray<string>): [string, Array<string>] => {
  // The installer puts t3 in ~/.local/bin, which an already open shell may not have on its PATH.
  const installed = Bun.which("t3") ?? Bun.which(path.join(os.homedir(), ".local", "bin", "t3"));
  if (installed) return [installed, [...args]];
  if (Bun.which("npx")) return ["npx", ["--yes", `t3@${T3_VERSION}`, ...args]];
  throw new Error(
    "pizzaTUI needs the T3 Code server. Install it with: curl -fsSL https://t3.codes/install.sh | sh",
  );
};

const runT3 = (args: ReadonlyArray<string>): Promise<string> =>
  new Promise((resolve, reject) => {
    const [command, commandArgs] = t3Command(args);
    // Outside the project, so its package.json and .npmrc cannot redirect npx.
    const child = spawn(command, commandArgs, {
      cwd: os.homedir(),
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("error", (error) => reject(new Error(`Could not run ${command}: ${error.message}`)));
    child.on("close", (code) =>
      code === 0
        ? resolve(stdout.trim())
        : reject(
            new Error(`t3 ${args.slice(0, 3).join(" ")} failed: ${(stderr || stdout).trim()}`),
          ),
    );
  });

const readJson = (file: string): Record<string, unknown> => {
  try {
    const value: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

const isServer = async (origin: string): Promise<boolean> => {
  try {
    const response = await fetch(`${origin}/.well-known/t3/environment`, {
      signal: AbortSignal.timeout(2_000),
    });
    return response.ok;
  } catch {
    return false;
  }
};

const findServer = async (): Promise<string | null> => {
  const { origin } = readJson(path.join(baseDir, "userdata", "server-runtime.json"));
  return typeof origin === "string" && (await isServer(origin)) ? origin : null;
};

const startServer = async (): Promise<string> => {
  fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  const logPath = path.join(stateDir, "server.log");
  // The log holds the server's one-time pairing link.
  const log = fs.openSync(logPath, "w", 0o600);
  const [command, args] = t3Command(["serve", "--host", "127.0.0.1", "--base-dir", baseDir]);
  // Detached: agents must keep running after the terminal client quits.
  const child = spawn(command, args, {
    cwd: os.homedir(),
    detached: true,
    stdio: ["ignore", log, log],
  });
  fs.closeSync(log);
  let failure: string | null = null;
  child.on("error", (error) => (failure = error.message));
  child.on("exit", (code) => (failure ??= `it exited with code ${code}`));
  child.unref();

  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline && failure === null) {
    const origin = await findServer();
    if (origin) return origin;
    await Bun.sleep(250);
  }
  throw new Error(`Could not start the T3 Code server: ${failure ?? "timed out"}. See ${logPath}`);
};

const isAuthenticated = async (origin: string, token: string): Promise<boolean> => {
  const response = await fetch(`${origin}/api/auth/session`, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) return false;
  return ((await response.json()) as { authenticated?: unknown }).authenticated === true;
};

const getToken = async (origin: string): Promise<string> => {
  const sessions = readJson(sessionsPath);
  const saved = sessions[baseDir];
  if (typeof saved === "string" && (await isAuthenticated(origin, saved))) return saved;
  const token = await runT3([
    ...["auth", "session", "issue", "--base-dir", baseDir],
    ...["--ttl", `${SESSION_DAYS}d`, "--label", "pizzatui", "--token-only"],
  ]);
  fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  const temporary = `${sessionsPath}.${process.pid}`;
  fs.writeFileSync(temporary, JSON.stringify({ ...sessions, [baseDir]: token }), { mode: 0o600 });
  fs.renameSync(temporary, sessionsPath);
  return token;
};

export const connectToServer = async (
  onProgress: (text: string) => void,
): Promise<ServerAccess> => {
  let origin = await findServer();
  if (!origin) {
    onProgress("Starting the T3 Code server…");
    origin = await startServer();
  }
  return { origin, token: await getToken(origin) };
};

export const addProject = (directory: string): Promise<string> =>
  runT3(["project", "add", directory, "--base-dir", baseDir]);

/** Counts launches, so that each one shows another opening picture. */
export const nextWelcomeTurn = (): number => {
  const file = path.join(stateDir, "launches.json");
  const { count } = readJson(file);
  const turn = typeof count === "number" && Number.isSafeInteger(count) && count >= 0 ? count : 0;
  try {
    fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(file, JSON.stringify({ count: turn + 1 }));
  } catch {
    // Without the count the same picture shows again, which is no reason to stop.
  }
  return turn;
};
