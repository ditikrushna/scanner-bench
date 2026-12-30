import type { OrcaWorkerApi } from 'orca/worker'
import { focusedWorktree, openFindingFile, sameWorktree } from './host/worktree'
import { currentScanDeps, emptySnapshot, probeTools, runScan, scannerLabel } from './scanners/scan'
import type { ScanSelection, ScanSnapshot, ScannerRun, ToolStatus } from './protocol'

let snapshot = emptySnapshot()
let scanning = false

export default function activate(orca: OrcaWorkerApi): void {
  orca.panels.handle('scan.probe', async () => probe(orca))
  orca.panels.handle('scan.status', async () => snapshot)
  orca.panels.handle('scan.start', async ({ selection }) => startScan(orca, selection ?? snapshot.selection))
  orca.panels.handle('finding.open', async ({ id }) => openFinding(orca, id))

  orca.commands.register('scan', async () => summarize(await startScan(orca, 'auto', true)))
  orca.commands.register('refresh', async () =>
    summarize(await startScan(orca, snapshot.selection, true))
  )
}

async function probe(orca: OrcaWorkerApi): Promise<ScanSnapshot> {
  if (scanning) return snapshot
  snapshot = await readProbe(orca)
  return snapshot
}

async function readProbe(orca: OrcaWorkerApi): Promise<ScanSnapshot> {
  const tools = await probeTools(currentScanDeps())
  const focused = await focusedWorktree(orca)
  if (!sameWorktree(snapshot.worktree, focused.worktree)) {
    return emptySnapshot({
      tools,
      worktree: focused.worktree,
      error: focused.error,
      scanners: scannerRows(tools)
    })
  }

  return {
    ...snapshot,
    tools,
    worktree: focused.worktree,
    error: focused.error ?? snapshot.error,
    scanners: tools.map((tool) => refreshScannerRow(tool, snapshot.scanners))
  }
}

function scannerRows(tools: ToolStatus[]): ScannerRun[] {
  return tools.map((tool) =>
    tool.installed
      ? { id: tool.id, status: 'pending', findingCount: 0, error: null }
      : {
          id: tool.id,
          status: 'missing',
          findingCount: 0,
          error: `${tool.label} is not installed.`
        }
  )
}

function refreshScannerRow(tool: ToolStatus, previous: ScannerRun[]): ScannerRun {
  if (!tool.installed) {
    return {
      id: tool.id,
      status: 'missing',
      findingCount: 0,
      error: `${tool.label} is not installed.`
    }
  }
  const prior = previous.find((item) => item.id === tool.id)
  if (!prior || prior.status === 'missing') {
    return { id: tool.id, status: 'pending', findingCount: 0, error: null }
  }
  return prior
}

async function startScan(
  orca: OrcaWorkerApi,
  selection: ScanSelection,
  wait = false
): Promise<ScanSnapshot> {
  if (scanning) return snapshot
  scanning = true
  try {
    const probed = await readProbe(orca)
    snapshot = probed
    if (!probed.worktree) {
      snapshot = { ...probed, status: 'error', error: probed.error ?? 'No focused worktree.' }
      orca.panels.post('scan.changed', snapshot)
      scanning = false
      return snapshot
    }

    snapshot = {
      ...probed,
      status: 'running',
      selection,
      findings: [],
      truncated: 0,
      error: null
    }
    orca.panels.post('scan.changed', snapshot)

    const work = runScan({
      worktree: probed.worktree.path,
      selection,
      tools: probed.tools,
      snapshot,
      deps: currentScanDeps(),
      onUpdate: (next) => {
        snapshot = { ...next, worktree: probed.worktree }
        orca.panels.post('scan.changed', snapshot)
      }
    })
      .then((next) => {
        snapshot = { ...next, worktree: probed.worktree }
        orca.panels.post('scan.changed', snapshot)
        return snapshot
      })
      .catch((error: unknown) => {
        snapshot = {
          ...snapshot,
          status: 'error',
          error: error instanceof Error ? error.message : 'Scan failed.'
        }
        orca.panels.post('scan.changed', snapshot)
        return snapshot
      })

    if (wait) return await work
    void work.finally(() => {
      scanning = false
    })
    return snapshot
  } catch (error) {
    scanning = false
    snapshot = {
      ...snapshot,
      status: 'error',
      error: error instanceof Error ? error.message : 'Scan failed.'
    }
    orca.panels.post('scan.changed', snapshot)
    return snapshot
  } finally {
    if (wait) scanning = false
  }
}

async function openFinding(orca: OrcaWorkerApi, id: string): Promise<{ opened: true }> {
  const finding = snapshot.findings.find((item) => item.id === id)
  if (!finding) {
    throw Object.assign(new Error('That finding is no longer in the list.'), { code: 'invalid_params' })
  }
  if (!snapshot.worktree) {
    throw Object.assign(new Error('No focused worktree.'), { code: 'invalid_params' })
  }
  await openFindingFile(orca, snapshot.worktree, finding)
  return { opened: true }
}

function summarize(current: ScanSnapshot): string {
  if (current.error) return current.error
  if (current.status === 'running') return 'Scan started.'
  const missing = current.tools.filter((tool) => !tool.installed).map((tool) => tool.label)
  const count = current.findings.length + current.truncated
  const extra = missing.length > 0 ? ` Missing: ${missing.join(', ')}.` : ''
  const incomplete = current.scanners
    .filter((item) => item.status === 'error' || item.warning)
    .map((item) => ` ${scannerLabel(item.id)}: ${item.warning ?? item.error ?? 'The scanner failed.'}`)
    .join('')
  return `${count} finding${count === 1 ? '' : 's'}.${extra}${incomplete}`
}
