export interface SavedPrompt {
  id: string
  name: string
  prompt: string
  category: string
  tags: string[]
  model?: string
  createdAt: number
  lastUsedAt: number
  useCount: number
  isBuiltIn: boolean
}
