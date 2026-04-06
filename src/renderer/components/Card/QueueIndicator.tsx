import { useMemo } from 'react'
import { usePipelineStore } from '../../stores/pipeline-store'

export function QueueIndicator({ cardId }: { cardId: string }) {
  const allQueues = usePipelineStore((s) => s.queues)
  const cancelQueuedHandoff = usePipelineStore((s) => s.cancelQueuedHandoff)
  const queues = useMemo(
    () => allQueues.filter((q) => q.targetCardId === cardId && q.status === 'queued'),
    [allQueues, cardId]
  )

  if (queues.length === 0) return null

  return (
    <div className="px-[0.75em] py-[0.25em] text-[0.625em] bg-status-warning/10 border-b border-status-warning/20 flex items-center gap-[0.5em]">
      <span className="text-status-warning">{'\u23F3'}</span>
      <span className="text-status-warning">
        {queues.length} message{queues.length > 1 ? 's' : ''} queued
      </span>
      {queues.map((q) => (
        <button
          key={q.id}
          onClick={() => cancelQueuedHandoff(q.id)}
          className="text-[0.5625em] text-status-warning/70 hover:text-status-error transition"
        >
          Cancel
        </button>
      ))}
    </div>
  )
}
