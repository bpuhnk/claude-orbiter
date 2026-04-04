import type { ToolDefinition } from '../tool-definition'
import { classifyCommand } from './bash-security'
import { spawnCommand } from '../spawn-command'

export const BashTool: ToolDefinition = {
  name: 'Bash',
  description:
    'Execute a shell command and return the output. ' +
    'Commands run in bash. Use this for running tests, installing packages, ' +
    'checking git status, and other terminal operations.',
  inputSchema: {
    type: 'object',
    properties: {
      command: { type: 'string', description: 'The shell command to execute' },
      timeout: { type: 'number', description: 'Timeout in milliseconds (default: 120000, max: 600000)' },
    },
    required: ['command'],
  },
  isConcurrencySafe: false,
  isReadOnly: false,
  maxResultChars: 50_000,

  async execute(input, context) {
    const command = input.command as string
    const timeout = Math.min((input.timeout as number) || 120_000, 600_000)

    // Security check — blocked commands are rejected immediately
    const check = classifyCommand(command)
    if (check.risk === 'blocked') {
      return { content: `Command blocked: ${check.reason}`, isError: true }
    }

    try {
      const { stdout, stderr, exitCode } = await spawnCommand(command, {
        cwd: context.cwd,
        timeout,
        signal: context.signal,
        onStdout: (chunk) => {
          context.onProgress({ type: 'text_delta', text: chunk })
        },
      })

      const parts: string[] = []
      if (stdout) parts.push(stdout)
      if (stderr) parts.push(`stderr:\n${stderr}`)
      parts.push(`Exit code: ${exitCode}`)

      return { content: parts.join('\n\n'), isError: exitCode !== 0 }
    } catch (err: unknown) {
      const error = err as Error & { name?: string; killed?: boolean }
      if (error.name === 'AbortError') {
        return { content: 'Command aborted.', isError: true }
      }
      if (error.killed) {
        return { content: `Command timed out after ${timeout / 1000}s`, isError: true }
      }
      return { content: `Execution error: ${error.message}`, isError: true }
    }
  },
}
