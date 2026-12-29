import { spawn } from "node:child_process";

export type OpenPage = (url: string) => void;

/** Null when a page opened from here would not reach the person, such as over SSH. */
export function systemOpenPage(
  env: Readonly<Record<string, string | undefined>> = process.env,
  platform: string = process.platform,
): OpenPage | null {
  if (env.SSH_CONNECTION || env.SSH_TTY) return null;
  const command =
    platform === "darwin" ? "open" : env.WAYLAND_DISPLAY || env.DISPLAY ? "xdg-open" : null;
  if (command === null || !Bun.which(command)) return null;
  return (url) => {
    // The link comes from the server, and an opener would also run other kinds of address.
    if (!/^https?:\/\//i.test(url)) return;
    const child = spawn(command, [url], { detached: true, stdio: "ignore" });
    // The link stays on screen, so a failure to open it needs no message.
    child.on("error", () => {});
    child.unref();
  };
}
