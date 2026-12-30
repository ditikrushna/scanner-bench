import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'
import type { ScanSnapshot } from './protocol'

const idle: ScanSnapshot = {
  status: 'idle',
  scannedAt: null,
  selection: 'auto',
  worktree: {
    id: 'ws-app',
    name: 'app',
    branch: 'feature/scan',
    path: '/tmp/app'
  },
  tools: [
    { id: 'detect-secrets', label: 'detect-secrets', installed: true },
    { id: 'gitleaks', label: 'Gitleaks', installed: false },
    { id: 'bandit', label: 'Bandit', installed: true },
    { id: 'checkov', label: 'Checkov', installed: true }
  ],
  scanners: [
    { id: 'detect-secrets', status: 'pending', findingCount: 0, error: null },
    { id: 'gitleaks', status: 'missing', findingCount: 0, error: 'Gitleaks is not installed.' },
    { id: 'bandit', status: 'pending', findingCount: 0, error: null },
    { id: 'checkov', status: 'pending', findingCount: 0, error: null }
  ],
  findings: [],
  truncated: 0,
  error: null
}

const filled: ScanSnapshot = {
  ...idle,
  status: 'done',
  scannedAt: 1,
  findings: [
    {
      id: 'bandit:app/run.py:2:B605:0',
      scanner: 'bandit',
      severity: 'high',
      rule: 'B605',
      file: 'app/run.py',
      line: 2,
      message: 'Starting a process with a shell'
    }
  ]
}

test('shows missing tools and opens a finding from the table', async () => {
  let opened: { id: string } | null = null
  const host = mockHost({
    requests: {
      'scan.probe': () => filled,
      'finding.open': (input) => {
        opened = input
        return { opened: true }
      }
    }
  })
  const view = await mount(panel, { host })
  assert.equal(Boolean(view.find({ text: /Gitleaks missing/ })), true)
  assert.equal(view.rowsOf({ label: 'Findings' }).length, 1)
  await view.activateRow({ label: 'Findings' }, 'bandit:app/run.py:2:B605:0')
  assert.deepEqual(opened, { id: 'bandit:app/run.py:2:B605:0' })
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('shows the ready state before the first scan', async () => {
  const host = mockHost({
    requests: {
      'scan.probe': () => idle
    }
  })
  const view = await mount(panel, { host })
  assert.equal(view.find({ label: 'Ready to scan' })?.label, 'Ready to scan')
  await view.unmount()
})

test('does not report a clean result when part of a scan did not finish', async () => {
  const host = mockHost({
    requests: {
      'scan.probe': () => ({
        ...idle,
        status: 'done',
        scannedAt: 1,
        scanners: idle.scanners.map((item) =>
          item.id === 'gitleaks'
            ? {
                id: item.id,
                status: 'ok',
                findingCount: 0,
                error: null,
                warning: 'Git history was not scanned. The scanner timed out.'
              }
            : item
        )
      })
    }
  })
  const view = await mount(panel, { host })
  assert.equal(Boolean(view.find({ text: /Git history was not scanned/ })), true)
  assert.equal(view.find({ label: 'No findings' }), null)
  assert.equal(Boolean(view.find({ label: 'No findings in the completed scans' })), true)
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.warnings, [])
  await view.unmount()
})

test('shows an empty state when a scan finds nothing', async () => {
  const host = mockHost({
    requests: {
      'scan.probe': () => ({ ...idle, status: 'done', scannedAt: 1 })
    }
  })
  const view = await mount(panel, { host })
  assert.equal(view.find({ label: 'No findings' })?.label, 'No findings')
  await view.unmount()
})
