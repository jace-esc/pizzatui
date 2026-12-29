import { FakeBackend } from "./fakeBackend.ts";
import { runApp } from "./index.ts";

// `bun src/ui/demo.tsx [cwd]`; a cwd outside the fake projects shows the project picker.
const backend = new FakeBackend();
try {
  await runApp({
    welcomeTurn: Number(process.env.WELCOME_TURN ?? 0),
    backend,
    cwd: process.argv[2] ?? "/work/storefront/src",
  });
} finally {
  await backend.dispose();
}
