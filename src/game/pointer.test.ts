// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { startPointerInput, stopPointerInput, runPointerSystem } from './pointer'
import { useECS } from './ecs'
import { findEvent, resetEvents, clearEvents } from './events'
import { resetClock, advanceClock } from './clock'
import type { Editor } from 'tldraw'

/**
 * Minimal editor stand-in. Shapes are axis-aligned boxes in page space and the
 * screen/page transform is the identity, so click coordinates map straight
 * through and the assertions are about hit-testing, not about tldraw's camera.
 */
function fakeEditor(boxes: { id: string, x: number, y: number, w: number, h: number }[]): Editor {
  return {
    screenToPage: (p: { x: number, y: number }) => p,
    getCurrentPageShapes: () => boxes.map((b) => ({ id: b.id })),
    getShapePageBounds: (id: string) => {
      const b = boxes.find((x) => x.id === id)
      if (!b) return undefined
      return {
        containsPoint: (p: { x: number, y: number }) =>
          p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h,
      }
    },
  } as unknown as Editor
}

function click(x: number, y: number) {
  const canvas = document.createElement('div')
  canvas.className = 'tl-canvas'
  document.body.appendChild(canvas)
  canvas.dispatchEvent(new PointerEvent('pointerdown', {
    clientX: x, clientY: y, bubbles: true,
  }))
  canvas.remove()
}

/** A click that lands on editor chrome rather than the canvas. */
function clickOffCanvas(x: number, y: number) {
  const panel = document.createElement('div')
  document.body.appendChild(panel)
  panel.dispatchEvent(new PointerEvent('pointerdown', {
    clientX: x, clientY: y, bubbles: true,
  }))
  panel.remove()
}

const BOX = { id: 'shape:box', x: 0, y: 0, w: 100, h: 100 }

describe('pointer input', () => {
  let editor: Editor

  beforeEach(() => {
    resetEvents()
    resetClock()
    editor = fakeEditor([BOX])
    useECS.getState().setComponents('shape:box', {
      clickable: { action: 'buy', cooldown: 0, lastClick: 0, enabled: true },
    })
    startPointerInput(editor)
  })

  afterEach(() => {
    stopPointerInput()
    useECS.getState().removeEntity('shape:box')
    clearEvents()
  })

  it('emits shape_clicked when a clickable shape is clicked', () => {
    click(50, 50)
    runPointerSystem(editor)

    const event = findEvent('shape_clicked')
    expect(event).toBeDefined()
    expect(event!.payload.shapeId).toBe('shape:box')
    expect(event!.payload.action).toBe('buy')
  })

  it('emits nothing when the click misses every shape', () => {
    click(500, 500)
    runPointerSystem(editor)
    expect(findEvent('shape_clicked')).toBeUndefined()
  })

  it('emits nothing for a shape with no clickable component', () => {
    useECS.getState().removeComponent('shape:box', 'clickable')
    click(50, 50)
    runPointerSystem(editor)
    expect(findEvent('shape_clicked')).toBeUndefined()
  })

  it('ignores a disabled clickable', () => {
    useECS.getState().setComponents('shape:box', {
      clickable: { action: 'buy', cooldown: 0, lastClick: 0, enabled: false },
    })
    click(50, 50)
    runPointerSystem(editor)
    expect(findEvent('shape_clicked')).toBeUndefined()
  })

  // Clicks on the inspector or toolbar must not reach the game.
  it('ignores clicks that land outside the canvas', () => {
    clickOffCanvas(50, 50)
    runPointerSystem(editor)
    expect(findEvent('shape_clicked')).toBeUndefined()
  })

  // Clicks arrive asynchronously; nothing may be emitted until the step runs.
  it('defers emission until the simulation step', () => {
    click(50, 50)
    expect(findEvent('shape_clicked')).toBeUndefined()

    runPointerSystem(editor)
    expect(findEvent('shape_clicked')).toBeDefined()
  })

  it('consumes each click exactly once', () => {
    click(50, 50)
    runPointerSystem(editor)
    clearEvents()

    runPointerSystem(editor)
    expect(findEvent('shape_clicked')).toBeUndefined()
  })

  it('honours the cooldown between clicks', () => {
    useECS.getState().setComponents('shape:box', {
      clickable: { action: 'buy', cooldown: 10_000, lastClick: 0, enabled: true },
    })

    advanceClock(0.1)
    click(50, 50)
    runPointerSystem(editor)
    expect(findEvent('shape_clicked')).toBeDefined()
    clearEvents()

    // Still inside the 10s cooldown.
    advanceClock(1)
    click(50, 50)
    runPointerSystem(editor)
    expect(findEvent('shape_clicked')).toBeUndefined()
    clearEvents()

    advanceClock(10)
    click(50, 50)
    runPointerSystem(editor)
    expect(findEvent('shape_clicked')).toBeDefined()
  })

  // On the simulation clock t=0 is the start of the run, so a never-clicked
  // shape must not be mistaken for one clicked at the very first instant.
  it('allows the first click on a shape with a cooldown', () => {
    useECS.getState().setComponents('shape:box', {
      clickable: { action: 'buy', cooldown: 10_000, lastClick: 0, enabled: true },
    })

    advanceClock(1 / 60)
    click(50, 50)
    runPointerSystem(editor)

    expect(findEvent('shape_clicked')).toBeDefined()
  })

  it('gives the click to the topmost overlapping shape', () => {
    const stacked = fakeEditor([BOX, { id: 'shape:top', x: 0, y: 0, w: 100, h: 100 }])
    useECS.getState().setComponents('shape:top', {
      clickable: { action: 'top', cooldown: 0, lastClick: 0, enabled: true },
    })
    startPointerInput(stacked)

    click(50, 50)
    runPointerSystem(stacked)

    expect(findEvent('shape_clicked')!.payload.shapeId).toBe('shape:top')
    useECS.getState().removeEntity('shape:top')
  })

  // A click held over from a previous run must not fire into the new one.
  it('drops queued clicks when input stops', () => {
    click(50, 50)
    stopPointerInput()
    startPointerInput(editor)
    runPointerSystem(editor)

    expect(findEvent('shape_clicked')).toBeUndefined()
  })
})
