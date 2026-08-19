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

// Runtime state consumed by VNOverlay (pure renderer)
export interface VNRuntimeState {
  playing: boolean
  currentSceneId: string | null   // shape ID of current frame
  currentLineIndex: number        // index into sorted text shapes
  waitingForChoice: boolean
  finished: boolean               // true when story ends (show "— End —")
}

interface VNStore {
  characters: VNCharacter[]
  runtime: VNRuntimeState

  addCharacter: (c: VNCharacter) => void
  updateCharacter: (id: string, patch: Partial<VNCharacter>) => void
  removeCharacter: (id: string) => void

  // Runtime control — called by vnSystem
  setRuntime: (patch: Partial<VNRuntimeState>) => void
  resetRuntime: () => void
}

const INITIAL_RUNTIME: VNRuntimeState = {
  playing: false,
  currentSceneId: null,
  currentLineIndex: 0,
  waitingForChoice: false,
  finished: false,
}

let _counter = 0
export function vnId(prefix: string = 'vn'): string {
  return `${prefix}-${Date.now()}-${_counter++}`
}

export function createCharacter(name: string = 'Character', color: string = '#e94560'): VNCharacter {
  return { id: vnId('char'), name, color }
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

  setRuntime: (patch) =>
    set((s) => ({ runtime: { ...s.runtime, ...patch } })),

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
