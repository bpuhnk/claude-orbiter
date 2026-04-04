import type { ToolDefinition } from './tool-definition'
import { ReadTool } from './implementations/read-tool'
import { GlobTool } from './implementations/glob-tool'
import { GrepTool } from './implementations/grep-tool'
import { WebFetchTool } from './implementations/web-fetch-tool'
import { WebSearchTool } from './implementations/web-search-tool'
import { AskUserQuestionTool } from './implementations/ask-user-tool'
import { EditTool } from './implementations/edit-tool'
import { WriteTool } from './implementations/write-tool'
import { BashTool } from './implementations/bash-tool'
import { AgentTool } from './implementations/agent-tool'

/** All available tool implementations */
const ALL_TOOLS: ToolDefinition[] = [
  ReadTool,
  GlobTool,
  GrepTool,
  WebFetchTool,
  WebSearchTool,
  AskUserQuestionTool,
  EditTool,
  WriteTool,
  BashTool,
  AgentTool,
]

const TOOL_MAP = new Map(ALL_TOOLS.map((t) => [t.name, t]))

/** Get a tool by name */
export function getTool(name: string): ToolDefinition | undefined {
  return TOOL_MAP.get(name)
}

/** Get all available tools */
export function getAllTools(): ToolDefinition[] {
  return ALL_TOOLS
}

/** Assemble tool pool — if allowedTools is empty, return all tools */
export function assembleToolPool(allowedTools?: string[]): ToolDefinition[] {
  if (!allowedTools || allowedTools.length === 0) {
    return ALL_TOOLS
  }
  return allowedTools
    .map((name) => TOOL_MAP.get(name))
    .filter((t): t is ToolDefinition => t !== undefined)
}

/** Build API tool definitions from a tool pool (sent to Claude) */
export function buildApiToolDefinitions(
  tools: ToolDefinition[]
): Array<{ name: string; description: string; input_schema: unknown }> {
  return tools.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.inputSchema,
  }))
}
