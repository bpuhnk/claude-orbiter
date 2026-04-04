import { create } from 'zustand'
import type { SavedPrompt } from '../../shared/prompt-types'

interface PromptStore {
  prompts: SavedPrompt[]
  initialized: boolean

  initialize: () => Promise<void>
  createPrompt: (partial: Omit<SavedPrompt, 'id' | 'createdAt' | 'lastUsedAt' | 'useCount' | 'isBuiltIn'>) => Promise<SavedPrompt>
  updatePrompt: (id: string, partial: Partial<SavedPrompt>) => Promise<void>
  deletePrompt: (id: string) => Promise<void>

  getByCategory: (category: string) => SavedPrompt[]
  getRecent: (limit: number) => SavedPrompt[]
  getCategories: () => string[]

  recordUse: (id: string) => void
}

export const usePromptStore = create<PromptStore>((set, get) => ({
  prompts: [],
  initialized: false,

  initialize: async () => {
    if (get().initialized) return
    try {
      const prompts = await window.api.loadSavedPrompts()
      set({ prompts, initialized: true })
    } catch (err) {
      console.error('[PromptStore] Failed to initialize:', err)
      set({ initialized: true })
    }
  },

  createPrompt: async (partial) => {
    const prompt: SavedPrompt = {
      ...partial,
      id: `prompt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: Date.now(),
      lastUsedAt: 0,
      useCount: 0,
      isBuiltIn: false,
    }
    const prompts = [...get().prompts, prompt]
    set({ prompts })
    await window.api.saveSavedPrompts(prompts)
    return prompt
  },

  updatePrompt: async (id, partial) => {
    const prompts = get().prompts.map((p) =>
      p.id === id && !p.isBuiltIn ? { ...p, ...partial } : p
    )
    set({ prompts })
    await window.api.saveSavedPrompts(prompts)
  },

  deletePrompt: async (id) => {
    const prompts = get().prompts.filter((p) => p.id !== id || p.isBuiltIn)
    set({ prompts })
    await window.api.saveSavedPrompts(prompts)
  },

  getByCategory: (category) => get().prompts.filter((p) => p.category === category),
  getRecent: (limit) =>
    [...get().prompts]
      .filter((p) => p.lastUsedAt > 0)
      .sort((a, b) => b.lastUsedAt - a.lastUsedAt)
      .slice(0, limit),
  getCategories: () => {
    const cats = new Set(get().prompts.map((p) => p.category))
    return Array.from(cats)
  },

  recordUse: (id) => {
    const prompts = get().prompts.map((p) =>
      p.id === id ? { ...p, lastUsedAt: Date.now(), useCount: p.useCount + 1 } : p
    )
    set({ prompts })
    window.api.saveSavedPrompts(prompts).catch(() => {})
  },
}))
