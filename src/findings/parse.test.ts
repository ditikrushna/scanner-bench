import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { assert, test } from 'orca/testing'
import { parseBandit, parseCheckov, parseDetectSecrets, parseGitleaks } from './parse'
import { toWorktreeRelative } from './paths'

async function worktreeWith(files: string[]): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'scanner-bench-parse-'))
  for (const file of files) {
    const full = path.join(root, file)
    await mkdir(path.dirname(full), { recursive: true })
    await writeFile(full, 'placeholder\n')
  }
  return root
}

test('maps detect-secrets results and drops escaped paths', async () => {
  const root = await worktreeWith(['config.env'])
  const findings = parseDetectSecrets(
    {
      results: {
        'config.env': [
          { type: 'AWS Access Key', filename: 'config.env', line_number: 3, hashed_secret: 'abc' }
        ],
        '../outside.env': [{ type: 'Secret Keyword', filename: '../outside.env', line_number: 1 }]
      }
    },
    root
  )
  assert.equal(findings.length, 1)
  assert.equal(findings[0]?.scanner, 'detect-secrets')
  assert.equal(findings[0]?.rule, 'AWS Access Key')
  assert.equal(findings[0]?.file, 'config.env')
  assert.equal(findings[0]?.line, 3)
  assert.equal(findings[0]?.message.includes('abc'), false)
})

test('maps Gitleaks findings and ignores secret values', async () => {
  const root = await worktreeWith(['src/app.ts'])
  const findings = parseGitleaks(
    [
      {
        RuleID: 'generic-api-key',
        Description: 'Detected a Generic API Key',
        File: 'src/app.ts',
        StartLine: 12,
        Secret: 'REDACTED',
        Match: 'api_key=REDACTED'
      }
    ],
    root
  )
  assert.equal(findings.length, 1)
  assert.equal(findings[0]?.rule, 'generic-api-key')
  assert.equal(findings[0]?.line, 12)
  assert.equal(findings[0]?.message, 'Detected a Generic API Key')
})

test('maps Bandit JSON results', async () => {
  const root = await worktreeWith(['app/run.py'])
  const findings = parseBandit(
    {
      results: [
        {
          filename: 'app/run.py',
          line_number: 18,
          issue_severity: 'HIGH',
          test_id: 'B602',
          issue_text: 'subprocess call with shell=True'
        }
      ]
    },
    root
  )
  assert.equal(findings[0]?.severity, 'high')
  assert.equal(findings[0]?.rule, 'B602')
  assert.equal(findings[0]?.file, 'app/run.py')
})

test('maps Checkov object and array reports', async () => {
  const root = await worktreeWith(['infra/sg.tf'])
  const report = {
    results: {
      failed_checks: [
        {
          check_id: 'CKV_AWS_24',
          check_name: 'Ensure no security groups allow ingress from 0.0.0.0:0 to port 22',
          file_path: '/infra/sg.tf',
          file_line_range: [4, 12]
        }
      ]
    }
  }
  const fromObject = parseCheckov(report, root)
  const fromArray = parseCheckov([report], root)
  assert.equal(fromObject[0]?.file, 'infra/sg.tf')
  assert.equal(fromObject[0]?.line, 4)
  assert.equal(fromObject[0]?.severity, 'medium')
  assert.equal(fromArray.length, 1)
})

test('treats Checkov line 0 as a missing line', async () => {
  const root = await worktreeWith(['.github/workflows/check.yaml'])
  const findings = parseCheckov(
    {
      results: {
        failed_checks: [
          {
            check_id: 'CKV2_GHA_1',
            check_name: 'Ensure top-level permissions are not set to write-all',
            file_path: '/.github/workflows/check.yaml',
            file_line_range: [0, 1]
          }
        ]
      }
    },
    root
  )
  assert.equal(findings[0]?.file, '.github/workflows/check.yaml')
  assert.equal(findings[0]?.line, null)
})

test('rejects paths that leave the worktree', async () => {
  const root = await worktreeWith(['ok.py'])
  assert.equal(toWorktreeRelative(root, '../secret.py'), null)
  assert.equal(toWorktreeRelative(root, 'ok.py'), 'ok.py')
})
