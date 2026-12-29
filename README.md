# BunkerTUI

An unofficial, full-screen terminal client for [T3 Code](https://github.com/pingdotgg/t3code) servers. Chat with the coding agents you already have installed and signed in to, without leaving your terminal.

> **This is an unofficial fork based on the T3 Code source code.** It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc. For the official apps, go to [t3.codes](https://t3.codes).

**Status:** early prototype. Tested on Linux with Claude Code. Other agents that T3 Code supports are untested here.

## What it does

- Runs agents through your own T3 Code server, using their existing sign-ins.
- Streams replies, and shows tool calls and file changes.
- Asks before an agent runs commands or changes files in new conversations.
- Reopens earlier conversations with `/threads` and switches models with `/model`.

## Run it

You need [Bun](https://bun.sh) 1.3.14 or later, Node.js with `npx`, and a coding agent such as Claude Code. From the root of this repository:

```sh
npx pnpm@12.26.0 install --filter 'bunkertui...' --ignore-scripts
./apps/tui/install.sh
```

This installs one standalone program, `bunker`, in `~/.local/bin`. Then, from any project folder:

```sh
bunker
```

Run `install.sh` again after pulling updates.

The first launch downloads and starts a T3 Code server if none is running. The server stays open after you quit, so agents can finish their work.

To try the interface with a simulated agent:

```sh
cd apps/tui
bun src/ui/demo.tsx
```

## Where things are

The terminal client is in [`apps/tui`](./apps/tui). Almost everything else comes from T3 Code and is kept so that upstream updates can be merged. The T3 Code apps, names and logos in this repository belong to T3 Tools, Inc.; see its [trademark policy](./TRADEMARK.md).

## License

[MIT](./LICENSE). The original T3 Code source is copyright T3 Tools Inc.
