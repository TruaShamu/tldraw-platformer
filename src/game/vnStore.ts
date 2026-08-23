import { create } from 'zustand'

// ──────────────────────────────────────────────
// Visual Novel Store — Characters + Runtime
// Canvas shapes are the single source of truth for scenes,
// dialog lines, and transitions. This store holds only:
//   1. Character definitions (persisted in project files)
//   2. Thin runtime state (transient, for the overlay renderer)
// ──────────────────────────────────────────────

export interface VNCharacter {
  id: string
  name: string
  color: string
  spriteKey?: string
}

export type VNRuntime =
  | { status: 'idle'; playing: false }
  | { status: 'line'; playing: true; sceneId: string; lineIndex: number }
  | { status: 'choice'; playing: true; sceneId: string; lineIndex: number }
  | { status: 'finished'; playing: true; sceneId: string }

export type VNRuntimeState = VNRuntime

interface VNStore {
  characters: VNCharacter[]
  runtime: VNRuntime

  addCharacter: (c: VNCharacter) => void
  updateCharacter: (id: string, patch: Partial<VNCharacter>) => void
  removeCharacter: (id: string) => void

  // Runtime control — called by vnSystem
  setRuntime: (next: VNRuntime) => void
  resetRuntime: () => void
}

const INITIAL_RUNTIME: VNRuntime = { status: 'idle', playing: false }

let _counter = 0
export function vnId(prefix: string = 'vn'): string {
  return `${prefix}-${Date.now()}-${_counter++}`
}

export function createCharacter(name: string = 'Character', color: string = '#e94560'): VNCharacter {
  return { id: vnId('char'), name, color }
}

export function isVNRuntimePlaying(runtime: VNRuntime): boolean {
  return runtime.playing
}

export function getVNRuntimeSceneId(runtime: VNRuntime): string {
  return runtime.status === 'idle' ? '' : runtime.sceneId
}

export function getVNRuntimeLineIndex(runtime: VNRuntime): number {
  return runtime.status === 'line' || runtime.status === 'choice' ? runtime.lineIndex : 0
}

export const useVNStore = create<VNStore>((set) => ({
  characters: [],
  runtime: { ...INITIAL_RUNTIME },

  addCharacter: (c) =>
    set((s) => ({ characters: [...s.characters, c] })),

  updateCharacter: (id, patch) =>
    set((s) => ({
      characters: s.characters.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    })),

  removeCharacter: (id) =>
    set((s) => ({ characters: s.characters.filter((c) => c.id !== id) })),

  setRuntime: (next) =>
    set({ runtime: next }),

  resetRuntime: () =>
    set({ runtime: { ...INITIAL_RUNTIME } }),
}))

// ── Serialization helpers ──

export function getVNData() {
  const { characters } = useVNStore.getState()
  return { characters }
}

export function loadVNData(data: { characters: VNCharacter[] }) {
  useVNStore.setState({ characters: data.characters })
}
