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

  // 5. Project header buttons
  {
    id: 'project-actions',
    title: 'Project Card Actions',
    description: 'The header has everything you need: Quick Commands (gear), Terminal & Claude launcher (>_), Browser preview (globe), File actions (folder), Focus Mode (expand), collapse, and close.',
    targetNodeId: 'tutorial-project-1',
    targetSelector: '[data-tour="project-header"]',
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

  // 8. Connections
  {
    id: 'connections',
    title: 'Connections',
    description: 'Cards are linked by animated edges showing parent-child relationships. A project spawns Claude instances, terminals, editors, and more — all connected visually so you can trace the workflow.',
    placement: 'bottom',
    canvasAction: 'fitAll',
  },

  // 9. Terminal
  {
    id: 'terminal',
    title: 'The Terminal Card',
    description: 'Terminal cards are full embedded terminals. Run shell commands, start dev servers, or launch Claude CLI directly. You can spawn multiple terminals per project.',
    targetNodeId: 'tutorial-terminal-1',
    placement: 'left',
    canvasAction: 'fitNode',
  },

  // 10. Quick commands
  {
    id: 'quick-commands',
    title: 'Quick Commands',
    description: 'Quick Commands let you save and rerun frequently-used shell commands with one click. They\'re stored as .sh files in your project\'s .orbiter/commands/ directory, so they persist across sessions.',
    targetNodeId: 'tutorial-quickcmds-1',
    placement: 'right',
    canvasAction: 'fitNode',
  },

  // 11. Editor
  {
    id: 'editor',
    title: 'The Editor Card',
    description: 'Editor cards display files with full syntax highlighting powered by Monaco (the same engine as VS Code). Click files in the project tree to open them here. Supports multiple tabs and git diff indicators.',
    targetNodeId: 'tutorial-editor-1',
    placement: 'top',
    canvasAction: 'fitNode',
  },

  // 12. Browser
  {
    id: 'browser',
    title: 'The Browser Card',
    description: 'Browser cards embed a web view for previewing localhost servers. Useful for seeing changes in real-time as Claude or your terminal runs a dev server.',
    targetNodeId: 'tutorial-browser-1',
    placement: 'left',
    canvasAction: 'fitNode',
  },

  // 13. Focus mode intro
  {
    id: 'focus-mode-intro',
    title: 'Focus Mode',
    description: 'Focus Mode transforms the canvas into a familiar IDE-like layout — editor tabs on top, terminals and Claude below. Let\'s take a look.',
    targetNodeId: 'tutorial-project-1',
    targetSelector: '[data-tour="focus-button"]',
    placement: 'bottom',
    canvasAction: 'fitNode',
  },

  // 14. Focus mode demo (inside overlay)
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

  // 15. Focus mode sidebar
  {
    id: 'focus-mode-sidebar',
    title: 'Focus Mode Sidebar',
    description: 'The sidebar shows your project files. Click any file to open it in an editor tab above. Right-click for more options like rename and delete.',
    targetSelector: '[data-tour="focus-sidebar"]',
    placement: 'right',
    canvasAction: 'none',
  },

  // 16. Focus mode panels
  {
    id: 'focus-mode-panels',
    title: 'Bottom Panels',
    description: 'The bottom panel holds your terminals and Claude instances as tabs. Drag the divider to resize. Press Escape or click the exit button to return to the canvas.',
    targetSelector: '[data-tour="focus-bottom"]',
    placement: 'top',
    canvasAction: 'none',
  },

  // 17. Finish
  {
    id: 'finish',
    title: 'You\'re Ready!',
    description: 'That\'s the tour! Open a project folder to get started, or spawn a standalone Claude instance from the sidebar. You can always replay this tutorial from the sidebar menu.',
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
