// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest'
import {
  Editor, createTLStore, defaultShapeUtils, defaultBindingUtils, defaultTools,
  renderPlaintextFromRichText, defaultAddFontsFromNode, tipTapDefaultExtensions,
} from 'tldraw'
import { PlayerShapeUtil } from './PlayerShapeUtil'
import { CollectibleShapeUtil } from './CollectibleShapeUtil'
import { TldrawSceneView } from './tldrawSceneView'
import { HeadlessSceneView } from './headlessSceneView'
import type { SceneView } from './sceneView'

// ──────────────────────────────────────────────
// Adapter conformance
//
// One suite, run against every adapter. This is the check that keeps the port
// honest: a port with a single implementation is just indirection, and any
// behaviour that cannot be expressed on both sides does not belong in the
// interface.
//
// The tldraw side runs a real Editor in jsdom — not a mock — so the suite
// tests the adapter against the library it actually wraps.
// ──────────────────────────────────────────────

const shapeUtils = [...defaultShapeUtils, PlayerShapeUtil, CollectibleShapeUtil]

function makeEditor(): Editor {
  const store = createTLStore({ shapeUtils, bindingUtils: defaultBindingUtils })
  const container = document.createElement('div')
  document.body.appendChild(container)
  return new Editor({
    store,
    shapeUtils,
    bindingUtils: defaultBindingUtils,
    tools: defaultTools,
    getContainer: () => container,
    // `<Tldraw>` supplies these in the app; without them any richText write
    // throws "Cannot use text without setting textOptions".
    options: {
      text: {
        addFontsFromNode: defaultAddFontsFromNode,
        tipTapConfig: { extensions: tipTapDefaultExtensions },
      },
    },
  })
}

interface Harness {
  view: SceneView
  /** Adds a box with an explicit size, returning its id. */
  box(x: number, y: number, w: number, h: number, text?: string): string
  /** Reads back the visible label, however the adapter stores it. */
  readText(id: string): string | undefined
  /** Creates an additional empty scene and returns its id. */
  newScene(): string
  /** Number of store writes `fn` caused. */
  countWrites(fn: () => void): number
}

const adapters: Record<string, () => Harness> = {
  headless: () => {
    const view = new HeadlessSceneView('scene:test')
    return {
      view,
      box: (x, y, w, h, text) => view.add({ x, y, w, h, text }),
      readText: (id) => view.getText(id),
      newScene: () => {
        const id = `scene:other-${sceneCounter++}`
        return id
      },
      countWrites: (fn) => {
        const before = view.textWrites.length
        fn()
        return view.textWrites.length - before
      },
    }
  },
  tldraw: () => {
    const editor = makeEditor()
    const view = new TldrawSceneView(editor)
    return {
      view,
      box: (x, y, w, h, text) => {
        const id = view.create({
          type: 'geo',
          x, y, w, h,
          props: { geo: 'rectangle', fill: 'solid' },
        })
        if (text !== undefined) view.setText(id, text)
        return id
      },
      readText: (id) => {
        const shape = editor.getShape(id as never) as { props?: Record<string, unknown> } | undefined
        const props = shape?.props
        if (!props) return undefined
        if (typeof props.text === 'string') return props.text
        // geo carries a richText document; read it back through the same
        // renderer the adapter writes through.
        return props.richText
          ? renderPlaintextFromRichText(editor, props.richText as never)
          : undefined
      },
      newScene: () => {
        const before = new Set(editor.getPages().map((p) => p.id))
        editor.createPage({ name: `Scene ${sceneCounter++}` })
        return editor.getPages().find((p) => !before.has(p.id))!.id
      },
      countWrites: (fn) => {
        let count = 0
        const stop = editor.store.listen(() => { count++ }, { scope: 'document', source: 'user' })
        try { fn() } finally { stop() }
        return count
      },
    }
  },
}

let sceneCounter = 1

for (const [name, make] of Object.entries(adapters)) {
  describe(`SceneView conformance — ${name}`, () => {
    let h: Harness
    beforeEach(() => { h = make() })

    it('reports a scene id', () => {
      expect(typeof h.view.getSceneId()).toBe('string')
      expect(h.view.getSceneId().length).toBeGreaterThan(0)
    })

    // Scene isolation is the invariant that keeps a clicker's buttons from
    // becoming invisible walls in the platformer. It is enforced here, once,
    // rather than in every system that walks the ECS.
    it('hides entities belonging to another scene', () => {
      const id = h.box(0, 0, 10, 10)
      const other = h.newScene()
      h.view.setSceneId(other)

      expect(h.view.getEntityIds()).not.toContain(id)
      expect(h.view.getTransform(id)).toBeUndefined()
      expect(h.view.hitTest({ x: 5, y: 5 })).toHaveLength(0)
    })

    it('restores entities when the original scene is re-entered', () => {
      const first = h.view.getSceneId()
      const id = h.box(0, 0, 10, 10)

      h.view.setSceneId(h.newScene())
      h.view.setSceneId(first)

      expect(h.view.getEntityIds()).toContain(id)
      expect(h.view.getTransform(id)).toEqual({ x: 0, y: 0, w: 10, h: 10 })
    })

    it('setSceneId to the current scene is a no-op', () => {
      const id = h.box(0, 0, 10, 10)
      h.view.setSceneId(h.view.getSceneId())
      expect(h.view.getEntityIds()).toContain(id)
    })

    it('starts empty', () => {
      expect(h.view.getEntityIds()).toHaveLength(0)
    })

    it('creates an entity and returns a usable id', () => {
      const id = h.box(10, 20, 30, 40)
      expect(h.view.getEntityIds()).toContain(id)
      expect(h.view.getTransform(id)).toEqual({ x: 10, y: 20, w: 30, h: 40 })
    })

    it('returns undefined for an unknown entity', () => {
      expect(h.view.getTransform('nope:missing')).toBeUndefined()
    })

    it('moves by top-left corner without resizing', () => {
      const id = h.box(0, 0, 30, 40)
      h.view.setPosition(id, 100, 200)
      expect(h.view.getTransform(id)).toEqual({ x: 100, y: 200, w: 30, h: 40 })
    })

    it('ignores setPosition on a destroyed entity', () => {
      const id = h.box(0, 0, 10, 10)
      h.view.destroy(id)
      expect(() => h.view.setPosition(id, 5, 5)).not.toThrow()
      expect(h.view.getTransform(id)).toBeUndefined()
    })

    it('destroys entities', () => {
      const id = h.box(0, 0, 10, 10)
      h.view.destroy(id)
      expect(h.view.getEntityIds()).not.toContain(id)
      expect(h.view.getTransform(id)).toBeUndefined()
    })

    it('destroy is idempotent', () => {
      const id = h.box(0, 0, 10, 10)
      h.view.destroy(id)
      expect(() => h.view.destroy(id)).not.toThrow()
    })

    it('sets and reads back text', () => {
      const id = h.box(0, 0, 50, 50)
      h.view.setText(id, 'Cookies: 12')
      expect(h.readText(id)).toBe('Cookies: 12')
    })

    it('setText is idempotent', () => {
      const id = h.box(0, 0, 50, 50)
      h.view.setText(id, 'same')
      expect(h.readText(id)).toBe('same')

      // The write-skip is what keeps a per-frame `set_text` rule cheap, so
      // both adapters must honour it rather than churning the store.
      const writes = h.countWrites(() => h.view.setText(id, 'same'))
      expect(writes).toBe(0)
    })

    it('setText writes when the text actually changes', () => {
      const id = h.box(0, 0, 50, 50)
      h.view.setText(id, 'first')
      const writes = h.countWrites(() => h.view.setText(id, 'second'))
      expect(writes).toBeGreaterThan(0)
      expect(h.readText(id)).toBe('second')
    })

    it('returns entity ids back to front', () => {
      const a = h.box(0, 0, 10, 10)
      const b = h.box(0, 0, 10, 10)
      const ids = h.view.getEntityIds()
      expect(ids.indexOf(a)).toBeLessThan(ids.indexOf(b))
    })

    it('hit-tests a point inside bounds', () => {
      const id = h.box(10, 10, 20, 20)
      expect(h.view.hitTest({ x: 15, y: 15 })).toContain(id)
    })

    it('misses a point outside bounds', () => {
      h.box(10, 10, 20, 20)
      expect(h.view.hitTest({ x: 100, y: 100 })).toHaveLength(0)
    })

    it('hit-tests topmost first', () => {
      const under = h.box(0, 0, 50, 50)
      const over = h.box(0, 0, 50, 50)
      const hits = h.view.hitTest({ x: 25, y: 25 })
      // Both overlap; the one created later is on top and must win the click.
      expect(hits[0]).toBe(over)
      expect(hits).toContain(under)
    })

    it('reflects a move in hit-testing', () => {
      const id = h.box(0, 0, 20, 20)
      h.view.setPosition(id, 200, 200)
      expect(h.view.hitTest({ x: 10, y: 10 })).toHaveLength(0)
      expect(h.view.hitTest({ x: 205, y: 205 })).toContain(id)
    })

    it('runs batched work and propagates its writes', () => {
      const id = h.box(0, 0, 10, 10)
      h.view.batch(() => { h.view.setPosition(id, 42, 43) })
      expect(h.view.getTransform(id)).toMatchObject({ x: 42, y: 43 })
    })

    it('does not swallow errors thrown inside batch', () => {
      expect(() => h.view.batch(() => { throw new Error('boom') })).toThrow('boom')
    })

    it('converts screen to world coordinates', () => {
      const p = h.view.screenToWorld({ x: 0, y: 0 })
      expect(Number.isFinite(p.x)).toBe(true)
      expect(Number.isFinite(p.y)).toBe(true)
    })

    it('accepts a camera centre', () => {
      expect(() => h.view.setCameraCenter({ x: 100, y: 100 })).not.toThrow()
    })
  })
}
