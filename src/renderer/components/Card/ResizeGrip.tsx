import type { ResizeCorner } from '../../hooks/useResizable'
import { useGroupContext } from './GroupContext'

const CORNER_STYLES: Record<ResizeCorner, { position: string; cursor: string; rotate: string }> = {
  'bottom-right': { position: 'bottom-0 right-0', cursor: 'cursor-nwse-resize', rotate: '' },
  'bottom-left':  { position: 'bottom-0 left-0',  cursor: 'cursor-nesw-resize', rotate: 'rotate-90' },
  'top-right':    { position: 'top-0 right-0',     cursor: 'cursor-nesw-resize', rotate: '-rotate-90' },
  'top-left':     { position: 'top-0 left-0',      cursor: 'cursor-nwse-resize', rotate: 'rotate-180' },
}

export function ResizeGrip({ onMouseDown }: { onMouseDown: (e: React.MouseEvent, corner: ResizeCorner) => void }) {
  const groupCtx = useGroupContext()
  if (groupCtx) return null

  return (
    <>
      {(Object.keys(CORNER_STYLES) as ResizeCorner[]).map((corner) => {
        const s = CORNER_STYLES[corner]
        return (
          <div
            key={corner}
            onMouseDown={(e) => onMouseDown(e, corner)}
            className={`nodrag absolute ${s.position} w-5 h-5 ${s.cursor} z-[50] group`}
          >
            <svg
              viewBox="0 0 16 16"
              className={`w-full h-full text-theme-faint group-hover:text-theme-muted transition ${s.rotate}`}
            >
              <path d="M14 14L14 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              <path d="M14 14L8 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              <path d="M14 14L10 10" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
            </svg>
          </div>
        )
      })}
    </>
  )
}
