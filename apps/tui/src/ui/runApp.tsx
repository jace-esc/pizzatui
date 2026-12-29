import { createCliRenderer } from "@opentui/core";
import { createRoot } from "@opentui/react";
import { Component, type ReactNode } from "react";
import type { Backend } from "../backend/types.ts";
import { App } from "./App.tsx";

/** OpenTUI's own boundary would show the stack in a screen that no longer reads the keyboard. */
class CrashBoundary extends Component<{ onCrash: (error: unknown) => void; children: ReactNode }> {
  override state = { crashed: false };
  static getDerivedStateFromError() {
    return { crashed: true };
  }
  override componentDidCatch(error: unknown) {
    this.props.onCrash(error);
  }
  override render() {
    return this.state.crashed ? null : this.props.children;
  }
}

/**
 * Takes over the terminal until the user quits or a signal ends the app. The terminal is restored
 * before the promise settles; it rejects when the app crashed. The caller still owns the backend.
 */
export async function runApp(options: {
  backend: Backend;
  cwd: string;
  welcomeTurn?: number;
}): Promise<void> {
  let crash: { error: unknown } | undefined;
  const renderer = await createCliRenderer({
    exitOnCtrlC: false,
    openConsoleOnError: false,
    // Clicking the transcript must not take the keyboard away from the input box.
    autoFocus: false,
  });
  const onCrash = (error: unknown) => {
    crash ??= { error };
    renderer.destroy();
  };
  process.on("uncaughtException", onCrash);
  process.on("unhandledRejection", onCrash);
  try {
    createRoot(renderer).render(
      <CrashBoundary onCrash={onCrash}>
        <App
          backend={options.backend}
          cwd={options.cwd}
          welcomeTurn={options.welcomeTurn ?? 0}
          onQuit={() => renderer.destroy()}
        />
      </CrashBoundary>,
    );
    await renderer.closed;
  } finally {
    process.off("uncaughtException", onCrash);
    process.off("unhandledRejection", onCrash);
    renderer.destroy();
    await renderer.closed;
  }
  if (crash) throw crash.error;
}
