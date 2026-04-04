import { resolve } from 'path'
import type { CardEvent } from '../../../shared/types'
import type { ToolDefinition, ToolContext, ToolResult, ToolUseBlock } from './tool-definition'
import type { SandboxManager } from '../sandbox/sandbox-manager'

export interface ExecutionResult {
  toolUseId: string
  toolName: string
  result: ToolResult
  durationMs: number
}

/**
 * Execute a batch of tool_use blocks.
 * Read-only tools run concurrently; mutating tools run serially.
 *
 * Concurrency partitioning: group consecutive read-only tools into parallel
 * batches, run each mutating tool as its own serial batch.
 */
export async function* executeTools(
  toolUseBlocks: ToolUseBlock[],
  toolPool: Map<string, ToolDefinition>,
  context: ToolContext
): AsyncGenerator<CardEvent> {
  const batches = partitionToolCalls(toolUseBlocks, toolPool)

  for (const batch of batches) {
    if (batch.concurrent) {
      // Emit start events for all tools in the batch
      for (const block of batch.blocks) {
        yield {
          type: 'tool_use_start',
          toolUseId: block.id,
          toolName: block.name,
          toolInput: block.input,
        }
      }

      // Run all tools in parallel
      const results = await Promise.all(
        batch.blocks.map((block) => executeSingleTool(block, toolPool, context))
      )

      for (const result of results) {
        yield {
          type: 'tool_use_result',
          toolUseId: result.toolUseId,
          toolName: result.toolName,
          toolResult: result.result,
        }
      }
    } else {
      // Run tools one at a time
      for (const block of batch.blocks) {
        yield {
          type: 'tool_use_start',
          toolUseId: block.id,
          toolName: block.name,
          toolInput: block.input,
        }

        const result = await executeSingleTool(block, toolPool, context)

        yield {
          type: 'tool_use_result',
          toolUseId: result.toolUseId,
          toolName: result.toolName,
          toolResult: result.result,
        }
      }
    }
  }
}

async function executeSingleTool(
  block: ToolUseBlock,
  toolPool: Map<string, ToolDefinition>,
  context: ToolContext
): Promise<ExecutionResult> {
  const tool = toolPool.get(block.name)
  const start = Date.now()

  if (!tool) {
    return {
      toolUseId: block.id,
      toolName: block.name,
      result: {
        content: `Tool "${block.name}" is not available. Available tools: ${[...toolPool.keys()].join(', ')}`,
        isError: true,
      },
      durationMs: 0,
    }
  }

  // Sandbox path check for file tools — resolve relative paths against cwd
  const sandbox = (context as ToolContext & { sandbox?: SandboxManager }).sandbox
  if (sandbox) {
    const rawPath = block.input.file_path as string | undefined
    if (rawPath) {
      const filePath = resolve(context.cwd, rawPath)
      const isWrite = !tool.isReadOnly
      const check = isWrite ? sandbox.checkWrite(filePath) : sandbox.checkRead(filePath)
      if (!check.allowed) {
        return {
          toolUseId: block.id,
          toolName: block.name,
          result: { content: check.reason || 'Path restricted by sandbox', isError: true },
          durationMs: 0,
        }
      }
    }
  }

  try {
    const result = await tool.execute(block.input, context)

    // Truncate oversized results
    if (
      tool.maxResultChars &&
      typeof result.content === 'string' &&
      result.content.length > tool.maxResultChars
    ) {
      result.content =
        result.content.slice(0, tool.maxResultChars) +
        `\n\n[Output truncated at ${tool.maxResultChars} characters]`
    }

    return {
      toolUseId: block.id,
      toolName: block.name,
      result,
      durationMs: Date.now() - start,
    }
  } catch (err: unknown) {
    const error = err as Error
    return {
      toolUseId: block.id,
      toolName: block.name,
      result: {
        content: `Error executing ${block.name}: ${error.message}`,
        isError: true,
      },
      durationMs: Date.now() - start,
    }
  }
}

interface ToolBatch {
  concurrent: boolean
  blocks: ToolUseBlock[]
}

/** Partition tool calls: consecutive read-only → concurrent batch, others → serial */
function partitionToolCalls(
  blocks: ToolUseBlock[],
  toolPool: Map<string, ToolDefinition>
): ToolBatch[] {
  const batches: ToolBatch[] = []

  for (const block of blocks) {
    const tool = toolPool.get(block.name)
    const isSafe = tool?.isConcurrencySafe ?? false

    const lastBatch = batches[batches.length - 1]
    if (lastBatch && lastBatch.concurrent && isSafe) {
      lastBatch.blocks.push(block)
    } else {
      batches.push({ concurrent: isSafe, blocks: [block] })
    }
  }

  return batches
}
