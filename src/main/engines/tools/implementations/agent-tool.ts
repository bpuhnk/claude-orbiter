import type { ToolDefinition, ToolContext } from '../tool-definition'

const MAX_DEPTH = 8

export const AgentTool: ToolDefinition = {
  name: 'Agent',
  description:
    'Launch a sub-agent to handle a complex task autonomously. The sub-agent appears as a visible ' +
    'card on the canvas and returns its result when complete. Use this for tasks that require ' +
    'multiple steps or independent research.',
  inputSchema: {
    type: 'object',
    properties: {
      prompt: { type: 'string', description: 'The task for the sub-agent to perform' },
      model: { type: 'string', description: 'Override model (default: parent model)' },
      tools: {
        type: 'array',
        items: { type: 'string' },
        description: 'Override tools (default: inherit parent tools)',
      },
      maxTurns: { type: 'number', description: 'Turn limit (default: 10)' },
    },
    required: ['prompt'],
  },
  isConcurrencySafe: false,
  isReadOnly: false,

  async execute(input, context) {
    const prompt = input.prompt as string
    const depth = (context as ToolContext & { depth?: number }).depth || 1

    if (depth >= MAX_DEPTH) {
      return {
        content: `Maximum agent nesting depth (${MAX_DEPTH}) reached. Cannot spawn sub-agent.`,
        isError: true,
      }
    }

    if (!context.spawnSubAgent) {
      return { content: 'Sub-agent spawning not available in this context.', isError: true }
    }

    try {
      const result = await context.spawnSubAgent({
        prompt,
        model: input.model as string | undefined,
        tools: input.tools as string[] | undefined,
        maxTurns: (input.maxTurns as number) || 10,
      })

      // Roll up token usage to parent
      context.onProgress({
        type: 'usage',
        usage: {
          inputTokens: result.usage.inputTokens,
          outputTokens: result.usage.outputTokens,
          cacheReadTokens: result.usage.cacheReadTokens,
          cacheWriteTokens: result.usage.cacheWriteTokens,
        },
      })

      return { content: result.text || '[Sub-agent completed with no output]' }
    } catch (err: unknown) {
      const error = err as Error
      return { content: `Sub-agent error: ${error.message}`, isError: true }
    }
  },
}
