import { describe, it, expect, beforeEach } from 'vitest'
import { usePipelineStore } from './pipeline-store'
import type { CardState } from '../../shared/types'

// Minimal card factory for testing
function makeCard(overrides: Partial<CardState> = {}): CardState {
  return {
    id: overrides.id || `card-${Math.random().toString(36).slice(2, 6)}`,
    engineType: 'sdk',
    sessionId: null,
    parentCardId: null,
    parentToolUseId: null,
    taskId: null,
    status: 'completed',
    model: 'claude-sonnet-4-6',
    cwd: '/tmp',
    label: 'Test Card',
    icon: '',
    messages: [],
    streamingText: '',
    costUsd: 0,
    tokenUsage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, lastInput: 0 },
    startedAt: Date.now(),
    completedAt: Date.now(),
    childCardIds: [],
    contextFiles: [],
    pinnedFiles: [],
    planMode: false,
    permissionMode: 'default',
    allowedTools: [],
    isTutorial: false,
    ...overrides,
  } as CardState
}

function makeCardWithOutput(id: string, text: string): CardState {
  return makeCard({
    id,
    messages: [
      {
        role: 'assistant',
        content: [{ type: 'text', text }],
      },
    ] as any,
  })
}

describe('pipeline-store', () => {
  beforeEach(() => {
    // Reset the store between tests
    usePipelineStore.setState({
      connections: [],
      queues: [],
      pipelines: [],
    })
  })

  describe('addConnection / removeConnection', () => {
    it('adds a connection and assigns an id', () => {
      const conn = usePipelineStore.getState().addConnection({
        sourceCardId: 'card-a',
        targetCardId: 'card-b',
        mode: 'auto-on-completion',
      })

      expect(conn.id).toBeTruthy()
      expect(conn.sourceCardId).toBe('card-a')
      expect(conn.targetCardId).toBe('card-b')
      expect(conn.mode).toBe('auto-on-completion')
      expect(conn.iterationCount).toBe(0)
      expect(conn.status).toBe('idle')

      expect(usePipelineStore.getState().connections).toHaveLength(1)
    })

    it('removes a connection by id', () => {
      const conn = usePipelineStore.getState().addConnection({
        sourceCardId: 'card-a',
        targetCardId: 'card-b',
        mode: 'manual',
      })

      usePipelineStore.getState().removeConnection(conn.id)
      expect(usePipelineStore.getState().connections).toHaveLength(0)
    })

    it('removes queued entries when connection is removed', () => {
      const conn = usePipelineStore.getState().addConnection({
        sourceCardId: 'card-a',
        targetCardId: 'card-b',
        mode: 'auto-on-completion',
      })

      // Manually inject a queue entry
      usePipelineStore.setState({
        queues: [{
          id: 'queue-1',
          connectionId: conn.id,
          message: 'test',
          transformedMessage: 'test',
          sourceCardId: 'card-a',
          targetCardId: 'card-b',
          queuedAt: Date.now(),
          status: 'queued',
        }],
      })

      usePipelineStore.getState().removeConnection(conn.id)
      expect(usePipelineStore.getState().queues).toHaveLength(0)
    })
  })

  describe('getConnectionsFrom / getConnectionsTo', () => {
    it('filters connections by source and target', () => {
      usePipelineStore.getState().addConnection({
        sourceCardId: 'a', targetCardId: 'b', mode: 'manual',
      })
      usePipelineStore.getState().addConnection({
        sourceCardId: 'a', targetCardId: 'c', mode: 'manual',
      })
      usePipelineStore.getState().addConnection({
        sourceCardId: 'b', targetCardId: 'c', mode: 'manual',
      })

      expect(usePipelineStore.getState().getConnectionsFrom('a')).toHaveLength(2)
      expect(usePipelineStore.getState().getConnectionsTo('c')).toHaveLength(2)
      expect(usePipelineStore.getState().getConnectionsFrom('c')).toHaveLength(0)
    })
  })

  describe('onCardCompleted — auto-on-completion', () => {
    it('delivers to idle target when source completes', () => {
      usePipelineStore.getState().addConnection({
        sourceCardId: 'source',
        targetCardId: 'target',
        mode: 'auto-on-completion',
      })

      const cards: Record<string, CardState> = {
        source: makeCardWithOutput('source', 'Here is the output from the planner.'),
        target: makeCard({ id: 'target', status: 'idle' }),
      }

      const deliveries = usePipelineStore.getState().onCardCompleted('source', cards)

      expect(deliveries).toHaveLength(1)
      expect(deliveries[0].targetCardId).toBe('target')
      expect(deliveries[0].message).toContain('output from the planner')
    })

    it('queues delivery when target is busy', () => {
      usePipelineStore.getState().addConnection({
        sourceCardId: 'source',
        targetCardId: 'target',
        mode: 'auto-on-completion',
      })

      const cards: Record<string, CardState> = {
        source: makeCardWithOutput('source', 'Output text'),
        target: makeCard({ id: 'target', status: 'running' }),
      }

      const deliveries = usePipelineStore.getState().onCardCompleted('source', cards)
      expect(deliveries).toHaveLength(0)
      expect(usePipelineStore.getState().queues).toHaveLength(1)
      expect(usePipelineStore.getState().queues[0].status).toBe('queued')
    })

    it('returns empty when card has no output', () => {
      usePipelineStore.getState().addConnection({
        sourceCardId: 'source',
        targetCardId: 'target',
        mode: 'auto-on-completion',
      })

      const cards: Record<string, CardState> = {
        source: makeCard({ id: 'source', messages: [] }),
        target: makeCard({ id: 'target', status: 'idle' }),
      }

      const deliveries = usePipelineStore.getState().onCardCompleted('source', cards)
      expect(deliveries).toHaveLength(0)
    })

    it('ignores manual connections', () => {
      usePipelineStore.getState().addConnection({
        sourceCardId: 'source',
        targetCardId: 'target',
        mode: 'manual',
      })

      const cards: Record<string, CardState> = {
        source: makeCardWithOutput('source', 'Some output'),
        target: makeCard({ id: 'target', status: 'idle' }),
      }

      const deliveries = usePipelineStore.getState().onCardCompleted('source', cards)
      expect(deliveries).toHaveLength(0)
    })
  })

  describe('iteration limits', () => {
    it('stops delivering after maxIterations reached', () => {
      usePipelineStore.getState().addConnection({
        sourceCardId: 'a',
        targetCardId: 'b',
        mode: 'auto-on-completion',
        maxIterations: 2,
      })

      const cards: Record<string, CardState> = {
        a: makeCardWithOutput('a', 'Round 1'),
        b: makeCard({ id: 'b', status: 'idle' }),
      }

      // First delivery
      usePipelineStore.getState().onCardCompleted('a', cards)
      // Second delivery
      usePipelineStore.getState().onCardCompleted('a', cards)
      // Third delivery — should be blocked
      const deliveries = usePipelineStore.getState().onCardCompleted('a', cards)

      expect(deliveries).toHaveLength(0)

      const conn = usePipelineStore.getState().connections[0]
      expect(conn.status).toBe('max-iterations')
    })
  })

  describe('smart exit (shouldExitLoop)', () => {
    it('stops loop when output contains LGTM', () => {
      const conn = usePipelineStore.getState().addConnection({
        sourceCardId: 'reviewer',
        targetCardId: 'implementer',
        mode: 'auto-on-completion',
        maxIterations: 10,
      })

      // Manually set iterationCount > 0 so smart exit kicks in
      usePipelineStore.setState({
        connections: usePipelineStore.getState().connections.map((c) =>
          c.id === conn.id ? { ...c, iterationCount: 1 } : c
        ),
      })

      const cards: Record<string, CardState> = {
        reviewer: makeCardWithOutput('reviewer', 'LGTM - all changes look great!'),
        implementer: makeCard({ id: 'implementer', status: 'idle' }),
      }

      const deliveries = usePipelineStore.getState().onCardCompleted('reviewer', cards)
      expect(deliveries).toHaveLength(0)
    })

    it('does not trigger smart exit on first iteration', () => {
      usePipelineStore.getState().addConnection({
        sourceCardId: 'reviewer',
        targetCardId: 'implementer',
        mode: 'auto-on-completion',
        maxIterations: 10,
      })

      const cards: Record<string, CardState> = {
        reviewer: makeCardWithOutput('reviewer', 'LGTM - all changes look great!'),
        implementer: makeCard({ id: 'implementer', status: 'idle' }),
      }

      // First iteration — should still deliver even with LGTM
      const deliveries = usePipelineStore.getState().onCardCompleted('reviewer', cards)
      expect(deliveries).toHaveLength(1)
    })
  })

  describe('auto-on-artifact', () => {
    it('delivers when artifact is detected', () => {
      usePipelineStore.getState().addConnection({
        sourceCardId: 'planner',
        targetCardId: 'implementer',
        mode: 'auto-on-artifact',
      })

      const cards: Record<string, CardState> = {
        planner: makeCardWithOutput('planner', '## Implementation Plan\n### Step 1\nDo the setup'),
        implementer: makeCard({ id: 'implementer', status: 'idle' }),
      }

      const deliveries = usePipelineStore.getState().onCardCompleted('planner', cards)
      expect(deliveries).toHaveLength(1)
    })

    it('does not deliver when no artifact detected', () => {
      usePipelineStore.getState().addConnection({
        sourceCardId: 'planner',
        targetCardId: 'implementer',
        mode: 'auto-on-artifact',
      })

      const cards: Record<string, CardState> = {
        planner: makeCardWithOutput('planner', 'Just some casual text, no artifacts here.'),
        implementer: makeCard({ id: 'implementer', status: 'idle' }),
      }

      const deliveries = usePipelineStore.getState().onCardCompleted('planner', cards)
      expect(deliveries).toHaveLength(0)
    })
  })

  describe('dequeueFor', () => {
    it('dequeues the first queued entry for a card', () => {
      const conn = usePipelineStore.getState().addConnection({
        sourceCardId: 'a',
        targetCardId: 'b',
        mode: 'auto-on-completion',
      })

      usePipelineStore.setState({
        queues: [
          {
            id: 'q1', connectionId: conn.id,
            message: 'msg1', transformedMessage: 'msg1',
            sourceCardId: 'a', targetCardId: 'b',
            queuedAt: Date.now(), status: 'queued',
          },
          {
            id: 'q2', connectionId: conn.id,
            message: 'msg2', transformedMessage: 'msg2',
            sourceCardId: 'a', targetCardId: 'b',
            queuedAt: Date.now(), status: 'queued',
          },
        ],
      })

      const entry = usePipelineStore.getState().dequeueFor('b')
      expect(entry).not.toBeNull()
      expect(entry!.id).toBe('q1')

      // Only one should remain
      expect(usePipelineStore.getState().queues).toHaveLength(1)
    })

    it('returns null when no queued entries exist', () => {
      const entry = usePipelineStore.getState().dequeueFor('nonexistent')
      expect(entry).toBeNull()
    })

    it('increments iteration count on dequeue', () => {
      const conn = usePipelineStore.getState().addConnection({
        sourceCardId: 'a',
        targetCardId: 'b',
        mode: 'auto-on-completion',
      })

      usePipelineStore.setState({
        queues: [{
          id: 'q1', connectionId: conn.id,
          message: 'msg', transformedMessage: 'msg',
          sourceCardId: 'a', targetCardId: 'b',
          queuedAt: Date.now(), status: 'queued',
        }],
      })

      usePipelineStore.getState().dequeueFor('b')

      const updatedConn = usePipelineStore.getState().connections[0]
      expect(updatedConn.iterationCount).toBe(1)
      expect(updatedConn.status).toBe('delivered')
    })
  })

  describe('manualHandoff', () => {
    it('applies transform prompt', () => {
      usePipelineStore.getState().addConnection({
        sourceCardId: 'a',
        targetCardId: 'b',
        mode: 'manual',
        transformPrompt: 'Please review: {content}',
      })

      const cards: Record<string, CardState> = {
        a: makeCard({ id: 'a' }),
        b: makeCard({ id: 'b' }),
      }

      const result = usePipelineStore.getState().manualHandoff('a', 'b', 'the code changes', cards)
      expect(result).not.toBeNull()
      expect(result!.message).toBe('Please review: the code changes')
    })

    it('passes through without transform', () => {
      const cards: Record<string, CardState> = {
        a: makeCard({ id: 'a' }),
        b: makeCard({ id: 'b' }),
      }

      const result = usePipelineStore.getState().manualHandoff('a', 'b', 'raw message', cards)
      expect(result).not.toBeNull()
      expect(result!.message).toBe('raw message')
    })
  })

  describe('cancelQueuedHandoff', () => {
    it('removes queue entry and resets connection status', () => {
      const conn = usePipelineStore.getState().addConnection({
        sourceCardId: 'a',
        targetCardId: 'b',
        mode: 'auto-on-completion',
      })

      usePipelineStore.setState({
        queues: [{
          id: 'q1', connectionId: conn.id,
          message: 'msg', transformedMessage: 'msg',
          sourceCardId: 'a', targetCardId: 'b',
          queuedAt: Date.now(), status: 'queued',
        }],
        connections: usePipelineStore.getState().connections.map((c) =>
          c.id === conn.id ? { ...c, status: 'queuing' as const } : c
        ),
      })

      usePipelineStore.getState().cancelQueuedHandoff('q1')

      expect(usePipelineStore.getState().queues).toHaveLength(0)
      expect(usePipelineStore.getState().connections[0].status).toBe('idle')
    })
  })
})
