import {
  createShapeId, toRichText, renderPlaintextFromRichText,
  type Editor, type TLShapeId,
} from 'tldraw'
import {
  transformContains,
  type EntityId, type EntitySpec, type SceneView, type Transform, type Vec2,
} from './sceneView'

// ──────────────────────────────────────────────
// TldrawSceneView — SceneView backed by a live tldraw Editor
//
// The adapter that keeps today's behaviour working. Every quirk of talking to
// tldraw (shape ids, geometry lookups, richText vs text, history batching)
// is contained here so no system has to know about it.
// ──────────────────────────────────────────────

export class TldrawSceneView implements SceneView {
  private readonly editor: Editor

  constructor(editor: Editor) {
    this.editor = editor
  }

  /**
   * Escape hatch for the few places that still legitimately need the editor
   * (authoring UI, snapshots, the VN arrow graph). Not for systems.
   */
  get raw(): Editor {
    return this.editor
  }

  getSceneId(): string {
    return this.editor.getCurrentPageId()
  }

  setSceneId(id: string): void {
    if (this.editor.getCurrentPageId() === id) return
    this.editor.setCurrentPage(id as never)
  }

  getEntityIds(): readonly EntityId[] {
    // Sorted, so `hitTest` reversing this is genuinely topmost-first. The
    // unsorted `getCurrentPageShapes` used before only happened to look right.
    return this.editor.getCurrentPageShapesSorted().map((s) => s.id as string)
  }

  getTransform(id: EntityId): Transform | undefined {
    const shape = this.editor.getShape(id as TLShapeId)
    if (!shape) return undefined
    // `getShape` resolves across every page, so without this a shape authored
    // in another scene would leak into this one's simulation.
    if (!this.editor.isShapeInPage(shape, this.editor.getCurrentPageId())) return undefined
    const geo = this.editor.getShapeGeometry(shape)
    return { x: shape.x, y: shape.y, w: geo.bounds.width, h: geo.bounds.height }
  }

  hitTest(point: Vec2): readonly EntityId[] {
    const hits: EntityId[] = []
    const ids = this.getEntityIds()
    for (let i = ids.length - 1; i >= 0; i--) {
      const bounds = this.editor.getShapePageBounds(ids[i] as TLShapeId)
      if (bounds?.containsPoint(point)) hits.push(ids[i])
    }
    return hits
  }

  setPosition(id: EntityId, x: number, y: number): void {
    const shape = this.editor.getShape(id as TLShapeId)
    if (!shape) return
    this.editor.updateShape({ id: shape.id, type: shape.type, x, y })
  }

  setText(id: EntityId, text: string): void {
    const shape = this.editor.getShape(id as TLShapeId)
    if (!shape) return

    // Shape types disagree on how they carry a label: `geo` and `text` use
    // richText, the custom shapes use a plain string. Write whichever field
    // this shape actually has, and skip the write when nothing changed so a
    // per-frame `set_text` does not churn the store.
    const props = shape.props as Record<string, unknown>
    if (typeof props.richText !== 'undefined') {
      if (renderPlaintextFromRichText(this.editor, props.richText as never) === text) return
      this.editor.updateShape({
        id: shape.id, type: shape.type, props: { richText: toRichText(text) },
      } as never)
    } else if (typeof props.text === 'string') {
      if (props.text === text) return
      this.editor.updateShape({ id: shape.id, type: shape.type, props: { text } } as never)
    }
  }

  create(spec: EntitySpec): EntityId {
    // Allocating the id up front replaces the old "create, then grab the last
    // shape on the page" pattern, which was three separate races waiting to
    // happen.
    const id = createShapeId()
    const props: Record<string, unknown> = { ...(spec.props ?? {}) }
    if (spec.w !== undefined) props.w = spec.w
    if (spec.h !== undefined) props.h = spec.h

    this.editor.createShape({
      id,
      type: spec.type,
      x: spec.x,
      y: spec.y,
      ...(Object.keys(props).length > 0 ? { props } : {}),
    } as never)

    return id as string
  }

  destroy(id: EntityId): void {
    if (!this.editor.getShape(id as TLShapeId)) return
    this.editor.deleteShape(id as TLShapeId)
  }

  batch(fn: () => void): void {
    // Runtime writes are not user edits. They used to land in undo history and
    // were only contained because GameUI snapshots before play and restores
    // after; ignoring history is both more correct and cheaper.
    this.editor.run(fn, { history: 'ignore' })
  }

  screenToWorld(p: Vec2): Vec2 {
    const v = this.editor.screenToPage(p)
    return { x: v.x, y: v.y }
  }

  setCameraCenter(p: Vec2): void {
    this.editor.centerOnPoint(p)
  }
}

/** Kept for parity with the headless adapter's bounds helper. */
export { transformContains }
