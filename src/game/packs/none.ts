import type { SpacePack } from './types'

/**
 * The absence of a spatial model.
 *
 * Nothing is simulated: no world is built and no per-step work happens. Scenes
 * using this model are driven entirely by triggers and dialogue, which the game
 * loop runs independently of the space pack — which is exactly what visual
 * novels, clickers, and menu screens need.
 */
export const nonePack: SpacePack = {
  id: 'none',
  label: 'None',
  description: 'No spatial simulation — visual novels, clickers, menus',
  init() {},
  destroy() {},
  run() {},
}
