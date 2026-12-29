import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { resetOrcaRunner, setOrcaRunner } from './host/orca-cli'
import { resetScanDeps, setScanDeps, type ScanDeps } from './scanners/scan'
import * as main from './worker'
import './protocol'

async function fixtureWorktree(): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'scanner-bench-wt-'))
  await mkdir(path.join(root, 'app'), { recursive: true })
  await writeFile(path.join(root, 'app', 'run.py'), 'import os\nos.system("ls")\n')
  await writeFile(path.join(root, '.git'), 'gitdir: nowhere\n')
  return root
}

function workspaceFor(root: string, id = 'ws-app', name = 'app') {
  return {
    id,
    kind: 'worktree' as const,
    name,
    path: root,
    branch: 'feature/scan',
    hostId: 'local'
  }
}

function mockDeps(installed: Partial<Record<string, boolean>> = {}): ScanDeps {
  return {
    resolveBinary: async (name) => (installed[name] === false ? null : `/mock/${name}`),
    fileHints: async () => ({ python: true, iac: false }),
    hasGit: async () => true,
    run: async (bin, args) => {
      if (args[0] === 'dir' && args[1] === '--help') {
        return { code: 0, stdout: 'scan a directory', stderr: '', timedOut: false }
      }
      const reportAt = args.indexOf('--report-path')
      if (reportAt >= 0) {
        const reportPath = args[reportAt + 1]
        if (reportPath) {
          await writeFile(
            reportPath,
            JSON.stringify([
              {
                RuleID: 'generic-api-key',
                Description: 'Detected a Generic API Key',
                File: 'app/run.py',
                StartLine: 2,
                Secret: 'REDACTED'
              }
            ])
          )
        }
        return { code: 0, stdout: '', stderr: '', timedOut: false }
      }
      if (bin.endsWith('detect-secrets')) {
        return {
          code: 0,
          stdout: JSON.stringify({
            results: {
              'app/run.py': [{ type: 'Secret Keyword', filename: 'app/run.py', line_number: 2 }]
            }
          }),
          stderr: '',
          timedOut: false
        }
      }
      if (bin.endsWith('bandit')) {
        return {
          code: 1,
          stdout: JSON.stringify({
            results: [
              {
                filename: 'app/run.py',
                line_number: 2,
                issue_severity: 'HIGH',
                test_id: 'B605',
                issue_text: 'Starting a process with a shell'
              }
            ]
          }),
          stderr: '',
          timedOut: false
        }
      }
      return { code: 0, stdout: '{}', stderr: '', timedOut: false }
    }
  }
}

function hostFor(root: string) {
  const workspace = workspaceFor(root)
  return mockHost({
    results: {
      'workspace.readContext': {
        workspaceId: workspace.id,
        branch: workspace.branch,
        displayName: workspace.name,
        terminals: []
      },
      'workspace.list': { workspaces: [workspace], truncated: false },
      'workspace.open': { opened: true },
      'editor.open': { opened: true }
    }
  })
}

test('reports missing scanners without failing the plugin', async () => {
  const root = await fixtureWorktree()
  setScanDeps(mockDeps({ gitleaks: false, checkov: false }))
  const worker = await mountWorker(main, { host: hostFor(root) })
  const probed = await worker.request('scan.probe')
  assert.equal(probed.tools.find((tool) => tool.id === 'gitleaks')?.installed, false)
  assert.equal(probed.worktree?.path, root)
  await worker.deactivate()
  resetScanDeps()
})

test('scans with installed tools and opens a finding', async () => {
  const root = await fixtureWorktree()
  setScanDeps(mockDeps({ gitleaks: false, checkov: false }))
  const opened: string[][] = []
  setOrcaRunner(async (args) => {
    opened.push(args)
    return JSON.stringify({ ok: true, result: { opened: true } })
  })

  const worker = await mountWorker(main, {
    host: hostFor(root),
    commands: ['scan', 'refresh']
  })
  const summary = await worker.command('scan')
  assert.equal(typeof summary, 'string')

  const current = await worker.request('scan.status')
  assert.equal(current.status, 'done')
  assert.equal(current.findings.some((item) => item.scanner === 'bandit' && item.rule === 'B605'), true)
  assert.equal(current.scanners.find((item) => item.id === 'gitleaks')?.status, 'missing')

  const finding = current.findings.find((item) => item.rule === 'B605')
  assert.equal(Boolean(finding), true)
  assert.deepEqual(await worker.request('finding.open', { id: finding!.id }), { opened: true })
  assert.deepEqual(opened[0], [
    'file',
    'open',
    'app/run.py',
    '--worktree',
    `path:${root}`,
    '--focus',
    '--line',
    '2'
  ])

  await worker.deactivate()
  resetScanDeps()
  resetOrcaRunner()
})

test('refuses a remote focused worktree', async () => {
  const root = await fixtureWorktree()
  setScanDeps(mockDeps())
  const host = mockHost({
    results: {
      'workspace.readContext': {
        workspaceId: 'ws-remote',
        branch: 'main',
        displayName: 'remote',
        terminals: []
      },
      'workspace.list': {
        truncated: false,
        workspaces: [
          {
            id: 'ws-remote',
            kind: 'worktree',
            name: 'remote',
            path: root,
            branch: 'main',
            hostId: 'ssh:dev'
          }
        ]
      }
    }
  })
  const worker = await mountWorker(main, { host })
  const probed = await worker.request('scan.probe')
  assert.equal(probed.worktree, null)
  assert.equal(probed.error, 'Scanner bench v1 scans the focused local worktree.')
  await worker.deactivate()
  resetScanDeps()
})

test('clears missing status after a scanner is installed', async () => {
  const root = await fixtureWorktree()
  let gitleaksInstalled = false
  const deps = mockDeps()
  setScanDeps({
    ...deps,
    resolveBinary: async (name) => {
      if (name === 'gitleaks' && !gitleaksInstalled) return null
      return `/mock/${name}`
    }
  })
  const worker = await mountWorker(main, { host: hostFor(root) })
  const missing = await worker.request('scan.probe')
  assert.equal(missing.scanners.find((item) => item.id === 'gitleaks')?.status, 'missing')

  gitleaksInstalled = true
  const installed = await worker.request('scan.probe')
  assert.equal(installed.tools.find((tool) => tool.id === 'gitleaks')?.installed, true)
  assert.equal(installed.scanners.find((item) => item.id === 'gitleaks')?.status, 'pending')
  await worker.deactivate()
  resetScanDeps()
})

test('clears findings when the focused worktree changes', async () => {
  const first = await fixtureWorktree()
  const second = await fixtureWorktree()
  setScanDeps(mockDeps({ checkov: false }))
  const host = hostFor(first)
  const worker = await mountWorker(main, {
    host,
    commands: ['scan', 'refresh']
  })
  await worker.command('scan')
  const scanned = await worker.request('scan.status')
  assert.equal(scanned.findings.length > 0, true)

  const next = workspaceFor(second, 'ws-other', 'other')
  host.respond('workspace.readContext', {
    workspaceId: next.id,
    branch: next.branch,
    displayName: next.name,
    terminals: []
  })
  host.respond('workspace.list', { workspaces: [workspaceFor(first), next], truncated: false })

  const probed = await worker.request('scan.probe')
  assert.equal(probed.worktree?.id, 'ws-other')
  assert.equal(probed.findings.length, 0)
  assert.equal(probed.status, 'idle')
  await worker.deactivate()
  resetScanDeps()
})
