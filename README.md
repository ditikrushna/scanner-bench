# Scanner bench

An Orca plugin that runs detect-secrets, Gitleaks, Bandit, or Checkov on the current worktree and shows findings in a panel.

Use it after an agent changes a branch, before commit or pull request. Click a finding to open the file that failed.

## Scanners

| Scanner | What it checks |
| --- | --- |
| detect-secrets | Secrets and high-entropy strings in the tree |
| Gitleaks | Secret leaks in the working tree and Git history |
| Bandit | Python security issues |
| Checkov | Terraform, CloudFormation, Kubernetes, Dockerfiles, and other IaC |

Scanner bench calls the real CLI tools already installed on the machine. It does not ship a homemade scanner. A missing tool is reported in the panel. Findings in generated directories such as `node_modules`, `.venv`, `dist`, `build`, and `vendor` are left out, at any depth. The panel lists up to 400 findings, shared between the scanners, and says when part of a scan did not finish. detect-secrets runs with `--no-verify` so a scan stays on the local worktree.

## Requirements

- Orca 1.4.248 or newer
- A local worktree focused in Orca
- One or more of: `detect-secrets`, `gitleaks`, `bandit`, `checkov` on `PATH`

The plugin scans only the focused local worktree. It does not auto-fix, block commits, upload source, or send telemetry.

## Install

```sh
orca plugin install ditikrushna/scanner-bench
```

On Linux, use `orca-ide` in place of `orca`.

Approve the requested access, then open **Scanner bench** in the right sidebar. Run **Scan**, or use **Scanner bench: Scan** from the command palette.

## Develop

```sh
npm ci --ignore-scripts
npm run types
npm run ci
npm run dev
```

`npm run types` writes plugin typings into `.orca/types/`. `npm run dev` asks for approval the first time. The worker runs the installed scanner CLIs and `orca file open` for the selected finding.

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, checks, and pull request notes.

## License

MIT
