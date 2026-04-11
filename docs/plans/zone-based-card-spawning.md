# Round 1: Permanent Project Group + Zone-Based Spawning

## Context

Cards spawn with hardcoded offsets from parents, causing overlap and clutter. Additionally, the project card, commands card, and database card are logically connected but visually separate, adding unnecessary cards to the canvas. 

**This round implements:**
1. A permanent project group (project + commands + database as tabs with shared header)
2. Zone-based card spawning (each card type has a designated direction from project)
3. Sub-agent collapse + auto-pan for user-initiated spawns

**Deferred to Round 2:** Editor/Query merge, SQL run button in editor

---

## Part A: Permanent Project Group

### Layout

```
┌──────────────────────────────────────┐
│ 📁 my-project  [Spawn▾][Files▾] [⊞][✕] │  ← shared header (from ProjectCard)
├──────────────────────────────────────┤
│ [📁 Project] [⚡ Commands] [🗄 DB]  │  ← tab bar (right-click to rename)
├──────────────────────────────────────┤
│                                      │
│  (active tab content - no headers)   │
│                                      │
└──────────────────────────────────────┘
```

### What Changes

1. **Auto-create group on project open**: When `openProject()` fires, it immediately creates a group containing [project, commands]. Database tab is added when user opens a database.

2. **Category update**: `quickCommandsCard` and `databaseCard` must be registered with `groupCategory: 'workspace'` so they can join the project group.

3. **Shared header**: The GroupCard component gets a new rendering mode when the group contains a projectCard. In this mode:
   - The group's title bar shows project name + the ProjectCard's action toolbar (Spawn dropdown, Files dropdown, Database button, dock/focus/collapse/close)
   - The ProjectCard renders WITHOUT its own header (just its file tree content)
   - The QuickCommandsCard renders WITHOUT its own header (just its command list)
   - The DatabaseCard renders WITHOUT its own header (just its connection UI)

4. **Tab bar behavior**:
   - Commands tab: no close/split button (permanently attached)
   - Database tab: no close/split button (kept simple for now)
   - Project tab: no close/split button (already enforced)
   - Right-click on any tab → rename popup (input field)

5. **Group rules**:
   - Min tabs = 2 (project + commands). Group never dissolves below this.
   - Max tabs stays at 5 but practically it's 3 (project + commands + database)
   - Dissolve/ungroup buttons are hidden for project groups

### Files to Modify

| File | Changes |
|------|---------|
| `src/renderer/stores/slices/project-slice.ts` | After `openProject()` creates project, auto-create group with project + commands |
| `src/renderer/stores/slices/group-slice.ts` | Add `isProjectGroup(group)` helper. Prevent dissolve/split on project groups. Update min-tabs logic. |
| `src/renderer/stores/slices/browser-slice.ts` | Update `openQuickCommands` to add to existing project group instead of standalone. Update `openDatabaseCard` to add as tab to project group. |
| `src/renderer/stores/slices/database-slice.ts` | Update `openDatabaseCard` to add as tab to project group if one exists |
| `src/renderer/stores/card-registry.ts` | Add `groupCategory: 'workspace'` to quickCommandsCard and databaseCard registrations |
| `src/renderer/components/Card/GroupCard.tsx` | Major: detect project group mode, render shared header with project actions, tab rename via right-click |
| `src/renderer/components/Card/ProjectCard.tsx` | Extract action toolbar into shared component or accept `inGroup` prop to hide header |
| `src/renderer/components/Card/QuickCommandsCard.tsx` | Accept `inGroup` prop (via GroupContext) to hide header |
| `src/renderer/components/Card/DatabaseCard.tsx` | Accept `inGroup` prop (via GroupContext) to hide header |

### Key Implementation Details

**How cards detect they're in a group:** GroupContext already exists — `useContext(GroupContext)` returns `{ groupId }` when inside a group. Cards check `!!groupId` to decide whether to render their header.

**Auto-group on project open** (`project-slice.ts`):
```
openProject → create project → openQuickCommands(projectId) → createGroup(projectId, quickCmdsId)
```
The `openQuickCommands` already fires on project create (line 87). We just need to auto-group them after both exist.

**Database joins group** (`database-slice.ts` or `browser-slice.ts`):
When user clicks Database button, find the project's group and call `addTabToGroup(groupId, dbCardId)` instead of creating a standalone card.

**Shared header extraction:**
The ProjectCard header has two parts:
1. **Title bar** (line 573-628): project name, font scale, dock, focus, collapse, close buttons
2. **Action toolbar** (line 631-703): Commands button, Spawn dropdown, Database button, Files dropdown

Both move into GroupCard when in project-group mode. The GroupCard checks if `tabs[0].typeId === 'projectCard'` to activate this mode.

---

## Part B: Zone-Based Card Spawning

### Spatial Layout

```
                 Terminal 3
                 Terminal 2
                 Terminal 1
                    │
 Editor 1           │
 Browser 1  ←── [PROJECT GROUP] ──→ Planner 1 ─── Orch 1 ─── Dev 1a
 Editor 2                                                     ├── Dev 1b
 Browser 2                                                    └── Dev 1c
                    │               Planner 2 ─── Orch 2 ─── Dev 2a
                 Query 1                                      └── Dev 2b
                 Table 1
                 Query 2
```

| Zone | Direction | Card Types | Stacking | Base Offset from Project |
|------|-----------|------------|----------|--------------------------|
| Above | UP | Terminals (480×320) | Stack upward | `x: 0, y: -height - gap` |
| Right | RIGHT | Claude cards (380×400) | Column down with subtree awareness | `x: groupWidth + gap, y: 0` |
| Left | LEFT | Editors (600×450), Browsers (640×480) | Column down (interleaved) | `x: -cardWidth - gap, y: 0` |
| Below | DOWN | Query (600×500), Table (700×500) | Column down | `x: 0, y: groupHeight + gap` |
| Right of parent | RIGHT | Sub-agents (380×400) | Column down from parent card | `x: parentWidth + gap, y: 0` |

### Core Utility

**File: `src/renderer/stores/lib/position.ts`**

```ts
interface ZoneConfig {
  anchor: { x: number; y: number }
  anchorSize: { w: number; h: number }
  direction: 'up' | 'down' | 'right' | 'left'
  offset: { x: number; y: number }
  cardSize: { w: number; h: number }
  siblings: Array<{ position?: { x: number; y: number }; size?: { width: number; height: number } }>
  siblingDefaultSize: { w: number; h: number }
  gap?: number
}

function getZonePosition(config: ZoneConfig): { x: number; y: number }

// For planner column: walks card.childCardIds, linked orchestrators, 
// and phase dev/reviewer cards to find the max y+height of the subtree
function getSubtreeBottom(state, cardId: string, defaultHeight: number): number
```

**Algorithm:**
1. Compute `basePos` = anchor position + directional offset (accounting for anchorSize edge)
2. If no siblings with positions → return `basePos`
3. Find the extent of siblings in the stacking direction:
   - **down**: max(`sibling.y + sibling.height`) → place new at `{ basePos.x, extent + gap }`
   - **up**: min(`sibling.y`) → place new at `{ basePos.x, extent - cardHeight - gap }`
   - **right**: max(`sibling.x + sibling.width`) → place new at `{ extent + gap, basePos.y }`
   - **left**: min(`sibling.x`) → place new at `{ extent - cardWidth - gap, basePos.y }`

### Spawn Site Changes

**All files in `src/renderer/stores/slices/`:**

| Slice | Function | Zone | Siblings Filter | Card Size |
|-------|----------|------|-----------------|-----------|
| `card-slice.ts` | `createSdkChat` | right | Cards connected to this project | 380×400 |
| `card-slice.ts` | `spawnAgentCard` | right | Cards connected to this project | 380×400 |
| `card-slice.ts` | `handleSpawned` (CLI) | right | Cards connected to this project | 380×400 |
| `card-slice.ts` | `sub_agent_spawn` | right of parent | Parent's childCardIds | 380×400 |
| `orchestrator-slice.ts` | `createOrchestrator` | keep current | Already right of planner | 420×500 |
| `orchestrator-slice.ts` | `getSpawnPosition` | keep current | Grid from orchestrator | 380×400 |
| `terminal-slice.ts` | `openTerminal` | above | Terminals with same parentProjectId | 480×320 |
| `editor-slice.ts` | `openEditor` | left | Editors + Browsers with same projectId | 600×450 |
| `editor-slice.ts` | `openFileInNewEditor` | left | Editors + Browsers with same projectId | 600×450 |
| `browser-slice.ts` | `openBrowser` | left | Editors + Browsers with same parentProjectId | 640×480 |
| `browser-slice.ts` | `openDevTools` | above browser | 1 per browser (already enforced) | collapsed |
| `database-slice.ts` | `openQueryCard` | below project | Query + Table cards for this database | 600×500 |
| `database-slice.ts` | `openTableCard` | below project | Query + Table cards for this database | 700×500 |

**Right zone (Claude cards) special logic:** Use `getSubtreeBottom()` to find where the previous planner's children end before placing the next one.

**Left zone (Editors + Browsers):** These share the column. Siblings include both editors AND browsers for the same project, so they interleave vertically without overlapping.

---

## Part C: Sub-Agent Collapse

**File: `src/renderer/stores/slices/card-slice.ts`, `sub_agent_spawn` handler (~line 339-350)**

Add `spawnCollapsed: true` to the `childCard` object. `ClaudeCard.tsx` already reads this field at line ~33 and renders collapsed.

---

## Part D: Auto-Pan for User-Initiated Spawns

**File: `src/renderer/stores/slices/card-slice.ts`**

| Spawn Function | Currently Sets zoomToNodeId | Change |
|---------------|----------------------------|--------|
| `createSdkChat` | Yes ✓ | No change |
| `spawnAgentCard` | When `!silent` ✓ | No change |
| `handleSpawned` (CLI) | No — only sets `selectedCardId` | Add `zoomToNodeId: id` when `!isSilent` |
| `sub_agent_spawn` | No ✓ | No change (system event) |

---

## Implementation Order

1. **`position.ts`**: Add `getZonePosition()` and `getSubtreeBottom()` utilities
2. **`card-registry.ts`**: Update `groupCategory` for quickCommandsCard and databaseCard  
3. **`group-slice.ts`**: Add `isProjectGroup()`, prevent dissolve/split, update min-tabs
4. **`project-slice.ts`**: Auto-create project group on `openProject()`
5. **`GroupCard.tsx`**: Project group mode with shared header + tab rename
6. **`ProjectCard.tsx`**: Extract/hide header when in group
7. **`QuickCommandsCard.tsx`**: Hide header when in group
8. **`DatabaseCard.tsx`**: Hide header when in group + add to project group instead of standalone
9. **Spawn sites**: Update all position calculations to use `getZonePosition()`
10. **`card-slice.ts`**: Add `spawnCollapsed` to sub-agents + auto-pan for CLI

---

## Existing Code Reference

### Current Spawn Positions (all need updating)

| Slice | Function | Line | Current Logic |
|-------|----------|------|---------------|
| `card-slice.ts` | `createSdkChat` | 44 | `parent.x+420, parent.y+200` |
| `card-slice.ts` | `spawnAgentCard` | 94 | `parent.x+420, parent.y+200` |
| `card-slice.ts` | `handleSpawned` | 399 | `parent.x, parent.y+450` |
| `card-slice.ts` | `sub_agent_spawn` | 349 | `parent.x+440, parent.y+60` |
| `orchestrator-slice.ts` | `createOrchestrator` | 129 | `planner.x+460, planner.y` |
| `orchestrator-slice.ts` | `getSpawnPosition` | 108 | `orch.x+460, orch.y+phase*52` |
| `terminal-slice.ts` | `openTerminal` | 32 | `parent.x+380, parent.y` |
| `editor-slice.ts` | `openEditor` | 66 | `parent.x+380, parent.y+200` |
| `editor-slice.ts` | `openFileInNewEditor` | 92 | `parent.x+380, parent.y+200+count*60` |
| `browser-slice.ts` | `openBrowser` | 54 | `parent.x+380, parent.y+100` |
| `browser-slice.ts` | `openDevTools` | 93 | `browser.x+width+40, browser.y` |
| `browser-slice.ts` | `openQuickCommands` | 157 | `parent.x-340, parent.y` |
| `database-slice.ts` | `openDatabaseCard` | 51 | `parent.x+450, parent.y` |
| `database-slice.ts` | `openQueryCard` | 147 | `db.x+360, db.y` |
| `database-slice.ts` | `openTableCard` | 228 | `db.x+360, db.y+200` |

### Group System (key existing code)

- **GroupEntry type**: `{ id, category, tabs: GroupTab[], activeTabIndex, position, size }`
- **GroupTab**: `{ cardId, typeId }`
- **GroupContext**: `useContext(GroupContext)` returns `{ groupId }` — already used by child components
- **Max tabs**: 5 per group
- **Project is always tabs[0]**: Enforced in `createGroup` and `addTabToGroup`
- **Category system**: `'workspace' | 'terminal'` — quickCommandsCard and databaseCard currently have NO category (needs fixing)

### Card Dimensions (from registry)

| Card | Width | Height |
|------|-------|--------|
| projectCard | 400 | 380 |
| claudeCard | 380 | 400 |
| terminalCard | 480 | 320 |
| editorCard | 600 | 450 |
| browserCard | 640 | 480 |
| devToolsCard | 700 | 500 |
| quickCommandsCard | 300 | 320 |
| databaseCard | 320 | 420 |
| queryCard | 600 | 500 |
| tableCard | 700 | 500 |
| groupCard | 480 | 500 |
| orchestratorCard | 420 | 500 |

---

## Verification

1. **Project group**: Open project → group auto-created with Project + Commands tabs
2. **Database in group**: Click Database button → DB appears as new tab in project group
3. **Shared header**: Group shows project name + Spawn/Files dropdowns in header. Individual tabs have no headers.
4. **Tab rename**: Right-click tab → rename input appears
5. **No ungroup**: Commands and Database tabs have no close/split buttons
6. **Terminals above**: Spawn 3 terminals → stack upward above project group
7. **Agents right**: Spawn 2 planners → second appears below first's subtree
8. **Editors/Browsers left**: Open editor + browser → both appear left of project, stacked
9. **Query/Table below**: Open query → appears below project group
10. **Sub-agent collapse**: Sub-agents spawn collapsed
11. **Auto-pan**: User clicks "New Chat" → viewport pans. Orchestrator spawns → no pan
