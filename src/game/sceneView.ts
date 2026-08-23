// ──────────────────────────────────────────────
// SceneView — the runtime's only view of the world
//
// The runtime used to talk to tldraw's `Editor` directly, which meant a game
// could only ever run inside the editor. `SceneView` is the port that breaks
// that: it answers "what is in this scene, and where" and accepts "move this,
// retitle that, spawn, destroy". It knows nothing about components, rules,
// physics or genres — those stay in the ECS and the systems.
//
// Rule of thumb: if an operation is meaningful while a game is *running*, it
// belongs here. If it only makes sense while *authoring* (undo, selection,
// tools, snapshots), it does not.
//
// See docs/SCENEVIEW.md for the full rationale.
// ──────────────────────────────────────────────

/** Opaque, stable entity identity. tldraw shape IDs satisfy this today. */
export type EntityId = string

export interface Vec2 {
  x: number
  y: number
}

/** Axis-aligned box. `x`/`y` are the top-left corner, matching tldraw. */
export interface Transform {
  x: number
  y: number
  w: number
  h: number
}

/** A request to bring a new entity into the scene. */
export interface EntitySpec {
  /**
   * Adapter-defined visual kind: a tldraw shape type today, an asset key under
   * some future renderer. Systems pass it through and never interpret it.
   */
  type: string
  x: number
  y: number
  w?: number
  h?: number
  /** Adapter-specific extras (colour, geo kind, text). Never read by systems. */
  props?: Record<string, unknown>
}

export interface SceneView {
  // ── Identity ──

  /** Current scene. Used for rule scoping and per-scene config. */
  getSceneId(): string

  /**
   * Switch to another scene. This is runtime behaviour, not navigation: the
   * `goto_scene` action needs it, so a shipped game needs it too. Callers must
   * only do this at a simulation step boundary.
   */
  setSceneId(id: string): void

  // ── Reads ──

  /**
   * Entities in this scene in z-order, back to front. Excludes other scenes:
   * an entity authored elsewhere must never take part in this simulation.
   */
  getEntityIds(): readonly EntityId[]

  /** Undefined if the entity is absent or does not belong to this scene. */
  getTransform(id: EntityId): Transform | undefined

  /** Entities whose bounds contain `point`, topmost first. */
  hitTest(point: Vec2): readonly EntityId[]

  // ── Writes ──

  /** Move by top-left corner. Size is not changed. */
  setPosition(id: EntityId, x: number, y: number): void

  /** Set the visible label. The adapter owns the text representation. */
  setText(id: EntityId, text: string): void

  /** Bring a new entity into the scene and return its id. */
  create(spec: EntitySpec): EntityId

  destroy(id: EntityId): void

  // ── Frame boundaries ──

  /**
   * Run `fn` as one batch. Adapters may defer or coalesce writes until it
   * returns. The game loop wraps each simulation step in this.
   */
  batch(fn: () => void): void

  // ── Input and camera ──

  screenToWorld(p: Vec2): Vec2
  setCameraCenter(p: Vec2): void
}

/** True when `t` contains `p`. Shared so every adapter hit-tests identically. */
export function transformContains(t: Transform, p: Vec2): boolean {
  return p.x >= t.x && p.x <= t.x + t.w && p.y >= t.y && p.y <= t.y + t.h
}
