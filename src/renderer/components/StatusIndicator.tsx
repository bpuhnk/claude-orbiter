import { useSettingsStore } from '../stores/settings-store'

const STATUS_CONFIG: Record<string, { color: string; icon: string; label: string }> = {
  running: { color: 'bg-status-running', icon: '\u25B6', label: 'Running' },
  idle: { color: 'bg-status-idle', icon: '\u275A\u275A', label: 'Idle' },
  completed: { color: 'bg-status-completed', icon: '\u2713', label: 'Done' },
  error: { color: 'bg-status-error', icon: '!', label: 'Error' },
  spawning: { color: 'bg-status-spawning', icon: '\u25CB', label: 'Starting' },
  stopped: { color: 'bg-status-stopped', icon: '\u25A0', label: 'Stopped' },
}

interface StatusIndicatorProps {
  status: string
  size?: 'sm' | 'md'
}

export function StatusIndicator({ status, size = 'md' }: StatusIndicatorProps) {
  const style = useSettingsStore((s) => s.accessibility.statusIndicatorStyle)
  const config = STATUS_CONFIG[status] || STATUS_CONFIG.completed

  const dotSize = size === 'sm' ? 'h-[0.375em] w-[0.375em]' : 'h-[0.625em] w-[0.625em]'
  const textSize = size === 'sm' ? 'text-[0.5em]' : 'text-[0.5625em]'

  if (style === 'color-label') {
    return (
      <span className="flex items-center gap-[0.25em]">
        <span className={`${dotSize} rounded-full ${config.color}`} />
        <span className={`${textSize} text-theme-muted`}>{config.label}</span>
      </span>
    )
  }

  if (style === 'color-icon') {
    return (
      <span className="flex items-center gap-[0.125em]">
        <span className={`${dotSize} rounded-full ${config.color}`} />
        <span className={`${textSize} text-theme-muted leading-none`}>{config.icon}</span>
      </span>
    )
  }

  // Default: color only
  return <span className={`${dotSize} rounded-full ${config.color}`} />
}
