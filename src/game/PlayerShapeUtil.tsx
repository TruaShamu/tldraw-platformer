import { HTMLContainer, Rectangle2d, ShapeUtil } from 'tldraw'
import type { Geometry2d } from 'tldraw'
import type { PlayerShape } from './types'
import { PLAYER_TYPE, playerProps } from './types'
import { useSpriteStore } from './spriteStore'
import { useECS } from './ecs'

function PlayerComponent({ shape }: { shape: PlayerShape }) {
  const spriteKey = useECS((s) => s.entities[shape.id]?.sprite?.key)
  const flipWithVel = useECS((s) => s.entities[shape.id]?.sprite?.flipWithVelocity ?? true)
  const spriteUrl = useSpriteStore((s) => spriteKey ? s.sprites[spriteKey] : undefined)
  const { w, h, vx } = shape.props
  const flipX = flipWithVel && vx < -0.1 ? 'scaleX(-1)' : ''

  return (
    <HTMLContainer
      style={{
        width: w,
        height: h,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        pointerEvents: 'none',
      }}
    >
      {spriteUrl ? (
        <img
          src={spriteUrl}
          alt=""
          style={{
            width: w,
            height: h,
            objectFit: 'contain',
            imageRendering: 'pixelated',
            transform: flipX,
          }}
        />
      ) : (
        <svg width={w} height={h} viewBox="0 0 30 30" style={{ transform: flipX }}>
          <rect x="3" y="3" width="24" height="24" rx="4" fill="#1a1a2e" stroke="#e94560" strokeWidth="2" />
          <rect x="9" y="10" width="4" height="5" rx="1" fill="#e94560" />
          <rect x="17" y="10" width="4" height="5" rx="1" fill="#e94560" />
          <rect x="11" y="20" width="8" height="2" rx="1" fill="#e94560" />
        </svg>
      )}
    </HTMLContainer>
  )
}

export class PlayerShapeUtil extends ShapeUtil<PlayerShape> {
  static override type = PLAYER_TYPE as string
  static override props = playerProps

  getDefaultProps(): PlayerShape['props'] {
    return { w: 30, h: 30, vx: 0, vy: 0, grounded: false, score: 0 }
  }

  getGeometry(shape: PlayerShape): Geometry2d {
    return new Rectangle2d({
      width: shape.props.w,
      height: shape.props.h,
      isFilled: true,
    })
  }

  component(shape: PlayerShape) {
    return <PlayerComponent shape={shape} />
  }

  getIndicatorPath(shape: PlayerShape) {
    const path = new Path2D()
    path.roundRect(0, 0, shape.props.w, shape.props.h, 4)
    return path
  }

  override canResize() { return false }
  override canEdit() { return false }
  override canBind() { return false }
  override hideSelectionBoundsFg() { return true }
  override hideSelectionBoundsBg() { return true }
}
