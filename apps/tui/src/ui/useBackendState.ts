import { useMemo, useSyncExternalStore } from "react";
import type { Backend, BackendState } from "../backend/types.ts";

const FRAME_MS = 33;

/** Agents stream far more updates than the terminal can draw, so bursts collapse into one render per frame. */
export function useBackendState(backend: Backend): BackendState {
  const store = useMemo(() => {
    let shown = backend.getState();
    return {
      getState: () => shown,
      subscribe: (listener: () => void) => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        let flushedAt = 0;
        const flush = () => {
          timer = undefined;
          flushedAt = Date.now();
          const next = backend.getState();
          if (next === shown) return;
          shown = next;
          listener();
        };
        const unsubscribe = backend.subscribe(() => {
          if (timer !== undefined) return;
          const wait = flushedAt + FRAME_MS - Date.now();
          if (wait <= 0) flush();
          else timer = setTimeout(flush, wait);
        });
        shown = backend.getState();
        return () => {
          unsubscribe();
          clearTimeout(timer);
        };
      },
    };
  }, [backend]);
  return useSyncExternalStore(store.subscribe, store.getState);
}
