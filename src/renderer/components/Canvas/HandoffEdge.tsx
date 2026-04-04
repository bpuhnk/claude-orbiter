import { BaseEdge, getBezierPath, type EdgeProps } from '@xyflow/react'
import { usePipelineStore } from '../../stores/pipeline-store'

export function HandoffEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
}: EdgeProps) {
  const connections = usePipelineStore((s) => s.connections)
  const connection = connections.find((c) => c.id === data?.connectionId)

  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
  })

  // Status-based styling
  let strokeColor = 'var(--accent-muted)'
  let strokeDasharray = 'none'
  let animated = false
  let label = ''

  if (connection) {
    switch (connection.status) {
      case 'delivering':
      case 'delivered':
        strokeColor = 'var(--accent-primary)'
        strokeDasharray = '5,5'
        animated = true
        break
      case 'queuing':
        strokeColor = 'var(--status-warning)'
        animated = true
        label = 'Queuing...'
        break
      case 'max-iterations':
        strokeColor = 'var(--status-completed)'
        label = 'Done'
        break
      case 'cancelled':
        strokeColor = 'var(--border)'
        strokeDasharray = '3,3'
        break
    }
  }

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        style={{
          stroke: strokeColor,
          strokeWidth: 2,
          strokeDasharray,
        }}
        markerEnd="url(#handoff-arrow)"
      />
      {animated && (
        <circle r="3" fill={strokeColor}>
          <animateMotion dur="2s" repeatCount="indefinite" path={edgePath} />
        </circle>
      )}
      {label && (
        <text
          x={labelX}
          y={labelY - 10}
          textAnchor="middle"
          className="text-[9px] fill-theme-muted"
        >
          {label}
        </text>
      )}
    </>
  )
}

/** SVG marker definition for arrow heads — include once in the canvas */
export function HandoffArrowMarker() {
  return (
    <svg style={{ position: 'absolute', width: 0, height: 0 }}>
      <defs>
        <marker
          id="handoff-arrow"
          viewBox="0 0 10 10"
          refX="10"
          refY="5"
          markerUnits="strokeWidth"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--accent-muted)" />
        </marker>
      </defs>
    </svg>
  )
}
