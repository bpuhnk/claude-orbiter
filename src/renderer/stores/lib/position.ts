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
