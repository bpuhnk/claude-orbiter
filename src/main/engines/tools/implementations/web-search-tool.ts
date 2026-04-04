import type { ToolDefinition } from '../tool-definition'

export const WebSearchTool: ToolDefinition = {
  name: 'WebSearch',
  description: 'Search the web and return relevant results.',
  inputSchema: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'Search query' },
    },
    required: ['query'],
  },
  isConcurrencySafe: true,
  isReadOnly: true,
  maxResultChars: 20_000,

  async execute(input) {
    const _query = input.query as string

    // Stub — search backend needs to be configured in Settings.
    // Options: Brave Search API, Tavily API, or SearXNG.
    // Will be wired up when search settings are added.
    return {
      content:
        'WebSearch is not yet configured. Set up a search API key in Settings to enable web search.',
      isError: true,
    }
  },
}
