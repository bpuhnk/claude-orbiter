import { useOrbiterStore } from '../../stores/orbiter-store'
import { BUILT_IN_THEMES } from '../../lib/theme-engine'
import { saveConversation, copyConversationToClipboard } from '../../lib/conversation-export'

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

  // ─── Orchestrator ───
  commands.push({
    id: 'new-orchestrator',
    label: 'New Orchestrator',
    category: 'General',
    keywords: 'workflow pipeline multi-agent orchestrate',
    action: () => state.createOrchestrator(),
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
    id: 'settings-agents',
    label: 'Settings: Agents',
    category: 'General',
    keywords: 'agent template custom create manage',
    action: () => state.enterSettings('agents'),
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

  // ─── Tools & Permissions ───
  commands.push({
    id: 'settings-tools',
    label: 'Settings: Tools & Permissions',
    category: 'Tools',
    keywords: 'tool list available enable disable allow deny',
    action: () => state.enterSettings('tools'),
  })
  commands.push({
    id: 'tools-allow-all',
    label: 'Tools: Allow All for Active Card',
    category: 'Tools',
    keywords: 'pre-approve bypass',
    action: () => {
      if (state.selectedCardId) {
        state.setCardAllowedTools(state.selectedCardId, ['Bash', 'Read', 'Edit', 'Write', 'Glob', 'Grep', 'WebFetch', 'WebSearch', 'Agent'])
      }
    },
  })
  commands.push({
    id: 'tools-reset',
    label: 'Tools: Reset Active Card to Default',
    category: 'Tools',
    keywords: 'clear remove allowed',
    action: () => {
      if (state.selectedCardId) state.setCardAllowedTools(state.selectedCardId, [])
    },
  })

  // ─── Hooks ───
  commands.push({
    id: 'settings-hooks',
    label: 'Settings: Hooks',
    category: 'Hooks',
    keywords: 'automation scripts events triggers',
    action: () => state.enterSettings('hooks'),
  })

  // ─── MCP Servers ───
  commands.push({
    id: 'settings-mcp',
    label: 'Settings: MCP Servers',
    category: 'MCP',
    keywords: 'model context protocol server tools',
    action: () => state.enterSettings('mcp'),
  })

  // ─── Agent Cards ───
  commands.push({
    id: 'agent-picker',
    label: 'Agent: New Card...',
    category: 'Agent',
    keywords: 'create spawn template custom',
    action: () => window.dispatchEvent(new CustomEvent('orbiter:open-agent-picker')),
  })
  if (state.selectedCardId && state.cards[state.selectedCardId]?.engineType === 'sdk') {
    commands.push({
      id: 'agent-save-as-template',
      label: 'Agent: Save Active Card as Template',
      category: 'Agent',
      keywords: 'save template reuse capture',
      action: () => {
        const card = state.cards[state.selectedCardId!]
        if (!card) return
        window.dispatchEvent(new CustomEvent('orbiter:open-agent-editor', {
          detail: {
            name: card.label,
            icon: card.icon || '\ud83e\udd16',
            model: card.model,
            tools: card.allowedTools,
            permissionMode: card.permissionMode,
            category: 'Custom',
            description: '',
          },
        }))
      },
    })
  }

  commands.push({
    id: 'agent-create-template',
    label: 'Agent: Create Custom Template...',
    category: 'Agent',
    keywords: 'new template custom define',
    action: () => window.dispatchEvent(new CustomEvent('orbiter:open-agent-editor')),
  })

  // Dynamic: one command per template
  try {
    const { useTemplateStore } = require('../../stores/template-store')
    const { getEngineType } = require('../../../shared/agent-template-types')
    const templates = useTemplateStore.getState().templates
    for (const template of templates) {
      const isCli = getEngineType(template) === 'cli'
      commands.push({
        id: `agent:${template.id}`,
        label: isCli ? `CLI: New ${template.name}` : `Agent: New ${template.name}`,
        category: 'Agent',
        keywords: `${template.description} ${template.tools.join(' ')} ${template.category}`,
        action: () => {
          if (isCli) {
            useOrbiterStore.getState().spawnCliFromTemplate(template)
          } else {
            useOrbiterStore.getState().spawnAgentCard(template)
          }
        },
      })
    }
  } catch { /* template store not loaded yet */ }

  // ─── Prompt Library ───
  commands.push({
    id: 'prompt-library',
    label: 'Prompt: Open Library',
    category: 'Prompt',
    keywords: 'saved templates reuse collection',
    action: () => window.dispatchEvent(new CustomEvent('orbiter:open-prompt-library')),
  })

  // Dynamic: one command per saved prompt
  try {
    const { usePromptStore } = require('../../stores/prompt-store')
    const prompts = usePromptStore.getState().prompts
    for (const prompt of prompts) {
      commands.push({
        id: `prompt:${prompt.id}`,
        label: `Prompt: Send "${prompt.name}"`,
        category: 'Prompt',
        keywords: `${prompt.category} ${prompt.tags.join(' ')}`,
        action: () => {
          const cardId = state.selectedCardId
          if (cardId) {
            state.addUserMessage(cardId, prompt.prompt)
            state.sendCardMessage(cardId, prompt.prompt)
          }
        },
      })
    }
  } catch { /* prompt store not loaded yet */ }

  // ─── Plan Mode ───
  if (state.selectedCardId) {
    const selectedCard = state.cards[state.selectedCardId]
    if (selectedCard?.engineType === 'sdk' && selectedCard.engineId) {
      commands.push({
        id: 'plan-mode-toggle',
        label: selectedCard.planMode ? 'Plan Mode: Disable' : 'Plan Mode: Enable',
        category: 'Agent',
        keywords: 'plan read-only restrict tools',
        action: () => {
          const card = state.cards[state.selectedCardId!]
          if (card?.engineId) {
            const newMode = !card.planMode
            window.api.sdkSetPlanMode(card.engineId, newMode)
            useOrbiterStore.setState((s) => ({
              cards: {
                ...s.cards,
                [card.id]: { ...s.cards[card.id], planMode: newMode },
              },
            }))
          }
        },
      })
    }
  }

  // ─── Handoff ───
  if (state.selectedCardId) {
    commands.push({
      id: 'handoff-send',
      label: 'Handoff: Send Output to Card...',
      category: 'Handoff',
      keywords: 'send forward pipe handoff transfer',
      action: () => {
        window.dispatchEvent(new CustomEvent('orbiter:handoff-send', {
          detail: { sourceCardId: state.selectedCardId },
        }))
      },
    })
  }
  commands.push({
    id: 'handoff-setup',
    label: 'Handoff: Set Up Connection...',
    category: 'Handoff',
    keywords: 'connect pipeline auto-forward',
    action: () => {
      window.dispatchEvent(new CustomEvent('orbiter:handoff-setup', {
        detail: { sourceCardId: state.selectedCardId },
      }))
    },
  })

  // ─── Card Navigation ───
  const allCards = Object.values(state.cards).filter((c) => !c.isTutorial)
  for (const card of allCards) {
    const projectName = Object.values(state.projects).find((p) =>
      state.connections.some((c) => c.source === p.id && c.target === card.id)
    )?.name
    commands.push({
      id: `goto:${card.id}`,
      label: `Go to: ${card.label}${projectName ? ` (${projectName})` : ''}`,
      category: 'Navigate',
      keywords: `${card.status} ${card.model} card navigate find`,
      action: () => {
        state.selectCard(card.id)
        state.focusNode(card.id)
      },
    })
  }

  // ─── Cost Dashboard ───
  commands.push({
    id: 'cost-dashboard',
    label: 'View: Cost Dashboard',
    category: 'View',
    keywords: 'spend money tokens usage price billing',
    action: () => window.dispatchEvent(new CustomEvent('orbiter:cost-dashboard')),
  })

  // ─── Context Pinning ───
  if (state.selectedCardId && state.cards[state.selectedCardId]) {
    commands.push({
      id: 'context-unpin-all',
      label: 'Context: Unpin All Files from Active Card',
      category: 'Context',
      keywords: 'remove clear detach files',
      action: () => state.unpinAllFiles(state.selectedCardId!),
    })
  }

  // ─── Conversation Export ───
  if (state.selectedCardId && state.cards[state.selectedCardId]) {
    const selectedCard = state.cards[state.selectedCardId]
    const cardProjectName = Object.values(state.projects).find((p) =>
      state.connections.some((c) => c.source === p.id && c.target === selectedCard.id)
    )?.name

    commands.push({
      id: 'export-md',
      label: 'Export: Conversation as Markdown',
      category: 'Export',
      keywords: 'save download chat history',
      action: () => saveConversation(selectedCard, 'markdown', cardProjectName),
    })
    commands.push({
      id: 'export-json',
      label: 'Export: Conversation as JSON',
      category: 'Export',
      keywords: 'save download raw data',
      action: () => saveConversation(selectedCard, 'json', cardProjectName),
    })
    commands.push({
      id: 'export-clipboard',
      label: 'Export: Copy Conversation to Clipboard',
      category: 'Export',
      keywords: 'copy paste share',
      action: () => copyConversationToClipboard(selectedCard, cardProjectName),
    })
  }

  // ─── Canvas Filter ───
  const filterStatuses = ['running', 'idle', 'error', 'completed']
  for (const status of filterStatuses) {
    commands.push({
      id: `filter:${status}`,
      label: `Filter: ${status.charAt(0).toUpperCase() + status.slice(1)} Cards`,
      category: 'Filter',
      keywords: `show only ${status}`,
      action: () => state.setCanvasFilter({ status }),
    })
  }
  for (const project of projects) {
    commands.push({
      id: `filter:project:${project.id}`,
      label: `Filter: Project "${project.name}"`,
      category: 'Filter',
      keywords: 'show only project',
      action: () => state.setCanvasFilter({ projectId: project.id }),
    })
  }
  commands.push({
    id: 'filter-clear',
    label: 'Filter: Clear',
    category: 'Filter',
    keywords: 'reset show all remove filter',
    action: () => state.setCanvasFilter(null),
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
  commands.push({
    id: 'autosave-force',
    label: 'Session: Force Auto-Save',
    category: 'Session',
    keywords: 'save now backup snapshot',
    action: () => window.api.autoSave.force(),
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
