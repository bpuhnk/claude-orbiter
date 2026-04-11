// ─── Group Slice ───
// Tabbed card containers — groups compatible cards into a single node.

import type { StateCreator } from 'zustand'
import type { OrbiterStore, GroupSlice, GroupEntry, GroupCategory, GroupTab } from '../orbiter-store-types'
import { registerCardType, resolveTypeId, getGroupCategory, getCardType } from '../card-registry'
import { incrementCardCounter } from '../lib/position'
import { GroupCard } from '../../components/Card/GroupCard'

registerCardType({
  typeId: 'groupCard',
  component: GroupCard,
  dragHandle: '.drag-handle__group',
  defaultWidth: 480, defaultHeight: 500,
  defaultPosition: { x: 200, y: 200 },
  exists: (state, id) => !!state.groups?.[id],
  storeKey: 'groups',
})

const MAX_TABS = 5

/** Check if a group is a project group (has a projectCard tab) */
export function isProjectGroup(group: GroupEntry): boolean {
  return group.tabs.some((t) => t.typeId === 'projectCard')
}

export const createGroupSlice: StateCreator<OrbiterStore, [], [], GroupSlice> = (set, get) => ({
  groups: {},

  createGroup: (cardIdA, cardIdB) => {
    const state = get()
    const stateObj = state as unknown as Record<string, any>

    const typeIdA = resolveTypeId(stateObj, cardIdA)
    const typeIdB = resolveTypeId(stateObj, cardIdB)
    if (!typeIdA || !typeIdB) return null

    const catA = getGroupCategory(typeIdA)
    const catB = getGroupCategory(typeIdB)
    if (!catA || !catB || catA !== catB) return null

    // Neither can already be in a group
    if (state.getGroupForCard(cardIdA) || state.getGroupForCard(cardIdB)) return null

    const category: GroupCategory = catA

    // Project cards are always the lead (tabs[0])
    let tabs: GroupTab[]
    if (typeIdA === 'projectCard') {
      tabs = [{ cardId: cardIdA, typeId: typeIdA }, { cardId: cardIdB, typeId: typeIdB }]
    } else if (typeIdB === 'projectCard') {
      tabs = [{ cardId: cardIdB, typeId: typeIdB }, { cardId: cardIdA, typeId: typeIdA }]
    } else {
      tabs = [{ cardId: cardIdA, typeId: typeIdA }, { cardId: cardIdB, typeId: typeIdB }]
    }

    // Inherit position from the lead card
    const leadEntity = findEntity(stateObj, tabs[0].cardId)
    const otherEntity = findEntity(stateObj, tabs[1].cardId)
    const position = leadEntity?.position || otherEntity?.position || { x: 200, y: 200 }

    // Size = max of both
    const w1 = leadEntity?.size?.width || getCardType(tabs[0].typeId)?.defaultWidth || 400
    const w2 = otherEntity?.size?.width || getCardType(tabs[1].typeId)?.defaultWidth || 400
    const h1 = leadEntity?.size?.height || getCardType(tabs[0].typeId)?.defaultHeight || 400
    const h2 = otherEntity?.size?.height || getCardType(tabs[1].typeId)?.defaultHeight || 400
    const size = { width: Math.max(w1, w2, 420), height: Math.max(h1, h2, 420) }

    const groupId = `group-${incrementCardCounter()}`
    const group: GroupEntry = { id: groupId, category, tabs, activeTabIndex: 0, position, size }

    // Re-target any editors docked to member cards → dock to the new group instead
    const editorUpdates: Record<string, any> = {}
    for (const editor of Object.values(state.editors)) {
      if (editor.dockedTo && (editor.dockedTo.targetId === cardIdA || editor.dockedTo.targetId === cardIdB)) {
        editorUpdates[editor.id] = { ...editor, dockedTo: { ...editor.dockedTo, targetId: groupId } }
      }
    }
    const hasEditorUpdates = Object.keys(editorUpdates).length > 0

    set((s) => ({
      groups: { ...s.groups, [groupId]: group },
      ...(hasEditorUpdates ? { editors: { ...s.editors, ...editorUpdates } } : {}),
    }))
    return groupId
  },

  addTabToGroup: (groupId, cardId) => {
    const state = get()
    const group = state.groups[groupId]
    if (!group || group.tabs.length >= MAX_TABS) return false

    const stateObj = state as unknown as Record<string, any>
    const typeId = resolveTypeId(stateObj, cardId)
    if (!typeId) return false

    const cat = getGroupCategory(typeId)
    if (cat !== group.category) return false

    // Already in a group?
    if (state.getGroupForCard(cardId)) return false

    const newTab: GroupTab = { cardId, typeId }
    let tabs: GroupTab[]
    let activeTabIndex: number

    // Project cards always go to index 0
    if (typeId === 'projectCard') {
      tabs = [newTab, ...group.tabs]
      activeTabIndex = 0
    } else {
      tabs = [...group.tabs, newTab]
      activeTabIndex = tabs.length - 1
    }

    // Re-target any editors docked to this card → dock to the group instead
    const editorUpdates: Record<string, any> = {}
    for (const editor of Object.values(state.editors)) {
      if (editor.dockedTo?.targetId === cardId) {
        editorUpdates[editor.id] = { ...editor, dockedTo: { ...editor.dockedTo, targetId: groupId } }
      }
    }

    set((s) => ({
      groups: { ...s.groups, [groupId]: { ...group, tabs, activeTabIndex } },
      ...(Object.keys(editorUpdates).length > 0 ? { editors: { ...s.editors, ...editorUpdates } } : {}),
    }))
    return true
  },

  removeTabFromGroup: (groupId, tabIndex) => {
    const state = get()
    const group = state.groups[groupId]
    if (!group || tabIndex < 0 || tabIndex >= group.tabs.length) return

    const removedTab = group.tabs[tabIndex]

    // If removing project tab, cascade dismiss (project-slice handles full cleanup)
    if (removedTab.typeId === 'projectCard') {
      state.dismissProject(removedTab.cardId)
      return
    }

    // Can't remove quickCommands from project groups (permanently attached)
    if (isProjectGroup(group) && removedTab.typeId === 'quickCommandsCard') return

    // Would drop to 1 tab — dissolve instead
    if (group.tabs.length <= 2) {
      state.dissolveGroup(groupId)
      return
    }

    const tabs = group.tabs.filter((_, i) => i !== tabIndex)
    let activeTabIndex = group.activeTabIndex
    if (activeTabIndex >= tabs.length) activeTabIndex = tabs.length - 1
    else if (tabIndex < activeTabIndex) activeTabIndex--

    // Restore removed card's position near the group
    const pos = group.position || { x: 200, y: 200 }
    const restoredPos = { x: pos.x + (group.size?.width || 480) + 40, y: pos.y }
    updateEntityPosition(state as unknown as Record<string, any>, removedTab.cardId, restoredPos, set)

    set((s) => ({
      groups: { ...s.groups, [groupId]: { ...group, tabs, activeTabIndex } }
    }))
  },

  setActiveGroupTab: (groupId, tabIndex) => {
    const state = get()
    const group = state.groups[groupId]
    if (!group || tabIndex < 0 || tabIndex >= group.tabs.length) return
    set((s) => ({
      groups: { ...s.groups, [groupId]: { ...group, activeTabIndex: tabIndex } }
    }))
  },

  splitTabToStandalone: (groupId, tabIndex) => {
    const state = get()
    const group = state.groups[groupId]
    if (!group || tabIndex < 0 || tabIndex >= group.tabs.length) return

    const tab = group.tabs[tabIndex]

    // Can't split the project card (it's the king)
    if (tab.typeId === 'projectCard') return

    // Can't split quickCommands from project groups (permanently attached)
    if (isProjectGroup(group) && tab.typeId === 'quickCommandsCard') return

    // Position the extracted card to the right of the group
    const pos = group.position || { x: 200, y: 200 }
    const restoredPos = { x: pos.x + (group.size?.width || 480) + 40, y: pos.y }
    updateEntityPosition(state as unknown as Record<string, any>, tab.cardId, restoredPos, set)

    // Would drop to 1 tab — dissolve
    if (group.tabs.length <= 2) {
      // Remove the split tab first, then dissolve the remaining
      const remaining = group.tabs.filter((_, i) => i !== tabIndex)
      const remainingTab = remaining[0]
      const remainPos = group.position || { x: 200, y: 200 }
      updateEntityPosition(state as unknown as Record<string, any>, remainingTab.cardId, remainPos, set)

      // Undock any editors that were docked to this group
      const editorUpdates: Record<string, any> = {}
      for (const editor of Object.values(state.editors)) {
        if (editor.dockedTo?.targetId === groupId) {
          const dockSide = editor.dockedTo.side
          const newX = dockSide === 'right'
            ? pos.x + (group.size?.width || 480) + 20
            : pos.x - 620
          editorUpdates[editor.id] = { ...editor, dockedTo: undefined, position: { x: newX, y: pos.y } }
        }
      }

      set((s) => {
        const { [groupId]: _, ...rest } = s.groups
        return {
          groups: rest,
          ...(Object.keys(editorUpdates).length > 0 ? { editors: { ...s.editors, ...editorUpdates } } : {}),
        }
      })
      return
    }

    const tabs = group.tabs.filter((_, i) => i !== tabIndex)
    let activeTabIndex = group.activeTabIndex
    if (activeTabIndex >= tabs.length) activeTabIndex = tabs.length - 1
    else if (tabIndex < activeTabIndex) activeTabIndex--

    set((s) => ({
      groups: { ...s.groups, [groupId]: { ...group, tabs, activeTabIndex } }
    }))
  },

  dissolveGroup: (groupId) => {
    const state = get()
    const group = state.groups[groupId]
    if (!group) return

    // Project groups cannot be dissolved
    if (isProjectGroup(group)) return

    // Stagger remaining tabs' positions from group position
    const basePos = group.position || { x: 200, y: 200 }
    for (let i = 0; i < group.tabs.length; i++) {
      const tab = group.tabs[i]
      const pos = { x: basePos.x + i * 60, y: basePos.y + i * 40 }
      updateEntityPosition(state as unknown as Record<string, any>, tab.cardId, pos, set)
    }

    // Undock any editors that were docked to this group
    const editorUpdates: Record<string, any> = {}
    for (const editor of Object.values(state.editors)) {
      if (editor.dockedTo?.targetId === groupId) {
        const side = editor.dockedTo.side
        const newX = side === 'right'
          ? basePos.x + (group.size?.width || 480) + 20
          : basePos.x - 620
        editorUpdates[editor.id] = {
          ...editor,
          dockedTo: undefined,
          position: { x: newX, y: basePos.y },
        }
      }
    }

    set((s) => {
      const { [groupId]: _, ...rest } = s.groups
      return {
        groups: rest,
        ...(Object.keys(editorUpdates).length > 0 ? { editors: { ...s.editors, ...editorUpdates } } : {}),
      }
    })
  },

  getGroupForCard: (cardId) => {
    const { groups } = get()
    for (const group of Object.values(groups)) {
      if (group.tabs.some((t) => t.cardId === cardId)) return group.id
    }
    return null
  },
})

// ─── Helpers ───

function findEntity(state: Record<string, any>, cardId: string): { position?: { x: number; y: number }; size?: { width: number; height: number } } | null {
  for (const key of ['projects', 'cards', 'terminals', 'editors', 'browsers', 'quickCommands', 'databases', 'queryCards', 'tableCards']) {
    if (state[key]?.[cardId]) return state[key][cardId]
  }
  return null
}

function updateEntityPosition(state: Record<string, any>, cardId: string, position: { x: number; y: number }, set: any) {
  for (const key of ['projects', 'cards', 'terminals', 'editors', 'browsers', 'quickCommands', 'databases', 'queryCards', 'tableCards']) {
    if (state[key]?.[cardId]) {
      set((s: any) => ({
        [key]: { ...s[key], [cardId]: { ...s[key][cardId], position } }
      }))
      return
    }
  }
}
