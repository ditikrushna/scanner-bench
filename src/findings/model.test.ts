import { assert, test } from 'orca/testing'
import type { Finding, ScannerId, Severity } from '../protocol'
import { capFindings } from './model'

function findingsFor(scanner: ScannerId, severity: Severity, count: number): Finding[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `${scanner}:${index}`,
    scanner,
    severity,
    rule: 'rule',
    file: `file-${index}`,
    line: 1,
    message: 'message'
  }))
}

function countOf(findings: Finding[], scanner: ScannerId): number {
  return findings.filter((item) => item.scanner === scanner).length
}

test('keeps findings from quiet scanners when a noisy one passes the limit', () => {
  const capped = capFindings([
    ...findingsFor('detect-secrets', 'high', 452),
    ...findingsFor('bandit', 'low', 14),
    ...findingsFor('checkov', 'medium', 6)
  ])
  assert.equal(capped.findings.length, 400)
  assert.equal(capped.truncated, 72)
  assert.equal(countOf(capped.findings, 'bandit'), 14)
  assert.equal(countOf(capped.findings, 'checkov'), 6)
  assert.equal(countOf(capped.findings, 'detect-secrets'), 380)
})

test('splits the limit evenly between noisy scanners', () => {
  const capped = capFindings(
    [...findingsFor('detect-secrets', 'high', 50), ...findingsFor('bandit', 'low', 50)],
    11
  )
  assert.equal(capped.findings.length, 11)
  assert.equal(countOf(capped.findings, 'bandit') >= 5, true)
  assert.equal(countOf(capped.findings, 'detect-secrets') >= 5, true)
})
