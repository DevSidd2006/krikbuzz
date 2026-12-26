# Install or update the Mo CLI

On Windows Server 2016, don't install `qa`: its Bun binary doesn't run there.
Use `npx.cmd --yes @momentic/qa-node` as the launcher instead.

If the project lists `qa` in `package.json`, run that pinned version through
the project's package manager, such as `npx qa`, instead of installing it.

Elsewhere, if `qa` is missing, install the latest release without asking:

```bash
npm install -g qa@latest
```

Run `qa version` to confirm the install, then tell the user which version you
installed. Do not run an unversioned `npx -y qa` instead of installing.

If npm is unavailable, install the standalone release and tell the user:

```bash
curl -fsSL https://cli.momentic.ai/qa | sh
```

Add `$HOME/.local/bin` to `PATH` if needed, then run `qa version`.

Unless you just installed `qa`, run `qa version` with the selected launcher
before each Mo CLI task. It prints the installed version and checks for
updates. If a newer version is available,
recommend upgrading and ask for approval first, because an upgrade changes a
version the user or project chose, such as a project pin or lockfile.
For an approved update, use `qa upgrade` for a standalone install,
`npm install -g qa@latest` for a global npm install, or the project's package
manager for a project-local dependency. Rerun `qa version` with the same
launcher, then use the confirmed version for the task. If the user declines,
use the current version.

If only the older `mo` command exists, ask before running `mo upgrade`, then
check `qa version`. If `qa` is still missing, install it as described above.

Read [Authentication](authentication.md) when signing in for the first time.

`qa logout` removes the saved login, not a provisioned `MOMENTIC_API_KEY`.
For CLI diagnostics, global `--log-level` accepts `debug`, `info`, `warn`, or
`error`.

Install this CLI-only skill with `qa skills`. In an interactive terminal,
`qa skills` prompts you to choose agents. To target an agent directly, use
`-y` and `--target`:

```bash
qa skills -y --target claude-code
qa skills -y --target codex
```

Run `qa login` for a standalone install. For an npm install, use the documented
launcher selected for this environment followed by `login`. On Windows Server
2016, use `npx.cmd --yes @momentic/qa-node login`.
