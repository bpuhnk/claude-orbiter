import { useState, useCallback, useRef, useEffect } from 'react'

interface Size {
  width: number
  height: number
}

export type ResizeCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'

interface ResizableOptions {
  minWidth?: number
  minHeight?: number
  maxWidth?: number
  maxHeight?: number
  defaultWidth: number
  defaultHeight: number
  initialSize?: { width: number; height: number }
  onResizeEnd?: (size: Size) => void
}

export function useResizable(options: ResizableOptions) {
  const { minWidth = 240, minHeight = 160, maxWidth = 900, maxHeight = 900, defaultWidth, defaultHeight, initialSize, onResizeEnd } = options
  const [size, setSize] = useState<Size>(initialSize || { width: defaultWidth, height: defaultHeight })
  const dragging = useRef(false)
  const startPos = useRef({ x: 0, y: 0 })
  const startSize = useRef({ width: 0, height: 0 })

  // Update size if initialSize changes (e.g. on session restore)
  useEffect(() => {
    if (initialSize) {
      setSize(initialSize)
    }
  }, [initialSize?.width, initialSize?.height]) // eslint-disable-line react-hooks/exhaustive-deps

  const onResizeStart = useCallback((e: React.MouseEvent, corner: ResizeCorner = 'bottom-right') => {
    e.preventDefault()
    e.stopPropagation()
    dragging.current = true
    startPos.current = { x: e.clientX, y: e.clientY }
    startSize.current = { ...size }

    // Disable pointer events on all iframes during resize — they swallow mouse events
    const iframes = document.querySelectorAll('iframe')
    iframes.forEach((f) => { (f as HTMLElement).style.pointerEvents = 'none' })

    const onMouseMove = (ev: MouseEvent) => {
      if (!dragging.current) return
      const dx = ev.clientX - startPos.current.x
      const dy = ev.clientY - startPos.current.y

      // Flip deltas based on corner
      const dw = (corner === 'top-left' || corner === 'bottom-left') ? -dx : dx
      const dh = (corner === 'top-left' || corner === 'top-right') ? -dy : dy

      setSize({
        width: Math.min(maxWidth, Math.max(minWidth, startSize.current.width + dw)),
        height: Math.min(maxHeight, Math.max(minHeight, startSize.current.height + dh))
      })
    }

    const onMouseUp = () => {
      dragging.current = false
      document.removeEventListener('mousemove', onMouseMove)
      document.removeEventListener('mouseup', onMouseUp)
      // Re-enable iframe pointer events
      iframes.forEach((f) => { (f as HTMLElement).style.pointerEvents = '' })

      // Report final size
      setSize((currentSize) => {
        onResizeEnd?.(currentSize)
        return currentSize
      })
    }

    document.addEventListener('mousemove', onMouseMove)
    document.addEventListener('mouseup', onMouseUp)
  }, [size, minWidth, minHeight, maxWidth, maxHeight, onResizeEnd])

  const setSize_ = useCallback((newSize: Size) => {
    setSize(newSize)
    onResizeEnd?.(newSize)
  }, [onResizeEnd])

  return { size, onResizeStart, setSize: setSize_ }
}
