// ─── Card Type Registry ───
// Central registry for all canvas node types. Each slice registers its card type(s)
// at import time. Canvas.tsx consumes the registry to build ReactFlow nodeTypes
// and nodes dynamically — no hardcoded mapping needed.

import type { ComponentType } from 'react'
import type { NodeProps, Node } from '@xyflow/react'
import { createSafeNode } from '../components/Card/SafeNode'

export type GroupCategory = 'workspace' | 'terminal'

export interface CardTypeDefinition {
  /** Unique key — used as ReactFlow node type */
  typeId: string
  /** React component to render */
  component: ComponentType<NodeProps>
  /** CSS class for drag handle */
  dragHandle: string
  /** Default dimensions for edge routing */
  defaultWidth: number
  defaultHeight: number
  /** Default position when no parent context */
  defaultPosition: { x: number; y: number }
  /** Check if entity exists in store (for SafeNode) */
  exists: (state: any, id: string) => boolean
  /** Can this entity be hidden when parent is docked? */
  canHide?: boolean
  /** Store property key that holds the Record<string, EntityState> */
  storeKey: string
  /** Group compatibility — cards with the same category can be grouped */
  groupCategory?: GroupCategory
}

const registry = new Map<string, CardTypeDefinition>()

export function registerCardType(def: CardTypeDefinition): void {
  registry.set(def.typeId, def)
}

export function getCardType(typeId: string): CardTypeDefinition | undefined {
  return registry.get(typeId)
}

export function getAllCardTypes(): CardTypeDefinition[] {
  return [...registry.values()]
}

/** Build ReactFlow nodeTypes from registry (call once at module level in Canvas) */
export function buildNodeTypes(): Record<string, ComponentType<NodeProps>> {
  const types: Record<string, ComponentType<NodeProps>> = {}
  for (const def of registry.values()) {
    types[def.typeId] = createSafeNode(def.component, def.exists)
  }
  return types
}

/** Get the group category for a registered card type */
export function getGroupCategory(typeId: string): GroupCategory | undefined {
  return registry.get(typeId)?.groupCategory
}

/** Resolve a card/entity ID to its registry typeId by scanning all collections */
export function resolveTypeId(state: Record<string, any>, cardId: string): string | undefined {
  for (const def of registry.values()) {
    const collection = state[def.storeKey]
    if (collection && collection[cardId]) return def.typeId
  }
  return undefined
}

/** Get default dimensions for a node type (for edge routing) */
export function getNodeDimensions(typeId: string): { width: number; height: number } {
  const def = registry.get(typeId)
  if (def) return { width: def.defaultWidth, height: def.defaultHeight }
  if (typeId === 'groupCard') return { width: 480, height: 500 }
  return { width: 380, height: 400 }
}

/** Build all ReactFlow nodes from store state using registry */
export function buildNodesFromRegistry(
  state: Record<string, any>,
  dockedChildIds?: Set<string>,
  groupedCardIds?: Set<string>
): Node[] {
  const nodes: Node[] = []
  const isHidden = (id: string) => dockedChildIds?.has(id) || false
  const isGrouped = (id: string) => groupedCardIds?.has(id) || false

  for (const def of registry.values()) {
    const collection = state[def.storeKey]
    if (!collection) continue

    for (const entity of Object.values(collection) as Array<{ id: string; position?: { x: number; y: number }; docked?: boolean }>) {
      if (isGrouped(entity.id)) continue
      nodes.push({
        id: entity.id,
        type: def.typeId,
        position: entity.position || def.defaultPosition,
        data: {},
        draggable: true,
        dragHandle: def.dragHandle,
        hidden: def.canHide ? isHidden(entity.id) : false,
      })
    }
  }

  return nodes
}

/** Find which store collection key a node belongs to */
export function findNodeCollection(state: Record<string, any>, nodeId: string): string | null {
  if (state.groups && state.groups[nodeId]) return 'groups'
  for (const def of registry.values()) {
    const collection = state[def.storeKey]
    if (collection && collection[nodeId]) return def.storeKey
  }
  return null
}

/**
 * Update a field (position, size) for any registered entity type.
 * Returns a partial state update or null if the node wasn't found.
 */
export function updateEntityField(
  state: Record<string, any>,
  nodeId: string,
  field: string,
  value: any
): Record<string, any> | null {
  // Check groups first
  if (state.groups && state.groups[nodeId]) {
    return {
      groups: {
        ...state.groups,
        [nodeId]: { ...state.groups[nodeId], [field]: value }
      }
    }
  }
  for (const def of registry.values()) {
    const collection = state[def.storeKey]
    if (collection && collection[nodeId]) {
      return {
        [def.storeKey]: {
          ...collection,
          [nodeId]: { ...collection[nodeId], [field]: value }
        }
      }
    }
  }
  return null
}
