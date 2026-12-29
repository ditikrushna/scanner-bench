import { access } from 'node:fs/promises'
import type { OrcaWorkerApi } from 'orca/worker'
import { resolveWorktreeFile } from '../findings/paths'
import type { Finding, FocusedWorktree } from '../protocol'
import { runOrcaJson } from './orca-cli'

export async function focusedWorktree(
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

export async function openFindingFile(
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

export function sameWorktree(
  left: FocusedWorktree | null,
  right: FocusedWorktree | null
): boolean {
  if (!left && !right) return true
  if (!left || !right) return false
  return left.id === right.id && left.path === right.path
}
