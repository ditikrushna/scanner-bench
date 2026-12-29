import { assert, test } from 'orca/testing'
import { matchFocusedWorkspace } from './worktree'

const local = {
  id: 'ws-app',
  name: 'app',
  branch: 'feature/scan',
  path: '/tmp/app',
  hostId: 'local'
}

const other = {
  id: 'ws-other',
  name: 'other',
  branch: 'main',
  path: '/tmp/other',
  hostId: 'local'
}

test('matches the focused worktree by id when the host provides one', async () => {
  const matched = matchFocusedWorkspace([local, other], {
    workspaceId: 'ws-other',
    branch: 'feature/scan',
    displayName: 'app'
  })
  assert.equal(matched?.id, 'ws-other')
})

test('matches the focused worktree by name and branch when the host has no workspace id', async () => {
  const matched = matchFocusedWorkspace([local, other], {
    branch: 'feature/scan',
    displayName: 'app'
  })
  assert.equal(matched?.id, 'ws-app')
  assert.equal(matched?.path, '/tmp/app')
})
