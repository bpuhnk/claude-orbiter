import { create } from 'zustand'
import type { AgentTemplate } from '../../shared/agent-template-types'

interface TemplateStore {
  templates: AgentTemplate[]
  initialized: boolean

  initialize: () => Promise<void>
  createTemplate: (template: Omit<AgentTemplate, 'id' | 'createdAt' | 'isBuiltIn'>) => Promise<AgentTemplate>
  updateTemplate: (id: string, partial: Partial<AgentTemplate>) => Promise<void>
  deleteTemplate: (id: string) => Promise<void>
  duplicateTemplate: (id: string) => Promise<AgentTemplate | null>

  getBuiltIn: () => AgentTemplate[]
  getCustom: () => AgentTemplate[]
  getByCategory: (category: string) => AgentTemplate[]
  getRecent: (limit: number) => AgentTemplate[]
  getById: (id: string) => AgentTemplate | undefined
  getCategories: () => string[]

  recordUse: (id: string) => void
  exportTemplate: (id: string) => string | null
  importTemplate: (json: string) => Promise<AgentTemplate | null>
}

export const useTemplateStore = create<TemplateStore>((set, get) => ({
  templates: [],
  initialized: false,

  initialize: async () => {
    if (get().initialized) return
    try {
      const templates = await window.api.loadAgentTemplates()
      set({ templates, initialized: true })
    } catch (err) {
      console.error('[TemplateStore] Failed to initialize:', err)
      set({ initialized: true })
    }
  },

  createTemplate: async (partial) => {
    const template: AgentTemplate = {
      ...partial,
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      isBuiltIn: false,
      createdAt: Date.now(),
      useCount: 0,
    }
    const templates = [...get().templates, template]
    set({ templates })
    await window.api.saveAgentTemplates(templates)
    return template
  },

  updateTemplate: async (id, partial) => {
    const templates = get().templates.map((t) =>
      t.id === id && !t.isBuiltIn ? { ...t, ...partial } : t
    )
    set({ templates })
    await window.api.saveAgentTemplates(templates)
  },

  deleteTemplate: async (id) => {
    const templates = get().templates.filter((t) => t.id !== id || t.isBuiltIn)
    set({ templates })
    await window.api.saveAgentTemplates(templates)
  },

  duplicateTemplate: async (id) => {
    const source = get().templates.find((t) => t.id === id)
    if (!source) return null
    return get().createTemplate({
      name: `${source.name} (copy)`,
      icon: source.icon,
      model: source.model,
      systemPrompt: source.systemPrompt,
      tools: [...source.tools],
      permissionMode: source.permissionMode,
      maxTurns: source.maxTurns,
      category: source.category,
      description: source.description,
      engineType: source.engineType,
    })
  },

  getBuiltIn: () => get().templates.filter((t) => t.isBuiltIn),
  getCustom: () => get().templates.filter((t) => !t.isBuiltIn),
  getByCategory: (category) => get().templates.filter((t) => t.category === category),
  getRecent: (limit) =>
    [...get().templates]
      .filter((t) => t.lastUsedAt)
      .sort((a, b) => (b.lastUsedAt || 0) - (a.lastUsedAt || 0))
      .slice(0, limit),
  getById: (id) => get().templates.find((t) => t.id === id),
  getCategories: () => {
    const cats = new Set(get().templates.map((t) => t.category))
    return Array.from(cats)
  },

  recordUse: (id) => {
    const templates = get().templates.map((t) =>
      t.id === id ? { ...t, lastUsedAt: Date.now(), useCount: (t.useCount || 0) + 1 } : t
    )
    set({ templates })
    window.api.saveAgentTemplates(templates).catch(() => {})
  },

  exportTemplate: (id) => {
    const t = get().templates.find((t) => t.id === id)
    if (!t) return null
    return JSON.stringify(t, null, 2)
  },

  importTemplate: async (json) => {
    try {
      const parsed = JSON.parse(json) as AgentTemplate
      return get().createTemplate({
        name: parsed.name,
        icon: parsed.icon,
        model: parsed.model,
        systemPrompt: parsed.systemPrompt,
        tools: parsed.tools,
        permissionMode: parsed.permissionMode,
        maxTurns: parsed.maxTurns,
        category: parsed.category,
        description: parsed.description,
        engineType: parsed.engineType,
      })
    } catch {
      return null
    }
  },
}))
