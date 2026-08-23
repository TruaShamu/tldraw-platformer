# Genericizing tldraw-platformer into a multi-genre game engine + editor

**Status:** design proposal
**Scope:** what has to change to support platformer, visual novel, clicker/idle, grid puzzle, and pachinko/pinball from one authorable core.

---

## 1. Thesis

The current codebase is a *good engine with a genre welded to it*. Roughly 70% of what's
there — entities/components, the event bus, the expression evaluator, the rule engine, the
canvas-as-scene-graph idea — is already genre-neutral in spirit. The remaining 30% hardcodes
exactly one point in design space:

> **continuous 2D physics · fixed 60fps realtime loop · keyboard input · one player entity**

Every genre you named sits at a *different* point:

| Genre | Space model | Update model | Input model | Player entity |
|---|---|---|---|---|
| Platformer | continuous + physics | realtime fixed-step | keyboard | yes, one |
| Visual novel | none | event-driven | pointer (advance/choose) | no |
| Clicker / idle | none | accrual + wall-clock | pointer | no |
| Grid puzzle | discrete grid | turn / move-driven | pointer drag | maybe |
| Pachinko / pinball | continuous + physics | realtime fixed-step | pointer (aim, launch) | no |

So the genericization is **not** "make the platformer more configurable." It's:

1. Turn the three hardcoded axes (**space, time, input**) into pluggable strategies.
2. Turn every closed `type X = 'a' | 'b' | 'c'` union into an **open runtime registry**.
3. Package each genre as a **pack** that registers into those registries.

Everything else in this document is downstream of those three moves.

---

## 2. What you already have that is worth preserving

Do not throw these away. They are the differentiators.

**The canvas is the source of truth.** `vnSystem.buildSceneGraph()` reads frames, child text
shapes, and bound arrows straight off the tldraw document. There is no separate scene file to
drift out of sync. This is the core product idea and it generalizes far beyond VN.

**You already built a visual state-machine editor and may not have noticed.** `vnSystem.ts` is
a graph interpreter: frames = states, arrows = transitions, `vnTransition.conditions` = guards,
`setVar` = transition effects, arrow y-position = deterministic ordering. That is a state chart.
It is currently locked to dialog, but "enemy AI: patrol → chase → attack → dead", "puzzle level
flow", and "pachinko ball states" all want the identical machinery. **Extract it. This is the
single highest-leverage refactor in this document.**

**The event bus is already the right shape.** `events.ts` is frame-scoped, name-based, and
order-independent by design — the comment about draining after all rules run shows the
ordering hazard was thought through. Packs can emit their own vocabulary through it without
touching core. Contrast with `WhenType`, which requires a core edit per event kind.

**The rule grammar is deliberately closed, and that is correct.** WHEN/IF/DO with a fixed
vocabulary is *much* more reliable for LLM generation than free-form scripting, and it is
statically checkable, diffable, and repairable. Keep the constraint. The goal is **closed at
runtime, extensible at pack-authoring time** — not "open scripting."

**The expression layer is genuinely reusable.** `expression.ts` + `evalContext.ts` with
`{{ interpolation }}`, guarded property access, and error-once-per-rule reporting is solid.
Only the *variable set* is genre-specific.

---

## 3. Structural problems, with evidence

### 3.1 Closed registries — everything requires a core edit

Adding one component today means editing, at minimum:

| File | What's closed |
|---|---|
| `ecs.ts` | `Components` (19 fixed keys), `ComponentName = keyof Components`, `COMPONENT_DEFAULTS`, `COMPONENT_LABELS` (exhaustive `Record`s) |
| `triggers.ts` | `WhenType` (12), `ActionType` (13), `WHEN_LABELS`, `ACTION_LABELS` |
| `triggerSystem.ts` | `checkWhen` switch, `executeAction` switch |
| `ComponentEditor.tsx` | `ALL_COMPONENTS` hand-written array |
| `evalContext.ts` | `getBuiltInVar` switch, `BUILT_IN_VARS` array |
| `prefabs.ts` | `BUILTIN_PREFABS` array |
| `projectStore.ts` | `BUILTIN_PREFAB_IDS` — a **second, hand-synced copy** of prefab IDs |
| `types.ts` | `declare module 'tldraw'` global shape-props augmentation |
| `App.tsx` | `customShapeUtils` array |

Nine files, in lockstep, per feature. A genre pack would touch all nine. This is priority zero
because **every other improvement in this document depends on it.**

Two live bugs already caused by this pattern:

- `ComponentEditor.ALL_COMPONENTS` omits `vnScene` / `vnLine` / `vnTransition`, so those
  components are only reachable through `DialogEditor` — the inspector silently can't see them.
- `projectStore.BUILTIN_PREFAB_IDS` duplicates `prefabs.ts` IDs by hand. Add a builtin prefab
  and forget to update the set, and it gets serialized into every user's save file forever.

### 3.2 The system pipeline is a hardcoded platformer

`systems.runSystems()` is a fixed sequence of nine calls with physics stepped in the middle.
There is no registry, no ordering declaration, no way for a pack to insert a system, and no way
to *not* run physics.

Magic numbers baked into that pipeline:

- `inputSystem`: arrow keys / WASD / Space, `moveSpeed * 50`, `jumpForce * 50`, `vx *= 0.8` drag
- `boundsSystem`: `shape.y > 2000` = respawn
- `deadlySystem`: 1500 ms invincibility, `setTimeout(..., 300)` / `500` respawn, default respawn `(100, 200)`
- `shooterSystem`: `playerShape.x + 15` (assumes 30px player), `angle - 0.3` arc fudge
- `projectileSystem`: despawn bounds `-1000 / 5000 / 2000`
- `physicsWorld.initPhysicsWorld`: `gravity: [0, 600]`, `friction 0.3`, `restitution 0`

For pachinko, `restitution: 0` is *fatal* — that's the entire genre. And these aren't authorable
at all today; they're module constants.

### 3.3 Physics is mandatory and its semantics are platformer semantics

`initSystems()` unconditionally builds a p2 world. A clicker or VN pays for a physics engine it
never uses.

Worse, collision identity is hardcoded to platformer roles:

```ts
const PLAYER = 1, PLATFORM = 2, DEADLY = 4, COLLECTIBLE = 8, SENSOR = 16
```

and body type is *inferred* from platformer components in `syncEntitiesToPhysics`:

```ts
const isDynamic   = velocity || gravity || input || pushable
const isKinematic = patrol && !isDynamic
const isSensor    = collectible || (deadly && !solid)
```

A pachinko author needs "peg" (static, bouncy), "ball" (dynamic, bouncy), "pocket" (sensor,
scores). None of those map onto PLAYER/PLATFORM/DEADLY/COLLECTIBLE. Collision layers must
become **author-defined names**, and physics body config must be an explicit component, not
inferred.

### 3.4 The single-player assumption is load-bearing

"The player" is defined as *the first entity that has an `input` component*:

- `triggerSystem.getPlayerId()`
- `evalContext.findPlayer()`
- `GameUI` camera-follow (`break` after first)
- `systems.shooterSystem` uses `players[0]`

And `GameUI.startGame()` **force-creates a player at (100, 200)** if none exists, and
force-teleports an existing one there. A clicker game will spawn a phantom platformer character
on every play. Same function also auto-registers every `geo`/`frame` shape as `solid` and every
collectible shape as `collectible` — genre-blind autoregistration that is wrong for four of the
five target genres.

### 3.5 Time is `Date.now()` everywhere

`Date.now()` appears in `deadlySystem`, `shooterSystem`, `projectileSystem`, `triggerSystem`,
`evalContext`, and floating-text expiry. Consequences:

- **No pause.** Pausing the RAF loop doesn't pause invincibility timers or shooter cooldowns.
- **No time scale.** No slow-mo, no fast-forward, no debug stepping.
- **No determinism.** Rules that fire on `time` are frame-timing-dependent, so no replay and no
  reproducible tests.
- **`setTimeout` survives stop.** `deadlySystem` schedules respawn via `setTimeout`; press STOP
  during the window and it fires into a torn-down world.
- **Idle games are impossible.** Clickers need wall-clock delta across sessions ("you earned
  4,200 while away"), which requires an explicit, saveable clock — not scattered `Date.now()`.

Also: `FIXED_DT = 1/60` is passed as `world.step(dt, dt, 10)`, so the sim advances one fixed
step per *rendered frame*. On a 144 Hz display the game runs 2.4× fast. There's no accumulator.

### 3.6 Input is keyboard-only

`systems.setupInput()` attaches two `window` key listeners into a module-level `Set<string>`.
There is **no pointer input anywhere in the engine.** Clicker (click entity), puzzle (drag
piece), pachinko (aim and launch), and VN (click to advance — currently handled ad hoc in
`VNOverlay`'s own click handler) all need it. This is a genuine missing subsystem, not a refactor.

There's also no rebinding, no gamepad, no touch, and no separation between *raw device* and
*game intent*.

### 3.7 Global mutable module state prevents everything downstream

Module-level singletons: `_sceneGraph`, `_reportedErrors` (in two files), `_queue`,
`_recentNames`, `_startTime`, `_editor`, `_currentEvent`, `_triggerInitTime`, `keys`,
`inputSetup`, `world`, `bodyMap`, `idMap`, `activeCollisions` — plus
`window.__triggerStopGame` as the stop-game channel between `triggerSystem` and `GameUI`.

This blocks: two games on one page (a gallery, or edit-preview side by side), headless
simulation for AI playtesting/balance, parallel tests, and any server-side evaluation.

### 3.8 Systems mutate zustand state in place

```ts
c.velocity!.vx = vx          // inputSystem
p.progress += ...            // patrolSystem
health.hp--                  // deadlySystem
shooter.lastShot = now       // shooterSystem
c.collectible!.collected = true  // collectSystem
```

These mutate objects owned by the zustand store without going through `set`. React doesn't
reliably re-render from them, `useECS.reset()`'s spread-copy semantics become inconsistent, and
**state snapshots are impossible** — which blocks puzzle undo, pachinko replay, save-during-play,
and time-travel debugging.

This is the deepest correctness issue in the codebase and it will only get more expensive.

### 3.9 Lifecycle reset is fragmented and already leaks

Reset is spread across `useECS.reset()`, `useTriggerStore.resetRuntime()`, `stopVN()`,
`resetEvents()`, `resetExpressionClock()`, `destroySystems()`, plus module-local
`_reportedErrors` / `_sceneGraph`.

`GameUI.stopGame()` calls **only** `destroySystems()` + `loadSnapshot` + `setMode('edit')`.
It does not stop the VN, does not clear the event queue, and does not reset `gameVars`. Stop a
game mid-dialog and the VN overlay state and all author variables persist into the next run.

### 3.10 Save format has no future

`projectStore` hard-rejects `version !== 1` with no migration path, hardcodes builtin prefab IDs,
and writes `.tlplatformer.json` (a name that won't survive genericization). Sprites are stored as
base64 dataURLs in `localStorage`, which will hit the ~5 MB quota quickly. Fixing this is cheap
now and brutal after users have saved projects.

### 3.11 The inspector doesn't scale to packs

`ComponentEditor` has bespoke React sub-editors — `PatrolEditor`, `SpriteEditor`, `LabelEditor`,
`HealthEditor`. That's **4 editors for 19 components**; the other 15 have no editing UI at all.
Every pack component would need hand-written React. Component fields need **declarative schemas**
that auto-generate an inspector, with custom editors as an opt-in override.

---

## 4. Target architecture

```
┌────────────────────────────────────────────────────────────────┐
│  EDITOR SHELL (tldraw canvas + schema-driven panels)           │
│  inspector · rule editor · graph editor · prefabs · project    │
├────────────────────────────────────────────────────────────────┤
│  AI ASSIST LAYER                                               │
│  capability manifest → constrained generation → validate → patch│
├────────────────────────────────────────────────────────────────┤
│  GENRE PACKS  (register into the kernel; ship no core edits)   │
│  platformer-2d · visual-novel · clicker · grid-puzzle · pachinko│
├────────────────────────────────────────────────────────────────┤
│  KERNEL (genre-neutral)                                        │
│  registry · world/entities · scheduler · rules · graph runtime  │
│  events · expressions · time · input · space · persistence      │
├────────────────────────────────────────────────────────────────┤
│  ADAPTERS   tldraw (document/render) · p2-es (physics) · audio  │
└────────────────────────────────────────────────────────────────┘
```

Two hard rules:

1. **The kernel never imports a pack.** Enforce with a lint boundary rule; it will be violated
   accidentally otherwise.
2. **A pack never edits the kernel.** If a pack needs a core edit, that's a missing extension
   point — treat it as a kernel bug.

### 4.1 The capability registry (priority 0)

Replace every closed union with runtime registration + inferred types.

```ts
// kernel/registry.ts
export interface ComponentDef<T = unknown> {
  id: string                        // 'platformer.patrol'  — namespaced
  label: string
  emoji?: string
  description?: string
  schema: FieldSchema<T>            // drives inspector + validation + AI
  create(): T
  editor?: React.ComponentType<{ value: T; onChange(v: T): void }>  // optional override
}

export interface SystemDef {
  id: string
  stage: 'input' | 'pre-step' | 'step' | 'post-step' | 'cleanup'
  order?: number                    // tie-break within a stage
  requires?: string[]               // component ids — skip if none present
  run(ctx: RuntimeContext, dt: number): void
}

export interface WhenDef  { id: string; label: string; schema: FieldSchema
                            check(p, ctx: RuntimeContext): boolean }
export interface ActionDef{ id: string; label: string; schema: FieldSchema
                            run(p, ctx: RuntimeContext): void }
export interface VarDef   { id: string; label: string
                            get(ctx: RuntimeContext): ExprValue }

export interface GamePack {
  id: string
  label: string
  space:  'none' | 'continuous2d' | 'grid'
  update: 'realtime' | 'turn' | 'idle'
  components?: ComponentDef[]
  systems?:    SystemDef[]
  whens?:      WhenDef[]
  actions?:    ActionDef[]
  vars?:       VarDef[]
  prefabs?:    Prefab[]
  shapes?:     ShapeUtilDef[]
  panels?:     PanelDef[]
}
```

Notes that matter:

- **Namespace every id** (`platformer.patrol`, `clicker.generator`). Two packs will collide
  otherwise, and namespacing is unpleasant to retrofit after saves exist.
- `Components` becomes `Record<string, unknown>` at runtime. Recover ergonomics with a declaration-
  merging escape hatch so first-party packs keep autocomplete; third-party packs go untyped.
- `requires` lets the scheduler skip systems with zero matching entities — the mechanism that
  makes "physics off for clickers" fall out for free.
- **`schema` is the keystone.** One declaration feeds the inspector UI, save validation, *and*
  the AI capability manifest. Don't let these drift into three definitions.

### 4.2 RuntimeContext — delete the globals

```ts
export interface RuntimeContext {
  world:    World          // entities + components (the only mutable game state)
  doc:      DocumentPort   // tldraw adapter — read/write shapes
  events:   EventBus       // per-instance, not module-global
  vars:     VarStore
  time:     TimeService
  input:    InputService
  space:    SpacePort      // physics | grid | null
  rng:      SeededRandom   // never Math.random() in a system
  registry: Registry
  mode:     'edit' | 'play'
}
```

Every system, when-check, and action takes `ctx`. Nothing reaches for a module singleton or
`window`. This one change enables headless sim, parallel tests, multiple instances, and
deterministic replay — and it's mostly mechanical.

`SeededRandom` matters more than it looks: pachinko and any procedural puzzle need reproducible
runs, and AI playtesting needs to re-run a failing seed.

### 4.3 Scheduler — stages, not a hardcoded list

```
input → pre-step → [space.step] → post-step → rules → cleanup → render-sync
```

Systems declare a stage; the scheduler sorts by `(stage, order, id)`. Rules always run after
`post-step` so they observe a settled world. Events drain after rules — preserve the existing
ordering guarantee, it was a deliberate design decision.

The loop must use a **fixed-step accumulator**, not one step per frame:

```ts
accumulator += min(realDelta, MAX_FRAME)  // clamp to avoid spiral of death
while (accumulator >= FIXED_DT) { step(FIXED_DT); accumulator -= FIXED_DT }
render(accumulator / FIXED_DT)            // interpolation alpha
```

This fixes the existing 144 Hz double-speed bug as a side effect.

### 4.4 Time as a service

```ts
interface TimeService {
  now(): number          // sim time, seconds — never Date.now()
  dt: number
  scale: number          // 0 = paused, 0.25 = slow-mo, 2 = fast
  frame: number
  after(sec: number, fn: () => void): Handle   // cancelled on teardown
  wallClockDelta(): number                     // for idle/offline progress
}
```

Ban `Date.now()` and `setTimeout` in systems via lint rule. `time.after()` replaces the respawn
`setTimeout` and is torn down with the run, fixing the stop-during-respawn bug.

### 4.5 Input: raw devices → named intents

```ts
interface InputService {
  intent(name: string): boolean      // 'jump', 'left'    — held
  pressed(name: string): boolean     // edge this step
  pointer: { x, y, down, justDown, justUp, entityUnder: EntityId | null }
  drag: { active, startX, startY, x, y, entity: EntityId | null } | null
}
```

Bindings are project data, not code: `{ jump: ['Space','ArrowUp','KeyW'], ... }`. That gives
rebinding, touch, and gamepad for free later.

`pointer.entityUnder` and `drag.entity` are the critical new primitives — they unlock clicker,
puzzle, and pachinko simultaneously, and let you add `when: entity_clicked` / `entity_dragged`
as ordinary registry entries.

### 4.6 SpacePort — physics becomes one implementation of three

```ts
interface SpacePort {
  step(dt: number): void
  overlaps(a: EntityId, b: EntityId): boolean
  contacts(): Iterable<[EntityId, EntityId]>
  query(region: Region): EntityId[]
  sync(ctx: RuntimeContext): void
}
```

- `NullSpace` — clicker, VN. No physics cost at all.
- `GridSpace` — puzzle. Cell occupancy, neighbor queries, move legality.
- `Physics2DSpace` — platformer, pachinko. Wraps p2-es.

Collision layers become **author-defined strings** with a project-level layer matrix, replacing
the `PLAYER | PLATFORM | DEADLY | COLLECTIBLE` bitmask. Body config becomes an explicit
`body` component (`{ type, layer, restitution, friction, density, isSensor }`) instead of being
inferred from platformer components. World params (gravity vector, default material) become
project settings — pachinko needs `restitution ≈ 0.6`, platformer needs `0`.

### 4.7 The graph runtime — generalize `vnSystem`

Extract the shape-graph interpreter and make VN one client of it.

```ts
interface GraphDef  { id: string; nodes: GraphNode[]; edges: GraphEdge[]; startNodeId: string }
interface GraphNode { id: string; shapeId: string; kind: string; data: unknown }
interface GraphEdge { id: string; from: string; to: string
                      label?: string; guard?: string; effect?: string; order: number }

interface GraphRunner {
  current(): string
  send(event: string, payload?): void
  available(): GraphEdge[]   // guard-filtered
  take(edgeId: string): void
}
```

Reuse verbatim from `vnSystem`: build-from-canvas (frames + bound arrows), guard evaluation via
`expression.ts`, y-position ordering, error-report-once. What changes: node `kind` is a registry
lookup instead of "always a VN scene," and graphs can be **scoped to an entity**, not just global.

Immediate payoffs:

- VN = graph of `vn.scene` nodes (existing behaviour, reimplemented on the generic runner)
- Enemy AI = per-entity graph (`patrol → chase → attack`)
- Level/flow = graph of `level` nodes
- Puzzle phases = `deal → play → resolve → win`
- Pachinko ball lifecycle = `launched → bouncing → pocketed`

And it makes the **AI story much stronger**: an LLM emitting a guarded state graph is far more
reliable than an LLM emitting imperative per-frame code, and the output lands on the canvas
where a human can see and fix it. Generated logic you can inspect beats generated code you can't.

### 4.8 State model: snapshots and immutability discipline

Pick one and enforce it. Recommended: **mutable plain-object world + structural snapshots**,
rather than immutable-everywhere (which fights per-frame performance).

```ts
interface World {
  snapshot(): WorldSnapshot         // structuredClone or immer patches
  restore(s: WorldSnapshot): void
}
```

Move the game world *out* of zustand. Zustand is a fine UI store and a bad 60 Hz simulation store
— the current in-place mutations are the symptom. Let the UI subscribe to a coarse
`worldVersion` counter plus explicit selectors.

Snapshots then give you, essentially for free: puzzle undo, pachinko replay, save-during-play,
"rewind to before this rule fired" debugging, and deterministic AI playtesting.

### 4.9 Project format + migrations

```ts
interface ProjectFile {
  formatVersion: number             // engine format
  engineVersion: string
  packs: { id: string; version: string }[]   // reproducibility
  settings: { space, update, gravity, layers, bindings, ... }
  document: unknown                 // tldraw snapshot
  entities: Record<EntityId, Record<string, unknown>>   // namespaced component ids
  graphs: GraphDef[]
  rules: Rule[]
  prefabs: Prefab[]
  assets: AssetRef[]                // ref, not inline base64
}
```

Ship a migration chain (`migrations: Record<number, (p) => p>`) **before** anyone saves real
work, and drop `BUILTIN_PREFAB_IDS` in favour of a `source: 'builtin' | 'user'` field on the
prefab itself. Move sprites to IndexedDB with content-hash keys; `localStorage` will not hold a
real project.

Unknown-pack handling needs a decision: fail loudly, or load read-only with a warning? I'd
suggest preserving unknown component data untouched on round-trip so a missing pack degrades
rather than destroys.

### 4.10 The AI layer

The registry schemas *are* the AI interface. Emit a **capability manifest** (components, whens,
actions, vars, prefabs, with JSON Schema for each) and have the model target that, not TypeScript.

Pipeline: `intent → constrained generation → schema validate → semantic validate → preview diff → apply as patch`.

- Patches, not whole files — so changes are reviewable and undoable.
- Semantic validation catches what schemas can't: dangling `targetId`, unreachable graph nodes,
  rules referencing undefined vars, unsatisfiable win conditions.
- **Headless sim (§4.2) turns "does it work?" into a checkable question.** Generate → run 1000
  seeded frames → assert the win event fires. That closed loop is the actual moat, and it's
  unreachable while the engine is a pile of module globals.

Also worth generating *from* the registry: pack docs, editor autocomplete, and the rule-editor
dropdowns. One source of truth.

---

## 5. Worked examples — do the genres actually fit?

**Clicker / idle.** `space: 'none'`, `update: 'idle'`. Components: `clicker.generator`
(`{ ratePerSec, unlocked }`), `clicker.upgrade` (`{ cost, multiplier }`), `clicker.currency`.
Systems: one accrual system in `post-step`. Input: `pointer.entityUnder` + a
`when: entity_clicked`. Canvas shapes are the buttons — the tldraw layout *is* the UI, which is
a genuinely nice fit. Needs from kernel: no player entity, no physics, `time.wallClockDelta()`
for offline progress, and big-number formatting in the expression layer.
*Proves: physics-optional, player-optional, explicit clock.*

**Grid puzzle (sokoban / match-3).** `space: 'grid'`, `update: 'turn'`. `GridSpace` maps canvas
positions to cells; a move is a step, not a frame. Undo = `world.restore(snapshot)` from §4.8.
Win condition is a board predicate expressed as a rule. Needs from kernel: turn-driven update
mode, snapshots, drag input.
*Proves: the update model must be pluggable — a per-frame loop is wrong here.*

**Pachinko / pinball.** `space: 'continuous2d'`, `update: 'realtime'`. Closest to today's engine,
but needs: authorable `restitution` (currently hardcoded `0`), author-defined layers
(peg / ball / pocket / wall), sensor zones that score, spawn-on-click launcher with aim, and
seeded RNG for reproducible runs. Ball lifecycle as a per-entity graph.
*Proves: physics params and collision identity must be project data, not module constants.*

**Visual novel.** Already works; reimplement on the generic `GraphRunner` so it stops being a
special case.

**Platformer.** Everything in `systems.ts` becomes `packs/platformer-2d`, with magic numbers
promoted to component fields or project settings.

The five share: entities/components, events, expressions, rules, graphs. They differ **only** on
space, update, and input — which is exactly the axis set §4 makes pluggable. The architecture
holds.

---

## 6. Sequencing

Ordered by dependency, and arranged so the app stays runnable throughout. Do **not** do these in
parallel — 1 and 2 are load-bearing for everything after.

**Phase 0 — stop the bleeding (small, do now)**
- Single `resetRun()` coordinating all resets; call it from `stopGame` (fixes §3.9 leak).
- Delete `window.__triggerStopGame`; use the event bus.
- Fixed-step accumulator (fixes the 144 Hz bug).
- `VNRuntimeState` → discriminated union (kills the 16-combination illegal-state space).
- Migration scaffold + `formatVersion`, before real saves exist.

**Phase 1 — registry (the unlock)**
- `ComponentDef` / `SystemDef` / `WhenDef` / `ActionDef` / `VarDef` + `GamePack`.
- Move current behaviour into `packs/platformer-2d` and `packs/visual-novel` unchanged.
- Schema-driven inspector replacing the four bespoke editors.
- Lint boundary: kernel must not import packs.
- *Checkpoint: platformer + VN work exactly as before, with zero genre code in the kernel.*

**Phase 2 — RuntimeContext**
- Thread `ctx` through every system/when/action; delete module globals.
- Add `TimeService`, `SeededRandom`; ban `Date.now()` / `Math.random()` / `setTimeout` by lint.
- *Checkpoint: two engine instances can run on one page.*

**Phase 3 — input + space**
- `InputService` with intents, pointer, drag, `entityUnder`.
- `SpacePort` with `NullSpace` / `Physics2DSpace`; author-defined layers; explicit `body` component.
- *Checkpoint: a clicker pack is buildable — the first proof of genericity.*

**Phase 4 — world model + graph runtime**
- Move world out of zustand; add snapshot/restore.
- Extract `GraphRunner`; port VN onto it.
- `GridSpace` + turn update mode.
- *Checkpoint: puzzle pack + undo.*

**Phase 5 — AI layer**
- Capability manifest from registry; constrained generation; validate; patch-apply with preview.
- Headless runner + seeded playtest assertions.

Phases 0–1 are where the compounding starts. Phase 2 is unglamorous and is the one people skip
and regret.

---

## 7. Risks and honest tradeoffs

**This is an engine rewrite wearing a refactor costume.** Phases 1–4 touch nearly every file in
`src/game`. The saving grace is that the *ideas* survive intact — it's re-housing, not
redesigning. Budget accordingly and keep the app runnable at every checkpoint.

**Generality tax on the platformer.** Indirection through registries and `ctx` costs some
directness and a little performance. At small-minigame scale that's clearly the right trade,
but it will feel worse before it feels better.

**Typing gets softer.** Open registries mean `Record<string, unknown>` where you had exhaustive
unions. Recover safety at the *schema* layer (runtime validation) rather than trying to keep
compile-time exhaustiveness — attempting both produces a type-level mess.

**Don't over-genericize the rule grammar.** The temptation once registries exist is to allow
arbitrary scripting. Resist it: the closed vocabulary is what makes AI generation reliable and
projects statically analyzable. Extensible-at-pack-time, closed-at-runtime.

**Pack versioning is a real problem, deferred.** Once third parties (or the AI) author packs,
you inherit dependency resolution and save-compat across pack versions. Fine to defer, but
record `packs: [{id, version}]` in the save file *now* so the information exists later.

**Scope discipline.** Five genres is a lot of surface. Recommendation: prove the architecture on
**clicker** first (maximum distance from platformer, minimum implementation cost — no physics,
no space, tiny system count). If the kernel supports platformer + VN + clicker cleanly, puzzle
and pachinko are incremental.

**The strategic question worth answering explicitly.** GDevelop and Construct already own
"visual game editor." Your differentiator is the combination of *canvas-native authoring on
tldraw* + *AI that emits inspectable graphs and rules rather than opaque code* + *headless
validation of what it generated*. If that's the bet, then §4.7 (graph runtime) and §4.10 (AI
layer with a verification loop) are the product, and the genre packs are table stakes. I'd
sequence and market accordingly.

---

## 8. Open questions

1. **Multiplayer / persistence later?** If yes, the world model (§4.8) needs serialization and
   authority from the start — expensive to retrofit.
2. **Who authors packs?** First-party only, or third-party/AI-generated? Third-party forces
   sandboxing and versioning decisions much earlier.
3. **How far does "no code" go?** Is there an escape hatch for a JS snippet component? Powerful,
   but it breaks static analysis, AI reliability, and sandboxing.
4. **Target output?** In-editor play only, or exportable standalone builds? Export means the
   runtime must detach cleanly from tldraw + the editor shell — an argument for keeping
   `DocumentPort` strict.
5. ~~**Mixed-genre projects?**~~ **RESOLVED — yes.** See §9.

---

## 9. Decision record: mixed-genre projects

**Decision.** One project may contain scenes of different genres (VN + platformer + clicker).
`space` / `update` / `input` are **per-scene**, not per-project.

### 9.1 Scene = tldraw page

Evidence this is the right binding rather than scene-as-frame:

- ~20 runtime and editor call sites already call `editor.getCurrentPageShapes()` — `systems.ts`,
  `vnSystem.ts`, `triggerSystem.ts`, `physics.ts`, `SceneHierarchy.tsx`, and others. The codebase
  *already* assumes "current page = the whole world"; it just never named it. Binding scene to
  page makes every one of those call sites correct by construction instead of a rewrite.
- Persistence already uses `editor.getSnapshot()`, which serializes **all pages**. Multi-scene
  projects therefore already save and load correctly — no format change is needed for the shapes.
- tldraw supplies page creation, naming, and navigation UI for free.
- It does not collide with VN, which uses *frames* for dialogue nodes. A VN scene is one page
  containing a graph of frames. Frame-as-scene would have collided directly.

Note that nothing in the codebase currently calls `createPage` or `setCurrentPage` — page
switching does not exist yet and is net-new work.

### 9.2 The state tiering this forces

This is the real consequence, and it restructures the `runLifecycle.ts` built in Phase 0:

| Tier | Contents | Lifetime |
|---|---|---|
| **Run** | `gameVars` (`useTriggerStore`) | cleared on run start; **survives scene transitions** |
| **Scene** | ECS entities, p2 world, VN runtime, trigger runtime | rebuilt on every scene entry |

`startRun` currently conflates both tiers — it resets everything at once. It needs to split:

```
startRun()  = clear run tier + enterScene(initialPage)
enterScene()= build scene tier for that page's genre
exitScene() = tear down scene tier only
stopRun()   = exitScene() + clear run tier
```

The Phase 0 abstraction holds; this is an extension of it, not a rewrite.

### 9.3 Why the payoff is already half-built

`gameVars` is a single flat namespace in `useTriggerStore` that **both** the trigger system and
`vnSystem.setVar` write to. That shared namespace *is* the cross-scene save file. A VN scene can
set `hasKey = true` and a platformer scene can gate a door on it — today, with no new machinery.
Mixed genre mostly means *not resetting it at scene boundaries*.

### 9.4 New work this creates

1. **Per-page genre config** — `scenes: Record<TLPageId, SceneConfig>` in the project format.
   This is a v3 migration; the migration chain from Phase 0 makes it cheap.
2. **Physics must become conditional.** `initSystems()` unconditionally builds a p2 world. A VN
   or clicker page must not have one at all. This is the first hard test of §4.6 `SpacePort`.
3. **A `goto_scene` trigger action** — page switching as a first-class DO verb.
4. **Transition atomicity (the sharp edge).** Because systems read `getCurrentPageShapes()`
   live, switching pages mid-frame would run systems against the *new* page's shapes while the
   *old* page's ECS entities are still loaded. Scene transitions must be deferred to a simulation
   step boundary, exactly like the deferred stop-request flag added in Phase 0. Design this in
   from the start; it is miserable to retrofit and produces intermittent, hard-to-reproduce bugs.

---

## 10. Implementation status

Living record of what has actually landed, so this document is not mistaken for
a description of the current code. Updated as work progresses.

### Done

**Phase 0 — correctness fixes**
- Fixed-step accumulator in `GameUI.tsx`. Physics previously stepped once per
  *rendered* frame, so a 144Hz display ran the game ~2.4x fast.
- Triggers evaluate only inside simulation steps. Evaluating them once per
  rendered frame made cooldowns, timer rules and `once` latches refresh-rate
  dependent — the same bug class as the above.
- `deadlySystem` timers are tracked in a registry and cleared on teardown, so a
  pending `setTimeout` can no longer fire into a destroyed world.
- `VNRuntime` is a discriminated union; the previous four independent booleans
  admitted ~16 states when only ~4 were legal.
- `runLifecycle.ts` replaced the `window.__triggerStopGame` global with a
  module-level deferred request.

**Component registry** — `componentRegistry.ts` is the single source of truth for
components (defaults, labels, editor schema, add/reset hooks). `ecs.ts` and
`ComponentEditor.tsx` derive from it, so the previously hand-maintained ADD list
can no longer drift. Adding a component is now one registry entry plus a field on
the `Components` interface.

**Two-tier lifecycle** — run tier (`gameVars`, `score`, `_fired` latches) survives
scene transitions; scene tier (entities, physics world, VN playback, event bus) is
rebuilt per scene. Documented in the `runLifecycle.ts` header.

**Scene transitions** — `goto_scene` switches tldraw pages, deferred to a
simulation-step boundary because systems read `getCurrentPageShapes()` live. The
VN verb that previously owned this name is now `goto_vn_scene`.

**Per-scene configuration** — `sceneConfig.ts` holds `space` / `update` / `input`
per page. Only `space` is enforced today: `none` builds no physics world and skips
the continuous-2D pipeline entirely, while triggers and VN playback still run.
Editable via the Scene Settings panel in the Inspector sidebar.

**Testing** — Vitest, 297 tests. Regression tests for tier boundaries, format
migration and conditional physics are mutation-verified: the bug is temporarily
reintroduced to confirm the test actually fails.

**`SceneView` — the runtime no longer talks to tldraw.** `physicsWorld`,
`pointer`, `packs/continuous2d`, `triggerSystem` and `runLifecycle` went from ~40
`editor.*` calls to zero, against a narrow 13-method port with two adapters
(`TldrawSceneView`, `HeadlessSceneView`) held to one shared conformance suite.
`startRun` now works with no DOM at all.

This is the precondition for export, which §3 identifies as the real reason the
project is an editor with a preview rather than an engine — and it lifts the DOM
rendering ceiling by making a Pixi renderer a third adapter rather than a
rewrite. `vnSystem` is knowingly still on `Editor`: it interprets the authoring
arrow graph live, which has no runtime representation and needs a compile step
first. See **[docs/SCENEVIEW.md](./SCENEVIEW.md)**.

### Format

Version 4 is the first format of the generic engine. Versions 1-3 described a
single-genre platformer whose `goto_scene` verb and implicit always-physics scene
model have no faithful translation, so they are rejected with an explicit error
rather than silently mistranslated. The migration mechanism remains in place for
future versions.

**Space packs** — `systems.ts` is now a dispatcher that knows only the `SpacePack`
interface (`id` / `label` / `description` / `init` / `destroy` / `run`). The
continuous-2D platformer pipeline moved wholesale into `packs/continuous2d.ts`;
`packs/none.ts` is a no-op pack for scenes with no spatial model. Packs
self-register in `packs/index.ts`, and the Scene Settings picker is built from
the registry, so adding a spatial model (grid, board, isometric) means adding one
file and registering it — no core file changes. Registration replaces rather than
throws, so a project can override a built-in pack.

Supporting extractions: `time.ts` (`FIXED_DT`, kept separate so packs need not
import the dispatcher), `input.ts` (keyboard tracking), and `queryEntities()`
promoted into `ecs.ts` as the shared query primitive. Dead pre-p2 `physics.ts`
deleted.

**Rule scoping** — trigger rules carry an optional `pageId`. A rule scoped to a
scene is inert elsewhere; a rule with no `pageId` is global and runs everywhere.
Before this, `runTriggerSystem` iterated every rule every step with no scene
filter, so in a mixed-genre project one genre''s rules fired during another
genre''s scene. Rules authored before scoping have no `pageId` and stay global,
so existing projects behave exactly as before; newly authored rules default to
the scene they were created in.

This is deliberately *not* a new state machine. Scenes plus `goto_scene` already
form the coarse state graph and VN frames plus arrows the fine one; what was
missing was scoping rules to the state graph that already existed.

**Pointer input** — `pointer.ts` turns canvas clicks into a `shape_clicked`
event carrying `shapeId`, `action` and page coordinates. A `clickable` component
marks which shapes participate and supplies an optional cooldown. Deliberately
*no* new WhenType: rules listen with `on_event: shape_clicked` and narrow with an
IF on `event.shapeId` or `event.action`, so the WHEN/IF/DO grammar stays closed.
Clicks are queued on arrival and drained at the start of a simulation step, so a
click lands at a deterministic point in the frame.

This made the first non-platformer genre authorable, and building one surfaced
three bugs that no amount of unit testing would have:

1. The game toolbar covered tldraw''s top UI row, including the page menu.
   Since a scene *is* a page, scenes were literally unreachable — `goto_scene`,
   per-scene config and rule scoping were all unusable by a real author.
   Fixed in `editor-layout.css`.
2. `on_event` had no editor UI, so the event name could not be set and the most
   general WhenType was inert. Fixed with `EventNamePicker`, which suggests
   every known event name while still allowing free text.
3. `startGame` autoregistration was genre-blind: it invented a player and made
   every geo shape solid even in a scene with no spatial model. The camera then
   followed that phantom player away from the scene. Now conditional on
   `space === ''continuous2d''`.

**Burst events** — writing a clicker exposed a fourth, subtler bug. Because
`clearEvents()` runs once per simulation step, an event that arrived mid-frame
waits for the next step. When several clicks land in one step, the queue holds
several matching events — but `checkWhen` returns a *boolean*, so an event-driven
rule fired at most once per step and the rest were silently dropped. A single
manual click looked correct; only fast clicking lost cookies.

The fix is `eventsMatching(rule)`, which returns *every* queued event a rule
matches. The rule body then runs once per event, with `setCurrentEvent` rebound
each time so IF conditions and `{{ event.* }}` interpolation see the right
payload. Non-event rules return a single `null` entry, so the caller treats every
rule uniformly and still fires them exactly once per step. `once` rules break
after the first successful fire, so a burst cannot defeat them.

The general lesson: **anything queued between steps is plural**. A per-step
boolean is the wrong shape for a queue, and the bug is invisible at low input
rates — which is exactly when a human is testing by hand.

**Timers are queues too** — the same shape mismatch existed for `timer` rules,
which is what idle/incremental games are built on. Two measured faults:

| Probe | Before | After |
|---|---|---|
| 10s elapse, then one step | +1 tick | +10 ticks |
| 600s at 60fps | 596 ticks | 600 ticks |

`timerOccurrences()` now returns how many intervals are owed rather than a
boolean, and advances `_lastFire` by **whole intervals** instead of rebasing to
the observation time — rebasing discards the overshoot on every tick, which
compounds into steady drift. Catch-up is capped per step so a long gap cannot
freeze a frame, but the unpaid remainder stays owed and drains over the
following steps rather than being forgiven.

One subtlety: a tick whose IF condition declined has still *elapsed*, so the
schedule advances anyway. Otherwise the backlog would dump the moment the
condition turned true — buy your first generator, get paid for the entire run.

### The simulation clock

`clock.ts` replaced `Date.now()` for timer rules, click cooldowns and the `time`
expression variable. Simulated time advances one fixed step at a time, which
buys determinism (same inputs, same run, any frame rate), pausability (a
stopped game genuinely stops), and honesty — it never claims more time passed
than was actually simulated.

That last property has a visible consequence. `GameUI` credits at most
`MAX_FRAME_TIME_SECONDS` (0.25s) of real time per frame to avoid a spiral of
death. So after a 3.3s stall the clicker paid **1 cookie, not 3**: the timer
correctly paid every second the simulation ran, and the simulation genuinely
did not run the missing ~3s. This is the accumulator's clamp, not the timer.

Moving to sim time also turned up a latent trap: `lastClick: 0` had meant
"never clicked" only because any wall-clock timestamp dwarfed the cooldown. On
a clock starting at zero it reads as "clicked at the first instant", so a shape
with a cooldown refused its very first click. `0` is now an explicit sentinel.

### Scene isolation for physics

Adding a second genre exposed an isolation bug the single-genre codebase could
never have had. `syncEntitiesToPhysics` built a body for every ECS entity whose
shape existed — and `editor.getShape()` resolves across *every* page. The
clicker's cookie and buttons therefore became invisible static bodies inside the
platformer's world, walling the player in at x≈190.

A controlled A/B from an identical spawn, holding right for two seconds:

| | Δx | y |
|---|---|---|
| Before the clicker existed | +454.6 | falls 200→670 |
| With the leak | +89.3 | never falls |
| With the scene filter | +457.9 | falls 200→670 |

The body count told the same story: 119 with the clicker page present, 116
without — exactly the three `clickable` shapes.

This is the same class of bug as rules evaluating in every scene, and it has the
same cause: **the ECS store is project-global while a scene is not**. Any system
that walks `entities` must filter by the current page. `getCurrentPageShapeIds()`
is the filter; `runTriggerSystem` already had its equivalent in
`ruleAppliesToScene`. Worth auditing every remaining `Object.entries(entities)`
loop against this rule.

### Not yet done

- **Offline / background progress.** Because the accumulator refuses to
  fabricate time, a backgrounded tab earns almost nothing. Crediting a long
  absence needs a bulk payout computed from a wall-clock delta rather than by
  replaying thousands of steps — properly the job of a non-realtime `update`
  model, and the natural next use of the scene-config seam.
- `update` and `input` are persisted and editable but not enforced; every scene
  still runs realtime with keyboard input. These need the same pack treatment
  `space` just received.
- `vnSystem.ts` remains VN-specific. It is already a graph interpreter over canvas
  shapes (frames as states, arrows as guarded transitions) and is the intended
  basis for a genre-neutral `GraphRunner`.
