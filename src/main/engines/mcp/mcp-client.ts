import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import type { McpServerConfig } from '../../../shared/claude-settings-types'

export interface McpTool {
  name: string
  description?: string
  inputSchema: {
    type: 'object'
    properties: Record<string, unknown>
    required?: string[]
  }
  serverName: string
}

export interface McpToolCallResult {
  content: string
  isError: boolean
}

export class McpClient {
  private client: Client
  private transport: StdioClientTransport | null = null
  private connected = false
  readonly serverName: string

  constructor(serverName: string) {
    this.serverName = serverName
    this.client = new Client(
      { name: 'claude-orbiter', version: '1.0.0' },
      { capabilities: {} }
    )
  }

  async connect(config: McpServerConfig): Promise<void> {
    if (this.connected) return

    if (config.command) {
      // Stdio transport — spawn a local server process
      this.transport = new StdioClientTransport({
        command: config.command,
        args: config.args || [],
        env: config.env || undefined,
      })
      await this.client.connect(this.transport)
      this.connected = true
    } else if (config.url) {
      // HTTP/SSE — not yet implemented, would use StreamableHTTPClientTransport
      throw new Error(`HTTP/SSE MCP transport not yet supported for ${this.serverName}`)
    } else {
      throw new Error(`MCP server ${this.serverName}: no command or url configured`)
    }
  }

  async listTools(): Promise<McpTool[]> {
    if (!this.connected) return []

    const result = await this.client.listTools()
    return result.tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema as McpTool['inputSchema'],
      serverName: this.serverName,
    }))
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<McpToolCallResult> {
    if (!this.connected) {
      return { content: 'MCP server not connected', isError: true }
    }

    try {
      const result = await this.client.callTool({ name, arguments: args })
      const contentArr = result.content as Array<{ type: string; text?: string }>
      const text = contentArr
        .filter((c) => c.type === 'text' && c.text)
        .map((c) => c.text!)
        .join('\n')

      return { content: text || JSON.stringify(result.content), isError: !!result.isError }
    } catch (err: unknown) {
      const error = err as Error
      return { content: `MCP tool error: ${error.message}`, isError: true }
    }
  }

  async disconnect(): Promise<void> {
    if (!this.connected) return
    try {
      await this.client.close()
    } catch { /* ignore close errors */ }
    this.connected = false
    this.transport = null
  }

  isConnected(): boolean {
    return this.connected
  }
}
