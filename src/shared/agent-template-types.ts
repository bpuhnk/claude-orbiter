import type { PermissionMode, EngineType } from './types'

export interface AgentTemplate {
  id: string
  name: string
  icon: string
  model: string
  systemPrompt: string
  tools: string[]
  permissionMode: PermissionMode
  planMode?: boolean
  maxTurns?: number
  isBuiltIn: boolean
  category: string
  description: string
  engineType?: EngineType
  extraArgs?: string[]
  createdAt?: number
  lastUsedAt?: number
  useCount?: number
}

export function getEngineType(t: AgentTemplate): EngineType {
  return t.engineType ?? 'sdk'
}
