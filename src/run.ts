import { spawn } from 'node:child_process'

export type RunResult = {
  code: number | null
  stdout: string
  stderr: string
  timedOut: boolean
}

export type CommandRunner = (
  bin: string,
  args: string[],
  options: { cwd: string; timeoutMs: number; env?: NodeJS.ProcessEnv }
) => Promise<RunResult>

const MAX_BUFFER = 8 * 1024 * 1024

export const runCommand: CommandRunner = (bin, args, options) =>
  new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      stdio: ['ignore', 'pipe', 'pipe']
    })

    let stdout = ''
    let stderr = ''
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGTERM')
      setTimeout(() => child.kill('SIGKILL'), 1500).unref()
    }, options.timeoutMs)

    child.stdout?.on('data', (chunk: Buffer | string) => {
      stdout = appendLimited(stdout, chunk)
    })
    child.stderr?.on('data', (chunk: Buffer | string) => {
      stderr = appendLimited(stderr, chunk)
    })
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code, stdout, stderr, timedOut })
    })
  })

function appendLimited(current: string, chunk: Buffer | string): string {
  if (current.length >= MAX_BUFFER) return current
  const next = current + chunk.toString()
  return next.length > MAX_BUFFER ? next.slice(0, MAX_BUFFER) : next
}

export function commandFailed(result: RunResult, okCodes: number[] = [0, 1]): string | null {
  if (result.timedOut) return 'The scanner timed out.'
  if (result.code !== null && okCodes.includes(result.code)) return null
  const detail = result.stderr.trim() || result.stdout.trim()
  return detail ? detail.slice(0, 400) : `The scanner exited with code ${result.code ?? 'unknown'}.`
}
