import type { Finding, ScannerId, Severity } from '../protocol'

export const FINDING_LIMIT = 400

const SEVERITY_RANK: Record<Severity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  info: 4
}

export function normalizeSeverity(value: unknown, fallback: Severity): Severity {
  if (typeof value !== 'string' || value.trim() === '') return fallback
  const key = value.trim().toLowerCase()
  if (key === 'critical' || key === 'high' || key === 'medium' || key === 'low' || key === 'info') {
    return key
  }
  if (key === 'undefined' || key === 'unknown') return 'info'
  return fallback
}

export function findingId(
  scanner: ScannerId,
  file: string,
  line: number | null,
  rule: string,
  index: number
): string {
  return `${scanner}:${file}:${line ?? 0}:${rule}:${index}`
}

export function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort((left, right) => {
    const severity = SEVERITY_RANK[left.severity] - SEVERITY_RANK[right.severity]
    if (severity !== 0) return severity
    const file = left.file.localeCompare(right.file)
    if (file !== 0) return file
    return (left.line ?? 0) - (right.line ?? 0)
  })
}

/** Shares the limit between scanners, so one noisy scanner cannot hide the others. */
export function capFindings(
  findings: Finding[],
  limit = FINDING_LIMIT
): { findings: Finding[]; truncated: number } {
  const sorted = sortFindings(findings)
  if (sorted.length <= limit) return { findings: sorted, truncated: 0 }

  const groups = new Map<ScannerId, Finding[]>()
  for (const finding of sorted) {
    const group = groups.get(finding.scanner)
    if (group) group.push(finding)
    else groups.set(finding.scanner, [finding])
  }

  // Smallest group first: what it leaves unused goes to the larger ones.
  const bySize = [...groups.values()].sort((left, right) => left.length - right.length)
  const kept: Finding[] = []
  bySize.forEach((group, index) => {
    const share = Math.ceil((limit - kept.length) / (bySize.length - index))
    kept.push(...group.slice(0, share))
  })
  return { findings: sortFindings(kept), truncated: sorted.length - kept.length }
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

export function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null
}

export function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

export function asLine(value: unknown): number | null {
  const line = asNumber(value)
  return line !== null && line > 0 ? line : null
}

export function extractJson(text: string): unknown {
  const trimmed = text.trim()
  if (!trimmed) throw new Error('Scanner produced no JSON output.')
  try {
    return JSON.parse(trimmed) as unknown
  } catch {
    const objectAt = trimmed.indexOf('{')
    const arrayAt = trimmed.indexOf('[')
    const start =
      objectAt === -1 ? arrayAt : arrayAt === -1 ? objectAt : Math.min(objectAt, arrayAt)
    if (start < 0) throw new Error('Scanner output was not JSON.')
    return JSON.parse(trimmed.slice(start)) as unknown
  }
}
