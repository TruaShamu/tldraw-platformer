import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { initSystems, destroySystems, runSystems, getActiveSpace, getActivePack } from './systems'
import { getWorld } from './physicsWorld'
import { getSpacePack, getRegisteredSpaceModels, registerSpacePack, continuous2dPack } from './packs'
import { useECS } from './ecs'
import type { SceneView } from './sceneView'

/**
 * runSystems() only reaches the scene once a pack iterates entities, so the
 * detector needs a registered entity to be meaningful.
 */
function explodingView(): SceneView {
  return new Proxy({}, {
    get() {
      throw new Error('the pack touched the scene')
    },
  }) as unknown as SceneView
}

describe('space pack registry', () => {
  it('registers both built-in packs on import', () => {
    expect(getRegisteredSpaceModels().sort()).toEqual(['continuous2d', 'none'])
  })

  it('exposes label and description for the editor picker', () => {
    for (const id of getRegisteredSpaceModels()) {
      const pack = getSpacePack(id)!
      expect(pack.label.length).toBeGreaterThan(0)
      expect(pack.description.length).toBeGreaterThan(0)
    }
  })

  it('returns undefined for a model with no registered pack', () => {
    expect(getSpacePack('grid2d' as never)).toBeUndefined()
  })

  it('lets a pack replace a built-in for the same model', () => {
    const replacement = { ...continuous2dPack, label: 'Replaced' }
    registerSpacePack(replacement)
    expect(getSpacePack('continuous2d')!.label).toBe('Replaced')

    registerSpacePack(continuous2dPack)
    expect(getSpacePack('continuous2d')!.label).toBe('2D physics')
  })
})

describe('dispatcher', () => {
  beforeEach(() => {
    useECS.getState().setComponents('shape:probe', { solid: { enabled: true } })
  })

  afterEach(() => {
    destroySystems()
    useECS.getState().removeEntity('shape:probe')
  })

  it('selects the pack matching the scene space model', () => {
    initSystems('none')
    expect(getActivePack()!.id).toBe('none')

    destroySystems()
    initSystems('continuous2d')
    expect(getActivePack()!.id).toBe('continuous2d')
  })

  it('builds a physics world only for continuous2d', () => {
    initSystems('continuous2d')
    expect(getWorld()).not.toBeNull()

    destroySystems()
    initSystems('none')
    expect(getWorld()).toBeNull()
  })

  it('defaults to continuous2d so existing projects are unaffected', () => {
    initSystems()
    expect(getActiveSpace()).toBe('continuous2d')
    expect(getWorld()).not.toBeNull()
  })

  it('does no per-step work in a scene with no spatial model', () => {
    initSystems('none')
    expect(() => runSystems(explodingView())).not.toThrow()
  })

  // The inverse of the assertion above: proves the detector actually fires, so
  // the skip test cannot pass merely because nothing was there to run.
  it('runs the pack pipeline for continuous2d', () => {
    initSystems('continuous2d')
    expect(() => runSystems(explodingView())).toThrow(/touched the scene/)
  })

  it('tears the world down on destroy', () => {
    initSystems('continuous2d')
    destroySystems()
    expect(getWorld()).toBeNull()
    expect(getActivePack()).toBeNull()
  })

  // Regression: re-initialising without an intervening destroy would otherwise
  // leak the previous pack's world and pending timers.
  it('destroys the previous pack when re-initialising', () => {
    initSystems('continuous2d')
    expect(getWorld()).not.toBeNull()

    initSystems('none')
    expect(getWorld()).toBeNull()
  })

  it('falls back safely when no pack is registered for the model', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    initSystems('grid2d' as never)
    expect(getActivePack()).toBeNull()
    expect(warn).toHaveBeenCalled()
    expect(() => runSystems(explodingView())).not.toThrow()

    warn.mockRestore()
  })

  it('switches space model across scene transitions', () => {
    initSystems('continuous2d')
    expect(getWorld()).not.toBeNull()

    destroySystems()
    initSystems('none')
    expect(getWorld()).toBeNull()

    destroySystems()
    initSystems('continuous2d')
    expect(getWorld()).not.toBeNull()
  })
})

