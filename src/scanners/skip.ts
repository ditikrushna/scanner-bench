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

/** True when a worktree-relative file sits below a skipped directory, at any depth. */
export function isSkippedFile(file: string): boolean {
  return file.split('/').slice(0, -1).some(shouldSkipDir)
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
  return ['-r', '.', '-f', 'json', '-q', '-x', SKIP_DIRS.map((dir) => `*/${dir}/*`).join(',')]
}

/**
 * Checkov searches each path for this regex, so it is anchored to whole folder names:
 * a bare `.git` would also skip `.github`. Checkov turns `/` into the platform separator.
 */
export function checkovSkipArgs(): string[] {
  return ['--skip-path', `(^|/)(${SKIP_DIRS.map(escapeRegex).join('|')})(/|$)`]
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
