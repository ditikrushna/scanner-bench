import { defineCheck } from 'orca/testing'

const worktree = {
  id: 'ws-app',
  kind: 'worktree' as const,
  name: 'app',
  path: '/tmp/scanner-bench-app',
  branch: 'main',
  hostId: 'local'
}

export default defineCheck({
  live: {
    results: {
      'workspace.readContext': {
        workspaceId: worktree.id,
        branch: worktree.branch,
        displayName: worktree.name,
        terminals: []
      },
      'workspace.list': { workspaces: [worktree], truncated: false },
      'workspace.open': { opened: true },
      'editor.open': { opened: true }
    }
  }
})
