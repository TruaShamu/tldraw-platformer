import { HTMLContainer, Rectangle2d, ShapeUtil } from 'tldraw'
import type { Geometry2d } from 'tldraw'
import type { CollectibleShape } from './types'
import { COLLECTIBLE_TYPE, collectibleProps } from './types'
import { useSpriteStore } from './spriteStore'
import { useECS } from './ecs'

function CollectibleComponent({ shape }: { shape: CollectibleShape }) {
  const spriteKey = useECS((s) => s.entities[shape.id]?.sprite?.key)
  const spriteUrl = useSpriteStore((s) => spriteKey ? s.sprites[spriteKey] : undefined)
  const collected = useECS((s) => s.entities[shape.id]?.collectible?.collected ?? shape.props.collected)

  if (collected) return null

  return (
    <HTMLContainer
      style={{
        width: shape.props.w,
        height: shape.props.h,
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
            width: shape.props.w,
            height: shape.props.h,
            objectFit: 'contain',
            imageRendering: 'pixelated',
          }}
        />
      ) : (
        <svg width={shape.props.w} height={shape.props.h} viewBox="0 0 20 20">
          <polygon
            points="10,0 13,7 20,7 14,12 16,20 10,15 4,20 6,12 0,7 7,7"
            fill="#ffd700"
            stroke="#e6a800"
            strokeWidth="1"
          />
        </svg>
      )}
    </HTMLContainer>
  )
}

export class CollectibleShapeUtil extends ShapeUtil<CollectibleShape> {
  static override type = COLLECTIBLE_TYPE as string
  static override props = collectibleProps

  getDefaultProps(): CollectibleShape['props'] {
    return { w: 20, h: 20, collected: false }
  }

  getGeometry(shape: CollectibleShape): Geometry2d {
    return new Rectangle2d({
      width: shape.props.w,
      height: shape.props.h,
      isFilled: true,
    })
  }

  component(shape: CollectibleShape) {
    return <CollectibleComponent shape={shape} />
  }

  getIndicatorPath(shape: CollectibleShape) {
    const path = new Path2D()
    path.rect(0, 0, shape.props.w, shape.props.h)
    return path
  }

  override canResize() { return false }
  override canEdit() { return false }
}
