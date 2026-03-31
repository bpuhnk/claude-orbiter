# Plan: Interactive Tutorial Walkthrough System

## Context
Claude Orbiter has a rich card-based UI with 6 node types, focus mode, connections, and many header actions. New users have no guidance on what things do or how to use the app. We need a first-launch welcome modal and a step-by-step guided tour that creates mock cards, spotlights UI elements, and walks users through the entire interface.

## Key Decision: Custom over react-joyride
All cards live inside a React Flow canvas with pan/zoom transforms. react-joyride targets static DOM elements and would break when the viewport pans. A custom system uses React Flow's `flowToScreenPosition()`, `setCenter()`, and `fitBounds()` directly — simpler, fewer dependencies, and full control. The overlay/tooltip code is ~200 lines total.

## New Files

```
src/renderer/components/Tutorial/
  WelcomeModal.tsx            — First-launch gate with "Start Tutorial" / "Skip" / checkbox
  TutorialOverlay.tsx         — SVG spotlight mask + positioned tooltip + nav buttons
  tutorialSteps.ts            — Step definitions array (~14 steps)
  tutorialMockData.ts         — Factory: creates mock project, claude, terminal, etc.
```

## Existing Files to Modify

### 1. `src/shared/types.ts`
- Add `isTutorial?: boolean` to `CardState`, `TerminalState`, `EditorState`, `BrowserState`

### 2. `src/renderer/stores/orbiter-store.ts`
- Add `isTutorial?: boolean` to `ProjectState`, `QuickCommandsState`
- Add store state:
  ```
  tutorialActive: boolean          // is tour running
  tutorialStep: number             // current step index
  ```
- Add actions: `startTutorial`, `nextTutorialStep`, `prevTutorialStep`, `endTutorial`
- `startTutorial`: injects mock data from factory, sets `tutorialActive: true`, sets `focusNodeId` to first mock node
- `endTutorial`: exits focus mode if on tutorial project, filters all `tutorial-*` entries from every collection, saves completion to localStorage
- In `saveSession`: filter out entries where `isTutorial === true` before serializing
- In `restoreSession`: filter out any leftover `isTutorial` entries (crash recovery)

### 3. `src/renderer/App.tsx`
- Import and render `WelcomeModal` (conditional on localStorage flags)
- Import and render `TutorialOverlay` (conditional on `tutorialActive`)

### 4. `src/renderer/components/Layout/Canvas.tsx`
- Add a `TutorialCanvasController` component inside `CanvasInner` that:
  - Subscribes to `tutorialStep` changes
  - Calls `reactFlow.setCenter()` or `reactFlow.fitBounds()` to pan to the target node
  - After pan animation (450ms), computes screen coords via `flowToScreenPosition()` and writes them to a ref/store for the overlay to read
  - Leverages existing `focusNodeId` pattern (lines 168-181)

### 5. Card Components (guard `isTutorial`)
- **ProjectCard.tsx**: Skip `window.api.listDirectory`, `watchDirectory`, render a hardcoded static file tree
- **TerminalCard.tsx**: Skip xterm mount, render static terminal-like display
- **EditorCard.tsx**: Skip Monaco mount, render static code block
- **BrowserCard.tsx**: Skip iframe, render static browser mockup
- **ClaudeCard.tsx**: No change needed — mock `CardState` has pre-populated messages that render normally. Optionally disable input submit.
- **FocusModeSidebar.tsx**: If the focused project has `isTutorial`, render the same static fake file tree instead of calling `listDirectory`/`watchDirectory`

### 6. `src/renderer/components/Layout/Sidebar.tsx`
- Add "Replay Tutorial" option (small link at bottom or in + New dropdown)

## Mock Data Strategy
- Insert real store entries with `isTutorial: true` flag, prefixed `tutorial-*`
- Real card components render (genuine buttons, headers, resize grips) — user sees exactly what real cards look like
- Position mock nodes using `getRightmostEdge()` so they don't overlap real nodes during replay
- Cleanup: single store action filters all `tutorial-*` prefixed entries

### Mock Layout (relative positions, offset from getRightmostEdge):
```
tutorial-project-1  (0, 0)    320x380  — Project card with fake file tree
tutorial-claude-1   (400, -20) 380x400  — Claude card with sample conversation
tutorial-terminal-1 (820, 0)   480x320  — Terminal card with static output
tutorial-quickcmds-1 (0, 440)  300x320  — Quick commands with example commands
tutorial-editor-1   (340, 440) 600x450  — Editor card with sample TypeScript
tutorial-browser-1  (980, 440) 640x480  — Browser card with localhost mockup
```
Connections: project → claude, project → terminal, project → quickcmds, project → editor, project → browser

### Focus Mode Mock Data
When entering the focus mode demo step, `startTutorial` also prepares:
- A mock `FocusModeTab` for the editor (type: 'editor', filePath pointing to a fake `index.ts`)
- A mock `FocusModeTab` for the bottom panel (type: 'claude', referencing `tutorial-claude-1`)
- The `enterFocusMode` call sets `focusModeProjectId: 'tutorial-project-1'` and populates these tabs so both panels have visible content
- The `FocusModeSidebar` renders the same static fake file tree as the ProjectCard (both check `isTutorial`)

## Spotlight + Tooltip Design
- **Overlay**: Full-screen SVG at `z-[45]` (between FocusModeOverlay z-40 and dialogs z-50)
- **Spotlight**: SVG `<mask>` with a white fill and a black rounded-rect cutout around the target element
- **Tooltip**: Absolutely positioned div with title, description, step counter ("3 of 17"), Back/Next/Skip buttons
- **Arrow**: CSS triangle pointing from tooltip toward spotlight target
- **Styling**: `bg-surface-elevated border border-white/10 rounded-xl shadow-2xl` matching existing elevated panel style

### Interaction Locking
The user is locked into the tutorial flow — they cannot freely interact with the app during the tour:
- **Backdrop blocks all clicks**: The overlay div has `pointer-events: all` covering the entire viewport. No canvas panning, no card interactions, no sidebar clicks.
- **Only the tooltip is interactive**: The tooltip's Back/Next/Skip buttons sit above the overlay (higher z-index or `pointer-events: auto` on the tooltip div).
- **No spotlight passthrough by default**: Even though there's a visual cutout, the SVG overlay still captures pointer events over the cutout area. The user sees the element but cannot click it.
- **Optional interactive steps**: Specific steps can opt-in to passthrough via a `interactive: true` flag on the step definition. When set, the cutout area gets `pointer-events: none` on the SVG mask region, and a transparent `div` with `pointer-events: auto` is positioned over the cutout to forward clicks to the underlying element. Use this sparingly — e.g., the focus mode step could let the user click the Focus button themselves.
- **Keyboard locked**: During the tutorial, global keyboard shortcuts (Escape for focus mode exit, etc.) are intercepted by the overlay. Only Left/Right arrow keys (for Back/Next) and Escape (for Skip/confirm-quit) are active.
- **Canvas locked**: The store checks `tutorialActive` to prevent `dismissProject`, `dismissCard`, drag operations on tutorial nodes, and other destructive actions on mock data. The `onNodesChange` handler in Canvas.tsx skips position updates for `tutorial-*` nodes.

### Positioning Flow
1. Step changes → store updates `tutorialStep`
2. `TutorialCanvasController` reads step, calls `reactFlow.setCenter()` to pan to target node
3. After 450ms (pan animation), calls `flowToScreenPosition(node.position)` → screen coords
4. For sub-element targeting (specific button), uses `document.querySelector('[data-tour="step-id"]')` + `getBoundingClientRect()`
5. Overlay positions spotlight cutout and tooltip based on computed rect
6. Tooltip fades in (200ms opacity transition) after positioning

## Tutorial Steps (~17)

| # | ID | Target | What it covers |
|---|-----|--------|----------------|
| 1 | `welcome` | fitAll | Canvas overview — "your infinite workspace" |
| 2 | `sidebar` | Sidebar element | Sidebar tree view, click-to-pan |
| 3 | `new-button` | Sidebar + New | Creating projects, Claude instances |
| 4 | `project-card` | tutorial-project-1 | Project card: live file tree, search, dotfile toggle |
| 5 | `project-actions` | Project header buttons | Gear, Terminal dropdown, Browser, Folder dropdown, Focus, Min, Close |
| 6 | `claude-card` | tutorial-claude-1 | Claude card: conversation, tool use, input |
| 7 | `claude-header` | Claude card header | Status, model, cost, stop/zoom/collapse/dismiss |
| 8 | `connections` | fitAll | Animated edges, parent-child relationships |
| 9 | `terminal` | tutorial-terminal-1 | Terminal card, shell and Claude Terminal modes |
| 10 | `quick-commands` | tutorial-quickcmds-1 | Saving/running frequent commands |
| 11 | `editor` | tutorial-editor-1 | Monaco editor, file tabs, git diff |
| 12 | `browser` | tutorial-browser-1 | Localhost preview, URL bar, sandbox |
| 13 | `focus-mode-intro` | Project focus button | "Focus Mode gives you a familiar IDE-like layout. Let's try it." |
| 14 | `focus-mode-demo` | FocusModeOverlay | Inside focus mode: file tree sidebar, editor tabs on top, terminal/Claude below. Spotlight the key regions. |
| 15 | `focus-mode-sidebar` | Focus sidebar file tree | "The sidebar shows your project files. Click a file to open it in an editor tab above." |
| 16 | `focus-mode-panels` | Bottom panel area | "The bottom panel holds terminals and Claude instances. Drag the divider to resize. Press Escape to return to the canvas." |
| 17 | `finish` | fitAll | "You're ready!" — replay from sidebar |

Step 13 `onEnter`: highlights the focus button, tooltip explains what it does.
Step 14 `onEnter`: calls `enterFocusMode('tutorial-project-1')`. The overlay renders at z-40, tutorial spotlight at z-[45] stays on top. Pre-opens a mock editor tab (tutorial file) and a mock Claude/terminal tab in the bottom panel so both panels are populated.
Step 15: Spotlights the `FocusModeSidebar` (left panel with file tree).
Step 16: Spotlights the bottom panel divider/tabs area.
Step 17 `onEnter`: calls `exitFocusMode()`, waits 300ms, then `reactFlow.fitView()` to show the canvas again.

## WelcomeModal Behavior
- Shown on first launch when: `!localStorage.getItem('orbiter:tutorial-dismissed')` AND no projects exist
- Has: Claude Orbiter branding, welcome text, "Take the Tour" (accent button), "Skip" (text button), "Don't show again" checkbox
- "Take the Tour" → `store.startTutorial()`, close modal
- "Skip" with checkbox → `localStorage.setItem('orbiter:tutorial-dismissed', 'true')`
- localStorage keys: `orbiter:tutorial-completed`, `orbiter:tutorial-dismissed`

## Implementation Order
1. **Types + Store** — `isTutorial` flags, tutorial state/actions, save/restore guards
2. **Mock Data** — `tutorialMockData.ts` factory
3. **Card Guards** — `isTutorial` checks in ProjectCard, TerminalCard, EditorCard, BrowserCard
4. **Welcome Modal** — `WelcomeModal.tsx`, integrate in App.tsx
5. **Tutorial Engine** — `TutorialOverlay.tsx` (spotlight + tooltip + nav), `TutorialCanvasController` in Canvas.tsx
6. **Step Definitions** — `tutorialSteps.ts` with all 17 steps
7. **Sidebar Replay** — "Replay Tutorial" link
8. **Polish** — Transitions, window resize handling, edge cases

## Verification
1. Fresh launch (clear localStorage) → WelcomeModal appears
2. Click "Take the Tour" → mock cards appear, step 1 spotlight + tooltip
3. Navigate all 17 steps with Next/Back → canvas pans smoothly, spotlights correct elements
4. Steps 13-16 (focus mode) → enters focus mode, shows populated IDE layout with editor tabs + bottom panel, exits cleanly
5. Step 17 → "Finish" cleans up all mock cards
6. Check localStorage has `orbiter:tutorial-completed`
7. Relaunch → WelcomeModal does not appear
8. "Don't show again" + Skip → modal never appears again
9. Sidebar "Replay Tutorial" works with real projects already on canvas
10. Kill app mid-tutorial → relaunch restores cleanly (no leftover tutorial entries)
