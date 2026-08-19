import type { Editor } from 'tldraw'
import type { PlayerShape, CollectibleShape } from './types'
import { PLAYER_TYPE, COLLECTIBLE_TYPE } from './types'

const GRAVITY = 0.6
const JUMP_FORCE = -11
const MOVE_SPEED = 4
const FRICTION = 0.85
const MAX_FALL_SPEED = 12

// Track pressed keys
const keys = new Set<string>()

export function setupInput() {
  window.addEventListener('keydown', (e) => {
    keys.add(e.code)
    // Prevent page scroll
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault()
    }
  })
  window.addEventListener('keyup', (e) => keys.delete(e.code))
}

interface AABB {
  x: number
  y: number
  w: number
  h: number
}

function rectsOverlap(a: AABB, b: AABB): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
}

export function tick(editor: Editor) {
  const players = editor.getCurrentPageShapes().filter(
    (s): s is PlayerShape => s.type === PLAYER_TYPE
  )
  if (players.length === 0) return

  const player = players[0]
  let { vx, vy, grounded, score, w, h } = player.props
  let { x, y } = player

  // --- Input ---
  if (keys.has('ArrowLeft') || keys.has('KeyA')) {
    vx = -MOVE_SPEED
  } else if (keys.has('ArrowRight') || keys.has('KeyD')) {
    vx = MOVE_SPEED
  } else {
    vx *= FRICTION
    if (Math.abs(vx) < 0.1) vx = 0
  }

  if ((keys.has('ArrowUp') || keys.has('KeyW') || keys.has('Space')) && grounded) {
    vy = JUMP_FORCE
    grounded = false
  }

  // --- Gravity ---
  vy += GRAVITY
  if (vy > MAX_FALL_SPEED) vy = MAX_FALL_SPEED

  // --- Move X then resolve ---
  x += vx

  // Get all geo shapes (platforms) — any built-in rectangular shape
  const platforms = editor.getCurrentPageShapes().filter(
    (s) => s.type === 'geo' || s.type === 'frame'
  )

  const playerBox: AABB = { x, y, w, h }

  for (const plat of platforms) {
    const bounds = editor.getShapeGeometry(plat).bounds
    const platBox: AABB = {
      x: plat.x,
      y: plat.y,
      w: bounds.width,
      h: bounds.height,
    }

    if (rectsOverlap({ ...playerBox, x }, platBox)) {
      if (vx > 0) {
        x = platBox.x - w
      } else if (vx < 0) {
        x = platBox.x + platBox.w
      }
      vx = 0
    }
  }

  // --- Move Y then resolve ---
  y += vy
  grounded = false

  for (const plat of platforms) {
    const bounds = editor.getShapeGeometry(plat).bounds
    const platBox: AABB = {
      x: plat.x,
      y: plat.y,
      w: bounds.width,
      h: bounds.height,
    }

    if (rectsOverlap({ x, y, w, h }, platBox)) {
      if (vy > 0) {
        y = platBox.y - h
        grounded = true
      } else if (vy < 0) {
        y = platBox.y + platBox.h
      }
      vy = 0
    }
  }

  // --- Collectibles ---
  const collectibles = editor.getCurrentPageShapes().filter(
    (s): s is CollectibleShape => s.type === COLLECTIBLE_TYPE && !s.props.collected
  )

  for (const coin of collectibles) {
    const coinBox: AABB = {
      x: coin.x,
      y: coin.y,
      w: coin.props.w,
      h: coin.props.h,
    }
    if (rectsOverlap({ x, y, w, h }, coinBox)) {
      editor.updateShape({ id: coin.id, type: COLLECTIBLE_TYPE, props: { collected: true } })
      score += 1
    }
  }

  // --- Respawn if fallen ---
  if (y > 2000) {
    x = 100
    y = 0
    vx = 0
    vy = 0
  }

  // --- Update player ---
  editor.updateShape({
    id: player.id,
    type: PLAYER_TYPE,
    x,
    y,
    props: { vx, vy, grounded, score, w, h },
  })
}
