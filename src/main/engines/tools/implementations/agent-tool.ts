import type { ToolDefinition, ToolContext } from '../tool-definition'
import type { SdkEngineConfig } from '../../sdk-engine'

const MAX_DEPTH = 8

export const AgentTool: ToolDefinition = {
  name: 'Agent',
  description:
    'Launch a sub-agent to handle a complex task autonomously. The sub-agent runs in the background ' +
    'and returns its result when complete. Use this for tasks that require multiple steps or independent work.',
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
    const modelOverride = input.model as string | undefined
    const toolsOverride = input.tools as string[] | undefined
    const maxTurns = (input.maxTurns as number) || 10

    // Check nesting depth
    const depth = (context as ToolContext & { depth?: number }).depth || 1
    if (depth >= MAX_DEPTH) {
      return {
        content: `Maximum agent nesting depth (${MAX_DEPTH}) reached. Cannot spawn sub-agent.`,
        isError: true,
      }
    }

    // Get parent engine config from context
    const parentConfig = (context as ToolContext & { engineConfig?: SdkEngineConfig }).engineConfig
    if (!parentConfig) {
      return { content: 'Sub-agent spawning not available in this context.', isError: true }
    }

    try {
      // Dynamically import to avoid circular dependency
      const { SdkEngine } = await import('../../sdk-engine')

      const childEngine = new SdkEngine({
        auth: parentConfig.auth,
        model: modelOverride || parentConfig.model,
        systemPrompt: parentConfig.systemPrompt,
        cwd: parentConfig.cwd,
        allowedTools: toolsOverride || parentConfig.allowedTools,
        maxTurns,
        permissionMode: parentConfig.permissionMode,
      })

      // Run the sub-agent to completion
      let resultText = ''
      for await (const event of childEngine.sendMessage(prompt)) {
        if (event.type === 'text_delta' && event.text) {
          resultText += event.text
        }
        if (event.type === 'error') {
          resultText += `\nError: ${event.error}`
        }
      }

      // Clean up
      childEngine.destroy()

      // Roll up token usage to parent
      const childUsage = childEngine.getUsage()
      context.onProgress({
        type: 'usage',
        usage: {
          inputTokens: childUsage.inputTokens,
          outputTokens: childUsage.outputTokens,
          cacheReadTokens: childUsage.cacheReadTokens,
          cacheWriteTokens: childUsage.cacheWriteTokens,
        },
      })

      return { content: resultText || '[Sub-agent completed with no output]' }
    } catch (err: unknown) {
      const error = err as Error
      return { content: `Sub-agent error: ${error.message}`, isError: true }
    }
  },
}
