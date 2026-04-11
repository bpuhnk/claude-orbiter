// ─── Database Slice ───

import type { StateCreator } from 'zustand'
import type { OrbiterStore, DatabaseSlice, DatabaseCardStoreEntry, QueryCardStoreEntry, QueryTabEntry, TableCardStoreEntry, SavedConnection, DatabaseConfig } from '../orbiter-store-types'
import { registerCardType } from '../card-registry'
import { getZonePosition, NODE_GAP } from '../lib/position'
import { DatabaseCard } from '../../components/Card/DatabaseCard'
import { QueryCard } from '../../components/Card/QueryCard'
import { TableCard } from '../../components/Card/TableCard'

registerCardType({
  typeId: 'databaseCard',
  component: DatabaseCard,
  dragHandle: '.drag-handle__database',
  defaultWidth: 320, defaultHeight: 420,
  defaultPosition: { x: 100, y: 100 },
  exists: (state, id) => !!state.databases[id],
  storeKey: 'databases',
  groupCategory: 'workspace',
})

registerCardType({
  typeId: 'queryCard',
  component: QueryCard,
  dragHandle: '.drag-handle__queryCard',
  defaultWidth: 600, defaultHeight: 500,
  defaultPosition: { x: 500, y: 100 },
  exists: (state, id) => !!state.queryCards[id],
  storeKey: 'queryCards',
})

registerCardType({
  typeId: 'tableCard',
  component: TableCard,
  dragHandle: '.drag-handle__tableCard',
  defaultWidth: 700, defaultHeight: 500,
  defaultPosition: { x: 500, y: 300 },
  exists: (state, id) => !!state.tableCards[id],
  storeKey: 'tableCards',
})

export const createDatabaseSlice: StateCreator<OrbiterStore, [], [], DatabaseSlice> = (set, get) => ({
  databases: {},
  queryCards: {},
  tableCards: {},
  savedConnections: [],

  openDatabaseCard: (parentProjectId) => {
    const id = `db-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    const state = get()
    const project = parentProjectId ? state.projects[parentProjectId] : null
    const position = project?.position
      ? (() => {
          const siblings = Object.values(state.databases)
            .filter((db) => state.connections.some((c) => c.source === parentProjectId && c.target === db.id))
          return getZonePosition({
            anchor: project.position!,
            anchorSize: { w: 400, h: 380 },
            direction: 'left',
            offset: { x: -320 - NODE_GAP, y: 0 },
            cardSize: { w: 320, h: 420 },
            siblings,
            siblingDefaultSize: { w: 320, h: 420 },
          })
        })()
      : { x: 200, y: 200 }

    const entry: DatabaseCardStoreEntry = {
      id, config: null, status: 'disconnected',
      connectionId: null, serverVersion: null, latencyMs: null, error: null, position,
    }
    set({
      databases: { ...state.databases, [id]: entry },
      connections: parentProjectId
        ? [...state.connections, { source: parentProjectId, target: id, toolUseId: `db-${id}` }]
        : state.connections,
    })

    // Add to project group if one exists
    if (parentProjectId) {
      const groupId = get().getGroupForCard(parentProjectId)
      if (groupId) {
        get().addTabToGroup(groupId, id)
      }
    }
  },

  updateDatabaseCard: (id, partial) => {
    set((state) => {
      const existing = state.databases[id]
      if (!existing) return state
      return { databases: { ...state.databases, [id]: { ...existing, ...partial } } }
    })
  },

  dismissDatabaseCard: (id) => {
    set((state) => {
      const { [id]: _, ...rest } = state.databases
      const queryCards = { ...state.queryCards }
      const tableCards = { ...state.tableCards }
      const childIds = new Set<string>([id])
      for (const [qid, qc] of Object.entries(queryCards)) {
        if (qc.parentDatabaseId === id) { delete queryCards[qid]; childIds.add(qid) }
      }
      for (const [tid, tc] of Object.entries(tableCards)) {
        if (tc.parentDatabaseId === id) { delete tableCards[tid]; childIds.add(tid) }
      }
      const connections = state.connections.filter(
        (c) => !childIds.has(c.source) && !childIds.has(c.target)
      )
      // Clean up groups referencing this database card
      const newGroups = { ...state.groups }
      for (const [gid, group] of Object.entries(newGroups)) {
        const remaining = group.tabs.filter((t) => t.cardId !== id)
        if (remaining.length < 2) delete newGroups[gid]
        else if (remaining.length !== group.tabs.length) {
          newGroups[gid] = { ...group, tabs: remaining, activeTabIndex: Math.min(group.activeTabIndex, remaining.length - 1) }
        }
      }
      return { databases: rest, queryCards, tableCards, connections, groups: newGroups }
    })
  },

  saveConnection: (config, label) => {
    set((state) => {
      const fingerprint = config.connectionString
        || config.filePath
        || `${config.type}://${config.username || ''}@${config.host || ''}:${config.port || ''}/${config.database || ''}`
      const existing = state.savedConnections.find((sc) => {
        const ef = sc.config.connectionString
          || sc.config.filePath
          || `${sc.config.type}://${sc.config.username || ''}@${sc.config.host || ''}:${sc.config.port || ''}/${sc.config.database || ''}`
        return ef === fingerprint
      })
      if (existing) {
        return {
          savedConnections: state.savedConnections.map((sc) =>
            sc.id === existing.id ? { ...sc, config: { ...config, persistSession: true }, label: label || sc.label } : sc
          ),
        }
      }
      let parsedHost: string | null = null
      if (config.connectionString) {
        try { parsedHost = new URL(config.connectionString).hostname } catch { /* malformed URL */ }
      }
      const autoLabel = label
        || config.filePath?.split('/').pop()
        || parsedHost
        || `${config.host || 'localhost'}/${config.database || 'db'}`
      const entry: SavedConnection = {
        id: `sc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: autoLabel, config: { ...config, persistSession: true }, createdAt: Date.now(),
      }
      return { savedConnections: [...state.savedConnections, entry] }
    })
  },

  deleteSavedConnection: (connectionId) => {
    set((state) => ({
      savedConnections: state.savedConnections.filter((sc) => sc.id !== connectionId),
    }))
  },

  openQueryCard: (parentDatabaseId, connectionId, sql, autoExecute, params) => {
    const id = `qc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    const state = get()
    const dbCard = state.databases[parentDatabaseId]
    const position = dbCard?.position
      ? (() => {
          const siblings = [
            ...Object.values(state.queryCards).filter((q) => q.parentDatabaseId === parentDatabaseId),
            ...Object.values(state.tableCards).filter((t) => t.parentDatabaseId === parentDatabaseId),
          ]
          return getZonePosition({
            anchor: dbCard.position!,
            anchorSize: { w: 320, h: 420 },
            direction: 'down',
            offset: { x: -600 - NODE_GAP, y: 0 },
            cardSize: { w: 600, h: 500 },
            siblings,
            siblingDefaultSize: { w: 600, h: 500 },
          })
        })()
      : { x: 400, y: 200 }

    const entry: QueryCardStoreEntry = {
      id, parentDatabaseId, connectionId,
      tabs: [{ id: `tab-${Date.now()}`, label: 'query-1.sql', sql: sql || '', result: null, error: null, isExecuting: false }],
      activeTabIndex: 0, autoExecute: autoExecute || false, autoExecuteParams: params, position,
    }
    set({
      queryCards: { ...state.queryCards, [id]: entry },
      connections: [...state.connections, { source: parentDatabaseId, target: id, toolUseId: `qc-${id}` }],
    })
  },

  dismissQueryCard: (id) => {
    set((state) => {
      const { [id]: _, ...rest } = state.queryCards
      return { queryCards: rest, connections: state.connections.filter((c) => c.source !== id && c.target !== id) }
    })
  },

  addQueryTab: (queryCardId, sql) => {
    set((state) => {
      const card = state.queryCards[queryCardId]
      if (!card) return state
      const tabNum = card.tabs.length + 1
      const newTab: QueryTabEntry = {
        id: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: `query-${tabNum}.sql`, sql: sql || '',
        result: null, error: null, isExecuting: false,
      }
      return {
        queryCards: {
          ...state.queryCards,
          [queryCardId]: { ...card, tabs: [...card.tabs, newTab], activeTabIndex: card.tabs.length },
        },
      }
    })
  },

  closeQueryTab: (queryCardId, tabIndex) => {
    set((state) => {
      const card = state.queryCards[queryCardId]
      if (!card || card.tabs.length <= 1) return state
      const tabs = card.tabs.filter((_, i) => i !== tabIndex)
      let activeTabIndex = card.activeTabIndex
      if (activeTabIndex >= tabs.length) activeTabIndex = tabs.length - 1
      else if (tabIndex < activeTabIndex) activeTabIndex--
      return {
        queryCards: { ...state.queryCards, [queryCardId]: { ...card, tabs, activeTabIndex } },
      }
    })
  },

  setActiveQueryTab: (queryCardId, tabIndex) => {
    set((state) => {
      const card = state.queryCards[queryCardId]
      if (!card || tabIndex < 0 || tabIndex >= card.tabs.length) return state
      return {
        queryCards: { ...state.queryCards, [queryCardId]: { ...card, activeTabIndex: tabIndex } },
      }
    })
  },

  updateQueryTab: (queryCardId, tabId, partial) => {
    set((state) => {
      const card = state.queryCards[queryCardId]
      if (!card) return state
      const tabs = card.tabs.map((t) => t.id === tabId ? { ...t, ...partial } : t)
      return {
        queryCards: { ...state.queryCards, [queryCardId]: { ...card, tabs } },
      }
    })
  },

  openTableCard: (parentDatabaseId, connectionId, tableName, schema) => {
    const id = `tc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    const state = get()
    const dbCard = state.databases[parentDatabaseId]
    const position = dbCard?.position
      ? (() => {
          const siblings = [
            ...Object.values(state.queryCards).filter((q) => q.parentDatabaseId === parentDatabaseId),
            ...Object.values(state.tableCards).filter((t) => t.parentDatabaseId === parentDatabaseId),
          ]
          return getZonePosition({
            anchor: dbCard.position!,
            anchorSize: { w: 320, h: 420 },
            direction: 'down',
            offset: { x: -700 - NODE_GAP, y: 0 },
            cardSize: { w: 700, h: 500 },
            siblings,
            siblingDefaultSize: { w: 700, h: 500 },
          })
        })()
      : { x: 400, y: 400 }

    const entry: TableCardStoreEntry = {
      id, parentDatabaseId, connectionId, tableName, schema, position,
    }
    set({
      tableCards: { ...state.tableCards, [id]: entry },
      connections: [...state.connections, { source: parentDatabaseId, target: id, toolUseId: `tc-${id}` }],
    })
  },

  dismissTableCard: (id) => {
    set((state) => {
      const { [id]: _, ...rest } = state.tableCards
      return { tableCards: rest, connections: state.connections.filter((c) => c.source !== id && c.target !== id) }
    })
  },
})
