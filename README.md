<img src="./assets/pizza/logo.png" width="96" height="96" alt="pizzaTUI logo: a slice of pizza" />

# pizzaTUI

An unofficial, full-screen terminal client for [T3 Code](https://github.com/pingdotgg/t3code) servers. Chat with your coding agents on your own subscriptions, without leaving your terminal.

> **This is an unofficial fork based on the T3 Code source code.** It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc. For the official apps, go to [t3.codes](https://t3.codes).

**Status:** early prototype. Tested on Linux with Claude Code. Other agents that T3 Code supports are untested here.

## What it does

- Runs agents through your own T3 Code server, using their existing sign-ins.
- Sets up Claude, OpenAI, Grok and Gemini with `/login`, and signs out with `/logout`.
- Streams replies, and shows tool calls and file changes.
- Asks before an agent runs commands or changes files in new conversations.
- Reopens earlier conversations with `/threads` and switches models with `/model`.

## Install

On 64-bit Intel or AMD Linux:

```sh
curl -fsSL https://raw.githubusercontent.com/jace-esc/pizzatui/pizzatui/install.sh | sh
```

This installs the `pizza` command and, if you don't have it, the official T3 Code server. Then type `/login` in pizzaTUI to install an agent and sign in to it. Agents you already use on this computer keep their sign-ins.

Then, from any project folder:

```sh
pizza
```

pizzaTUI uses your running T3 Code server, or starts one. The server stays open after you quit, so agents can finish their work. To update, run the install command again.

## Build from source

You need [Bun](https://bun.sh) 1.3.14 or later and Node.js with `npx`.

```sh
git clone --depth 1 https://github.com/jace-esc/pizzatui.git
cd pizzatui
npx pnpm@12.26.0 install --filter 'pizzatui...' --ignore-scripts
./apps/tui/install.sh
```

To try the interface with a simulated agent:

```sh
cd apps/tui
bun src/ui/demo.tsx
```

## Where things are

The terminal client is in [`apps/tui`](./apps/tui). Almost everything else comes from T3 Code and is kept so that upstream updates can be merged. T3 Code's logos have been replaced here. The T3 Code name belongs to T3 Tools, Inc.; see its [trademark policy](./TRADEMARK.md).

## License

[MIT](./LICENSE). The original T3 Code source is copyright T3 Tools Inc.
