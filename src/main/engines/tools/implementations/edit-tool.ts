import { readFile, writeFile, rename } from 'fs/promises'
import { resolve } from 'path'
import type { ToolDefinition } from '../tool-definition'

export const EditTool: ToolDefinition = {
  name: 'Edit',
  description:
    'Replace exact text in a file. The old_string must match exactly (including whitespace/indentation) ' +
    'and be unique in the file unless replace_all is set.',
  inputSchema: {
    type: 'object',
    properties: {
      file_path: { type: 'string', description: 'Absolute path to the file to modify' },
      old_string: { type: 'string', description: 'The exact text to replace' },
      new_string: { type: 'string', description: 'The replacement text' },
      replace_all: { type: 'boolean', description: 'Replace all occurrences (default: false)' },
    },
    required: ['file_path', 'old_string', 'new_string'],
  },
  isConcurrencySafe: false,
  isReadOnly: false,
  maxResultChars: 10_000,

  async execute(input, context) {
    const filePath = resolve(context.cwd, input.file_path as string)
    const oldString = input.old_string as string
    const newString = input.new_string as string
    const replaceAll = (input.replace_all as boolean) || false

    let content: string
    try {
      content = await readFile(filePath, 'utf-8')
    } catch (err: unknown) {
      const error = err as NodeJS.ErrnoException
      if (error.code === 'ENOENT') return { content: `File not found: ${filePath}`, isError: true }
      return { content: `Error reading file: ${error.message}`, isError: true }
    }

    if (!content.includes(oldString)) {
      return {
        content: `old_string not found in ${filePath}. Make sure it matches exactly (including whitespace and indentation).`,
        isError: true,
      }
    }

    if (!replaceAll) {
      const count = content.split(oldString).length - 1
      if (count > 1) {
        return {
          content: `old_string appears ${count} times in ${filePath}. Use replace_all: true to replace all, or provide more surrounding context to make it unique.`,
          isError: true,
        }
      }
    }

    const newContent = replaceAll
      ? content.replaceAll(oldString, newString)
      : content.replace(oldString, newString)

    // Atomic write
    const tmpPath = filePath + '.orbiter-tmp'
    await writeFile(tmpPath, newContent, 'utf-8')
    await rename(tmpPath, filePath)

    const oldLines = oldString.split('\n').length
    const newLines = newString.split('\n').length
    return {
      content: `Edited ${filePath}: replaced ${oldLines} line(s) with ${newLines} line(s).`,
    }
  },
}
