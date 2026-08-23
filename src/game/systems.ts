import type { SceneView } from './sceneView'
import { DEFAULT_SCENE_CONFIG } from './sceneConfig'
import type { SpaceModel } from './sceneConfig'
import { getSpacePack } from './packs'
import type { SpacePack } from './packs'

// ──────────────────────────────────────────────
// System dispatcher
//
// The engine core no longer knows how any spatial model works. It resolves the
// scene's SpaceModel to a registered pack and drives it through the SpacePack
// interface; the continuous-2D platformer pipeline now lives in
// packs/continuous2d.ts alongside every other model.
//
// Importing './packs' also registers the built-in packs as a side effect.
// ──────────────────────────────────────────────

export { FIXED_DT } from './time'
export { setupInput } from './input'

let activePack: SpacePack | null = null
let activeSpace: SpaceModel = DEFAULT_SCENE_CONFIG.space

export function initSystems(space: SpaceModel = DEFAULT_SCENE_CONFIG.space) {
  // Tear down any pack left over from an interrupted run before building the
  // next one, so a pack can never leak a world or a pending timer.
  activePack?.destroy()

  const pack = getSpacePack(space)
  if (!pack) {
    console.warn(
      `No space pack is registered for "${space}". The scene will run without spatial simulation.`,
    )
  }

  activeSpace = space
  activePack = pack ?? null
  activePack?.init()
}

export function destroySystems() {
  activePack?.destroy()
  activePack = null
  activeSpace = DEFAULT_SCENE_CONFIG.space
}

export function runSystems(view: SceneView) {
  // Scenes with no pack (or the `none` pack) do no per-step work here. Triggers
  // and VN playback still run — the game loop drives those independently.
  activePack?.run(view)
}

/** The space model the currently-built systems were initialised for. */
export function getActiveSpace(): SpaceModel {
  return activeSpace
}

/** The pack currently driving the scene, or null when none is registered. */
export function getActivePack(): SpacePack | null {
  return activePack
}
