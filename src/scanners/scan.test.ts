import { mkdtemp } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { assert, test } from 'orca/testing'
import { emptySnapshot, runScan, type ScanDeps } from './scan'
import { banditArgs, checkovSkipArgs, detectSecretsArgs, isSkippedFile } from './skip'

test('skips generated directories and skips secret verification', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'scanner-bench-scan-'))
  const calls: string[][] = []
  const deps: ScanDeps = {
    resolveBinary: async (name) => `/mock/${name}`,
    fileHints: async () => ({ python: false, iac: false }),
    hasGit: async () => false,
    run: async (_bin, args) => {
      calls.push(args)
      if (args[0] === 'dir' && args[1] === '--help') {
        return { code: 0, stdout: 'scan a directory', stderr: '', timedOut: false }
      }
      if (args.includes('--report-path')) {
        return { code: 0, stdout: '[]', stderr: '', timedOut: false }
      }
      return { code: 0, stdout: JSON.stringify({ results: {} }), stderr: '', timedOut: false }
    }
  }

  await runScan({
    worktree: root,
    selection: 'detect-secrets',
    tools: [
      { id: 'detect-secrets', label: 'detect-secrets', installed: true },
      { id: 'gitleaks', label: 'Gitleaks', installed: true },
      { id: 'bandit', label: 'Bandit', installed: true },
      { id: 'checkov', label: 'Checkov', installed: true }
    ],
    snapshot: emptySnapshot(),
    deps
  })

  const detect = calls.find((args) => args[0] === 'scan')
  assert.deepEqual(detect, detectSecretsArgs())
  assert.equal(detect?.includes('--no-verify'), true)
  assert.equal(detect?.includes('--all-files'), true)
  assert.equal(detect?.includes('--exclude-files'), true)
  assert.equal(Boolean(detect?.some((arg) => arg.includes('node_modules'))), true)
})

test('keeps Gitleaks working-tree findings when the Git history scan times out', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'scanner-bench-gitleaks-'))
  const deps: ScanDeps = {
    resolveBinary: async (name) => `/mock/${name}`,
    fileHints: async () => ({ python: false, iac: false }),
    hasGit: async () => true,
    run: async (_bin, args) => {
      if (args[0] === 'dir' && args[1] === '--help') {
        return { code: 0, stdout: 'scan a directory', stderr: '', timedOut: false }
      }
      if (args[0] === 'git') {
        return { code: null, stdout: '', stderr: '', timedOut: true }
      }
      const reportAt = args.indexOf('--report-path')
      const reportPath = reportAt >= 0 ? args[reportAt + 1] : null
      if (reportPath) {
        const { writeFile } = await import('node:fs/promises')
        await writeFile(
          reportPath,
          JSON.stringify([
            {
              RuleID: 'generic-api-key',
              Description: 'Detected a Generic API Key',
              File: 'app.env',
              StartLine: 4
            },
            {
              RuleID: 'generic-api-key',
              Description: 'Detected a Generic API Key',
              File: 'pkg/dist/app.env',
              StartLine: 4
            }
          ])
        )
      }
      return { code: 0, stdout: '', stderr: '', timedOut: false }
    }
  }

  const snapshot = await runScan({
    worktree: root,
    selection: 'gitleaks',
    tools: [
      { id: 'detect-secrets', label: 'detect-secrets', installed: true },
      { id: 'gitleaks', label: 'Gitleaks', installed: true },
      { id: 'bandit', label: 'Bandit', installed: true },
      { id: 'checkov', label: 'Checkov', installed: true }
    ],
    snapshot: emptySnapshot(),
    deps
  })

  assert.equal(snapshot.scanners.find((item) => item.id === 'gitleaks')?.status, 'ok')
  assert.equal(
    snapshot.scanners.find((item) => item.id === 'gitleaks')?.warning,
    'Git history was not scanned. The scanner timed out.'
  )
  assert.equal(snapshot.findings.some((item) => item.scanner === 'gitleaks' && item.file === 'app.env'), true)
  assert.equal(snapshot.findings.length, 1)
  assert.equal(snapshot.scanners.find((item) => item.id === 'gitleaks')?.findingCount, 1)
})

test('skips generated directories at any depth and keeps similar names', () => {
  assert.equal(isSkippedFile('node_modules/x/run.py'), true)
  assert.equal(isSkippedFile('pkg/.venv/lib/run.py'), true)
  assert.equal(isSkippedFile('rebuild/run.py'), false)
  assert.equal(isSkippedFile('scripts/build'), false)
  assert.equal(banditArgs().at(-1)?.includes('*/node_modules/*'), true)

  const checkovSkip = new RegExp(checkovSkipArgs()[1] ?? '')
  assert.equal(checkovSkip.test('pkg/node_modules/y/Dockerfile'), true)
  assert.equal(checkovSkip.test('.github/workflows/ci.yml'), false)
})
