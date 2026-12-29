# Contributing

pizzaTUI is an unofficial terminal client built on a fork of T3 Code. It is not affiliated with T3
Tools, Inc. Please send pizzaTUI bugs and ideas here, not to the T3 Code project.

## Report a bug or suggest something

[Open an issue](https://github.com/jace-esc/pizzatui/issues). For a bug, include the output of
`pizza --version`, your Linux distribution and terminal, and the steps to reproduce it. Report
security problems privately, as described in the [security policy](.github/SECURITY.md).

pizzaTUI currently runs on Linux x64 and has been tested with Claude Code only.

## One problem

Keep each pull request to one problem. For anything larger than a small fix, open an issue first.

The app is in [`apps/tui`](apps/tui), and its [README](apps/tui/README.md) covers development. Most of
the other folders come from T3 Code; leave them alone unless pizzaTUI needs the change, so that
upstream updates stay easy to merge.

## Verification

Run the tests in `apps/tui` and say in the pull request what you ran and what you saw. Add a
screenshot if the screen changed.

## License

Contributions are under the [MIT License](LICENSE). T3's names and logos are not covered by it; see the
[trademark policy](TRADEMARK.md).
