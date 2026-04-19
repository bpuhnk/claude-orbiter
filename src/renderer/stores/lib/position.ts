// ─── Node Position Utilities ───

export let cardCounter = 0
export function incrementCardCounter(): number {
  return ++cardCounter
}
export function setCardCounter(value: number): void {
  cardCounter = value
}

export const DEFAULT_PROJECT_WIDTH = 400
export const NODE_GAP = 40

/** Find the rightmost edge (x + width) across all positioned nodes in the store. */
export function getRightmostEdge(state: {
  projects: Record<string, { position?: { x: number; y: number }; size?: { width: number; height: number } }>
  cards: Record<string, { position?: { x: number; y: number }; size?: { width: number; height: number } }>
  terminals: Record<string, { position?: { x: number; y: number }; size?: { width: number; height: number } }>
  editors: Record<string, { position?: { x: number; y: number }; size?: { width: number; height: number } }>
  browsers: Record<string, { position?: { x: number; y: number }; size?: { width: number; height: number } }>
  quickCommands: Record<string, { position?: { x: number; y: number }; size?: { width: number; height: number } }>
}): { x: number; y: number } | null {
  let maxRight = -Infinity
  let bestY = 0

  const check = (pos: { x: number; y: number } | undefined, width: number) => {
    if (!pos) return
    const right = pos.x + width
    if (right > maxRight) {
      maxRight = right
      bestY = pos.y
    }
  }

  for (const p of Object.values(state.projects)) check(p.position, p.size?.width ?? DEFAULT_PROJECT_WIDTH)
  for (const c of Object.values(state.cards)) check(c.position, c.size?.width ?? 400)
  for (const t of Object.values(state.terminals)) check(t.position, t.size?.width ?? 500)
  for (const e of Object.values(state.editors)) check(e.position, e.size?.width ?? 600)
  for (const b of Object.values(state.browsers)) check(b.position, b.size?.width ?? 640)
  for (const q of Object.values(state.quickCommands)) check(q.position, q.size?.width ?? 260)
  if ('groups' in state) {
    for (const g of Object.values(state.groups as Record<string, { position?: { x: number; y: number }; size?: { width: number; height: number } }>)) {
      check(g.position, g.size?.width ?? 480)
    }
  }
  if ('orchestrators' in state) {
    for (const o of Object.values(state.orchestrators as Record<string, { position?: { x: number; y: number }; size?: { width: number; height: number } }>)) {
      check(o.position, o.size?.width ?? 420)
    }
  }

  return maxRight === -Infinity ? null : { x: maxRight, y: bestY }
}

/**
 * Find the lowest y-extent of all sibling nodes connected to a project.
 * Checks cards (via getSubtreeBottom), orchestrators, and auditors.
 * Returns 0 if no positioned siblings exist.
 */
export function getProjectSiblingBottom(
  state: {
    cards: Record<string, { position?: { x: number; y: number }; size?: { width: number; height: number }; childCardIds: string[] }>
    connections: Array<{ source: string; target: string }>
    orchestrators: Record<string, { plannerCardId: string | null; position?: { x: number; y: number }; size?: { width: number; height: number }; phases: Array<{ devCardId: string | null; reviewerCardId: string | null; subAgents?: Array<{ devCardId: string | null }> }> }>
    auditors: Record<string, { position?: { x: number; y: number }; size?: { width: number; height: number } }>
  },
  projectId: string,
): number {
  let maxBottom = 0

  // Check card subtrees connected to the project
  const siblingCardIds = Object.keys(state.cards)
    .filter((id) => state.connections.some((conn) => conn.source === projectId && conn.target === id))
  for (const id of siblingCardIds) {
    const bottom = getSubtreeBottom(state, id, 400)
    if (bottom > maxBottom) maxBottom = bottom
  }

  // Check orchestrators and auditors connected to the project
  for (const conn of state.connections) {
    if (conn.source !== projectId) continue
    const orch = state.orchestrators[conn.target]
    if (orch?.position) {
      const bottom = orch.position.y + (orch.size?.height ?? 500)
      if (bottom > maxBottom) maxBottom = bottom
      // Also check orchestrator's phase cards
      for (const phase of orch.phases) {
        for (const devId of [phase.devCardId, phase.reviewerCardId]) {
          if (!devId) continue
          const devCard = state.cards[devId]
          if (!devCard?.position) continue
          const devBottom = devCard.position.y + (devCard.size?.height ?? 400)
          if (devBottom > maxBottom) maxBottom = devBottom
        }
      }
    }
    const aud = state.auditors[conn.target]
    if (aud?.position) {
      const bottom = aud.position.y + (aud.size?.height ?? 200)
      if (bottom > maxBottom) maxBottom = bottom
    }
  }

  return maxBottom
}

// ─── Zone-Based Positioning ───

export interface ZoneConfig {
  anchor: { x: number; y: number }
  anchorSize: { w: number; h: number }
  direction: 'up' | 'down' | 'right' | 'left'
  offset: { x: number; y: number }
  cardSize: { w: number; h: number }
  siblings: Array<{ position?: { x: number; y: number }; size?: { width: number; height: number } }>
  siblingDefaultSize: { w: number; h: number }
  gap?: number
}

/** Compute the next position in a zone by stacking after existing siblings. */
export function getZonePosition(config: ZoneConfig): { x: number; y: number } {
  const { anchor, offset, direction, cardSize, siblings, siblingDefaultSize, gap = NODE_GAP } = config

  const baseX = anchor.x + offset.x
  const baseY = anchor.y + offset.y

  const positioned = siblings.filter((s) => s.position)
  if (positioned.length === 0) return { x: baseX, y: baseY }

  switch (direction) {
    case 'down': {
      let maxBottom = -Infinity
      for (const s of positioned) {
        const h = s.size?.height ?? siblingDefaultSize.h
        const bottom = s.position!.y + h
        if (bottom > maxBottom) maxBottom = bottom
      }
      return { x: baseX, y: maxBottom + gap }
    }
    case 'up': {
      let minTop = Infinity
      for (const s of positioned) {
        if (s.position!.y < minTop) minTop = s.position!.y
      }
      return { x: baseX, y: minTop - cardSize.h - gap }
    }
    case 'right': {
      let maxRight = -Infinity
      for (const s of positioned) {
        const w = s.size?.width ?? siblingDefaultSize.w
        const right = s.position!.x + w
        if (right > maxRight) maxRight = right
      }
      return { x: maxRight + gap, y: baseY }
    }
    case 'left': {
      let minLeft = Infinity
      for (const s of positioned) {
        if (s.position!.x < minLeft) minLeft = s.position!.x
      }
      return { x: minLeft - cardSize.w - gap, y: baseY }
    }
  }
}

/**
 * Find the lowest y-extent across a card and all its descendants
 * (child cards, linked orchestrators, phase dev/reviewer cards).
 * Used to stack planners below the previous planner's subtree.
 */
export function getSubtreeBottom(
  state: {
    cards: Record<string, { position?: { x: number; y: number }; size?: { width: number; height: number }; childCardIds: string[] }>
    orchestrators: Record<string, { plannerCardId: string | null; position?: { x: number; y: number }; size?: { width: number; height: number }; phases: Array<{ devCardId: string | null; reviewerCardId: string | null; subAgents?: Array<{ devCardId: string | null }> }> }>
  },
  cardId: string,
  defaultHeight: number,
): number {
  const card = state.cards[cardId]
  if (!card?.position) return 0

  let maxBottom = card.position.y + (card.size?.height ?? defaultHeight)

  // Recurse into child cards
  for (const childId of card.childCardIds) {
    const childBottom = getSubtreeBottom(state, childId, defaultHeight)
    if (childBottom > maxBottom) maxBottom = childBottom
  }

  // Check linked orchestrators
  for (const orch of Object.values(state.orchestrators)) {
    if (orch.plannerCardId !== cardId) continue
    const orchBottom = (orch.position?.y ?? 0) + (orch.size?.height ?? 500)
    if (orchBottom > maxBottom) maxBottom = orchBottom

    // Check phase dev/reviewer cards
    for (const phase of orch.phases) {
      for (const devId of [phase.devCardId, phase.reviewerCardId]) {
        if (!devId) continue
        const devCard = state.cards[devId]
        if (!devCard?.position) continue
        const devBottom = devCard.position.y + (devCard.size?.height ?? defaultHeight)
        if (devBottom > maxBottom) maxBottom = devBottom
      }
      // Check fan-out sub-agent cards
      if (phase.subAgents) {
        for (const sub of phase.subAgents) {
          if (!sub.devCardId) continue
          const subCard = state.cards[sub.devCardId]
          if (!subCard?.position) continue
          const subBottom = subCard.position.y + (subCard.size?.height ?? defaultHeight)
          if (subBottom > maxBottom) maxBottom = subBottom
        }
      }
    }
  }

  return maxBottom
}
