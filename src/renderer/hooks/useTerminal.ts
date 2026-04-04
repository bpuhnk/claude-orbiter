import { useEffect, useRef } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import type { TerminalStatus } from '../../shared/types'
import { buildXtermTheme, DARK_THEME, getThemeByName } from '../lib/theme-engine'
import { useOrbiterStore } from '../stores/orbiter-store'
import { useSettingsStore } from '../stores/settings-store'

interface UseTerminalOptions {
  ptyId: string
  status: TerminalStatus
  scrollback?: string
  zoom?: number
}

function getCurrentXtermTheme(): Record<string, string> {
  const themeName = useOrbiterStore.getState().activeThemeName
  const theme = getThemeByName(themeName) || DARK_THEME
  return buildXtermTheme(theme)
}

export function useTerminal({ ptyId, status, scrollback, zoom }: UseTerminalOptions) {
  const termRef = useRef<HTMLDivElement>(null)
  const terminalRef = useRef<Terminal | null>(null)
  const fitAddonRef = useRef<FitAddon | null>(null)
  const cleanupRef = useRef<(() => void) | null>(null)
  const connectedPtyRef = useRef<string>('')

  // Create terminal once on mount
  useEffect(() => {
    const container = termRef.current
    if (!container) return

    const termSettings = useSettingsStore.getState().terminal
    // Apply zoom via font size (not CSS zoom) so xterm mouse coordinates stay correct
    const effectiveFontSize = Math.round(termSettings.fontSize * (zoom || 1))
    const terminal = new Terminal({
      theme: getCurrentXtermTheme(),
      fontFamily: "'Fira Code', 'Cascadia Code', Menlo, Monaco, monospace",
      fontSize: effectiveFontSize,
      lineHeight: 1.2,
      cursorBlink: true,
      cursorStyle: termSettings.cursorStyle,
      scrollback: termSettings.scrollbackLimit,
      allowProposedApi: true,
    })

    const fitAddon = new FitAddon()
    terminal.loadAddon(fitAddon)
    terminal.loadAddon(new WebLinksAddon())

    terminal.open(container)

    // Enable Ctrl+Shift+C to copy selected text
    terminal.attachCustomKeyEventHandler((e) => {
      // Ctrl+Shift+C → copy selection
      if (e.ctrlKey && e.shiftKey && e.key === 'C' && e.type === 'keydown') {
        const selection = terminal.getSelection()
        if (selection) {
          navigator.clipboard.writeText(selection)
        }
        return false // prevent xterm from handling
      }
      // Ctrl+Shift+V → paste
      if (e.ctrlKey && e.shiftKey && e.key === 'V' && e.type === 'keydown') {
        navigator.clipboard.readText().then((text) => {
          if (text) window.api.writeTerminal(connectedPtyRef.current, text)
        })
        return false
      }
      return true
    })

    // Right-click context menu for copy
    container.addEventListener('contextmenu', (e) => {
      e.preventDefault()
      const selection = terminal.getSelection()
      if (selection) {
        navigator.clipboard.writeText(selection)
      }
    })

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

    // Subscribe to theme changes and update terminal colors live
    const unsubTheme = useOrbiterStore.subscribe(
      (state) => state.activeThemeName,
      () => {
        const newTheme = getCurrentXtermTheme()
        terminal.options.theme = newTheme
        terminal.refresh(0, terminal.rows - 1)
      }
    )

    return () => {
      container.removeEventListener('mousedown', handleClick)
      resizeObserver.disconnect()
      unsubTheme()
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
