import { useOrbiterStore } from '../../stores/orbiter-store'
import { BUILT_IN_THEMES } from '../../lib/theme-engine'

export interface Command {
  id: string
  label: string
  category: string
  keywords?: string        // extra search terms
  action: () => void
}

export function getCommands(): Command[] {
  const state = useOrbiterStore.getState()
  const commands: Command[] = []

  // ─── Theme ───
  for (const theme of BUILT_IN_THEMES) {
    commands.push({
      id: `theme:${theme.name}`,
      label: `Theme: ${theme.name}`,
      category: 'Appearance',
      keywords: `${theme.type} color scheme`,
      action: () => state.setTheme(theme.name),
    })
  }

  // ─── New / Open ───
  commands.push({
    id: 'new-claude',
    label: 'New Claude Card',
    category: 'General',
    keywords: 'spawn create agent',
    action: () => window.api.spawnClaude({ cwd: '~' }),
  })

  commands.push({
    id: 'open-project',
    label: 'Open Project...',
    category: 'General',
    keywords: 'folder directory',
    action: () => {
      // Dispatch a custom event that Sidebar listens for
      window.dispatchEvent(new CustomEvent('orbiter:open-project-dialog'))
    },
  })

  commands.push({
    id: 'create-project',
    label: 'Create Project...',
    category: 'General',
    keywords: 'new scaffold template',
    action: () => {
      window.dispatchEvent(new CustomEvent('orbiter:create-project-dialog'))
    },
  })

  // ─── View ───
  commands.push({
    id: 'fit-view',
    label: 'Fit All Cards in View',
    category: 'View',
    keywords: 'zoom reset canvas',
    action: () => {
      window.dispatchEvent(new CustomEvent('orbiter:fit-view'))
    },
  })

  // ─── Focus Mode ───
  const projects = Object.values(state.projects).filter((p) => !p.isTutorial)
  if (state.focusModeProjectId) {
    commands.push({
      id: 'exit-focus',
      label: 'Exit Focus Mode',
      category: 'View',
      keywords: 'leave unfocus',
      action: () => state.exitFocusMode(),
    })
  } else {
    for (const project of projects) {
      commands.push({
        id: `focus:${project.id}`,
        label: `Focus: ${project.name}`,
        category: 'View',
        keywords: 'focus mode full screen',
        action: () => state.enterFocusMode(project.id),
      })
    }
  }

  // ─── Dock / Undock ───
  for (const project of projects) {
    if (project.docked) {
      commands.push({
        id: `undock:${project.id}`,
        label: `Undock: ${project.name}`,
        category: 'Projects',
        keywords: 'expand show children',
        action: () => state.undockProject(project.id),
      })
    } else {
      commands.push({
        id: `dock:${project.id}`,
        label: `Dock: ${project.name}`,
        category: 'Projects',
        keywords: 'collapse hide minimize',
        action: () => state.dockProject(project.id),
      })
    }
  }

  if (projects.length > 1) {
    const anyDocked = projects.some((p) => p.docked)
    commands.push({
      id: anyDocked ? 'undock-all' : 'dock-all',
      label: anyDocked ? 'Undock All Projects' : 'Dock All Projects',
      category: 'Projects',
      keywords: 'collapse expand all',
      action: () => anyDocked ? state.undockAll() : state.dockAll(),
    })
  }

  // ─── Terminal ───
  for (const project of projects) {
    commands.push({
      id: `terminal:${project.id}`,
      label: `New Terminal: ${project.name}`,
      category: 'Terminal',
      keywords: 'shell bash',
      action: () => state.openTerminal(project.path, project.id),
    })
  }

  // ─── Quick Commands ───
  commands.push({
    id: 'quick-commands',
    label: 'Open Quick Commands',
    category: 'General',
    keywords: 'commands scripts run',
    action: () => state.openQuickCommands(),
  })

  // ─── Font Scale ───
  commands.push({
    id: 'font-scale-reset',
    label: 'Reset Global Font Scale',
    category: 'Appearance',
    keywords: 'text size zoom 100',
    action: () => state.setGlobalFontScale(1),
  })
  commands.push({
    id: 'font-scale-increase',
    label: 'Increase Global Font Scale',
    category: 'Appearance',
    keywords: 'text size bigger larger',
    action: () => state.setGlobalFontScale(Math.round((state.globalFontScale + 0.1) * 10) / 10),
  })
  commands.push({
    id: 'font-scale-decrease',
    label: 'Decrease Global Font Scale',
    category: 'Appearance',
    keywords: 'text size smaller',
    action: () => state.setGlobalFontScale(Math.round((state.globalFontScale - 0.1) * 10) / 10),
  })

  // ─── Settings ───
  commands.push({
    id: 'settings-open',
    label: 'Settings: Open',
    category: 'General',
    keywords: 'preferences options config',
    action: () => state.enterSettings(),
  })
  commands.push({
    id: 'settings-appearance',
    label: 'Settings: Appearance',
    category: 'General',
    keywords: 'theme font color',
    action: () => state.enterSettings('appearance'),
  })
  commands.push({
    id: 'settings-claude',
    label: 'Settings: Claude Defaults',
    category: 'General',
    keywords: 'model permission mode',
    action: () => state.enterSettings('claude'),
  })
  commands.push({
    id: 'settings-editor',
    label: 'Settings: Editor',
    category: 'General',
    keywords: 'font minimap wrap tab',
    action: () => state.enterSettings('editor'),
  })
  commands.push({
    id: 'settings-terminal',
    label: 'Settings: Terminal',
    category: 'General',
    keywords: 'shell cursor scrollback',
    action: () => state.enterSettings('terminal'),
  })
  commands.push({
    id: 'settings-accessibility',
    label: 'Settings: Accessibility',
    category: 'General',
    keywords: 'a11y motion color blind dyslexia',
    action: () => state.enterSettings('accessibility'),
  })
  commands.push({
    id: 'settings-shortcuts',
    label: 'Settings: Keyboard Shortcuts',
    category: 'General',
    keywords: 'keys bindings hotkeys',
    action: () => state.enterSettings('shortcuts'),
  })

  // ─── Zoom ───
  commands.push({
    id: 'zoom-in',
    label: 'Zoom In',
    category: 'View',
    keywords: 'bigger enlarge scale',
    action: () => window.api.setZoomFactor(Math.min(window.api.getZoomFactor() + 0.1, 3)),
  })
  commands.push({
    id: 'zoom-out',
    label: 'Zoom Out',
    category: 'View',
    keywords: 'smaller shrink scale',
    action: () => window.api.setZoomFactor(Math.max(window.api.getZoomFactor() - 0.1, 0.5)),
  })
  commands.push({
    id: 'zoom-reset',
    label: 'Reset Zoom',
    category: 'View',
    keywords: 'default 100 scale',
    action: () => window.api.setZoomFactor(1),
  })

  // ─── Session ───
  commands.push({
    id: 'save-session',
    label: 'Save Session',
    category: 'Session',
    keywords: 'persist store',
    action: () => state.saveSession(),
  })

  // ─── Tutorial ───
  commands.push({
    id: 'replay-tutorial',
    label: 'Replay Tutorial',
    category: 'Help',
    keywords: 'walkthrough guide onboarding',
    action: () => state.startTutorial(),
  })

  return commands
}

/** Simple fuzzy match — checks if all chars of query appear in order in target */
export function fuzzyMatch(query: string, target: string): { match: boolean; score: number } {
  const q = query.toLowerCase()
  const t = target.toLowerCase()

  if (!q) return { match: true, score: 0 }

  let qi = 0
  let score = 0
  let lastMatchIdx = -1

  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      // Bonus for consecutive matches
      if (lastMatchIdx === ti - 1) score += 2
      // Bonus for word boundary matches
      if (ti === 0 || t[ti - 1] === ' ' || t[ti - 1] === ':') score += 3
      score += 1
      lastMatchIdx = ti
      qi++
    }
  }

  return { match: qi === q.length, score }
}
