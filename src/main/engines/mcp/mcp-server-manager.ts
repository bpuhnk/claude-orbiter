import { McpClient, type McpTool } from './mcp-client'
import type { McpServerConfig } from '../../../shared/claude-settings-types'

/**
 * Manages MCP server connections for a single SDK engine instance.
 * Each engine has its own server manager — no sharing between engines.
 */
export class McpServerManager {
  private clients = new Map<string, McpClient>()

  /** Connect to all configured MCP servers */
  async connectAll(servers: Record<string, McpServerConfig>): Promise<void> {
    const promises = Object.entries(servers).map(async ([name, config]) => {
      try {
        const client = new McpClient(name)
        await client.connect(config)
        this.clients.set(name, client)
        console.log(`[MCP] Connected to server: ${name}`)
      } catch (err: unknown) {
        console.error(`[MCP] Failed to connect to ${name}:`, (err as Error).message)
      }
    })
    await Promise.allSettled(promises)
  }

  /** Connect to a single server */
  async connectServer(name: string, config: McpServerConfig): Promise<void> {
    // Disconnect existing if any
    await this.disconnectServer(name)
    const client = new McpClient(name)
    await client.connect(config)
    this.clients.set(name, client)
  }

  /** Disconnect a single server */
  async disconnectServer(name: string): Promise<void> {
    const client = this.clients.get(name)
    if (client) {
      await client.disconnect()
      this.clients.delete(name)
    }
  }

  /** Get all tools from all connected servers */
  async getAllTools(): Promise<McpTool[]> {
    const tools: McpTool[] = []
    for (const client of this.clients.values()) {
      try {
        const serverTools = await client.listTools()
        tools.push(...serverTools)
      } catch (err: unknown) {
        console.error(`[MCP] Failed to list tools from ${client.serverName}:`, (err as Error).message)
      }
    }
    return tools
  }

  /** Call a tool on the appropriate server */
  async callTool(toolName: string, args: Record<string, unknown>): Promise<{ content: string; isError: boolean }> {
    // Find which server has this tool
    for (const client of this.clients.values()) {
      try {
        const tools = await client.listTools()
        if (tools.some((t) => t.name === toolName)) {
          return client.callTool(toolName, args)
        }
      } catch { /* skip */ }
    }
    return { content: `MCP tool "${toolName}" not found on any connected server`, isError: true }
  }

  /** Disconnect all servers */
  async disconnectAll(): Promise<void> {
    const promises = [...this.clients.values()].map((c) => c.disconnect())
    await Promise.allSettled(promises)
    this.clients.clear()
  }

  /** Get list of connected server names */
  getConnectedServers(): string[] {
    return [...this.clients.keys()]
  }
}
