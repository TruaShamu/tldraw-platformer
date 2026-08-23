import { registerSpacePack } from './registry'
import { continuous2dPack } from './continuous2d'
import { nonePack } from './none'

// Built-in packs register on module load. `systems.ts` imports this module for
// its side effect, so every consumer of the engine gets them without needing to
// know they exist.
registerSpacePack(nonePack)
registerSpacePack(continuous2dPack)

export { continuous2dPack, nonePack }
export * from './registry'
export type { SpacePack } from './types'
