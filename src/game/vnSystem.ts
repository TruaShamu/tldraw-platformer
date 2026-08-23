import type { Editor } from 'tldraw'
import { renderPlaintextFromRichText } from 'tldraw'
import { useECS } from './ecs'
import { getVNRuntimeSceneId, useVNStore } from './vnStore'
import { useTriggerStore } from './triggers'
import { signalVNEnterScene, signalVNLineShown, signalVNChoicePicked } from './triggerSystem'
import { evaluateCondition, evaluate, parseAssignment, interpolate } from './expression'
import { gameContext } from './evalContext'
import { emit } from './events'

// ──────────────────────────────────────────────
// VN Runtime System
// Reads the scene graph directly from tldraw canvas shapes.
// Canvas is the single source of truth:
//   - Frame + vnScene component = story node
//   - Text shapes inside a frame (sorted by y) = dialog lines
//   - Arrow shapes with vnTransition component = transitions
// Uses shared gameVars from triggerStore.
// ──────────────────────────────────────────────

// ── Scene graph snapshot (built at play-start) ──

export interface VNLineInfo {
  shapeId: string
  text: string
  speakerId: string
  sfx?: string
  shake?: boolean
}

export interface VNTransitionInfo {
  arrowShapeId: string
  targetSceneId: string
  label: string
  order: number        // arrow's y-position for deterministic ordering
  conditions?: string  // expression for conditional visibility
  setVar?: string      // "varName=value" shorthand
  autoAdvance?: boolean
}

export interface VNSceneInfo {
  frameId: string
  name: string
  bgSpriteKey?: string
  lines: VNLineInfo[]
  transitions: VNTransitionInfo[]
}

// The built graph — rebuilt each time VN starts
let _sceneGraph: Map<string, VNSceneInfo> = new Map()

export function getSceneGraph(): Map<string, VNSceneInfo> {
  return _sceneGraph
}

// ── Extract plain text from a shape ──

function getShapeText(editor: Editor, shape: any): string {
  const props = shape.props
  if (!props) return ''
  // Text and note shapes use richText in v5
  if (props.richText) {
    return renderPlaintextFromRichText(editor, props.richText).trim()
  }
  // Fallback for older text prop
  if (typeof props.text === 'string') return props.text.trim()
  return ''
}

// ── Get arrow label text ──

function getArrowText(editor: Editor, shape: any): string {
  const props = shape.props
  if (!props) return ''
  if (props.richText) {
    return renderPlaintextFromRichText(editor, props.richText).trim()
  }
  if (typeof props.text === 'string') return props.text.trim()
  return ''
}

// ── Build scene graph from canvas ──

export function buildSceneGraph(editor: Editor): Map<string, VNSceneInfo> {
  const entities = useECS.getState().entities
  const graph = new Map<string, VNSceneInfo>()

  // 1. Find all frames with vnScene component
  for (const shape of editor.getCurrentPageShapes()) {
    if (shape.type !== 'frame') continue
    const comps = entities[shape.id]
    if (!comps?.vnScene) continue

    const lines: VNLineInfo[] = []

    // 2. Find text shapes inside this frame, sorted by y position
    const childIds = editor.getSortedChildIdsForParent(shape.id)
    for (const childId of childIds) {
      const child = editor.getShape(childId)
      if (!child) continue

      // Accept text and note shapes
      if (child.type === 'text' || child.type === 'note') {
        const text = getShapeText(editor, child)
        if (!text) continue

        const lineComps = entities[child.id]
        lines.push({
          shapeId: child.id,
          text,
          speakerId: lineComps?.vnLine?.speakerId ?? '',
          sfx: lineComps?.vnLine?.sfx,
          shake: lineComps?.vnLine?.shake,
        })
      }
    }

    // Sort lines by y position (top to bottom)
    lines.sort((a, b) => {
      const sa = editor.getShape(a.shapeId as any)
      const sb = editor.getShape(b.shapeId as any)
      return (sa?.y ?? 0) - (sb?.y ?? 0)
    })

    graph.set(shape.id, {
      frameId: shape.id,
      name: (shape.props as any).name || 'Scene',
      bgSpriteKey: comps.vnScene.bgSpriteKey,
      lines,
      transitions: [], // populated in step 3
    })
  }

  // 3. Find all arrows with vnTransition connecting scene frames
  for (const shape of editor.getCurrentPageShapes()) {
    if (shape.type !== 'arrow') continue
    const comps = entities[shape.id]
    if (!comps?.vnTransition) continue

    const bindings = editor.getBindingsFromShape(shape.id, 'arrow')
    let startId: string | null = null
    let endId: string | null = null

    for (const binding of bindings) {
      const props = binding.props as any
      if (props?.terminal === 'start') startId = binding.toId
      else if (props?.terminal === 'end') endId = binding.toId
    }

    if (startId && endId && graph.has(startId) && graph.has(endId)) {
      const scene = graph.get(startId)!
      const arrowLabel = getArrowText(editor, shape)
      const transComp = comps.vnTransition
      const explicitLabel = transComp.label || arrowLabel

      scene.transitions.push({
        arrowShapeId: shape.id,
        targetSceneId: endId,
        label: explicitLabel || `Go to ${graph.get(endId)!.name}`,
        order: shape.y,
        conditions: transComp.conditions,
        setVar: transComp.setVar,
        autoAdvance: !explicitLabel,
      })
    }
  }

  // 4. Sort transitions by y position for deterministic choice ordering
  for (const scene of graph.values()) {
    scene.transitions.sort((a, b) => a.order - b.order)
  }

  return graph
}

// ── Find starting scene (leftmost frame) ──

export function getStartingSceneId(editor: Editor): string | null {
  const entities = useECS.getState().entities
  let startId: string | null = null
  let minX = Infinity

  for (const shape of editor.getCurrentPageShapes()) {
    if (shape.type !== 'frame') continue
    if (!entities[shape.id]?.vnScene) continue
    if (shape.x < minX) {
      minX = shape.x
      startId = shape.id
    }
  }

  return startId
}

// ──────────────────────────────────────────────
// VN Runtime API
// ──────────────────────────────────────────────

// The VN system is the one runtime file still bound to tldraw. It does not
// interpret entities, it interprets the *authoring* graph — walking frames via
// `getSortedChildIdsForParent` and following arrow bindings to find the next
// node. That structure has no runtime representation, so it cannot be expressed
// through `SceneView`; the fix is a compile step that turns frames and arrows
// into plain node/edge data at save time. Until then the editor is registered
// here rather than threaded through every caller, so the coupling stays in one
// file instead of spreading back through the trigger system.
// See docs/SCENEVIEW.md §7.
let _authoringEditor: Editor | null = null

export function setVNAuthoringEditor(editor: Editor | null) {
  _authoringEditor = editor
}

export function startVN(editor?: Editor) {
  const ed = editor ?? _authoringEditor
  if (!ed) {
    console.warn('[vn] no authoring editor registered; VN cannot start')
    return
  }
  _sceneGraph = buildSceneGraph(ed)
  const startId = getStartingSceneId(ed)

  if (!startId || !_sceneGraph.has(startId)) {
    console.warn('No VN scenes found on canvas')
    return
  }

  useVNStore.getState().setRuntime({ status: 'line', playing: true, sceneId: startId, lineIndex: 0 })

  // Signal for trigger system
  signalVNEnterScene(startId)
  signalVNLineShown(startId, 0)
}

export function stopVN() {
  _sceneGraph = new Map()
  _reportedErrors.clear()
  useVNStore.getState().resetRuntime()
}

export function advanceVN() {
  const { runtime } = useVNStore.getState()
  if (runtime.status !== 'line') return

  const scene = _sceneGraph.get(runtime.sceneId)
  if (!scene) return

  const nextIdx = runtime.lineIndex + 1

  if (nextIdx < scene.lines.length) {
    useVNStore.getState().setRuntime({
      status: 'line',
      playing: true,
      sceneId: runtime.sceneId,
      lineIndex: nextIdx,
    })
    signalVNLineShown(runtime.sceneId, nextIdx)
  } else if (scene.transitions.length > 0) {
    const available = getAvailableTransitions(scene)
    if (available.length === 1 && available[0].autoAdvance) {
      jumpToScene(available[0].targetSceneId)
    } else if (available.length > 0) {
      useVNStore.getState().setRuntime({
        status: 'choice',
        playing: true,
        sceneId: runtime.sceneId,
        lineIndex: runtime.lineIndex,
      })
    } else {
      useVNStore.getState().setRuntime({ status: 'finished', playing: true, sceneId: runtime.sceneId })
      emit('vn_finished', { sceneId: runtime.sceneId, reason: 'no_valid_branch' })
    }
  } else {
    useVNStore.getState().setRuntime({ status: 'finished', playing: true, sceneId: runtime.sceneId })
    emit('vn_finished', { sceneId: runtime.sceneId, reason: 'end_of_story' })
  }
}

export function selectVNChoice(transitionIndex: number) {
  const { runtime } = useVNStore.getState()
  if (runtime.status !== 'choice') return

  const scene = _sceneGraph.get(runtime.sceneId)
  if (!scene) return

  const available = getAvailableTransitions(scene)
  const transition = available[transitionIndex]
  if (!transition) return

  // Signal for trigger system
  signalVNChoicePicked(transition.label)

  // Execute setVar if specified (writes to shared gameVars)
  // Accepts "name = expression", e.g. "trust = trust + 1"
  if (transition.setVar && transition.setVar.trim()) {
    const assignment = parseAssignment(transition.setVar)
    if (assignment) {
      const { value, error } = evaluate(assignment.expression, gameContext)
      if (error) {
        console.warn(`[vn] Transition "${transition.label}" setVar — ${error}`)
      } else {
        useTriggerStore.getState().setVar(assignment.name, value ?? 0)
      }
    } else {
      console.warn(`[vn] Transition "${transition.label}" setVar must look like "name = value"`)
    }
  }

  jumpToScene(transition.targetSceneId)
}

export function jumpToScene(sceneId: string) {
  const scene = _sceneGraph.get(sceneId)
  if (!scene || scene.lines.length === 0) {
    const currentRuntime = useVNStore.getState().runtime
    const finishedSceneId = getVNRuntimeSceneId(currentRuntime) || sceneId
    useVNStore.getState().setRuntime({ status: 'finished', playing: true, sceneId: finishedSceneId })
    return
  }

  useVNStore.getState().setRuntime({
    status: 'line',
    playing: true,
    sceneId,
    lineIndex: 0,
  })

  signalVNEnterScene(sceneId)
  signalVNLineShown(sceneId, 0)
}

// ── Filter transitions by conditions using shared gameVars ──

const _reportedErrors = new Set<string>()

export function getAvailableTransitions(scene: VNSceneInfo): VNTransitionInfo[] {
  return scene.transitions.filter((t) => {
    if (!t.conditions || !t.conditions.trim()) return true
    return evaluateCondition(t.conditions, gameContext, (msg) => {
      const key = `${t.arrowShapeId}:${msg}`
      if (_reportedErrors.has(key)) return
      _reportedErrors.add(key)
      console.warn(`[vn] Transition "${t.label}" has a bad condition — ${msg}`)
    })
  })
}


// ── Get current line info (for overlay rendering) ──

export function getCurrentLineInfo(): VNLineInfo | null {
  const { runtime } = useVNStore.getState()
  if (runtime.status !== 'line' && runtime.status !== 'choice') return null
  const scene = _sceneGraph.get(runtime.sceneId)
  if (!scene) return null
  const line = scene.lines[runtime.lineIndex]
  if (!line) return null
  // Expand {{ expression }} so dialog can show live values
  return { ...line, text: interpolate(line.text, gameContext) }
}

export function getCurrentSceneInfo(): VNSceneInfo | null {
  const { runtime } = useVNStore.getState()
  const sceneId = getVNRuntimeSceneId(runtime)
  if (!sceneId) return null
  return _sceneGraph.get(sceneId) ?? null
}
