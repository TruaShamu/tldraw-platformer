import {
  transformContains,
  type EntityId, type EntitySpec, type SceneView, type Transform, type Vec2,
} from './sceneView'

// ──────────────────────────────────────────────
// HeadlessSceneView — SceneView backed by plain objects
//
// No DOM, no tldraw. This is what proves the port is genuinely decoupled: a
// port with one implementation is unverified. It also closes a real testing
// gap — `enterScene`, scene transitions and camera follow previously needed a
// live Editor and so were only covered indirectly.
// ──────────────────────────────────────────────

interface HeadlessEntity extends Transform {
  type: string
  text: string
  props: Record<string, unknown>
}

export interface HeadlessEntityInit extends Partial<Transform> {
  id?: EntityId
  type?: string
  text?: string
  props?: Record<string, unknown>
  /** Scene to add to. Defaults to the current one. */
  scene?: string
}

export class HeadlessSceneView implements SceneView {
  /** One entity map per scene. Insertion order is z-order, back to front. */
  private scenes = new Map<string, Map<EntityId, HeadlessEntity>>()
  private sceneId: string
  private nextId = 1

  /** Last value passed to `setCameraCenter`, so tests can assert on follow. */
  camera: Vec2 = { x: 0, y: 0 }

  /** World offset applied by `screenToWorld`. Identity by default. */
  cameraOffset: Vec2 = { x: 0, y: 0 }

  /** Depth of the currently open `batch` calls, for assertions. */
  batchDepth = 0

  constructor(sceneId = 'scene:default') {
    this.sceneId = sceneId
    this.scenes.set(sceneId, new Map())
  }

  private get entities(): Map<EntityId, HeadlessEntity> {
    let scene = this.scenes.get(this.sceneId)
    if (!scene) {
      scene = new Map()
      this.scenes.set(this.sceneId, scene)
    }
    return scene
  }

  // ── Test helpers (not part of SceneView) ──

  /** Adds an entity to the current scene, or to `scene` when given. */
  add(init: HeadlessEntityInit = {}): EntityId {
    const previous = this.sceneId
    if (init.scene) this.sceneId = init.scene
    try {
      return this.create({
        type: init.type ?? 'geo',
        x: init.x ?? 0,
        y: init.y ?? 0,
        w: init.w ?? 10,
        h: init.h ?? 10,
        props: { ...(init.props ?? {}), ...(init.text !== undefined ? { text: init.text } : {}) },
      }, init.id)
    } finally {
      this.sceneId = previous
    }
  }

  getText(id: EntityId): string | undefined {
    return this.entities.get(id)?.text
  }

  getType(id: EntityId): string | undefined {
    return this.entities.get(id)?.type
  }

  // ── SceneView ──

  getSceneId(): string {
    return this.sceneId
  }

  setSceneId(id: string): void {
    this.sceneId = id
    if (!this.scenes.has(id)) this.scenes.set(id, new Map())
  }

  getEntityIds(): readonly EntityId[] {
    return [...this.entities.keys()]
  }

  getTransform(id: EntityId): Transform | undefined {
    const e = this.entities.get(id)
    return e ? { x: e.x, y: e.y, w: e.w, h: e.h } : undefined
  }

  hitTest(point: Vec2): readonly EntityId[] {
    const hits: EntityId[] = []
    const ids = this.getEntityIds()
    for (let i = ids.length - 1; i >= 0; i--) {
      const t = this.getTransform(ids[i])!
      if (transformContains(t, point)) hits.push(ids[i])
    }
    return hits
  }

  setPosition(id: EntityId, x: number, y: number): void {
    const e = this.entities.get(id)
    if (!e) return
    e.x = x
    e.y = y
  }

  setText(id: EntityId, text: string): void {
    const e = this.entities.get(id)
    if (!e) return
    // Skipping the redundant write mirrors the tldraw adapter, so `set_text`
    // running every frame from a var_changed rule stays cheap on both sides.
    if (e.text === text) return
    e.text = text
    this.textWrites.push(text)
  }

  /** Every text write that actually changed something. For tests. */
  textWrites: string[] = []

  create(spec: EntitySpec, forceId?: EntityId): EntityId {
    const id = forceId ?? `headless:${this.nextId++}`
    const props = { ...(spec.props ?? {}) }
    this.entities.set(id, {
      type: spec.type,
      x: spec.x,
      y: spec.y,
      w: spec.w ?? 10,
      h: spec.h ?? 10,
      text: typeof props.text === 'string' ? props.text : '',
      props,
    })
    return id
  }

  destroy(id: EntityId): void {
    this.entities.delete(id)
  }

  batch(fn: () => void): void {
    this.batchDepth++
    try {
      fn()
    } finally {
      this.batchDepth--
    }
  }

  screenToWorld(p: Vec2): Vec2 {
    return { x: p.x + this.cameraOffset.x, y: p.y + this.cameraOffset.y }
  }

  setCameraCenter(p: Vec2): void {
    this.camera = { x: p.x, y: p.y }
  }
}
