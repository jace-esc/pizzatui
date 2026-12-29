export const COMMANDS = [
  { name: "new", description: "Start a new conversation" },
  { name: "threads", alias: "resume", description: "Open an earlier conversation", filter: true },
  { name: "model", description: "Choose the model", filter: true },
  { name: "project", description: "Choose the project", filter: true },
  { name: "login", description: "Sign in to Claude, OpenAI, Grok or Gemini", filter: true },
  { name: "logout", description: "Sign out of an agent", filter: true },
  { name: "help", description: "Show commands and keys" },
  { name: "quit", description: "Leave pizzaTUI" },
] as const;

export type Command = (typeof COMMANDS)[number];
export type CommandName = Command["name"];

const namesOf = (command: Command): ReadonlyArray<string> =>
  "alias" in command ? [command.name, command.alias] : [command.name];

/** Commands the popup offers for the text typed so far. */
export function matchCommands(text: string): ReadonlyArray<Command> {
  if (!/^\/\S*$/.test(text)) return [];
  const typed = text.slice(1).toLowerCase();
  return COMMANDS.filter((command) => namesOf(command).some((name) => name.startsWith(typed)));
}

/** Unknown slash words are not commands: they go to the agent, which may have its own. */
export function parseCommand(text: string): { command: Command; argument: string } | null {
  const match = /^\/(\S+)(?:\s+([\s\S]*))?$/.exec(text.trim());
  const command = COMMANDS.find((entry) => namesOf(entry).includes(match?.[1] ?? ""));
  return command ? { command, argument: match?.[2]?.trim() ?? "" } : null;
}
