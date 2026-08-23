import type { Editor, TLPageId } from 'tldraw'
import { useECS } from './ecs'
import { destroySystems, initSystems } from './systems'
import {
  initTriggerSystem,
  resetTriggerSystemForScene,
  resetTriggerSystemRuntime,
} from './triggerSystem'
import { stopVN } from './vnSystem'
import { useSceneStore } from './sceneConfig'
import { startPointerInput, stopPointerInput } from './pointer'
import { resetClock } from './clock'

function spaceForPage(editor: Editor, pageId?: TLPageId) {
  const id = pageId ?? editor.getCurrentPageId()
  return useSceneStore.getState().getSceneConfig(id).space
}

// ──────────────────────────────────────────────
// Run and scene lifecycle
//
// Two nested tiers. Getting the boundary wrong is what let state leak between
// runs before, so it is stated explicitly here:
//
//   Run tier    gameVars, score, once-per-run `_fired` latches.
//               Cleared by startRun. Survives every scene transition — this is
//               what lets a VN scene set a flag a platformer scene reads.
//
//   Scene tier  ECS entity runtime state, the physics world, VN playback,
//               the event bus and timer baselines.
//               Rebuilt on every scene entry.
//
// A scene is a tldraw page.
// ──────────────────────────────────────────────

let stopRequested = false
let pendingSceneId: TLPageId | null = null

export function requestStopRun() {
  stopRequested = true
}

export function consumeStopRunRequest(): boolean {
  const requested = stopRequested
  stopRequested = false
  return requested
}

function clearStopRunRequest() {
  stopRequested = false
}

/**
 * Queue a scene transition. Systems read shapes from the *current* page live,
 * so switching pages mid-frame would run them against the new page's shapes
 * while the old page's entities are still loaded. The request is therefore
 * applied only at a simulation step boundary, via consumeSceneChangeRequest.
 */
export function requestSceneChange(pageId: TLPageId) {
  pendingSceneId = pageId
}

export function consumeSceneChangeRequest(): TLPageId | null {
  const pageId = pendingSceneId
  pendingSceneId = null
  return pageId
}

function clearSceneChangeRequest() {
  pendingSceneId = null
}

/** Tear down everything scoped to the scene being left. */
export function exitScene(): void {
  // Stop producers first so no async physics or VN work can repopulate the
  // runtime stores while they are being cleared.
  destroySystems()
  stopVN()
  useECS.getState().resetEntities()
}

/**
 * Build the runtime for a scene. Preserves run-tier state, so entering a scene
 * mid-run keeps gameVars and score intact.
 */
export function enterScene(editor: Editor, pageId?: TLPageId): void {
  if (pageId && editor.getCurrentPageId() !== pageId) {
    editor.setCurrentPage(pageId)
  }
  initSystems(spaceForPage(editor))
  resetTriggerSystemForScene(editor)
}

/** Apply a queued scene transition. Safe to call only at a step boundary. */
export function applySceneChange(editor: Editor, pageId: TLPageId): void {
  exitScene()
  enterScene(editor, pageId)
}

export function startRun(editor: Editor, pageId?: TLPageId): void {
  clearStopRunRequest()
  clearSceneChangeRequest()

  exitScene()

  // The simulation clock rewinds before anything reads it, so timer baselines
  // and `time` are measured from zero rather than from the previous run.
  resetClock()

  // Run tier: clears score, and (via the trigger store) gameVars and latches.
  useECS.getState().reset()
  resetTriggerSystemRuntime(editor)

  if (pageId && editor.getCurrentPageId() !== pageId) {
    editor.setCurrentPage(pageId)
  }
  initSystems(spaceForPage(editor))
  initTriggerSystem(editor)
  startPointerInput(editor)
}

export function stopRun(_editor: Editor): void {
  clearStopRunRequest()
  clearSceneChangeRequest()

  stopPointerInput()
  exitScene()

  resetTriggerSystemRuntime(null)
  useECS.getState().reset()
}
