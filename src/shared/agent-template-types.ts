import type { PermissionMode } from './types'

export interface AgentTemplate {
  id: string
  name: string
  icon: string
  model: string
  systemPrompt: string
  tools: string[]
  permissionMode: PermissionMode
  maxTurns?: number
  isBuiltIn: boolean
  category: string
  description: string
  createdAt?: number
  lastUsedAt?: number
  useCount?: number
}
