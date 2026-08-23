import { create } from 'zustand'

// ──────────────────────────────────────────────
// Per-scene configuration
//
// A scene is a tldraw page. Genres differ along three axes, and holding them
// per-scene (rather than per-project) is what allows one project to contain a
// VN scene, a platformer scene, and a clicker scene.
//
// Only `space` changes runtime behaviour today: it decides whether the physics
// world and the continuous-2D system pipeline are built at all. `update` and
// `input` are persisted and editable so the format is stable, but they are not
// yet enforced.
// ──────────────────────────────────────────────

/** How the scene represents position and collision. */
export type SpaceModel =
  | 'none'          // no physics — VN, clicker, menu
  | 'continuous2d'  // p2 rigid bodies — platformer, pachinko

/** How the scene advances time. Not yet enforced. */
export type UpdateModel = 'realtime' | 'turn' | 'idle'

/** Primary input device for the scene. Not yet enforced. */
export type InputModel = 'keyboard' | 'pointer'

export interface SceneConfig {
  space: SpaceModel
  update: UpdateModel
  input: InputModel
}

/**
 * Existing projects are platformers, so the default has to remain the
 * continuous-2D behaviour or every saved project would change meaning.
 */
export const DEFAULT_SCENE_CONFIG: SceneConfig = {
  space: 'continuous2d',
  update: 'realtime',
  input: 'keyboard',
}

/**
 * The full set of space models the format understands.
 *
 * Distinct from the packs actually registered at runtime: `coerceConfig` must
 * accept any value the format allows even if no pack implements it yet, so a
 * project does not lose its configuration by being opened in a build without
 * that pack. The editor's picker lists registered packs instead.
 */
export const SPACE_MODELS: SpaceModel[] = ['none', 'continuous2d']
export const UPDATE_MODELS: UpdateModel[] = ['realtime', 'turn', 'idle']
export const INPUT_MODELS: InputModel[] = ['keyboard', 'pointer']

export function coerceConfig(value: unknown): SceneConfig {
  if (typeof value !== 'object' || value === null) return { ...DEFAULT_SCENE_CONFIG }
  const raw = value as Partial<SceneConfig>
  return {
    space: SPACE_MODELS.includes(raw.space as SpaceModel)
      ? raw.space as SpaceModel
      : DEFAULT_SCENE_CONFIG.space,
    update: UPDATE_MODELS.includes(raw.update as UpdateModel)
      ? raw.update as UpdateModel
      : DEFAULT_SCENE_CONFIG.update,
    input: INPUT_MODELS.includes(raw.input as InputModel)
      ? raw.input as InputModel
      : DEFAULT_SCENE_CONFIG.input,
  }
}

interface SceneStore {
  /** Keyed by tldraw page id. Absent pages fall back to the default. */
  configs: Record<string, SceneConfig>

  getSceneConfig: (pageId: string) => SceneConfig
  setSceneConfig: (pageId: string, patch: Partial<SceneConfig>) => void
  loadSceneConfigs: (configs: Record<string, unknown>) => void
  getAllSceneConfigs: () => Record<string, SceneConfig>
  reset: () => void
}

export const useSceneStore = create<SceneStore>((set, get) => ({
  configs: {},

  getSceneConfig: (pageId) => get().configs[pageId] ?? DEFAULT_SCENE_CONFIG,

  setSceneConfig: (pageId, patch) =>
    set((s) => ({
      configs: {
        ...s.configs,
        [pageId]: { ...(s.configs[pageId] ?? DEFAULT_SCENE_CONFIG), ...patch },
      },
    })),

  // Unknown or malformed entries fall back to defaults rather than throwing,
  // so a project written by a newer editor still opens.
  loadSceneConfigs: (configs) =>
    set({
      configs: Object.fromEntries(
        Object.entries(configs ?? {}).map(([pageId, value]) => [pageId, coerceConfig(value)]),
      ),
    }),

  getAllSceneConfigs: () => get().configs,

  reset: () => set({ configs: {} }),
}))
