# Contributing

Thanks for helping with Scanner bench. This plugin runs installed scanners on the focused worktree and lists the findings.

## Requirements

- [Orca](https://orca.dev) 1.4.248 or newer
- Node.js 20.6 or newer
- Git

On Linux the CLI is `orca-ide`. This repository’s npm scripts pick `orca` or `orca-ide` for you. You can also set `ORCA_CLI_COMMAND`.

## Setup

```sh
git clone https://github.com/ditikrushna/scanner-bench.git
cd scanner-bench
npm ci --ignore-scripts
npm run types
```

`npm run types` writes Orca’s plugin typings into `.orca/types/`. That folder is generated and gitignored.

## Checks

```sh
npm run validate
npm run check
npm test
npm run typecheck
```

Or run the same set with `npm run ci`. Run `npm run inspect` on a clean checkout before `npm ci`: inspect refuses the symbolic links npm creates in `node_modules/`.

## Project layout

| Path | Role |
| --- | --- |
| `orca-plugin.json` | Manifest, panel, commands, and capabilities |
| `src/panel.tsx` | Sidebar UI |
| `src/worker.ts` | Focused worktree lookup, scan, and file open |
| `src/scan.ts` | Scanner CLI commands |
| `src/parse.ts` | Normalize scanner JSON into findings |
| `src/protocol.ts` | Panel and worker request types |

Keep panel and worker messages in `src/protocol.ts`. Prefer fixture JSON in tests so the suite does not need the scanner binaries.

## Scope

The current plugin:

- Scans the focused local worktree
- Runs detect-secrets, Gitleaks, Bandit, or Checkov when those CLIs are installed
- Opens the file for a finding

It does not scan every worktree, auto-scan when an agent finishes, install scanner binaries, or change files.
