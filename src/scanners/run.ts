import { spawn } from 'node:child_process'

export type RunResult = {
  code: number | null
  stdout: string
  stderr: string
  timedOut: boolean
  truncated?: boolean
}

export type CommandRunner = (
  bin: string,
  args: string[],
  options: { cwd: string; timeoutMs: number; env?: NodeJS.ProcessEnv }
) => Promise<RunResult>

const MAX_BUFFER = 32 * 1024 * 1024

export const runCommand: CommandRunner = (bin, args, options) =>
  new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32'
    })

    let stdout = ''
    let stderr = ''
    let timedOut = false
    let truncated = false
    const timer = setTimeout(() => {
      timedOut = true
      stopProcess(child.pid, 'SIGTERM')
      setTimeout(() => stopProcess(child.pid, 'SIGKILL'), 1500).unref()
    }, options.timeoutMs)

    child.stdout?.on('data', (chunk: Buffer | string) => {
      const next = appendLimited(stdout, chunk)
      stdout = next.text
      truncated = truncated || next.truncated
    })
    child.stderr?.on('data', (chunk: Buffer | string) => {
      stderr = appendLimited(stderr, chunk).text
    })
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code, stdout, stderr, timedOut, truncated })
    })
  })

function appendLimited(
  current: string,
  chunk: Buffer | string
): { text: string; truncated: boolean } {
  if (current.length >= MAX_BUFFER) return { text: current, truncated: true }
  const next = current + chunk.toString()
  if (next.length > MAX_BUFFER) return { text: next.slice(0, MAX_BUFFER), truncated: true }
  return { text: next, truncated: false }
}

function stopProcess(pid: number | undefined, signal: NodeJS.Signals): void {
  if (!pid) return
  try {
    if (process.platform === 'win32') {
      process.kill(pid, signal)
      return
    }
    process.kill(-pid, signal)
  } catch {
    try {
      process.kill(pid, signal)
    } catch {
      // The process already exited.
    }
  }
}

export function commandFailed(result: RunResult, okCodes: number[] = [0, 1]): string | null {
  if (result.timedOut) return 'The scanner timed out.'
  if (result.truncated) return 'The scanner output was too large.'
  if (result.code !== null && okCodes.includes(result.code)) return null
  const detail = result.stderr.trim() || result.stdout.trim()
  return detail ? detail.slice(0, 400) : `The scanner exited with code ${result.code ?? 'unknown'}.`
}
