import { spawn } from 'child_process'

export interface SpawnOptions {
  cwd: string
  timeout: number
  signal: AbortSignal
  onStdout?: (chunk: string) => void
  onStderr?: (chunk: string) => void
}

export interface SpawnResult {
  stdout: string
  stderr: string
  exitCode: number
}

export function spawnCommand(command: string, options: SpawnOptions): Promise<SpawnResult> {
  return new Promise((resolve, reject) => {
    const proc = spawn('bash', ['-c', command], {
      cwd: options.cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: options.timeout,
    })

    let stdout = ''
    let stderr = ''

    proc.stdout.on('data', (chunk: Buffer) => {
      const text = chunk.toString()
      stdout += text
      options.onStdout?.(text)
    })

    proc.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString()
      stderr += text
      options.onStderr?.(text)
    })

    const abortHandler = () => {
      proc.kill('SIGTERM')
      setTimeout(() => {
        if (!proc.killed) proc.kill('SIGKILL')
      }, 5000)
      reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }))
    }
    options.signal.addEventListener('abort', abortHandler, { once: true })

    proc.on('close', (code) => {
      options.signal.removeEventListener('abort', abortHandler)
      resolve({ stdout, stderr, exitCode: code ?? 1 })
    })

    proc.on('error', (err) => {
      options.signal.removeEventListener('abort', abortHandler)
      reject(err)
    })
  })
}
