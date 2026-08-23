import type { SceneView } from '../sceneView'
import type { SpaceModel } from '../sceneConfig'

/**
 * A space pack implements one spatial model — how a scene represents position
 * and collision, and what per-step work that implies.
 *
 * The engine core knows only this interface. `continuous2d` (rigid-body 2D) and
 * `none` (no spatial simulation) ship as built-ins; a grid or board model would
 * register alongside them without the core changing.
 */
export interface SpacePack {
  /** The SpaceModel this pack implements. One pack per model. */
  readonly id: SpaceModel

  /** Human-readable name, shown in scene settings. */
  readonly label: string

  /** Longer description of which genres this model suits. */
  readonly description: string

  /** Build whatever world state the model needs. Called on scene entry. */
  init(): void

  /** Tear down all state, including any pending async work. Called on scene exit. */
  destroy(): void

  /** Advance the model by one fixed simulation step. */
  run(view: SceneView): void
}
