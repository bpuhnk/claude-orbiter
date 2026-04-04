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
    <div className="px-3 py-1 text-[10px] bg-status-warning/10 border-b border-status-warning/20 flex items-center gap-2">
      <span className="text-status-warning">{'\u23F3'}</span>
      <span className="text-status-warning">
        {queues.length} message{queues.length > 1 ? 's' : ''} queued
      </span>
      {queues.map((q) => (
        <button
          key={q.id}
          onClick={() => cancelQueuedHandoff(q.id)}
          className="text-[9px] text-status-warning/70 hover:text-status-error transition"
        >
          Cancel
        </button>
      ))}
    </div>
  )
}
