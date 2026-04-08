import { Handle, Position, useNodeId } from '@xyflow/react'
import type { MouseEvent } from 'react'
import { useGroupContext } from './GroupContext'

const handleStyle = '!bg-accent !border-0 !w-2.5 !h-2.5'

export function CardHandles() {
  const nodeId = useNodeId()
  const groupCtx = useGroupContext()
  if (groupCtx) return null

  const onContextMenu = (e: MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    window.dispatchEvent(new CustomEvent('orbiter:handle-context-menu', {
      detail: { cardId: nodeId, x: e.clientX, y: e.clientY },
    }))
  }

  return (
    <>
      <Handle type="target" position={Position.Top} id="top" className={handleStyle} onContextMenu={onContextMenu} />
      <Handle type="target" position={Position.Bottom} id="bottom-target" className={handleStyle} onContextMenu={onContextMenu} />
      <Handle type="target" position={Position.Left} id="left" className={handleStyle} onContextMenu={onContextMenu} />
      <Handle type="target" position={Position.Right} id="right" className={handleStyle} onContextMenu={onContextMenu} />

      <Handle type="source" position={Position.Top} id="top-source" className={handleStyle} onContextMenu={onContextMenu} />
      <Handle type="source" position={Position.Bottom} id="bottom" className={handleStyle} onContextMenu={onContextMenu} />
      <Handle type="source" position={Position.Left} id="left-source" className={handleStyle} onContextMenu={onContextMenu} />
      <Handle type="source" position={Position.Right} id="right-source" className={handleStyle} onContextMenu={onContextMenu} />
    </>
  )
}
