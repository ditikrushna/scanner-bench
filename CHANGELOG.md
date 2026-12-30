# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.1.1] - 2026-12-30

### Fixed

- detect-secrets no longer times out on worktrees with large `node_modules` trees.
- Large worktrees get a longer scanner timeout, and a timed-out scan stops child processes.
- Checkov output larger than 8 MB is parsed instead of failing as invalid JSON.
- Gitleaks still reports working-tree leaks when the Git history scan times out, and the panel says that history was not scanned.
- Findings in generated directories are skipped at any depth, for every scanner.
- Checkov findings in `.github` workflows are reported.
- The 400-finding limit is shared between scanners, so one noisy scanner no longer hides the others.
- Scanner rows update after a missing tool is installed.
- Findings clear when the focused worktree changes.
- Checkov findings with line 0 open the file without a fake line number.
- The focused worktree is resolved on Orca 1.4.248, where `workspace.readContext` has no workspace id.

### Changed

- Source is grouped into `src/host`, `src/scanners`, and `src/findings`.

## [0.1.0] - 2026-12-29

### Added

- Scanner bench panel for the focused local worktree.
- detect-secrets, Gitleaks, Bandit, and Checkov runs through the installed CLIs.
- Findings list with scanner, severity, rule, file, line, and message.
- Open a finding in Orca at the reported line when possible.
- Scan and Refresh commands.
