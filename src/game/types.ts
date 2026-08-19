import type { TLShape } from 'tldraw'
import { T } from 'tldraw'
import type { RecordProps } from '@tldraw/tlschema'

// --- Player Shape ---
export const PLAYER_TYPE = 'player' as const

declare module 'tldraw' {
  interface TLGlobalShapePropsMap {
    [PLAYER_TYPE]: {
      w: number
      h: number
      vx: number
      vy: number
      grounded: boolean
      score: number
    }
    [COLLECTIBLE_TYPE]: {
      w: number
      h: number
      collected: boolean
    }
  }
}

export type PlayerShape = TLShape<typeof PLAYER_TYPE>

export const playerProps: RecordProps<PlayerShape> = {
  w: T.number,
  h: T.number,
  vx: T.number,
  vy: T.number,
  grounded: T.boolean,
  score: T.number,
}

// --- Collectible Shape ---
export const COLLECTIBLE_TYPE = 'collectible' as const

export type CollectibleShape = TLShape<typeof COLLECTIBLE_TYPE>

export const collectibleProps: RecordProps<CollectibleShape> = {
  w: T.number,
  h: T.number,
  collected: T.boolean,
}
