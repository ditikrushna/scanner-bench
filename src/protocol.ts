export {}

export const SCANNER_IDS = ['detect-secrets', 'gitleaks', 'bandit', 'checkov'] as const
export type ScannerId = (typeof SCANNER_IDS)[number]

export type ScanSelection = 'auto' | 'all' | ScannerId

export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info'

export type Finding = {
  id: string
  scanner: ScannerId
  severity: Severity
  rule: string
  file: string
  line: number | null
  message: string
}

export type ToolStatus = {
  id: ScannerId
  label: string
  installed: boolean
}

export type ScannerRunStatus = 'pending' | 'skipped' | 'missing' | 'running' | 'ok' | 'error'

export type ScannerRun = {
  id: ScannerId
  status: ScannerRunStatus
  findingCount: number
  error: string | null
  /** Set when the scanner finished but part of its scan did not. */
  warning?: string
}

export type FocusedWorktree = {
  id: string
  name: string
  branch: string | null
  path: string
}

export type ScanSnapshot = {
  status: 'idle' | 'running' | 'done' | 'error'
  scannedAt: number | null
  selection: ScanSelection
  worktree: FocusedWorktree | null
  tools: ToolStatus[]
  scanners: ScannerRun[]
  findings: Finding[]
  truncated: number
  error: string | null
}

declare module 'orca' {
  interface PluginRequests {
    'scan.probe': { output: ScanSnapshot }
    'scan.start': { input: { selection?: ScanSelection }; output: ScanSnapshot }
    'scan.status': { output: ScanSnapshot }
    'finding.open': { input: { id: string }; output: { opened: true } }
  }
  interface PluginPanelEvents {
    'scan.changed': ScanSnapshot
  }
}
