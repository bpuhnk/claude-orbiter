import { execFile } from 'child_process'
import { promisify } from 'util'
import { resolve } from 'path'
import type { ToolDefinition } from '../tool-definition'

const execFileAsync = promisify(execFile)

// Ensure rg can be found — Electron may not have the full shell PATH
const RG_ENV = { ...process.env, PATH: `${process.env.PATH || ''}:/usr/bin:/usr/local/bin:/opt/homebrew/bin:${process.env.HOME}/.cargo/bin` }

export const GlobTool: ToolDefinition = {
  name: 'Glob',
  description:
    'Find files matching a glob pattern. Returns file paths sorted by modification time. ' +
    'Use this when you need to find files by name patterns.',
  inputSchema: {
    type: 'object',
    properties: {
      pattern: {
        type: 'string',
        description: 'Glob pattern to match files against (e.g. "**/*.ts", "src/**/*.tsx")',
      },
      path: {
        type: 'string',
        description: 'Directory to search in. Defaults to the working directory.',
      },
    },
    required: ['pattern'],
  },
  isConcurrencySafe: true,
  isReadOnly: true,
  maxResultChars: 20_000,

  async execute(input, context) {
    const pattern = input.pattern as string
    const searchPath = resolve(context.cwd, (input.path as string) || '.')

    try {
      const { stdout } = await execFileAsync(
        'rg',
        ['--files', '--glob', pattern, '--sort', 'modified', searchPath],
        { timeout: 10_000, env: RG_ENV }
      )

      const files = stdout.trim().split('\n').filter(Boolean)
      return { content: files.length > 0 ? files.join('\n') : 'No files matched the pattern.' }
    } catch (err: unknown) {
      const error = err as Error & { code?: number | string }
      // rg exits with code 1 when no matches found
      if (error.code === 1) return { content: 'No files matched the pattern.' }
      return { content: `Glob error: ${error.message}`, isError: true }
    }
  },
}
