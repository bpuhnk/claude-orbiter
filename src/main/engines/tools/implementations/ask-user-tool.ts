import type { ToolDefinition } from '../tool-definition'

export const AskUserQuestionTool: ToolDefinition = {
  name: 'AskUserQuestion',
  description:
    'Ask the user a question and wait for their response. Use this when you need clarification or input.',
  inputSchema: {
    type: 'object',
    properties: {
      question: { type: 'string', description: 'The question to ask the user' },
      options: {
        type: 'array',
        items: { type: 'string' },
        description: 'Multiple choice options (optional)',
      },
      allow_freeform: {
        type: 'boolean',
        description: 'Allow free-form text response in addition to options',
      },
    },
    required: ['question'],
  },
  isConcurrencySafe: false, // blocks on user input
  isReadOnly: true,
  requiresUserInteraction: true,

  async execute(input, context) {
    if (!context.waitForUserResponse) {
      return { content: 'User interaction not available in this context.', isError: true }
    }

    const response = await context.waitForUserResponse({
      question: input.question as string,
      options: input.options as string[] | undefined,
      allowFreeform: (input.allow_freeform as boolean) ?? true,
    })

    return { content: response }
  },
}
