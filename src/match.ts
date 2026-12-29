import { readdir } from 'node:fs/promises'
import path from 'node:path'

export type FileHints = {
  python: boolean
  iac: boolean
}

const SKIP_DIRS = new Set([
  '.git',
  '.hg',
  '.svn',
  '.orca',
  '.venv',
  'venv',
  'node_modules',
  '__pycache__',
  'dist',
  'build',
  'coverage',
  '.next',
  '.terraform',
  'vendor'
])

const IAC_NAMES = new Set([
  'dockerfile',
  'docker-compose.yml',
  'docker-compose.yaml',
  'chart.yaml',
  'kustomization.yaml',
  'kustomization.yml',
  'serverless.yml',
  'serverless.yaml'
])

const IAC_EXTS = new Set(['.tf', '.tfvars', '.bicep'])

export async function detectFileHints(root: string, limit = 6000): Promise<FileHints> {
  const hints: FileHints = { python: false, iac: false }
  let seen = 0

  async function walk(dir: string): Promise<void> {
    if (hints.python && hints.iac) return
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (seen >= limit || (hints.python && hints.iac)) return
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue
        await walk(full)
        continue
      }
      if (!entry.isFile()) continue
      seen += 1
      classify(entry.name, full, hints)
    }
  }

  await walk(root)
  return hints
}

function classify(name: string, full: string, hints: FileHints): void {
  const lower = name.toLowerCase()
  if (lower.endsWith('.py') || lower.endsWith('.pyi')) hints.python = true
  if (IAC_NAMES.has(lower) || lower.startsWith('dockerfile')) hints.iac = true
  const ext = path.extname(lower)
  if (IAC_EXTS.has(ext) || lower.endsWith('.tf.json')) hints.iac = true
  const normalized = full.split(path.sep).join('/').toLowerCase()
  if (
    (ext === '.yml' || ext === '.yaml' || ext === '.json') &&
    /(^|\/)(k8s|kubernetes|helm|charts|cloudformation|cfn|infra|terraform|deploy)(\/|$)/.test(
      normalized
    )
  ) {
    hints.iac = true
  }
}
