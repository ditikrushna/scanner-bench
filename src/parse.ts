import { asNumber, asRecord, asString, findingId, normalizeSeverity } from './findings'
import { toWorktreeRelative } from './paths'
import type { Finding, ScannerId } from './protocol'

export function parseDetectSecrets(payload: unknown, worktree: string): Finding[] {
  const root = asRecord(payload)
  const results = asRecord(root?.results)
  if (!results) return []
  const findings: Finding[] = []
  for (const [filename, entries] of Object.entries(results)) {
    if (!Array.isArray(entries)) continue
    for (const entry of entries) {
      const item = asRecord(entry)
      if (!item) continue
      const file = toWorktreeRelative(worktree, asString(item.filename) ?? filename)
      if (!file) continue
      const rule = asString(item.type) ?? 'secret'
      const line = asNumber(item.line_number)
      findings.push({
        id: findingId('detect-secrets', file, line, rule, findings.length),
        scanner: 'detect-secrets',
        severity: 'high',
        rule,
        file,
        line,
        message: rule
      })
    }
  }
  return findings
}

export function parseGitleaks(payload: unknown, worktree: string): Finding[] {
  if (!Array.isArray(payload)) return []
  const findings: Finding[] = []
  for (const entry of payload) {
    const item = asRecord(entry)
    if (!item) continue
    const reported = asString(item.File) ?? asString(item.file)
    if (!reported) continue
    const file = toWorktreeRelative(worktree, reported)
    if (!file) continue
    const rule = asString(item.RuleID) ?? asString(item.ruleID) ?? 'secret'
    const line = asNumber(item.StartLine) ?? asNumber(item.startLine)
    const message = asString(item.Description) ?? asString(item.description) ?? rule
    findings.push({
      id: findingId('gitleaks', file, line, rule, findings.length),
      scanner: 'gitleaks',
      severity: 'high',
      rule,
      file,
      line,
      message
    })
  }
  return findings
}

export function parseBandit(payload: unknown, worktree: string): Finding[] {
  const root = asRecord(payload)
  const results = Array.isArray(root?.results) ? root.results : []
  const findings: Finding[] = []
  for (const entry of results) {
    const item = asRecord(entry)
    if (!item) continue
    const reported = asString(item.filename)
    if (!reported) continue
    const file = toWorktreeRelative(worktree, reported)
    if (!file) continue
    const rule = asString(item.test_id) ?? 'bandit'
    const line = asNumber(item.line_number)
    const message = asString(item.issue_text) ?? rule
    findings.push({
      id: findingId('bandit', file, line, rule, findings.length),
      scanner: 'bandit',
      severity: normalizeSeverity(item.issue_severity, 'medium'),
      rule,
      file,
      line,
      message
    })
  }
  return findings
}

export function parseCheckov(payload: unknown, worktree: string): Finding[] {
  const reports = Array.isArray(payload) ? payload : [payload]
  const findings: Finding[] = []
  for (const report of reports) {
    const root = asRecord(report)
    const results = asRecord(root?.results)
    const failed = Array.isArray(results?.failed_checks) ? results.failed_checks : []
    for (const entry of failed) {
      const item = asRecord(entry)
      if (!item) continue
      const reported = asString(item.file_path) ?? asString(item.repo_file_path)
      if (!reported) continue
      const file = toWorktreeRelative(worktree, reported)
      if (!file) continue
      const rule = asString(item.check_id) ?? 'checkov'
      const range = Array.isArray(item.file_line_range) ? item.file_line_range : []
      const line = asNumber(range[0])
      const message = asString(item.check_name) ?? rule
      findings.push({
        id: findingId('checkov', file, line && line > 0 ? line : null, rule, findings.length),
        scanner: 'checkov',
        severity: normalizeSeverity(item.severity, 'medium'),
        rule,
        file,
        line: line && line > 0 ? line : null,
        message
      })
    }
  }
  return findings
}

export function parseScannerOutput(scanner: ScannerId, payload: unknown, worktree: string): Finding[] {
  if (scanner === 'detect-secrets') return parseDetectSecrets(payload, worktree)
  if (scanner === 'gitleaks') return parseGitleaks(payload, worktree)
  if (scanner === 'bandit') return parseBandit(payload, worktree)
  return parseCheckov(payload, worktree)
}
