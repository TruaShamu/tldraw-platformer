# SceneView — decoupling the runtime from tldraw

> Status: **implemented**. This document is the spec as built; where the
> implementation departed from the approved plan, the departure is called out.

## 1. Why

The runtime used to talk to tldraw's `Editor` directly — roughly 50 calls spread
across every system:

| File | `editor.*` calls before | after |
|---|---|---|
| `packs/continuous2d.ts` | 14 | 0 |
| `triggerSystem.ts` | 13 | 0 |
| `physicsWorld.ts` | 6 | 0 |
| `pointer.ts` | 3 | 0 |
| `runLifecycle.ts` | 4 | 0 |
| `vnSystem.ts` | 6 | 6 *(deferred — §7)* |
| `GameUI.tsx` | 7 | editor chrome only |

That coupling had three costs:

1. **No export.** A game could only run inside the editor. This — not the rule
   grammar, not the genre coverage — is what kept the project a "visual editor
   with a preview" rather than an engine.
2. **A rendering ceiling.** tldraw is well optimised: it culls off-screen shapes
   and sets transforms imperatively via `setStyleProperty`, bypassing React on
   move. But each entity is a DOM element. That suits a whiteboard (many shapes,
   few moving); a game moves many every frame, which is one compositor layer per
   entity rather than a batched draw call. Fine at dozens, strained at hundreds.
3. **Untestable systems.** `startRun` and `enterScene` needed a live `Editor`,
   so they were only ever covered indirectly through the browser.

The fix is a port: **tldraw is the authoring surface, not the runtime renderer.**

## 2. Shape of the solution

`SceneView` is the runtime's only view of the world, with two adapters:

- **`TldrawSceneView`** — wraps a live `Editor`; preserves existing behaviour.
- **`HeadlessSceneView`** — plain in-memory objects; no DOM, no tldraw.

The headless adapter is not busywork. **A port with one implementation is
unverified** — it is what proves the interface is genuinely decoupled rather
than "whatever tldraw happens to do", and it closes the testing gap at the same
time. A future `PixiSceneView` becomes a third adapter rather than a rewrite.

This is the same seam `SpacePack` established, which has now paid off twice
(conditional physics, and the `none` pack behind the clicker).

### What made it cheap

Two findings from reading the call sites first:

- **Physics only ever uses an AABB.** `createBody` builds a `p2.Box` from `w`/`h`;
  an ellipse and a rectangle are identical to the simulation. The runtime never
  needed tldraw's geometry system — only `{x, y, w, h}`.
- **Rotation is unused.** Every body sets `fixedRotation: true` and no system
  reads shape rotation, so it is omitted from v1. Additive when needed.

## 3. The interface

Thirteen methods, every one derived from a real call site. See `sceneView.ts`
for the annotated source.

| Method | Replaces | Callers |
|---|---|---|
| `getSceneId` | `getCurrentPageId` | `triggerSystem`, `runLifecycle`, `GameUI` |
| `setSceneId` | `setCurrentPage` | `runLifecycle` (`goto_scene`) |
| `getEntityIds` | `getCurrentPageShapesSorted` | `physicsWorld`, `continuous2d`, `triggerSystem` |
| `getTransform` | `getShape` + `getShapeGeometry` | all runtime |
| `hitTest` | `getShapePageBounds().containsPoint` | `pointer` |
| `setPosition` | `updateShape({x, y})` | `physicsWorld`, `continuous2d`, `triggerSystem` |
| `setText` | `updateShape({props: {richText\|text}})` | `triggerSystem` (`set_text`) |
| `create` | `createShape` | `continuous2d` (fireballs), `triggerSystem` (`spawn_prefab`) |
| `destroy` | `deleteShape` | `continuous2d`, `triggerSystem` |
| `batch` | *(new)* | game loop |
| `screenToWorld` | `screenToPage` | `pointer` |
| `setCameraCenter` | `centerOnPoint` | `GameUI` |

### Departures from the approved plan

- **`setSceneId` was added during implementation** (the plan had twelve methods
  and no way to change scene). It turned out to be required, not convenient:
  `goto_scene` is a *runtime* verb, so a shipped game must be able to switch
  scenes without an editor. Adding it let `runLifecycle.ts` drop `Editor`
  entirely — the clearest single demonstration that the port works.
- **`create` returns an `EntityId`.** The plan did not specify this. Allocating
  the id up front via `createShapeId()` removed a genuinely fragile pattern that
  existed in **three** places: create the shape, then guess which one it was by
  taking the last element of `getCurrentPageShapes()` — an array which is not
  even ordered.
- **`getEntityIds` returns *sorted* z-order.** `pointer.ts` previously reversed
  the *unsorted* `getCurrentPageShapes()`, so its "topmost first" hit-test only
  happened to look right. The adapter uses `getCurrentPageShapesSorted()`, which
  is a small genuine correctness fix.

## 4. Design decisions worth keeping

- **Scene isolation lives in the port.** `getTransform` returns `undefined` for
  an entity outside the current scene. `editor.getShape()` resolves across
  *every* page, which previously let a clicker's shapes become invisible walls
  in a platformer. Putting the filter in the port means every system that walks
  the ECS gets it for free, rather than each having to remember.
- **The `setText` write-skip moved into the adapters.** Both skip a write whose
  value is unchanged, so `triggerSystem` just calls `setText` unconditionally
  and `set_text` collapsed from ~22 lines to 4. The conformance suite asserts
  *zero store writes* on a redundant write.
- **`batch` uses `editor.run(fn, { history: 'ignore' })`.** Per-step writes used
  to land in undo history, contained only because `GameUI` snapshots before play
  and restores after. Ignoring history is both more correct and cheaper, and
  gives a place to coalesce writes later without touching callers.

## 5. Deliberate exclusions

- **`getSnapshot` / `loadSnapshot`** stay on `Editor`. Restoring shape positions
  after a run is editor behaviour; a shipped game has nothing to restore to.
- **Geometry beyond AABB, and rotation.** Add when a system genuinely needs them.
- **Undo/redo, selection, tools, pages-as-UI.** Authoring concerns.
- **Component and rule state.** Already owned by the ECS and trigger stores.
- **Authoring code** — `ComponentEditor`, `PrefabPalette`, `DialogEditor`,
  `SceneHierarchy`, `TriggerEditor`, `demos/` — keeps using `Editor` directly.
  It only ever runs inside the editor; routing it through a runtime port would
  add indirection for no benefit.

## 6. Verification

- **One conformance suite, both adapters** — 23 tests × 2 = 46. The tldraw side
  runs a **real `Editor` in jsdom**, not a mock, so the suite pins actual tldraw
  behaviour rather than my belief about it.
- **Headless runtime tests** (`headlessRuntime.test.ts`) cover what previously
  needed a browser: `startRun` building or skipping the physics world per scene
  space, scene transitions preserving run-tier state, `spawn_prefab`, `destroy`
  scene-scoping, `teleport_player`, `set_text`.
- **Mutation testing** of the two behaviours flagged as riskiest: reversing
  hit-test order and removing the scene filter each failed exactly the test
  written for them.
- **In-browser**: platformer displacement matched theory (moveSpeed 5 →
  ~200 px/s → +395 px over 2 s) and the player came to rest exactly on the
  platform; 25 rapid clicks produced exactly 25 cookies (the burst-event fix
  holding through the port); a farm purchase gave `cps 1, farmCost 40`.

### Running the runtime headlessly

`startRun` now works with **no DOM at all**. Pointer input is the one system
that needs a host beyond the scene view, so it skips listener registration when
`window` is undefined rather than failing the run — found precisely because the
headless tests exercised a path a browser never would.

## 7. Deferred: the VN graph

`vnSystem.ts` is the one runtime file still on `Editor`. It reads
`getSortedChildIdsForParent` and `getBindingsFromShape(id, 'arrow')` — it
interprets the **authoring arrow graph** live, walking frames and arrow bindings
every time it needs the next node.

That structure genuinely does not exist at runtime, so it cannot be expressed
through `SceneView`. The fix is a **compile step**: turn frames and arrows into a
plain node/edge structure at save or export time and have `vnSystem` interpret
*that*. This is the "already a graph interpreter over canvas shapes" observation
from `ENGINE-ARCHITECTURE.md` — the interpreter is fine; its *input* is the
problem.

To stop the coupling spreading back into `triggerSystem`, `vnSystem` owns its own
editor reference via `setVNAuthoringEditor()`, registered by `GameUI`. Until the
compile step exists, **a project containing a VN scene cannot run headless** —
documented rather than hidden.

## 8. What this unlocks, and in what order

1. **Export / load format.** A headless runtime must load a project from
   somewhere. `projectStore` already serialises pages, rules and components, so
   the raw material exists, but the runtime format needs its own spec. This is
   the highest-value next step: it is what turns the editor into an engine.
2. **The VN compile step** (§7), which the export format should subsume.
3. **`PixiSceneView`.** Now a third adapter against a suite that already exists,
   rather than a rewrite. Worth doing when entity counts justify it, not before.

## 9. Known gaps

- `EntitySpec.type` is an acknowledged leak — `spawn_prefab` passes a tldraw
  shape type. The adapter interprets it. Revisit with the export format, where a
  real asset table belongs.
- Scene `update` and `input` config are persisted but inert: a `pointer` scene
  still gets keyboard listeners.
- The frame accumulator caps at 0.25 s, so a heavily throttled tab accrues
  simulated time at up to 4× slower than wall clock. Deliberate — it prevents a
  spiral of death — but it means no offline or background progress.
