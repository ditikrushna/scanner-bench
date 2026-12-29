export const SKIP_DIRS = [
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
] as const

const SKIP_DIR_SET = new Set<string>(SKIP_DIRS)

export function shouldSkipDir(name: string): boolean {
  return SKIP_DIR_SET.has(name)
}

/** detect-secrets matches this regex against each filename. */
export const SKIP_FILE_PATTERN = `(^|[/\\\\])(${SKIP_DIRS.map(escapeRegex).join('|')})([/\\\\]|$)`

export function detectSecretsArgs(): string[] {
  return ['scan', '--all-files', '--no-verify', '--exclude-files', SKIP_FILE_PATTERN, '.']
}

export function detectSecretsFallbackArgs(): string[] {
  return ['scan', '--all-files', '--no-verify', '.']
}

export function banditArgs(): string[] {
  return ['-r', '.', '-f', 'json', '-q', '-x', SKIP_DIRS.map((dir) => `./${dir}`).join(',')]
}

export function checkovSkipArgs(): string[] {
  return SKIP_DIRS.flatMap((dir) => ['--skip-path', dir])
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
