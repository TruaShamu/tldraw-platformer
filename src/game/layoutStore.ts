import { create } from 'zustand'

type EditorMode = 'edit' | 'play'
type RightPanel = 'prefabs' | 'sprites' | 'project' | null
type LeftPanel = 'inspector' | 'triggers' | 'vn' | null

interface LayoutState {
  mode: EditorMode
  rightPanel: RightPanel
  leftPanel: LeftPanel
  setMode: (mode: EditorMode) => void
  setRightPanel: (panel: RightPanel) => void
  setLeftPanel: (panel: LeftPanel) => void
  toggleRight: (panel: RightPanel) => void
  toggleLeft: (panel: LeftPanel) => void
}

export const useLayout = create<LayoutState>((set, get) => ({
  mode: 'edit',
  rightPanel: null,
  leftPanel: null,

  setMode: (mode) => set({ mode }),
  setRightPanel: (panel) => set({ rightPanel: panel }),
  setLeftPanel: (panel) => set({ leftPanel: panel }),

  toggleRight: (panel) => set((s) => ({
    rightPanel: s.rightPanel === panel ? null : panel,
  })),

  toggleLeft: (panel) => set((s) => ({
    leftPanel: s.leftPanel === panel ? null : panel,
  })),
}))
