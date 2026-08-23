import { Tldraw, toRichText, createShapeId } from 'tldraw'
import type { Editor, TLDefaultColorStyle } from 'tldraw'
import 'tldraw/tldraw.css'
import './game/editor-layout.css'
import { PlayerShapeUtil } from './game/PlayerShapeUtil'
import { CollectibleShapeUtil } from './game/CollectibleShapeUtil'
import { GameUI } from './game/GameUI'
import { createClickerScene } from './game/demos/clickerDemo'
import { COLLECTIBLE_TYPE } from './game/types'
import { useECS, COMPONENT_DEFAULTS } from './game/ecs'
import { useTriggerStore, createDefaultRule } from './game/triggers'
import { useVNStore, createCharacter } from './game/vnStore'

const customShapeUtils = [PlayerShapeUtil, CollectibleShapeUtil]

function createHardcoreLevel(editor: Editor) {
  const store = useECS.getState()
  const trigStore = useTriggerStore.getState()

  // ── Helper to create geo + register ECS ──
  const geo = (x: number, y: number, w: number, h: number, color: TLDefaultColorStyle, comps?: any) => {
    editor.createShape({ type: 'geo', x, y, props: { w, h, fill: 'solid', color } })
    const shapes = editor.getCurrentPageShapes()
    const id = shapes[shapes.length - 1].id
    if (comps) store.setComponents(id, comps)
    return id
  }

  const coin = (x: number, y: number) => {
    editor.createShape({ type: COLLECTIBLE_TYPE, x, y })
  }

  // ════════════════════════════════════════════
  // SECTION 1: "The Gauntlet" — tight jumps
  // ════════════════════════════════════════════

  // Death pit floor (the entire bottom is deadly)
  geo(-300, 700, 4000, 40, 'red', {
    solid: COMPONENT_DEFAULTS.solid(),
    deadly: COMPONENT_DEFAULTS.deadly(),
  })

  // Starting platform
  geo(-200, 500, 180, 20, 'grey')

  // Narrow stepping stones over the pit — pixel-perfect jumps required
  geo(60, 480, 50, 15, 'light-blue')
  geo(180, 440, 45, 15, 'light-blue')
  geo(300, 400, 40, 15, 'light-blue')   // getting narrower
  geo(430, 370, 35, 15, 'light-blue')
  geo(540, 330, 35, 15, 'light-blue')

  // Reward coin on the hardest jump
  coin(545, 300)

  // ════════════════════════════════════════════
  // SECTION 2: "Saw Alley" — patrolling enemies
  // ════════════════════════════════════════════

  // Landing platform after gauntlet
  geo(640, 380, 200, 20, 'grey')

  // Saw blade 1 — horizontal patrol across the platform
  geo(660, 350, 25, 25, 'red', {
    deadly: COMPONENT_DEFAULTS.deadly(),
    patrol: { ax: 660, ay: 350, bx: 800, by: 350, speed: 3, progress: 0, direction: 1 },
    velocity: COMPONENT_DEFAULTS.velocity(),
  })

  // Narrow bridge with saw underneath
  geo(880, 380, 300, 12, 'light-blue')
  geo(920, 400, 20, 20, 'red', {
    deadly: COMPONENT_DEFAULTS.deadly(),
    patrol: { ax: 920, ay: 400, bx: 1130, by: 400, speed: 4, progress: 0, direction: 1 },
    velocity: COMPONENT_DEFAULTS.velocity(),
  })

  // Coins tempting you to slow down on the bridge
  coin(950, 350)
  coin(1020, 350)
  coin(1090, 350)

  // ════════════════════════════════════════════
  // SECTION 3: "The Tower" — vertical climb
  // ════════════════════════════════════════════

  // Walls forming a vertical shaft
  geo(1220, 100, 20, 600, 'grey')  // left wall
  geo(1500, 100, 20, 600, 'grey')  // right wall

  // Entry platform
  geo(1220, 500, 300, 20, 'grey')

  // Zigzag platforms going up — tight vertical spacing
  geo(1240, 440, 100, 15, 'light-blue')
  geo(1400, 380, 100, 15, 'light-blue')
  geo(1240, 320, 100, 15, 'light-blue')
  geo(1400, 260, 100, 15, 'light-blue')
  geo(1240, 200, 100, 15, 'light-blue')
  geo(1330, 130, 80, 15, 'light-blue')  // top platform — small

  // Vertical saw patrolling the center of the shaft
  geo(1360, 450, 20, 20, 'red', {
    deadly: COMPONENT_DEFAULTS.deadly(),
    patrol: { ax: 1360, ay: 450, bx: 1360, by: 150, speed: 2.5, progress: 0, direction: 1 },
    velocity: COMPONENT_DEFAULTS.velocity(),
  })

  // Coin at the very top
  coin(1360, 100)

  // ════════════════════════════════════════════
  // SECTION 4: "Fire Mage Gauntlet"
  // ════════════════════════════════════════════

  // Exit from tower top
  geo(1540, 130, 150, 15, 'light-blue')
  geo(1720, 180, 120, 15, 'light-blue')

  // Fire mage arena — wide platform
  geo(1880, 300, 500, 20, 'grey')

  // Fire mage perched on a pillar
  geo(2280, 180, 80, 120, 'grey')
  geo(2300, 155, 40, 30, 'orange', {
    shooter: { interval: 1500, lastShot: 0, speed: 300, arcHeight: 1.2 },
    deadly: COMPONENT_DEFAULTS.deadly(),
    velocity: COMPONENT_DEFAULTS.velocity(),
  })

  // Cover blocks you can hide behind
  geo(1950, 260, 40, 40, 'light-blue')
  geo(2150, 240, 40, 60, 'light-blue')

  // Pushable boulder for mobile cover
  geo(2000, 270, 50, 30, 'light-violet', {
    solid: COMPONENT_DEFAULTS.solid(),
    pushable: { friction: 0.92 },
    velocity: COMPONENT_DEFAULTS.velocity(),
    gravity: COMPONENT_DEFAULTS.gravity(),
  })

  // Coins scattered in the danger zone — above the cover
  coin(1980, 250)
  coin(2080, 250)
  coin(2200, 250)

  // ════════════════════════════════════════════
  // SECTION 5: "The Final Jump" — one-shot leap
  // ════════════════════════════════════════════

  // Gap after mage arena — long jump required
  geo(2500, 350, 30, 15, 'light-green')  // tiny launch pad
  // ... nothing for 200px ...
  geo(2730, 380, 30, 15, 'light-green')  // tiny landing pad

  // The last coin — floating in the middle of the gap
  coin(2615, 280)

  // Victory platform
  geo(2800, 400, 200, 20, 'grey')
  const victoryZoneId = geo(2850, 350, 100, 50, 'light-green')

  // ════════════════════════════════════════════
  // TRIGGER RULES
  // ════════════════════════════════════════════

  // Win condition — touch the victory zone
  trigStore.addRule({
    ...createDefaultRule(),
    name: '🏆 Victory!',
    once: true,
    when: { type: 'player_touches', targetId: victoryZoneId },
    conditions: [],
    actions: [
      { type: 'show_text', text: '🏆 YOU SURVIVED THE GAUNTLET! 🏆' },
      { type: 'play_sound', value: 'win' },
      { type: 'stop_game' },
    ],
  })

  // Death taunt
  trigStore.addRule({
    ...createDefaultRule(),
    name: '💀 Death Message',
    once: false,
    when: { type: 'player_dies' },
    conditions: [],
    actions: [
      { type: 'show_text', text: '💀 Try again...' },
    ],
  })

  // Score milestone
  trigStore.addRule({
    ...createDefaultRule(),
    name: '⭐ Halfway',
    once: true,
    when: { type: 'score_reached', threshold: 5 },
    conditions: [],
    actions: [
      { type: 'show_text', text: '⭐ 5 coins! Keep going!' },
    ],
  })
}

// ══════════════════════════════════════════════
// Demo VN — canvas-native (text shapes in frames)
// Canvas IS the story. No sync step. Readable at a glance.
// ══════════════════════════════════════════════

function createDemoVN(editor: Editor) {
  const vnStore = useVNStore.getState()
  const ecsStore = useECS.getState()

  // ── Characters (only data in vnStore) ──
  const narrator = createCharacter('Narrator', '#888888')
  const hero = createCharacter('Kael', '#4fc3f7')
  const stranger = createCharacter('Stranger', '#e94560')
  const sage = createCharacter('The Sage', '#a78bfa')
  vnStore.addCharacter(narrator)
  vnStore.addCharacter(hero)
  vnStore.addCharacter(stranger)
  vnStore.addCharacter(sage)

  // ── Helper: create a VN scene frame ──
  let _frameIdx = 0
  const makeFrame = (name: string, x: number, y: number): string => {
    const id = createShapeId(`vn-frame-${_frameIdx++}`)
    editor.createShape({ id, type: 'frame', x, y, props: { w: 500, h: 900, name } })
    ecsStore.setComponents(id as string, { vnScene: {} })
    return id as string
  }

  // Speaker → tldraw note color mapping
  const speakerColors: Record<string, string> = {
    [narrator.id]: 'grey',
    [hero.id]: 'light-blue',
    [stranger.id]: 'light-red',
    [sage.id]: 'light-violet',
  }

  // ── Helper: create a dialog note inside a frame ──
  let _noteIdx = 0
  const makeLine = (frameId: string, text: string, speakerId: string, yOffset: number) => {
    const speakerName = [narrator, hero, stranger, sage].find(c => c.id === speakerId)?.name ?? ''
    const prefix = speakerName ? `${speakerName}: ` : ''
    const id = createShapeId(`vn-note-${_noteIdx++}`)
    editor.createShape({
      id,
      type: 'note',
      x: 10,
      y: yOffset,
      parentId: frameId as any,
      props: {
        richText: toRichText(prefix + text),
        color: (speakerColors[speakerId] ?? 'yellow') as any,
        size: 's' as any,
        fontSizeAdjustment: -2,
      },
    })
    ecsStore.setComponents(id as string, { vnLine: { speakerId } })
  }

  // ── Helper: create an arrow with vnTransition between frames ──
  let _arrowIdx = 0
  const makeArrow = (fromId: string, toId: string, label?: string) => {
    const shapeId = createShapeId(`arrow-vn-${_arrowIdx++}`)

    editor.createShape({
      id: shapeId,
      type: 'arrow',
      props: {
        kind: 'elbow' as any,
        ...(label ? { richText: toRichText(label) } : {}),
      },
    })

    editor.createBinding({
      type: 'arrow', fromId: shapeId, toId: fromId as any,
      props: { terminal: 'start', normalizedAnchor: { x: 0.5, y: 0.5 }, isExact: false, isPrecise: false },
    })
    editor.createBinding({
      type: 'arrow', fromId: shapeId, toId: toId as any,
      props: { terminal: 'end', normalizedAnchor: { x: 0.5, y: 0.5 }, isExact: false, isPrecise: false },
    })

    ecsStore.setComponents(shapeId as string, {
      vnTransition: { label: label || undefined },
    })
  }

  // ── Scene frames (right of platformer, x: 3500) ──
  const bx = 3500, by = 0
  const f1 = makeFrame('Awakening',         bx,        by)
  const f2 = makeFrame('The Crossroads',     bx + 600,  by)
  const f3 = makeFrame('Trust the Stranger', bx + 1200, by - 300)
  const f4 = makeFrame('Go Alone',           bx + 1200, by + 300)
  const f5 = makeFrame('The Revelation',     bx + 1800, by)

  // ── Dialog lines (note shapes inside frames, y-sorted) ──
  // Scene 1: Awakening
  makeLine(f1, 'You awaken on cold stone. The air smells of ancient dust and forgotten magic.', narrator.id, 10)
  makeLine(f1, 'Where... am I? The last thing I remember is the light from the tower...', hero.id, 230)
  makeLine(f1, 'A figure emerges from the shadows, their cloak shimmering with an otherworldly glow.', narrator.id, 450)
  makeLine(f1, 'Finally awake. You\'ve been out for three days. The rift brought you here.', stranger.id, 670)

  // Scene 2: The Crossroads
  makeLine(f2, 'The path ahead splits. I know a shortcut through the Whispering Caves... but it\'s dangerous.', stranger.id, 10)
  makeLine(f2, 'How do I know I can trust you? I don\'t even know your name.', hero.id, 230)
  makeLine(f2, 'Names have power here. Call me what you will. The question is — do you follow, or walk alone?', stranger.id, 450)

  // Scene 3: Trust the Stranger
  makeLine(f3, 'Lead the way. But if this is a trap...', hero.id, 10)
  makeLine(f3, 'Brave choice. The caves will test your resolve, but you won\'t face them alone.', stranger.id, 230)
  makeLine(f3, 'The stranger smiles — the first genuine warmth you\'ve seen in this place.', narrator.id, 450)

  // Scene 4: Go Alone
  makeLine(f4, 'I\'ll find my own way. I didn\'t survive the rift just to follow a stranger into darkness.', hero.id, 10)
  makeLine(f4, 'Stubborn. I respect that. But the mountain path... it changes those who walk it alone.', stranger.id, 230)
  makeLine(f4, 'You walk into the bitter wind. Hours pass. Then — a light ahead, and an ancient voice...', narrator.id, 450)

  // Scene 5: The Revelation
  makeLine(f5, 'Both paths lead here, child. The rift didn\'t bring you by accident.', sage.id, 10)
  makeLine(f5, 'You... you know about the tower? About the light?', hero.id, 230)
  makeLine(f5, 'I built the tower. And now you must decide — seal the rift forever, or step through it again.', sage.id, 450)
  makeLine(f5, '[ End of Demo — To be continued... ]', narrator.id, 670)

  // ── Arrows (transitions between scenes) ──
  makeArrow(f1, f2)                                    // Scene 1 → 2 (auto-advance)
  makeArrow(f2, f3, 'Trust the stranger')              // Choice
  makeArrow(f2, f4, 'Go alone')                        // Choice
  makeArrow(f3, f5)                                    // Scene 3 → 5 (auto-advance)
  makeArrow(f4, f5)                                    // Scene 4 → 5 (auto-advance)
}

function App() {
  return (
    <div style={{ position: 'fixed', inset: 0 }}>
      <Tldraw
        shapeUtils={customShapeUtils}
        onMount={(editor: Editor) => {
          createHardcoreLevel(editor)
          createDemoVN(editor)
          createClickerScene(editor)
          // Land on the platformer, not the last scene created.
          editor.setCurrentPage(editor.getPages()[0].id)
          editor.user.updateUserPreferences({ isSnapMode: true })
          editor.zoomToFit()
        }}
      >
        <GameUI />
      </Tldraw>
    </div>
  )
}

export default App
