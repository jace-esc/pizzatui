# pizzaTUI

An unofficial terminal client for [T3 Code](https://github.com/pingdotgg/t3code) servers. It drives the coding agents you already have installed and signed in to, such as Claude Code and Codex, through your own T3 Code server. Threads you start here also show up in the T3 Code apps connected to that server.

pizzaTUI is an unofficial fork based on the T3 Code source code. It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc.

**Status:** early prototype.

## Run from source

You need [Bun](https://bun.sh) 1.3.14 or later, and Node.js with `npx`. Type `/login` in the app to set up an agent.

```sh
npx pnpm@12.26.0 install --filter 'pizzatui...' --ignore-scripts
bun apps/tui/src/main.tsx [folder]   # run from source
./apps/tui/install.sh                # or install the `pizza` command
```

pizzaTUI connects to your running T3 Code server. If none is running, it starts one that stays open after you quit, so agents can finish their work. Set `T3CODE_HOME` to use a different T3 Code data folder.

## License

MIT. See the [license](../../LICENSE) and T3 Tools' [trademark policy](../../TRADEMARK.md).
