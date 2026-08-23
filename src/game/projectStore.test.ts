import { describe, it, expect } from 'vitest'
import {
  migrateProject,
  rememberProjectExtras,
  getProjectExtrasForSave,
  CURRENT_FORMAT_VERSION,
} from './projectStore'
import type { ProjectFile } from './projectStore'

function makeProject(overrides: Record<string, unknown> = {}): ProjectFile {
  return {
    formatVersion: CURRENT_FORMAT_VERSION,
    name: 'Test',
    savedAt: '2026-01-01T00:00:00.000Z',
    tldrawSnapshot: {},
    entities: {},
    customPrefabs: [],
    triggerRules: [],
    sprites: {},
    scenes: {},
    ...overrides,
  } as ProjectFile
}

describe('migrateProject', () => {
  it('refuses a pre-multi-genre file rather than mistranslating it', () => {
    for (const version of [1, 2, 3]) {
      expect(() => migrateProject(makeProject({ formatVersion: version })))
        .toThrow(/predates the multi-genre engine/)
    }
  })

  it('passes a current-format file through unchanged', () => {
    const project = makeProject({ name: 'Current' })
    const migrated = migrateProject(project)
    expect(migrated.formatVersion).toBe(CURRENT_FORMAT_VERSION)
    expect(migrated.name).toBe('Current')
  })

  it('refuses a file from a newer editor rather than silently dropping data', () => {
    const future = makeProject({ formatVersion: CURRENT_FORMAT_VERSION + 1 })
    expect(() => migrateProject(future)).toThrow(/newer than this editor supports/)
  })

  it('rejects input that is not an object', () => {
    expect(() => migrateProject(null)).toThrow(/must be a JSON object/)
    expect(() => migrateProject([])).toThrow(/must be a JSON object/)
    expect(() => migrateProject('nope')).toThrow(/must be a JSON object/)
  })

  it('rejects a file with no usable version field', () => {
    expect(() => migrateProject({ name: 'x' })).toThrow(/formatVersion/)
    expect(() => migrateProject({ formatVersion: 'four' })).toThrow(/formatVersion/)
  })

  // The legacy `version: 1` field is no longer meaningful and must not be
  // mistaken for a format version.
  it('ignores the legacy version field', () => {
    expect(() => migrateProject({ version: 1, name: 'x', tldrawSnapshot: {} }))
      .toThrow(/formatVersion/)
  })

  it('substitutes defaults for missing or malformed collections', () => {
    const migrated = migrateProject({
      formatVersion: CURRENT_FORMAT_VERSION,
      tldrawSnapshot: {},
      entities: 'not-an-object',
      customPrefabs: 'not-an-array',
    })

    expect(migrated.entities).toEqual({})
    expect(migrated.customPrefabs).toEqual([])
    expect(migrated.triggerRules).toEqual([])
    expect(migrated.sprites).toEqual({})
    expect(migrated.scenes).toEqual({})
    expect(migrated.name).toBe('Untitled')
  })

  it('preserves scene configuration through migration', () => {
    const migrated = migrateProject(makeProject({
      scenes: { 'page:a': { space: 'none', update: 'realtime', input: 'pointer' } },
    }))
    expect(migrated.scenes).toEqual({
      'page:a': { space: 'none', update: 'realtime', input: 'pointer' },
    })
  })

  it('carries unknown fields through so a newer editor does not lose them', () => {
    const migrated = migrateProject(makeProject({ futurePackData: { hello: 'world' } }))
    expect((migrated as Record<string, unknown>).futurePackData).toEqual({ hello: 'world' })
  })

  // `scenes` is a known field, so it must not be mistaken for a future
  // editor's unknown data and replayed by getProjectExtrasForSave.
  it('does not treat scenes as an unknown field', () => {
    rememberProjectExtras(makeProject({ name: 'S', scenes: { 'page:a': { space: 'none' } } }))
    expect(getProjectExtrasForSave('S')).toEqual({})
  })
})

describe('unknown-field preservation', () => {
  it('returns nothing when the loaded project had no unknown fields', () => {
    rememberProjectExtras(makeProject({ name: 'Plain' }))
    expect(getProjectExtrasForSave('Plain')).toEqual({})
  })

  it('replays unknown fields when re-saving the same project', () => {
    rememberProjectExtras(makeProject({ name: 'A', futurePackData: { x: 1 } }))
    expect(getProjectExtrasForSave('A')).toEqual({ futurePackData: { x: 1 } })
  })

  // Regression: extras were held in a module global and spread into every save,
  // so loading A and then saving B wrote A's data into B.
  it('never writes one project\'s unknown fields into another', () => {
    rememberProjectExtras(makeProject({ name: 'A', futurePackData: { x: 1 } }))
    expect(getProjectExtrasForSave('B')).toEqual({})
  })

  it('drops extras permanently once saved under a different name', () => {
    rememberProjectExtras(makeProject({ name: 'A', futurePackData: { x: 1 } }))
    getProjectExtrasForSave('B')
    expect(getProjectExtrasForSave('A')).toEqual({})
  })

  it('forgets the previous project\'s extras when a plain project is loaded', () => {
    rememberProjectExtras(makeProject({ name: 'A', futurePackData: { x: 1 } }))
    rememberProjectExtras(makeProject({ name: 'B' }))
    expect(getProjectExtrasForSave('A')).toEqual({})
    expect(getProjectExtrasForSave('B')).toEqual({})
  })
})
