export interface TutorialStep {
  id: string
  title: string
  description: string
  targetNodeId?: string             // mock node to pan to on canvas
  targetSelector?: string           // CSS selector for sub-element spotlight
  placement: 'top' | 'bottom' | 'left' | 'right'
  spotlightPadding?: number         // extra px around target (default 12)
  canvasAction?: 'fitAll' | 'fitNode' | 'none'
  onEnter?: (store: any) => void    // called when step becomes active
  onExit?: (store: any) => void     // called when leaving step
  interactive?: boolean             // allow clicking through the spotlight cutout
}

export const TUTORIAL_STEPS: TutorialStep[] = [
  // 1. Welcome overview
  {
    id: 'welcome',
    title: 'Welcome to Claude Orbiter',
    description: 'This is your infinite canvas — a workspace where AI instances, terminals, code editors, and browsers all live as cards you can arrange however you like. Let\'s take a quick tour.',
    placement: 'bottom',
    canvasAction: 'fitAll',
  },

  // 2. Sidebar
  {
    id: 'sidebar',
    title: 'The Sidebar',
    description: 'The sidebar shows all your projects and their child cards in a tree view. Click any item to pan the canvas to it instantly.',
    targetSelector: '[data-tour="sidebar"]',
    placement: 'right',
    canvasAction: 'none',
  },

  // 3. New button
  {
    id: 'new-button',
    title: 'Creating Things',
    description: 'Use the + New button to open a project folder, spawn a standalone Claude instance, or create a new session. Projects are the starting point for everything.',
    targetSelector: '[data-tour="new-button"]',
    placement: 'right',
    canvasAction: 'none',
  },

  // 4. Project card
  {
    id: 'project-card',
    title: 'The Project Card',
    description: 'Each project card represents a folder on your filesystem. It shows a live file tree that updates as files change. Use the search bar to filter files, and the .* toggle to show hidden files.',
    targetNodeId: 'tutorial-project-1',
    placement: 'right',
    canvasAction: 'fitNode',
  },

  // 5. Project toolbar
  {
    id: 'project-toolbar',
    title: 'Project Toolbar',
    description: 'The toolbar below the header is your launch pad: Quick Commands to run saved scripts, Spawn to open terminals and Claude instances (CLI or SDK), Browser to preview localhost, and Files for folder actions.',
    targetNodeId: 'tutorial-project-1',
    targetSelector: '[data-tour="project-toolbar"]',
    placement: 'bottom',
    canvasAction: 'fitNode',
  },

  // 6. Claude card
  {
    id: 'claude-card',
    title: 'The Claude Card',
    description: 'Claude cards are AI assistant instances connected to your project. They show the full conversation including thinking, tool use, and responses. Each card tracks token usage and cost.',
    targetNodeId: 'tutorial-claude-1',
    placement: 'left',
    canvasAction: 'fitNode',
  },

  // 7. Claude card header
  {
    id: 'claude-header',
    title: 'Claude Card Controls',
    description: 'The header shows the status indicator (running/idle/done), model name, and accumulated cost. Use the buttons to stop, zoom-to-fit, collapse, or dismiss. Double-click the label to rename.',
    targetNodeId: 'tutorial-claude-1',
    targetSelector: '[data-tour="claude-header"]',
    placement: 'bottom',
    canvasAction: 'fitNode',
  },

  // 8. Agent templates (NEW)
  {
    id: 'agent-templates',
    title: 'Agent Templates',
    description: 'You can spawn specialized AI agents from templates \u2014 each preconfigured with a specific model, tools, and role. Choose between SDK agents (direct API) and CLI agents (full Claude Code with session resumption, git awareness, and MCP). Use the template picker to browse built-in roles like Planner, Developer, and Researcher.',
    targetNodeId: 'tutorial-agent-1',
    placement: 'left',
    canvasAction: 'fitNode',
  },

  // 9. Pinned files (NEW)
  {
    id: 'pinned-files',
    title: 'Pinned Files',
    description: 'Pin files to any Claude or agent card to include them as context with every message. Click the pin icon in the card input area, or drag files from the project tree. Pinned file contents are prepended to your prompt automatically.',
    targetNodeId: 'tutorial-agent-1',
    targetSelector: '[data-tour="pinned-files"]',
    placement: 'bottom',
    canvasAction: 'fitNode',
  },

  // 10. Connections
  {
    id: 'connections',
    title: 'Connections',
    description: 'Cards are linked by animated edges showing parent-child relationships. A project spawns Claude instances, terminals, editors, and more \u2014 all connected visually so you can trace the workflow.',
    placement: 'bottom',
    canvasAction: 'fitAll',
  },

  // 11. Pipelines & handoffs (NEW)
  {
    id: 'pipelines',
    title: 'Pipelines & Handoffs',
    description: 'Connect cards into automated workflows by creating handoff edges. When one card completes, its output is automatically sent to the next card in the chain. Right-click a connection to configure the handoff transform. Great for Planner \u2192 Developer \u2192 Reviewer pipelines.',
    targetNodeId: 'tutorial-agent-1',
    placement: 'top',
    canvasAction: 'fitAll',
  },

  // 12. Terminal
  {
    id: 'terminal',
    title: 'The Terminal Card',
    description: 'Terminal cards are full embedded terminals. Run shell commands, start dev servers, or launch Claude CLI directly. You can spawn multiple terminals per project.',
    targetNodeId: 'tutorial-terminal-1',
    placement: 'left',
    canvasAction: 'fitNode',
  },

  // 13. Quick commands
  {
    id: 'quick-commands',
    title: 'Quick Commands',
    description: 'Quick Commands let you save and rerun frequently-used shell commands with one click. They\'re stored as .sh files in your project\'s .orbiter/commands/ directory, so they persist across sessions.',
    targetNodeId: 'tutorial-quickcmds-1',
    placement: 'right',
    canvasAction: 'fitNode',
  },

  // 14. Editor
  {
    id: 'editor',
    title: 'The Editor Card',
    description: 'Editor cards display files with full syntax highlighting powered by Monaco (the same engine as VS Code). Click files in the project tree to open them here. Supports multiple tabs and git diff indicators.',
    targetNodeId: 'tutorial-editor-1',
    placement: 'top',
    canvasAction: 'fitNode',
  },

  // 15. Browser
  {
    id: 'browser',
    title: 'The Browser Card',
    description: 'Browser cards embed a web view for previewing localhost servers. Useful for seeing changes in real-time as Claude or your terminal runs a dev server.',
    targetNodeId: 'tutorial-browser-1',
    placement: 'left',
    canvasAction: 'fitNode',
  },

  // 16. Command palette (NEW)
  {
    id: 'command-palette',
    title: 'Command Palette',
    description: 'Press Cmd+Shift+P (or Ctrl+Shift+P) to open the Command Palette \u2014 a searchable launcher for every action: spawn agents, open settings, toggle theme, and more. You can also launch specific templates directly from here.',
    placement: 'bottom',
    canvasAction: 'none',
    onEnter: () => {
      window.dispatchEvent(new CustomEvent('orbiter:open-command-palette'))
    },
    onExit: () => {
      window.dispatchEvent(new CustomEvent('orbiter:close-command-palette'))
    },
  },

  // 17. Cost dashboard (NEW)
  {
    id: 'cost-dashboard',
    title: 'Cost Tracking',
    description: 'The status bar at the bottom shows active instances and total cost. Click it to open the Cost Dashboard for a detailed breakdown by card \u2014 input/output tokens, cache usage, and per-model costs. Every card also shows its individual cost in the header.',
    targetSelector: '[data-tour="status-bar"]',
    placement: 'top',
    canvasAction: 'none',
  },

  // 18. Settings (NEW)
  {
    id: 'settings',
    title: 'Settings',
    description: 'Open Settings from the Command Palette or sidebar to configure authentication, appearance, default model, themes, editor preferences, terminal options, and keyboard shortcuts. Advanced users can configure tool permissions, lifecycle hooks, and MCP servers here too.',
    placement: 'bottom',
    canvasAction: 'none',
  },

  // 19. Focus mode intro
  {
    id: 'focus-mode-intro',
    title: 'Focus Mode',
    description: 'Focus Mode transforms the canvas into a familiar IDE-like layout \u2014 editor tabs on top, terminals and Claude below. Let\'s take a look.',
    targetNodeId: 'tutorial-project-1',
    targetSelector: '[data-tour="focus-button"]',
    placement: 'bottom',
    canvasAction: 'fitNode',
  },

  // 20. Focus mode demo (inside overlay)
  {
    id: 'focus-mode-demo',
    title: 'Inside Focus Mode',
    description: 'Here\'s the IDE layout: a file tree sidebar on the left, editor tabs filling the top, and terminal or Claude panels on the bottom. Everything from your project is accessible in one view.',
    targetSelector: '[data-tour="focus-sidebar"],[data-tour="focus-overlay"]',
    placement: 'bottom',
    canvasAction: 'none',
    spotlightPadding: 4,
    onEnter: (store) => {
      store.enterFocusMode('tutorial-project-1')
    },
  },

  // 21. Focus mode sidebar
  {
    id: 'focus-mode-sidebar',
    title: 'Focus Mode Sidebar',
    description: 'The sidebar shows your project files. Click any file to open it in an editor tab above. Right-click for more options like rename and delete.',
    targetSelector: '[data-tour="focus-sidebar"]',
    placement: 'right',
    canvasAction: 'none',
  },

  // 22. Focus mode panels
  {
    id: 'focus-mode-panels',
    title: 'Bottom Panels',
    description: 'The bottom panel holds your terminals and Claude instances as tabs. Drag the divider to resize. Press Escape or click the exit button to return to the canvas.',
    targetSelector: '[data-tour="focus-bottom"]',
    placement: 'top',
    canvasAction: 'none',
  },

  // 23. Finish
  {
    id: 'finish',
    title: 'You\'re Ready!',
    description: 'That\'s the tour! You\'ve seen the canvas, cards, agent templates, pipelines, command palette, and focus mode. Open a project folder to get started, spawn an agent from a template, or hit Cmd+Shift+P to explore all commands. You can replay this tutorial anytime from Settings.',
    placement: 'bottom',
    canvasAction: 'fitAll',
    onEnter: (store) => {
      // Exit focus mode so the canvas is visible for the final fitAll
      if (store.focusModeProjectId?.startsWith('tutorial-')) {
        store.exitFocusMode()
      }
    },
  },
]
