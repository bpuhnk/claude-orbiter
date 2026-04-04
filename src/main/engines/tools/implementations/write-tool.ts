import { writeFile, rename, mkdir, stat } from 'fs/promises'
import { dirname, resolve } from 'path'
import type { ToolDefinition } from '../tool-definition'

export const WriteTool: ToolDefinition = {
  name: 'Write',
  description:
    'Create a new file or overwrite an existing file with the provided content. ' +
    'Parent directories are created automatically if they do not exist.',
  inputSchema: {
    type: 'object',
    properties: {
      file_path: { type: 'string', description: 'Absolute path to the file to write' },
      content: { type: 'string', description: 'The full file content to write' },
    },
    required: ['file_path', 'content'],
  },
  isConcurrencySafe: false,
  isReadOnly: false,
  maxResultChars: 1_000,

  async execute(input, context) {
    const filePath = resolve(context.cwd, input.file_path as string)
    const content = input.content as string

    // Check if file exists
    let exists = false
    try {
      await stat(filePath)
      exists = true
    } catch {
      // File doesn't exist — that's fine
    }

    // Create parent directories
    const dir = dirname(filePath)
    await mkdir(dir, { recursive: true })

    // Atomic write
    const tmpPath = filePath + '.orbiter-tmp'
    await writeFile(tmpPath, content, 'utf-8')
    await rename(tmpPath, filePath)

    const lines = content.split('\n').length
    const bytes = Buffer.byteLength(content, 'utf-8')
    const action = exists ? 'Overwrote' : 'Created'
    return { content: `${action} ${filePath} (${lines} lines, ${bytes} bytes)` }
  },
}
