import { execFile } from 'child_process'
import { promisify } from 'util'
import { resolve } from 'path'
import type { ToolDefinition } from '../tool-definition'

const execFileAsync = promisify(execFile)

const RG_ENV = { ...process.env, PATH: `${process.env.PATH || ''}:/usr/bin:/usr/local/bin:/opt/homebrew/bin:${process.env.HOME}/.cargo/bin` }

export const GrepTool: ToolDefinition = {
  name: 'Grep',
  description:
    'Search file contents using regex patterns. Supports context lines and multiple output modes. ' +
    'Uses ripgrep syntax (not grep). Output modes: "content" shows matching lines, ' +
    '"files_with_matches" shows only file paths (default), "count" shows match counts.',
  inputSchema: {
    type: 'object',
    properties: {
      pattern: { type: 'string', description: 'Regex pattern to search for' },
      path: { type: 'string', description: 'File or directory to search (default: cwd)' },
      glob: { type: 'string', description: 'File glob filter (e.g. "*.ts", "*.{ts,tsx}")' },
      output_mode: {
        type: 'string',
        enum: ['content', 'files_with_matches', 'count'],
        description: 'Output format (default: files_with_matches)',
      },
      context: { type: 'number', description: 'Lines of context around matches' },
      '-i': { type: 'boolean', description: 'Case insensitive search' },
      head_limit: { type: 'number', description: 'Limit output lines (default: 250)' },
    },
    required: ['pattern'],
  },
  isConcurrencySafe: true,
  isReadOnly: true,
  maxResultChars: 30_000,

  async execute(input, context) {
    const pattern = input.pattern as string
    const searchPath = resolve(context.cwd, (input.path as string) || '.')
    const outputMode = (input.output_mode as string) || 'files_with_matches'
    const headLimit = (input.head_limit as number) || 250

    const args: string[] = []

    // Output mode
    if (outputMode === 'files_with_matches') args.push('--files-with-matches')
    else if (outputMode === 'count') args.push('--count')
    else args.push('--line-number')

    // Options
    if (input['-i']) args.push('--ignore-case')
    if (input.context) args.push('--context', String(input.context))
    if (input.glob) args.push('--glob', input.glob as string)

    // Exclude common noise
    args.push('--glob', '!node_modules', '--glob', '!.git', '--glob', '!dist', '--glob', '!out')

    args.push(pattern, searchPath)

    try {
      const { stdout } = await execFileAsync('rg', args, { timeout: 15_000, env: RG_ENV })
      const lines = stdout.trim().split('\n')
      const limited = lines.slice(0, headLimit)
      const truncated =
        lines.length > headLimit
          ? limited.join('\n') + `\n\n[${lines.length - headLimit} more results truncated]`
          : limited.join('\n')
      return { content: truncated || 'No matches found.' }
    } catch (err: unknown) {
      const error = err as Error & { code?: number | string }
      if (error.code === 1) return { content: 'No matches found.' }
      return { content: `Grep error: ${error.message}`, isError: true }
    }
  },
}
