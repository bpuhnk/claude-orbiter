import { useEffect, useRef } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import type { TerminalStatus } from '../../shared/types'

interface UseTerminalOptions {
  ptyId: string
  status: TerminalStatus
  scrollback?: string
}

const THEME = {
  background: '#1a1a2e',
  foreground: 'rgba(255, 255, 255, 0.8)',
  cursor: '#e94560',
  cursorAccent: '#1a1a2e',
  selectionBackground: 'rgba(233, 69, 96, 0.3)',
  selectionForeground: '#ffffff',
  black: '#1a1a2e',
  red: '#e94560',
  green: '#4ecca3',
  yellow: '#f0c040',
  blue: '#4a9eff',
  magenta: '#c678dd',
  cyan: '#56b6c2',
  white: '#e0e0e0',
  brightBlack: '#666680',
  brightRed: '#ff6b81',
  brightGreen: '#7ee8b0',
  brightYellow: '#ffe066',
  brightBlue: '#82cfff',
  brightMagenta: '#d8a0ef',
  brightCyan: '#8ad8e0',
  brightWhite: '#ffffff',
}

export function useTerminal({ ptyId, status, scrollback }: UseTerminalOptions) {
  const termRef = useRef<HTMLDivElement>(null)
  const terminalRef = useRef<Terminal | null>(null)
  const fitAddonRef = useRef<FitAddon | null>(null)
  const cleanupRef = useRef<(() => void) | null>(null)
  const connectedPtyRef = useRef<string>('')

  // Create terminal once on mount
  useEffect(() => {
    const container = termRef.current
    if (!container) return

    const terminal = new Terminal({
      theme: THEME,
      fontFamily: "'Fira Code', 'Cascadia Code', Menlo, Monaco, monospace",
      fontSize: 13,
      lineHeight: 1.2,
      cursorBlink: true,
      cursorStyle: 'block',
      scrollback: 5000,
      allowProposedApi: true,
    })

    const fitAddon = new FitAddon()
    terminal.loadAddon(fitAddon)
    terminal.loadAddon(new WebLinksAddon())

    terminal.open(container)

    requestAnimationFrame(() => {
      try { fitAddon.fit() } catch { /* not ready */ }
    })

    terminalRef.current = terminal
    fitAddonRef.current = fitAddon

    const resizeObserver = new ResizeObserver(() => {
      try {
        fitAddon.fit()
        const pid = connectedPtyRef.current
        if (pid && terminal.cols > 0 && terminal.rows > 0) {
          window.api.resizeTerminal(pid, terminal.cols, terminal.rows)
        }
      } catch { /* ignore */ }
    })
    resizeObserver.observe(container)

    const handleClick = () => terminal.focus()
    container.addEventListener('mousedown', handleClick)

    return () => {
      container.removeEventListener('mousedown', handleClick)
      resizeObserver.disconnect()
      cleanupRef.current?.()
      cleanupRef.current = null
      terminal.dispose()
      terminalRef.current = null
      fitAddonRef.current = null
      connectedPtyRef.current = ''
    }
  }, [])

  // Connect/reconnect to PTY when ptyId changes
  useEffect(() => {
    const terminal = terminalRef.current
    if (!terminal) return

    // Clean up previous PTY connection
    cleanupRef.current?.()
    cleanupRef.current = null

    if (ptyId && ptyId !== connectedPtyRef.current) {
      connectedPtyRef.current = ptyId

      // Replay saved scrollback before connecting live stream
      if (scrollback) {
        terminal.write(scrollback)
      }

      const dataDisposable = terminal.onData((data) => {
        window.api.writeTerminal(ptyId, data)
      })

      const unsubData = window.api.onTerminalData((id, data) => {
        if (id === ptyId) terminal.write(data)
      })

      const unsubExit = window.api.onTerminalExit((id) => {
        if (id === ptyId) {
          terminal.write('\r\n\x1b[90m[Process exited]\x1b[0m\r\n')
        }
      })

      // Send initial resize so PTY matches terminal dimensions
      requestAnimationFrame(() => {
        try {
          fitAddonRef.current?.fit()
          if (terminal.cols > 0 && terminal.rows > 0) {
            window.api.resizeTerminal(ptyId, terminal.cols, terminal.rows)
          }
        } catch { /* ignore */ }
      })

      cleanupRef.current = () => {
        dataDisposable.dispose()
        unsubData()
        unsubExit()
      }
    } else if (!ptyId && status === 'stopped') {
      connectedPtyRef.current = ''
      terminal.write('\x1b[90mTerminal session ended.\x1b[0m\r\n')
    }
  }, [ptyId, status, scrollback])

  return { termRef }
}
