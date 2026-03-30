import { Handle, Position } from '@xyflow/react'

const handleStyle = '!bg-accent !border-0 !w-2.5 !h-2.5'

export function CardHandles() {
  return (
    <>
      <Handle type="target" position={Position.Top} id="top" className={handleStyle} />
      <Handle type="target" position={Position.Bottom} id="bottom-target" className={handleStyle} />
      <Handle type="target" position={Position.Left} id="left" className={handleStyle} />
      <Handle type="target" position={Position.Right} id="right" className={handleStyle} />

      <Handle type="source" position={Position.Top} id="top-source" className={handleStyle} />
      <Handle type="source" position={Position.Bottom} id="bottom" className={handleStyle} />
      <Handle type="source" position={Position.Left} id="left-source" className={handleStyle} />
      <Handle type="source" position={Position.Right} id="right-source" className={handleStyle} />
    </>
  )
}
