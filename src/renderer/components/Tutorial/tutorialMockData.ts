import type {
  CardState,
  TerminalState,
  EditorState,
  BrowserState,
  ConversationMessage,
} from '../../../shared/types'

interface ProjectState {
  id: string
  name: string
  path: string
  position?: { x: number; y: number }
  size?: { width: number; height: number }
  isTutorial?: boolean
}

interface QuickCommandsState {
  id: string
  parentProjectId: string | null
  label?: string
  position?: { x: number; y: number }
  size?: { width: number; height: number }
  isTutorial?: boolean
}

interface Connection {
  source: string
  target: string
  toolUseId: string
}

interface StoreSnapshot {
  projects: Record<string, ProjectState>
  cards: Record<string, CardState>
  terminals: Record<string, TerminalState>
  quickCommands: Record<string, QuickCommandsState>
  editors: Record<string, EditorState>
  browsers: Record<string, BrowserState>
  connections: Connection[]
}

// Find the rightmost edge of existing nodes to avoid overlap
function getBasePosition(state: StoreSnapshot): { x: number; y: number } {
  let maxRight = -Infinity
  let bestY = 100

  const check = (pos: { x: number; y: number } | undefined, width: number) => {
    if (!pos) return
    const right = pos.x + width
    if (right > maxRight) {
      maxRight = right
      bestY = pos.y
    }
  }

  for (const p of Object.values(state.projects)) check(p.position, p.size?.width ?? 320)
  for (const c of Object.values(state.cards)) check(c.position, c.size?.width ?? 400)
  for (const t of Object.values(state.terminals)) check(t.position, t.size?.width ?? 500)
  for (const e of Object.values(state.editors)) check(e.position, e.size?.width ?? 600)
  for (const b of Object.values(state.browsers)) check(b.position, b.size?.width ?? 640)
  for (const q of Object.values(state.quickCommands)) check(q.position, q.size?.width ?? 260)

  if (maxRight === -Infinity) return { x: 100, y: 100 }
  return { x: maxRight + 80, y: bestY }
}

const plannerMessages: ConversationMessage[] = [
  {
    id: 'tutorial-planner-msg-1',
    role: 'user',
    content: [{ type: 'text', text: 'Create a plan to add user authentication with OAuth2' }],
    timestamp: Date.now() - 90000,
  },
  {
    id: 'tutorial-planner-msg-2',
    role: 'assistant',
    content: [
      { type: 'thinking', thinking: 'Let me analyze the codebase to understand the current auth setup and routing structure...' },
      { type: 'text', text: "I'll analyze the codebase and create a step-by-step plan for adding OAuth2 authentication. Let me start by examining the project structure." },
      { type: 'tool_use', id: 'tutorial-planner-tool-1', name: 'Glob', input: { pattern: 'src/**/*.ts' } },
    ],
    timestamp: Date.now() - 85000,
  },
]

const sampleMessages: ConversationMessage[] = [
  {
    id: 'tutorial-msg-1',
    role: 'user',
    content: [{ type: 'text', text: 'Can you help me add a login page to my app?' }],
    timestamp: Date.now() - 60000,
  },
  {
    id: 'tutorial-msg-2',
    role: 'assistant',
    content: [
      { type: 'thinking', thinking: 'The user wants a login page. Let me check the existing route structure and auth setup...' },
      { type: 'text', text: "I'll create a login page component with email/password fields and connect it to your auth service. Let me first check your existing routes." },
      { type: 'tool_use', id: 'tutorial-tool-1', name: 'Read', input: { file_path: 'src/routes/index.tsx' } },
    ],
    timestamp: Date.now() - 55000,
  },
  {
    id: 'tutorial-msg-3',
    role: 'assistant',
    content: [
      { type: 'tool_result', toolUseId: 'tutorial-tool-1', content: 'export const routes = [\n  { path: "/", component: Home },\n  { path: "/dashboard", component: Dashboard },\n]' },
      { type: 'text', text: "I can see your route structure. I'll add a `/login` route and create the `LoginPage` component with form validation." },
    ],
    timestamp: Date.now() - 50000,
  },
]

export function createTutorialMockData(state: StoreSnapshot) {
  const base = getBasePosition(state)

  const projects: Record<string, ProjectState> = {
    'tutorial-project-1': {
      id: 'tutorial-project-1',
      name: 'my-web-app',
      path: '/home/user/projects/my-web-app',
      position: { x: base.x, y: base.y },
      size: { width: 320, height: 380 },
      isTutorial: true,
    },
  }

  const cards: Record<string, CardState> = {
    'tutorial-agent-1': {
      id: 'tutorial-agent-1',
      engineType: 'sdk',
      engineId: 'tutorial-sdk-engine-1',
      processId: '',
      sessionId: null,
      parentCardId: null,
      parentToolUseId: null,
      taskId: null,
      status: 'idle',
      model: 'claude-opus-4-6',
      cwd: '/home/user/projects/my-web-app',
      label: 'Planner',
      icon: '\ud83d\udccb',
      templateId: 'planner',
      messages: plannerMessages,
      streamingText: '',
      currentToolUse: null,
      costUsd: 0.0128,
      tokenUsage: { input: 8400, output: 3200, cacheRead: 1200, cacheWrite: 600, lastInput: 8400 },
      startedAt: Date.now() - 90000,
      completedAt: null,
      childCardIds: [],
      contextFiles: [],
      pinnedFiles: ['/home/user/projects/my-web-app/README.md'],
      planMode: false,
      permissionMode: 'default',
      allowedTools: ['Read', 'Glob', 'Grep', 'AskUserQuestion', 'WebFetch', 'Write', 'Edit'],
      position: { x: base.x + 400, y: base.y - 460 },
      size: { width: 400, height: 420 },
      isTutorial: true,
    },
    'tutorial-claude-1': {
      id: 'tutorial-claude-1',
      engineType: 'cli',
      engineId: null,
      processId: 'tutorial-process-1',
      sessionId: null,
      parentCardId: null,
      parentToolUseId: null,
      taskId: null,
      status: 'idle',
      model: 'claude-sonnet-4-6',
      cwd: '/home/user/projects/my-web-app',
      label: 'Claude',
      messages: sampleMessages,
      streamingText: '',
      currentToolUse: null,
      costUsd: 0.0042,
      tokenUsage: { input: 3200, output: 1800, cacheRead: 500, cacheWrite: 200, lastInput: 3200 },
      startedAt: Date.now() - 120000,
      completedAt: null,
      childCardIds: [],
      contextFiles: [],
      pinnedFiles: [],
      planMode: false,
      permissionMode: 'default',
      allowedTools: [],
      position: { x: base.x + 400, y: base.y - 20 },
      size: { width: 380, height: 400 },
      isTutorial: true,
    },
  }

  const terminals: Record<string, TerminalState> = {
    'tutorial-terminal-1': {
      id: 'tutorial-terminal-1',
      ptyId: '',
      cwd: '/home/user/projects/my-web-app',
      shell: 'bash',
      label: 'Terminal',
      parentProjectId: 'tutorial-project-1',
      status: 'stopped',
      position: { x: base.x + 820, y: base.y },
      size: { width: 480, height: 320 },
      createdAt: Date.now() - 60000,
      isTutorial: true,
    },
  }

  const quickCommands: Record<string, QuickCommandsState> = {
    'tutorial-quickcmds-1': {
      id: 'tutorial-quickcmds-1',
      parentProjectId: 'tutorial-project-1',
      label: 'Commands',
      position: { x: base.x, y: base.y + 440 },
      size: { width: 300, height: 320 },
      isTutorial: true,
    },
  }

  const editors: Record<string, EditorState> = {
    'tutorial-editor-1': {
      id: 'tutorial-editor-1',
      parentProjectId: 'tutorial-project-1',
      tabs: [
        { filePath: '/home/user/projects/my-web-app/src/index.ts', fileName: 'index.ts', isDirty: false, language: 'typescript' },
        { filePath: '/home/user/projects/my-web-app/src/App.tsx', fileName: 'App.tsx', isDirty: true, language: 'typescriptreact' },
      ],
      activeTabIndex: 0,
      position: { x: base.x + 340, y: base.y + 440 },
      size: { width: 600, height: 450 },
      isTutorial: true,
    },
  }

  const browsers: Record<string, BrowserState> = {
    'tutorial-browser-1': {
      id: 'tutorial-browser-1',
      url: 'http://localhost:3000',
      label: 'Browser',
      parentProjectId: 'tutorial-project-1',
      linkedTerminalId: null,
      position: { x: base.x + 980, y: base.y + 440 },
      size: { width: 640, height: 480 },
      isTutorial: true,
    },
  }

  const connections: Connection[] = [
    { source: 'tutorial-project-1', target: 'tutorial-agent-1', toolUseId: 'tutorial-conn-6' },
    { source: 'tutorial-project-1', target: 'tutorial-claude-1', toolUseId: 'tutorial-conn-1' },
    { source: 'tutorial-project-1', target: 'tutorial-terminal-1', toolUseId: 'tutorial-conn-2' },
    { source: 'tutorial-project-1', target: 'tutorial-quickcmds-1', toolUseId: 'tutorial-conn-3' },
    { source: 'tutorial-project-1', target: 'tutorial-editor-1', toolUseId: 'tutorial-conn-4' },
    { source: 'tutorial-project-1', target: 'tutorial-browser-1', toolUseId: 'tutorial-conn-5' },
    { source: 'tutorial-agent-1', target: 'tutorial-claude-1', toolUseId: 'tutorial-handoff-1' },
  ]

  return { projects, cards, terminals, quickCommands, editors, browsers, connections }
}

// Static fake file tree for tutorial ProjectCard and FocusModeSidebar
export const TUTORIAL_FILE_TREE = [
  {
    name: 'src',
    path: '/home/user/projects/my-web-app/src',
    isDirectory: true,
    children: [
      {
        name: 'components',
        path: '/home/user/projects/my-web-app/src/components',
        isDirectory: true,
        children: [
          { name: 'Header.tsx', path: '/home/user/projects/my-web-app/src/components/Header.tsx', isDirectory: false },
          { name: 'Footer.tsx', path: '/home/user/projects/my-web-app/src/components/Footer.tsx', isDirectory: false },
          { name: 'LoginForm.tsx', path: '/home/user/projects/my-web-app/src/components/LoginForm.tsx', isDirectory: false },
        ],
      },
      {
        name: 'routes',
        path: '/home/user/projects/my-web-app/src/routes',
        isDirectory: true,
        children: [
          { name: 'index.tsx', path: '/home/user/projects/my-web-app/src/routes/index.tsx', isDirectory: false },
        ],
      },
      { name: 'App.tsx', path: '/home/user/projects/my-web-app/src/App.tsx', isDirectory: false },
      { name: 'index.ts', path: '/home/user/projects/my-web-app/src/index.ts', isDirectory: false },
      { name: 'styles.css', path: '/home/user/projects/my-web-app/src/styles.css', isDirectory: false },
    ],
  },
  { name: 'package.json', path: '/home/user/projects/my-web-app/package.json', isDirectory: false },
  { name: 'tsconfig.json', path: '/home/user/projects/my-web-app/tsconfig.json', isDirectory: false },
  { name: 'README.md', path: '/home/user/projects/my-web-app/README.md', isDirectory: false },
]
