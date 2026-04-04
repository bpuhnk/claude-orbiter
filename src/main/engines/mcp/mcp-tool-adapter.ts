import type { ToolDefinition } from '../tools/tool-definition'
import type { McpTool } from './mcp-client'
import type { McpServerManager } from './mcp-server-manager'

/**
 * Wraps MCP tools as ToolDefinition objects so they can be used
 * in the SDK engine's tool pool alongside native tools.
 */
export function wrapMcpToolAsDefinition(
  mcpTool: McpTool,
  serverManager: McpServerManager
): ToolDefinition {
  // MCP tool names are prefixed with mcp__{server}__{tool} to avoid collisions
  const qualifiedName = `mcp__${mcpTool.serverName}__${mcpTool.name}`

  return {
    name: qualifiedName,
    description: mcpTool.description || `MCP tool from ${mcpTool.serverName}`,
    inputSchema: mcpTool.inputSchema,
    isConcurrencySafe: true, // MCP tools are external — assume safe for concurrency
    isReadOnly: true, // Conservative default — MCP tools treated as read-only for permissions
    maxResultChars: 50_000,

    async execute(input) {
      const result = await serverManager.callTool(mcpTool.name, input)
      return { content: result.content, isError: result.isError }
    },
  }
}

/** Wrap all tools from an MCP server manager into ToolDefinition array */
export async function wrapAllMcpTools(
  serverManager: McpServerManager
): Promise<ToolDefinition[]> {
  const mcpTools = await serverManager.getAllTools()
  return mcpTools.map((tool) => wrapMcpToolAsDefinition(tool, serverManager))
}
