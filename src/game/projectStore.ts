import { useECS } from './ecs'
import type { Components } from './ecs'
import { usePrefabStore } from './prefabs'
import type { Prefab } from './prefabs'
import { useTriggerStore } from './triggers'
import type { TriggerRule } from './triggers'
import { useSpriteStore } from './spriteStore'
import { getVNData, loadVNData } from './vnStore'
import { useSceneStore } from './sceneConfig'
import type { SceneConfig } from './sceneConfig'
import type { VNCharacter } from './vnStore'
import type { Editor } from 'tldraw'

// ──────────────────────────────────────────────
// Project File Format
//
// Format versions 1-3 predate the multi-genre engine and are no longer
// supported: v1-v3 files describe a single-genre platformer whose `goto_scene`
// verb and implicit always-physics scene model no longer have a faithful
// translation. Version 4 is the first format of the generic engine.
//
// The migration mechanism itself is kept (empty) so future versions have an
// obvious place to hook in.
// ──────────────────────────────────────────────

export const CURRENT_FORMAT_VERSION = 4
export const OLDEST_SUPPORTED_FORMAT_VERSION = 4
export const PROJECT_FILE_EXTENSION = '.tlgame.json'

export interface ProjectFile {
  [key: string]: unknown
  formatVersion: number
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

  // Per-scene (tldraw page) configuration, keyed by page id
  scenes?: Record<string, SceneConfig>
}

type ProjectRecord = Record<string, unknown>
type ProjectMigration = (project: ProjectRecord) => ProjectRecord

function isRecord(value: unknown): value is ProjectRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const MIGRATIONS: Record<number, ProjectMigration> = {
  // Empty by design. Add an entry keyed by the version it migrates *from*,
  // returning a project whose formatVersion is strictly greater.
}

const PROJECT_FIELD_NAMES = new Set([
  'formatVersion', 'name', 'savedAt', 'tldrawSnapshot',
  'entities', 'customPrefabs', 'triggerRules', 'sprites', 'vnCharacters',
  'scenes',
])

let loadedProjectExtras: { projectName: string, fields: ProjectRecord } | null = null

function getProjectFormatVersion(project: ProjectRecord): number {
  const rawVersion = project.formatVersion
  if (typeof rawVersion !== 'number' || !Number.isInteger(rawVersion)) {
    throw new Error('Project file is missing a valid formatVersion field.')
  }
  return rawVersion
}

/**
 * Exported for tests: the migration chain and the extras-scoping invariant are
 * pure logic worth covering directly, and `saveProject`/`loadProject` require a
 * live tldraw Editor.
 */
export function migrateProject(input: unknown): ProjectFile {
  if (!isRecord(input)) {
    throw new Error('Project file must be a JSON object.')
  }

  let project: ProjectRecord = { ...input }
  let version = getProjectFormatVersion(project)

  if (version > CURRENT_FORMAT_VERSION) {
    throw new Error(
      `Project format version ${version} is newer than this editor supports (${CURRENT_FORMAT_VERSION}). Please open it with a newer editor.`,
    )
  }

  if (version < OLDEST_SUPPORTED_FORMAT_VERSION) {
    throw new Error(
      `Project format version ${version} predates the multi-genre engine and can no longer be opened. ` +
      `The oldest supported version is ${OLDEST_SUPPORTED_FORMAT_VERSION}.`,
    )
  }

  while (version < CURRENT_FORMAT_VERSION) {
    const migration = MIGRATIONS[version]
    if (!migration) {
      throw new Error(`No migration path exists for project format version ${version}.`)
    }

    project = migration(project)
    const nextVersion = getProjectFormatVersion(project)
    if (nextVersion <= version) {
      throw new Error(`Migration from project format version ${version} did not advance the format version.`)
    }
    version = nextVersion
  }

  return {
    ...project,
    formatVersion: CURRENT_FORMAT_VERSION,
    entities: isRecord(project.entities) ? project.entities : {},
    customPrefabs: Array.isArray(project.customPrefabs) ? project.customPrefabs : [],
    triggerRules: Array.isArray(project.triggerRules) ? project.triggerRules : [],
    sprites: isRecord(project.sprites) ? project.sprites : {},
    scenes: isRecord(project.scenes) ? project.scenes : {},
    name: typeof project.name === 'string' ? project.name : 'Untitled',
    savedAt: typeof project.savedAt === 'string' ? project.savedAt : new Date().toISOString(),
  } as ProjectFile
}

function getUnknownProjectFields(project: ProjectFile): ProjectRecord {
  return Object.fromEntries(
    Object.entries(project).filter(([key]) => !PROJECT_FIELD_NAMES.has(key)),
  )
}

export function rememberProjectExtras(project: ProjectFile) {
  const fields = getUnknownProjectFields(project)
  loadedProjectExtras = Object.keys(fields).length > 0
    ? { projectName: project.name, fields }
    : null
}

export function getProjectExtrasForSave(projectName: string): ProjectRecord {
  if (loadedProjectExtras?.projectName !== projectName) {
    // Unknown future fields are preserved only for the same loaded project;
    // saving under a new name drops them to avoid cross-project contamination.
    loadedProjectExtras = null
    return {}
  }

  return loadedProjectExtras.fields
}

// ES module evaluation initializes prefabs.ts before this runs, so this captures
// only BUILTIN_PREFABS' initial store entries before any UI can add user prefabs.
const BUILTIN_PREFAB_IDS = new Set(usePrefabStore.getState().prefabs.map((p) => p.id))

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
    ...getProjectExtrasForSave(projectName),
    formatVersion: CURRENT_FORMAT_VERSION,
    name: projectName,
    savedAt: new Date().toISOString(),
    tldrawSnapshot: editor.getSnapshot(),
    entities: JSON.parse(JSON.stringify(ecsState.entities)),
    customPrefabs: JSON.parse(JSON.stringify(customPrefabs)),
    triggerRules: JSON.parse(JSON.stringify(cleanRules)),
    sprites: { ...spriteState.sprites },
    scenes: JSON.parse(JSON.stringify(useSceneStore.getState().getAllSceneConfigs())),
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
  project = migrateProject(project)
  rememberProjectExtras(project)

  const ecsStore = useECS.getState()
  const prefabStore = usePrefabStore.getState()
  const triggerStore = useTriggerStore.getState()
  const spriteStore = useSpriteStore.getState()

  // 1. Restore tldraw shapes
  if (project.tldrawSnapshot) {
    editor.loadSnapshot(project.tldrawSnapshot)
  }

  // Per-scene configuration must load before any run starts, since it decides
  // whether a scene builds a physics world. migrateProject guarantees `scenes`.
  useSceneStore.getState().loadSceneConfigs(project.scenes ?? {})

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
    const project = migrateProject(JSON.parse(raw))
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
  a.download = `${name.replace(/[^a-zA-Z0-9_-]/g, '_')}${PROJECT_FILE_EXTENSION}`
  a.click()
  URL.revokeObjectURL(url)
}

export function importFromFile(editor: Editor): Promise<string> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = `.json,${PROJECT_FILE_EXTENSION}`
    input.onchange = async () => {
      const file = input.files?.[0]
      if (!file) { reject('No file selected'); return }

      try {
        const text = await file.text()
        const project = migrateProject(JSON.parse(text))

        loadProject(editor, project)
        resolve(project.name)
      } catch (e) {
        reject(`Failed to import: ${e}`)
      }
    }
    input.click()
  })
}
