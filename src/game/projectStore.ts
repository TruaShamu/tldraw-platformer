import { useECS } from './ecs'
import type { Components } from './ecs'
import { usePrefabStore } from './prefabs'
import type { Prefab } from './prefabs'
import { useTriggerStore } from './triggers'
import type { TriggerRule } from './triggers'
import { useSpriteStore } from './spriteStore'
import { getVNData, loadVNData } from './vnStore'
import type { VNCharacter } from './vnStore'
import type { Editor } from 'tldraw'

// ──────────────────────────────────────────────
// Project File Format
// ──────────────────────────────────────────────

export interface ProjectFile {
  version: 1
  name: string
  savedAt: string

  // tldraw shapes (serialized via editor.getSnapshot)
  tldrawSnapshot: any

  // ECS entity → component assignments
  entities: Record<string, Components>

  // Custom prefabs (excludes builtins — those ship with the engine)
  customPrefabs: Prefab[]

  // All trigger rules
  triggerRules: TriggerRule[]

  // Sprite library (key → dataUrl)
  sprites: Record<string, string>

  // Visual novel characters (scenes are canvas shapes, not stored here)
  vnCharacters?: VNCharacter[]
}

// ── Builtin prefab IDs (never saved — they come from code) ──
const BUILTIN_PREFAB_IDS = new Set([
  'prefab-player', 'prefab-platform', 'prefab-moving-platform',
  'prefab-enemy', 'prefab-fire-mage', 'prefab-saw-blade',
  'prefab-vertical-saw', 'prefab-star', 'prefab-boulder', 'prefab-gate',
])

// ──────────────────────────────────────────────
// Save
// ──────────────────────────────────────────────

export function saveProject(editor: Editor, projectName: string = 'Untitled'): ProjectFile {
  const ecsState = useECS.getState()
  const prefabState = usePrefabStore.getState()
  const triggerState = useTriggerStore.getState()
  const spriteState = useSpriteStore.getState()

  // Strip runtime fields from trigger rules
  const cleanRules = triggerState.rules.map((r) => {
    const { _fired, _lastFire, ...rule } = r
    return rule as TriggerRule
  })

  // Only save custom (user-created) prefabs
  const customPrefabs = prefabState.prefabs.filter((p) => !BUILTIN_PREFAB_IDS.has(p.id))

  return {
    version: 1,
    name: projectName,
    savedAt: new Date().toISOString(),
    tldrawSnapshot: editor.getSnapshot(),
    entities: JSON.parse(JSON.stringify(ecsState.entities)),
    customPrefabs: JSON.parse(JSON.stringify(customPrefabs)),
    triggerRules: JSON.parse(JSON.stringify(cleanRules)),
    sprites: { ...spriteState.sprites },
    ...(() => {
      const vn = getVNData()
      return vn.characters.length > 0
        ? { vnCharacters: vn.characters }
        : {}
    })(),
  }
}

// ──────────────────────────────────────────────
// Load
// ──────────────────────────────────────────────

export function loadProject(editor: Editor, project: ProjectFile) {
  const ecsStore = useECS.getState()
  const prefabStore = usePrefabStore.getState()
  const triggerStore = useTriggerStore.getState()
  const spriteStore = useSpriteStore.getState()

  // 1. Restore tldraw shapes
  if (project.tldrawSnapshot) {
    editor.loadSnapshot(project.tldrawSnapshot)
  }

  // 2. Restore ECS entities
  // Clear existing, then load saved
  for (const id of Object.keys(ecsStore.entities)) {
    ecsStore.removeEntity(id)
  }
  for (const [id, comps] of Object.entries(project.entities)) {
    ecsStore.setComponents(id, comps)
  }

  // 3. Restore custom prefabs (keep builtins, add customs)
  // Remove existing customs
  for (const p of prefabStore.prefabs) {
    if (!BUILTIN_PREFAB_IDS.has(p.id)) {
      prefabStore.removePrefab(p.id)
    }
  }
  // Add loaded customs
  for (const p of project.customPrefabs) {
    prefabStore.addPrefab(p)
  }

  // 4. Restore trigger rules
  // Clear all existing rules
  for (const r of triggerStore.rules) {
    triggerStore.removeRule(r.id)
  }
  // Add loaded rules
  for (const r of project.triggerRules) {
    triggerStore.addRule(r)
  }

  // 5. Restore sprites
  // Clear existing
  for (const key of Object.keys(spriteStore.sprites)) {
    spriteStore.removeSprite(key)
  }
  // Add loaded
  for (const [key, url] of Object.entries(project.sprites)) {
    spriteStore.addSprite(key, url)
  }

  // 6. Restore VN characters
  if (project.vnCharacters) {
    loadVNData({ characters: project.vnCharacters })
  }
}

// ──────────────────────────────────────────────
// localStorage persistence
// ──────────────────────────────────────────────

const STORAGE_KEY = 'tldraw-platformer-project'
const PROJECTS_INDEX_KEY = 'tldraw-platformer-projects-index'

export function saveToLocalStorage(editor: Editor, name: string = 'Untitled') {
  const project = saveProject(editor, name)
  const key = `${STORAGE_KEY}:${name}`
  localStorage.setItem(key, JSON.stringify(project))

  // Update project index
  const index = getProjectIndex()
  if (!index.includes(name)) {
    index.push(name)
    localStorage.setItem(PROJECTS_INDEX_KEY, JSON.stringify(index))
  }
  return project
}

export function loadFromLocalStorage(editor: Editor, name: string): boolean {
  const key = `${STORAGE_KEY}:${name}`
  const raw = localStorage.getItem(key)
  if (!raw) return false

  try {
    const project: ProjectFile = JSON.parse(raw)
    loadProject(editor, project)
    return true
  } catch (e) {
    console.error('Failed to load project:', e)
    return false
  }
}

export function deleteFromLocalStorage(name: string) {
  localStorage.removeItem(`${STORAGE_KEY}:${name}`)
  const index = getProjectIndex().filter((n) => n !== name)
  localStorage.setItem(PROJECTS_INDEX_KEY, JSON.stringify(index))
}

export function getProjectIndex(): string[] {
  try {
    return JSON.parse(localStorage.getItem(PROJECTS_INDEX_KEY) ?? '[]')
  } catch {
    return []
  }
}

// ──────────────────────────────────────────────
// File export / import
// ──────────────────────────────────────────────

export function exportToFile(editor: Editor, name: string = 'Untitled') {
  const project = saveProject(editor, name)
  const json = JSON.stringify(project, null, 2)
  const blob = new Blob([json], { type: 'application/json' })
  const url = URL.createObjectURL(blob)

  const a = document.createElement('a')
  a.href = url
  a.download = `${name.replace(/[^a-zA-Z0-9_-]/g, '_')}.tlplatformer.json`
  a.click()
  URL.revokeObjectURL(url)
}

export function importFromFile(editor: Editor): Promise<string> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.json,.tlplatformer.json'
    input.onchange = async () => {
      const file = input.files?.[0]
      if (!file) { reject('No file selected'); return }

      try {
        const text = await file.text()
        const project: ProjectFile = JSON.parse(text)

        if (project.version !== 1) {
          reject(`Unknown project version: ${project.version}`)
          return
        }

        loadProject(editor, project)
        resolve(project.name)
      } catch (e) {
        reject(`Failed to import: ${e}`)
      }
    }
    input.click()
  })
}
