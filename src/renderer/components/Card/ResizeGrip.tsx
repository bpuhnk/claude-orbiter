import type { ResizeCorner } from '../../hooks/useResizable'
import { useGroupContext } from './GroupContext'

export function ResizeGrip({ onMouseDown }: { onMouseDown: (e: React.MouseEvent, corner: ResizeCorner) => void }) {
  const groupCtx = useGroupContext()
  if (groupCtx) return null

  return (
    <div
      onMouseDown={(e) => onMouseDown(e, 'bottom-right')}
      className="nodrag absolute bottom-0 right-0 w-5 h-5 z-[50] group"
      style={{ cursor: 'nwse-resize' }}
    >
      <svg viewBox="0 0 20 20" fill="none" className="w-full h-full">
        <path
          d="M20 6 A14 14 0 0 1 6 20"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          className="text-transparent group-hover:text-theme-muted transition"
        />
      </svg>
    </div>
  )
}
