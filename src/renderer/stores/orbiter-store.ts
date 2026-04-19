// ─── Orbiter Store ───
// Composed from domain slices. Each slice owns its state + actions.
// See slices/ directory for implementations, card-registry.ts for node type registration.

import { create } from 'zustand'
import type { OrbiterStore } from './orbiter-store-types'
import { createCardSlice } from './slices/card-slice'
import { createProjectSlice } from './slices/project-slice'
import { createTerminalSlice } from './slices/terminal-slice'
import { createEditorSlice } from './slices/editor-slice'
import { createBrowserSlice } from './slices/browser-slice'
import { createDatabaseSlice } from './slices/database-slice'
import { createConnectionSlice } from './slices/connection-slice'
import { createCanvasSlice } from './slices/canvas-slice'
import { createFocusModeSlice } from './slices/focus-mode-slice'
import { createSessionSlice } from './slices/session-slice'
import { createTutorialSlice } from './slices/tutorial-slice'
import { createGroupSlice } from './slices/group-slice'
import { createOrchestratorSlice } from './slices/orchestrator-slice'
import { createAuditorSlice } from './slices/auditor-slice'
import { setStoreRef } from './lib/streaming-buffer'
import { setStoreRefForIpc } from './lib/ipc-init'
import { setCardSliceStoreRef } from './slices/card-slice'

export type { OrbiterStore } from './orbiter-store-types'

// Re-export types that components import from this file
export type {
  Connection, ProjectState, QuickCommandsState, SavedConnection,
  DatabaseCardStoreEntry, QueryCardStoreEntry, QueryTabEntry,
  TableCardStoreEntry, CreateProjectConfig,
  GroupEntry, GroupTab, GroupCategory,
} from './orbiter-store-types'

export const useOrbiterStore = create<OrbiterStore>()((...a) => ({
  ...createCardSlice(...a),
  ...createProjectSlice(...a),
  ...createTerminalSlice(...a),
  ...createEditorSlice(...a),
  ...createBrowserSlice(...a),
  ...createDatabaseSlice(...a),
  ...createConnectionSlice(...a),
  ...createGroupSlice(...a),
  ...createCanvasSlice(...a),
  ...createFocusModeSlice(...a),
  ...createSessionSlice(...a),
  ...createTutorialSlice(...a),
  ...createOrchestratorSlice(...a),
  ...createAuditorSlice(...a),
}))

// Wire up deferred store references for modules that can't import us at the top level
setStoreRef(useOrbiterStore)
setStoreRefForIpc(useOrbiterStore)
setCardSliceStoreRef(useOrbiterStore)

// Re-export IPC init (called from App.tsx)
export { initializeIpcListeners } from './lib/ipc-init'
export { suppressAutoBrowser } from './lib/ipc-init'
