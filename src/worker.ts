import { access } from 'node:fs/promises'
import type { OrcaWorkerApi } from 'orca/worker'
import { runOrcaJson } from './orca-cli'
import { resolveWorktreeFile } from './paths'
import { currentScanDeps, emptySnapshot, probeTools, runScan } from './scan'
import type { Finding, FocusedWorktree, ScanSelection, ScanSnapshot } from './protocol'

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
  const tools = await probeTools(currentScanDeps())
  const focused = await focusedWorktree(orca)
  snapshot = {
    ...snapshot,
    tools,
    worktree: focused.worktree,
    error: focused.error,
    scanners: tools.map((tool) => ({
      id: tool.id,
      status: tool.installed ? snapshot.scanners.find((item) => item.id === tool.id)?.status ?? 'pending' : 'missing',
      findingCount: snapshot.scanners.find((item) => item.id === tool.id)?.findingCount ?? 0,
      error: tool.installed ? snapshot.scanners.find((item) => item.id === tool.id)?.error ?? null : `${tool.label} is not installed.`
    }))
  }
  return snapshot
}

async function startScan(
  orca: OrcaWorkerApi,
  selection: ScanSelection,
  wait = false
): Promise<ScanSnapshot> {
  if (scanning) return snapshot
  scanning = true
  try {
    const probed = await probe(orca)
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
  await openFile(orca, snapshot.worktree, finding)
  return { opened: true }
}

async function openFile(
  orca: OrcaWorkerApi,
  worktree: FocusedWorktree,
  finding: Finding
): Promise<void> {
  const absolute = resolveWorktreeFile(worktree.path, finding.file)
  if (!absolute) {
    throw Object.assign(new Error('That file is outside the focused worktree.'), {
      code: 'invalid_params'
    })
  }
  try {
    await access(absolute)
  } catch {
    throw Object.assign(new Error('That file is not in the current worktree.'), {
      code: 'invalid_params'
    })
  }

  const args = ['file', 'open', finding.file, '--worktree', `path:${worktree.path}`, '--focus']
  if (finding.line && finding.line > 0) args.push('--line', String(finding.line))
  try {
    await runOrcaJson(args)
    return
  } catch {
    await orca.host.call('workspace.open', { workspaceId: worktree.id })
    await orca.host.call('editor.open', { workspaceId: worktree.id, path: finding.file })
  }
}

async function focusedWorktree(
  orca: OrcaWorkerApi
): Promise<{ worktree: FocusedWorktree | null; error: string | null }> {
  const context = await orca.host.call('workspace.readContext')
  if (!context?.workspaceId) {
    return { worktree: null, error: 'Focus a local worktree, then scan.' }
  }
  const listed = await orca.host.call('workspace.list')
  const workspace = listed.workspaces.find((item) => item.id === context.workspaceId)
  if (!workspace) {
    return { worktree: null, error: 'The focused worktree is no longer open in Orca.' }
  }
  if (workspace.hostId && workspace.hostId !== 'local') {
    return { worktree: null, error: 'Scanner bench v1 scans the focused local worktree.' }
  }
  return {
    worktree: {
      id: workspace.id,
      name: workspace.name,
      branch: workspace.branch,
      path: workspace.path
    },
    error: null
  }
}

function summarize(current: ScanSnapshot): string {
  if (current.error) return current.error
  if (current.status === 'running') return 'Scan started.'
  const missing = current.tools.filter((tool) => !tool.installed).map((tool) => tool.label)
  const count = current.findings.length
  const extra = missing.length > 0 ? ` Missing: ${missing.join(', ')}.` : ''
  return `${count} finding${count === 1 ? '' : 's'}.${extra}`
}
