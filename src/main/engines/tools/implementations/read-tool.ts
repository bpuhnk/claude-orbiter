import { readFile } from 'fs/promises'
import { resolve } from 'path'
import type { ToolDefinition } from '../tool-definition'

const BLOCKED_PATHS = ['/dev/zero', '/dev/random', '/dev/urandom', '/dev/stdin', '/dev/stdout', '/dev/stderr']

export const ReadTool: ToolDefinition = {
  name: 'Read',
  description:
    'Read a file from the local filesystem. Returns file contents with line numbers. ' +
    'By default reads up to 2000 lines from the beginning of the file.',
  inputSchema: {
    type: 'object',
    properties: {
      file_path: { type: 'string', description: 'Absolute path to the file to read' },
      offset: {
        type: 'number',
        description: 'Line number to start reading from (0-based). Only provide if the file is too large.',
      },
      limit: {
        type: 'number',
        description: 'Number of lines to read. Only provide if the file is too large.',
      },
    },
    required: ['file_path'],
  },
  isConcurrencySafe: true,
  isReadOnly: true,
  maxResultChars: 50_000,

  async execute(input, context) {
    // Resolve relative paths against the card's working directory
    const rawPath = input.file_path as string
    const filePath = resolve(context.cwd, rawPath)
    const offset = (input.offset as number) || 0
    const limit = (input.limit as number) || 2000

    if (BLOCKED_PATHS.some((b) => filePath.startsWith(b))) {
      return { content: `Cannot read device file: ${filePath}`, isError: true }
    }

    try {
      const content = await readFile(filePath, 'utf-8')
      const lines = content.split('\n')
      const sliced = lines.slice(offset, offset + limit)
      const numbered = sliced.map((line, i) => `${offset + i + 1}\t${line}`).join('\n')

      const header =
        lines.length > offset + limit
          ? `[Showing lines ${offset + 1}-${offset + sliced.length} of ${lines.length}]\n`
          : ''

      return { content: header + numbered }
    } catch (err: unknown) {
      const error = err as NodeJS.ErrnoException
      if (error.code === 'ENOENT') return { content: `File not found: ${filePath}`, isError: true }
      if (error.code === 'EISDIR')
        return { content: `${filePath} is a directory, not a file`, isError: true }
      return { content: `Error reading file: ${error.message}`, isError: true }
    }
  },
}
