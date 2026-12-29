import { access, constants } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { ScannerId } from '../protocol'

const WINDOWS_EXTS = ['.exe', '.cmd', '.bat', '']

export type BinaryResolver = (name: ScannerId) => Promise<string | null>

export async function resolveBinary(name: ScannerId): Promise<string | null> {
  for (const candidate of binaryCandidates(name)) {
    if (await isExecutable(candidate)) return candidate
  }
  return null
}

export function binaryCandidates(name: ScannerId): string[] {
  const dirs = searchDirs()
  const names = process.platform === 'win32' ? WINDOWS_EXTS.map((ext) => `${name}${ext}`) : [name]
  const found: string[] = []
  for (const dir of dirs) {
    for (const file of names) found.push(path.join(dir, file))
  }
  return found
}

function searchDirs(): string[] {
  const home = os.homedir()
  const extras = [
    '/opt/homebrew/bin',
    '/usr/local/bin',
    home ? path.join(home, '.local', 'bin') : '',
    home ? path.join(home, 'bin') : '',
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs') : ''
  ]
  const pathDirs = (process.env.PATH ?? '')
    .split(path.delimiter)
    .map((dir) => dir.trim())
    .filter(Boolean)
  return unique([...pathDirs, ...extras.filter(Boolean)])
}

function unique(values: string[]): string[] {
  return values.filter((value, index) => values.indexOf(value) === index)
}

async function isExecutable(file: string): Promise<boolean> {
  try {
    await access(file, process.platform === 'win32' ? constants.F_OK : constants.X_OK)
    return true
  } catch {
    return false
  }
}
