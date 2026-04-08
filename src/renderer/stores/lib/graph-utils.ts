// ─── Graph Utilities ───
// Recursive child collection and entity removal for the connection graph.

import type { CardState } from '../../../shared/types'

interface Connection {
  source: string
  target: string
  toolUseId: string
}

/**
 * Walk the connection graph starting from `parentId` and collect all descendant IDs.
 * Also includes sub-agent cards linked via `parentCardId`.
 */
export function collectChildren(
  connections: Connection[],
  parentId: string,
  cards?: Record<string, CardState>
): Set<string> {
  const removedIds = new Set<string>([parentId])

  const walk = (pid: string) => {
    for (const conn of connections) {
      if (conn.source === pid && !removedIds.has(conn.target)) {
        removedIds.add(conn.target)
        walk(conn.target)
      }
    }
  }
  walk(parentId)

  // Also collect sub-agent cards via parentCardId
  if (cards) {
    for (const card of Object.values(cards)) {
      if (card.parentCardId && removedIds.has(card.parentCardId)) {
        removedIds.add(card.id)
      }
    }
  }

  return removedIds
}
