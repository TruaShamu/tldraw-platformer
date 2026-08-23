/**
 * The fixed simulation timestep, in seconds.
 *
 * Lives in its own module so space packs can step at the engine's rate without
 * importing `systems.ts`, which imports the pack registry and would otherwise
 * form a cycle.
 */
export const FIXED_DT = 1 / 60
