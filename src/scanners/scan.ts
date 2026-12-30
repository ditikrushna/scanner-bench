import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { capFindings, extractJson } from '../findings/model'
import { parseScannerOutput } from '../findings/parse'
import {
  SCANNER_IDS,
  type Finding,
  type ScanSelection,
  type ScannerId,
  type ScannerRun,
  type ScanSnapshot,
  type ToolStatus
} from '../protocol'
import { resolveBinary, type BinaryResolver } from './binaries'
import { detectFileHints, type FileHints } from './hints'
import { commandFailed, runCommand, type CommandRunner } from './run'
import {
  banditArgs,
  checkovSkipArgs,
  detectSecretsArgs,
  detectSecretsFallbackArgs,
  isSkippedFile
} from './skip'

export type ScanDeps = {
  resolveBinary: BinaryResolver
  run: CommandRunner
  fileHints: (root: string) => Promise<FileHints>
  hasGit: (root: string) => Promise<boolean>
}

type ScannerResult = { findings: Finding[]; warning?: string }

const LABELS: Record<ScannerId, string> = {
  'detect-secrets': 'detect-secrets',
  gitleaks: 'Gitleaks',
  bandit: 'Bandit',
  checkov: 'Checkov'
}

const TIMEOUTS: Record<ScannerId, number> = {
  'detect-secrets': 180_000,
  gitleaks: 180_000,
  bandit: 120_000,
  checkov: 180_000
}

export const defaultScanDeps: ScanDeps = {
  resolveBinary,
  run: runCommand,
  fileHints: detectFileHints,
  hasGit
}

let activeDeps: ScanDeps = defaultScanDeps

export function setScanDeps(next: ScanDeps): void {
  activeDeps = next
}

export function resetScanDeps(): void {
  activeDeps = defaultScanDeps
}

export function currentScanDeps(): ScanDeps {
  return activeDeps
}

export function scannerLabel(id: ScannerId): string {
  return LABELS[id]
}

export async function probeTools(deps: ScanDeps = currentScanDeps()): Promise<ToolStatus[]> {
  const tools: ToolStatus[] = []
  for (const id of SCANNER_IDS) {
    tools.push({
      id,
      label: LABELS[id],
      installed: Boolean(await deps.resolveBinary(id))
    })
  }
  return tools
}

export function emptySnapshot(partial: Partial<ScanSnapshot> = {}): ScanSnapshot {
  return {
    status: 'idle',
    scannedAt: null,
    selection: 'auto',
    worktree: null,
    tools: SCANNER_IDS.map((id) => ({ id, label: LABELS[id], installed: false })),
    scanners: SCANNER_IDS.map((id) => ({
      id,
      status: 'pending',
      findingCount: 0,
      error: null
    })),
    findings: [],
    truncated: 0,
    error: null,
    ...partial
  }
}

export async function chooseScanners(
  selection: ScanSelection,
  worktree: string,
  tools: ToolStatus[],
  deps: ScanDeps
): Promise<ScannerId[]> {
  if (selection !== 'auto' && selection !== 'all') {
    return tools.find((tool) => tool.id === selection)?.installed ? [selection] : []
  }
  if (selection === 'all') {
    return SCANNER_IDS.filter((id) => tools.find((tool) => tool.id === id)?.installed)
  }
  const hints = await deps.fileHints(worktree)
  const chosen: ScannerId[] = ['detect-secrets', 'gitleaks']
  if (hints.python) chosen.push('bandit')
  if (hints.iac) chosen.push('checkov')
  return chosen.filter((id) => tools.find((tool) => tool.id === id)?.installed)
}

export async function runScan(options: {
  worktree: string
  selection: ScanSelection
  tools: ToolStatus[]
  snapshot: ScanSnapshot
  deps?: ScanDeps
  onUpdate?: (snapshot: ScanSnapshot) => void
}): Promise<ScanSnapshot> {
  const deps = options.deps ?? currentScanDeps()
  const chosen = await chooseScanners(options.selection, options.worktree, options.tools, deps)
  let findings: Finding[] = []
  const scanners: ScannerRun[] = SCANNER_IDS.map((id) => {
    const tool = options.tools.find((item) => item.id === id)
    if (!tool?.installed) {
      return { id, status: 'missing', findingCount: 0, error: `${LABELS[id]} is not installed.` }
    }
    if (!chosen.includes(id)) {
      return { id, status: 'skipped', findingCount: 0, error: null }
    }
    return { id, status: 'pending', findingCount: 0, error: null }
  })

  let snapshot: ScanSnapshot = {
    ...options.snapshot,
    status: 'running',
    selection: options.selection,
    tools: options.tools,
    scanners,
    findings: [],
    truncated: 0,
    error: null
  }
  options.onUpdate?.(snapshot)

  for (const id of chosen) {
    scanners.splice(
      scanners.findIndex((item) => item.id === id),
      1,
      { id, status: 'running', findingCount: 0, error: null }
    )
    snapshot = { ...snapshot, scanners: [...scanners] }
    options.onUpdate?.(snapshot)

    try {
      const result = await runScanner(id, options.worktree, deps)
      const kept = result.findings.filter((item) => !isSkippedFile(item.file))
      findings = findings.concat(kept)
      scanners.splice(
        scanners.findIndex((item) => item.id === id),
        1,
        {
          id,
          status: 'ok',
          findingCount: kept.length,
          error: null,
          ...(result.warning ? { warning: result.warning } : {})
        }
      )
    } catch (error) {
      scanners.splice(
        scanners.findIndex((item) => item.id === id),
        1,
        {
          id,
          status: 'error',
          findingCount: 0,
          error: error instanceof Error ? error.message : `${LABELS[id]} failed.`
        }
      )
    }

    const capped = capFindings(findings)
    snapshot = {
      ...snapshot,
      scanners: [...scanners],
      findings: capped.findings,
      truncated: capped.truncated
    }
    options.onUpdate?.(snapshot)
  }

  const failed = scanners.filter((item) => item.status === 'error')
  const ran = scanners.filter((item) => item.status === 'ok' || item.status === 'error')
  snapshot = {
    ...snapshot,
    status: failed.length > 0 && ran.every((item) => item.status === 'error') ? 'error' : 'done',
    scannedAt: Date.now(),
    error:
      failed.length > 0 && ran.every((item) => item.status === 'error')
        ? failed.map((item) => item.error).filter(Boolean).join(' ')
        : null
  }
  options.onUpdate?.(snapshot)
  return snapshot
}

async function runScanner(id: ScannerId, worktree: string, deps: ScanDeps): Promise<ScannerResult> {
  const bin = await deps.resolveBinary(id)
  if (!bin) throw new Error(`${LABELS[id]} is not installed.`)
  if (id === 'detect-secrets') return { findings: await runDetectSecrets(bin, worktree, deps) }
  if (id === 'gitleaks') return runGitleaks(bin, worktree, deps)
  if (id === 'bandit') return { findings: await runBandit(bin, worktree, deps) }
  return { findings: await runCheckov(bin, worktree, deps) }
}

async function runDetectSecrets(bin: string, worktree: string, deps: ScanDeps): Promise<Finding[]> {
  let result = await deps.run(bin, detectSecretsArgs(), {
    cwd: worktree,
    timeoutMs: TIMEOUTS['detect-secrets']
  })
  if (commandFailed(result, [0]) && /all-files|exclude-files|no-verify|unrecognized|unknown/i.test(result.stderr)) {
    result = await deps.run(bin, detectSecretsFallbackArgs(), {
      cwd: worktree,
      timeoutMs: TIMEOUTS['detect-secrets']
    })
  }
  const failed = commandFailed(result, [0])
  if (failed) throw new Error(failed)
  return parseScannerOutput('detect-secrets', extractJson(result.stdout), worktree)
}

async function runGitleaks(bin: string, worktree: string, deps: ScanDeps): Promise<ScannerResult> {
  const modern = await isModernGitleaks(bin, worktree, deps)
  const findings: Finding[] = []
  let warning: string | undefined
  findings.push(
    ...(await runGitleaksReport(
      bin,
      worktree,
      deps,
      modern
        ? ['dir', worktree, '--redact', '--no-banner', '--report-format', 'json']
        : ['detect', '--source', worktree, '--no-git', '--redact', '--report-format', 'json']
    ))
  )
  if (await deps.hasGit(worktree)) {
    try {
      findings.push(
        ...(await runGitleaksReport(
          bin,
          worktree,
          deps,
          modern
            ? ['git', worktree, '--redact', '--no-banner', '--report-format', 'json']
            : ['detect', '--source', worktree, '--redact', '--report-format', 'json']
        ))
      )
    } catch (error) {
      // Keep the working-tree findings, and say that history is not covered.
      const reason = error instanceof Error ? error.message : 'The scan failed.'
      warning = `Git history was not scanned. ${reason}`
    }
  }
  return { findings: dedupeGitleaks(findings), warning }
}

async function runGitleaksReport(
  bin: string,
  worktree: string,
  deps: ScanDeps,
  args: string[]
): Promise<Finding[]> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'scanner-bench-'))
  const reportPath = path.join(dir, 'gitleaks.json')
  try {
    let result = await deps.run(bin, [...args, '--report-path', reportPath, '--exit-code', '0'], {
      cwd: worktree,
      timeoutMs: TIMEOUTS.gitleaks
    })
    if (commandFailed(result, [0, 1]) && /exit-code|unrecognized|unknown|no-banner/i.test(result.stderr)) {
      result = await deps.run(
        bin,
        [...args.filter((arg) => arg !== '--no-banner'), '--report-path', reportPath],
        { cwd: worktree, timeoutMs: TIMEOUTS.gitleaks }
      )
    }
    const failed = commandFailed(result, [0, 1])
    if (failed) throw new Error(failed)
    const text = await readReport(reportPath, result.stdout)
    if (!text.trim()) return []
    return parseScannerOutput('gitleaks', extractJson(text), worktree)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

async function runBandit(bin: string, worktree: string, deps: ScanDeps): Promise<Finding[]> {
  let result = await deps.run(bin, banditArgs(), {
    cwd: worktree,
    timeoutMs: TIMEOUTS.bandit
  })
  if (commandFailed(result, [0, 1]) && /exclude|unrecognized|unknown/i.test(`${result.stderr}\n${result.stdout}`)) {
    result = await deps.run(bin, ['-r', '.', '-f', 'json', '-q'], {
      cwd: worktree,
      timeoutMs: TIMEOUTS.bandit
    })
  }
  const failed = commandFailed(result, [0, 1])
  if (failed) throw new Error(failed)
  return parseScannerOutput('bandit', extractJson(result.stdout || '{"results":[]}'), worktree)
}

async function runCheckov(bin: string, worktree: string, deps: ScanDeps): Promise<Finding[]> {
  const env = {
    ...process.env,
    CKV_SKIP_PACKAGE_UPDATE_CHECK: 'True',
    BC_SKIP_MAPPING: 'TRUE'
  }
  const preferred = [
    '-d',
    '.',
    '-o',
    'json',
    '--quiet',
    '--compact',
    '--soft-fail',
    '--skip-download',
    '--skip-results-upload',
    '--download-external-modules',
    'false',
    ...checkovSkipArgs()
  ]
  let result = await deps.run(bin, preferred, {
    cwd: worktree,
    timeoutMs: TIMEOUTS.checkov,
    env
  })
  if (commandFailed(result, [0, 1]) && /unrecognized|unknown|no such option/i.test(`${result.stderr}\n${result.stdout}`)) {
    result = await deps.run(bin, ['-d', '.', '-o', 'json', '--quiet', '--soft-fail'], {
      cwd: worktree,
      timeoutMs: TIMEOUTS.checkov,
      env
    })
  }
  const failed = commandFailed(result, [0, 1])
  if (failed) throw new Error(failed)
  const text = result.stdout.trim() || '{"results":{"failed_checks":[]}}'
  return parseScannerOutput('checkov', extractJson(text), worktree)
}

async function isModernGitleaks(bin: string, worktree: string, deps: ScanDeps): Promise<boolean> {
  const result = await deps.run(bin, ['dir', '--help'], { cwd: worktree, timeoutMs: 8000 })
  return !result.timedOut && (result.code === 0 || /scan a directory/i.test(`${result.stdout}\n${result.stderr}`))
}

async function readReport(reportPath: string, stdout: string): Promise<string> {
  try {
    return await readFile(reportPath, 'utf8')
  } catch {
    return stdout
  }
}

function dedupeGitleaks(findings: Finding[]): Finding[] {
  const seen = new Set<string>()
  const unique: Finding[] = []
  for (const finding of findings) {
    const key = `${finding.file}:${finding.line ?? 0}:${finding.rule}`
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(finding)
  }
  return unique
}

async function hasGit(root: string): Promise<boolean> {
  try {
    const info = await stat(path.join(root, '.git'))
    return info.isDirectory() || info.isFile()
  } catch {
    return false
  }
}
