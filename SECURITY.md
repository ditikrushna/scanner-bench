# Security policy

Scanner bench is a trusted-worker Orca plugin. After a person approves it, the worker can run local scanner processes and open files in the focused worktree.

## Supported versions

| Version | Supported |
| ------- | --------- |
| 0.1.x   | Yes       |

## Reporting a vulnerability

Please report security issues privately. Do not open a public GitHub issue.

Use [GitHub private vulnerability reporting](https://github.com/ditikrushna/scanner-bench/security/advisories/new).

Include the plugin version, Orca version, steps to reproduce, and the impact you observed.

## Scope

Reports are in scope when they involve this plugin’s code, manifest, capabilities, or the way it invokes scanner CLIs.

Out of scope:

- Vulnerabilities in Orca itself
- Findings produced by detect-secrets, Gitleaks, Bandit, or Checkov
- Issues that require a person to approve a malicious plugin they wrote
