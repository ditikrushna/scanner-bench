import path from 'node:path'

export function isInsideWorktree(worktree: string, candidate: string): boolean {
  const root = path.resolve(worktree)
  const resolved = path.resolve(candidate)
  const relative = path.relative(root, resolved)
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}

export function toWorktreeRelative(worktree: string, reported: string): string | null {
  const trimmed = reported.trim()
  if (!trimmed) return null

  const candidates: string[] = []
  if (path.isAbsolute(trimmed)) candidates.push(trimmed)
  candidates.push(path.resolve(worktree, trimmed.replace(/^[/\\]+/, '')))
  if (!path.isAbsolute(trimmed)) candidates.push(path.resolve(worktree, trimmed))

  for (const candidate of candidates) {
    if (!isInsideWorktree(worktree, candidate)) continue
    const relative = path.relative(path.resolve(worktree), path.resolve(candidate))
    if (!relative || relative.startsWith('..')) continue
    return relative.split(path.sep).join('/')
  }
  return null
}

export function resolveWorktreeFile(worktree: string, relativeFile: string): string | null {
  const resolved = path.resolve(worktree, relativeFile)
  return isInsideWorktree(worktree, resolved) ? resolved : null
}
