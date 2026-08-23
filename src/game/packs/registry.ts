import type { SpaceModel } from '../sceneConfig'
import type { SpacePack } from './types'

// ──────────────────────────────────────────────
// Space pack registry
//
// Pure data with no engine dependencies, so packs can register at module load
// without pulling in the runtime.
// ──────────────────────────────────────────────

const packs = new Map<SpaceModel, SpacePack>()

/**
 * Registers a pack for its SpaceModel, replacing any existing one.
 *
 * Replacement is deliberate: it lets a project override a built-in pack, and
 * keeps module re-evaluation under HMR from throwing.
 */
export function registerSpacePack(pack: SpacePack): void {
  packs.set(pack.id, pack)
}

export function getSpacePack(id: SpaceModel): SpacePack | undefined {
  return packs.get(id)
}

export function getRegisteredSpaceModels(): SpaceModel[] {
  return [...packs.keys()]
}

/** Exported for tests, which need to restore the registry after tampering. */
export function clearSpacePacks(): void {
  packs.clear()
}
