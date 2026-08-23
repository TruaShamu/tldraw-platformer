import { useState, useEffect, useRef } from 'react'
import { useVNStore } from './vnStore'
import { useSpriteStore } from './spriteStore'
import {
  getCurrentLineInfo, getCurrentSceneInfo, getAvailableTransitions,
  advanceVN, selectVNChoice, stopVN,
} from './vnSystem'
import type { VNTransitionInfo } from './vnSystem'

// ──────────────────────────────────────────────
// VN Overlay — Pure renderer
// Reads current scene + line from vnSystem (canvas-derived).
// Typewriter is local component state driven by elapsed time.
// ──────────────────────────────────────────────

const TYPEWRITER_CHARS_PER_SEC = 40

export function VNOverlay() {
  const runtime = useVNStore((s) => s.runtime)
  const characters = useVNStore((s) => s.characters)
  const sprites = useSpriteStore((s) => s.sprites)

  // Typewriter state — local, time-based
  const [displayedText, setDisplayedText] = useState('')
  const [typewriterDone, setTypewriterDone] = useState(false)
  const typewriterRef = useRef<{ startTime: number; fullText: string } | null>(null)
  const rafRef = useRef<number>(0)

  const lineInfo = runtime.status === 'line' || runtime.status === 'choice' ? getCurrentLineInfo() : null
  const sceneInfo = runtime.status !== 'idle' ? getCurrentSceneInfo() : null
  const lineIndex = runtime.status === 'line' || runtime.status === 'choice' ? runtime.lineIndex : 0

  // Reset typewriter when line changes
  useEffect(() => {
    if (!lineInfo) {
      setDisplayedText('')
      setTypewriterDone(true)
      return
    }

    typewriterRef.current = { startTime: performance.now(), fullText: lineInfo.text }
    setDisplayedText('')
    setTypewriterDone(false)

    const tick = () => {
      const tw = typewriterRef.current
      if (!tw) return

      const elapsed = (performance.now() - tw.startTime) / 1000
      const chars = Math.floor(elapsed * TYPEWRITER_CHARS_PER_SEC)

      if (chars >= tw.fullText.length) {
        setDisplayedText(tw.fullText)
        setTypewriterDone(true)
      } else {
        setDisplayedText(tw.fullText.slice(0, chars))
        rafRef.current = requestAnimationFrame(tick)
      }
    }

    rafRef.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafRef.current)
  }, [lineInfo?.shapeId, lineIndex])

  // Handle click — finish typewriter or advance
  const handleClick = () => {
    if (runtime.status === 'choice') return

    if (runtime.status === 'finished') {
      stopVN()
      return
    }

    if (!typewriterDone) {
      // Finish typewriter instantly
      cancelAnimationFrame(rafRef.current)
      const tw = typewriterRef.current
      if (tw) {
        setDisplayedText(tw.fullText)
        setTypewriterDone(true)
      }
      return
    }

    advanceVN()
  }

  if (runtime.status === 'idle') return null

  // Show "— End —" when finished
  if (runtime.status === 'finished') {
    return (
      <div style={overlayStyle} onClick={handleClick}>
        <div style={bgGradientStyle} />
        <div style={{
          position: 'relative', zIndex: 3001,
          margin: '0 auto', textAlign: 'center',
          color: '#888', fontSize: 16, fontStyle: 'italic',
          display: 'flex', flexDirection: 'column', alignItems: 'center',
          justifyContent: 'center', height: '100%',
        }}>
          — End —
          <div style={{ fontSize: 12, marginTop: 8 }}>Click to exit</div>
        </div>
      </div>
    )
  }

  if (!lineInfo || !sceneInfo) return null

  const speaker = characters.find((c) => c.id === lineInfo.speakerId)
  const bgUrl = sceneInfo.bgSpriteKey ? sprites[sceneInfo.bgSpriteKey] : null
  const portraitUrl = speaker?.spriteKey ? sprites[speaker.spriteKey] : null

  // Get available choices (filtered by conditions, ordered by y-position)
  const availableChoices: VNTransitionInfo[] = runtime.status === 'choice'
    ? getAvailableTransitions(sceneInfo)
    : []

  return (
    <div style={overlayStyle} onClick={handleClick}>
      {/* Background */}
      {bgUrl ? (
        <div style={{
          position: 'absolute', inset: 0,
          backgroundImage: `url(${bgUrl})`,
          backgroundSize: 'cover', backgroundPosition: 'center',
          filter: 'brightness(0.7)',
        }} />
      ) : (
        <div style={bgGradientStyle} />
      )}

      {/* Character portrait */}
      {portraitUrl && (
        <div style={{
          position: 'absolute', bottom: 220, left: '50%',
          transform: 'translateX(-50%)', zIndex: 3001,
        }}>
          <img
            src={portraitUrl} alt={speaker?.name ?? ''}
            style={{
              height: Math.min(window.innerHeight * 0.5, 400),
              objectFit: 'contain',
              filter: 'drop-shadow(0 4px 20px rgba(0,0,0,0.5))',
            }}
          />
        </div>
      )}

      {/* Choice buttons — uses filtered index, matching availableChoices */}
      {runtime.status === 'choice' && availableChoices.length > 0 && (
        <div style={{
          position: 'absolute', top: '30%', left: '50%',
          transform: 'translateX(-50%)', zIndex: 3002,
          display: 'flex', flexDirection: 'column', gap: 12, minWidth: 300,
        }}>
          {availableChoices.map((choice, i) => (
            <button
              key={choice.arrowShapeId}
              onClick={(e) => { e.stopPropagation(); selectVNChoice(i) }}
              style={choiceBtnStyle}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'rgba(233, 69, 96, 0.7)'
                e.currentTarget.style.borderColor = '#e94560'
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'rgba(15, 52, 96, 0.85)'
                e.currentTarget.style.borderColor = 'rgba(255,255,255,0.3)'
              }}
            >
              {choice.label}
            </button>
          ))}
        </div>
      )}

      {/* Dialog box */}
      <div style={dialogBoxStyle}>
        {/* Speaker name tag */}
        {speaker && (
          <div style={{
            position: 'absolute', top: -16, left: 20,
            background: speaker.color, color: '#fff',
            padding: '4px 16px', borderRadius: 6,
            fontSize: 14, fontWeight: 'bold', letterSpacing: 0.5,
            boxShadow: `0 2px 8px ${speaker.color}40`,
          }}>
            {speaker.name}
          </div>
        )}

        {/* Narrator label */}
        {!speaker && lineInfo.speakerId === '' && (
          <div style={{
            position: 'absolute', top: -16, left: 20,
            background: '#555', color: '#ddd',
            padding: '4px 16px', borderRadius: 6,
            fontSize: 13, fontStyle: 'italic',
          }}>
            Narrator
          </div>
        )}

        {/* Dialog text */}
        <div style={{
          color: '#e8e8e8', fontSize: 18, lineHeight: 1.6,
          marginTop: speaker ? 8 : 0, minHeight: 60,
        }}>
          {displayedText}
          {!typewriterDone && (
            <span style={{ opacity: 0.5, animation: 'blink 0.5s infinite' }}>▌</span>
          )}
        </div>

        {/* Click to continue */}
        {typewriterDone && runtime.status !== 'choice' && (
          <div style={{
            position: 'absolute', bottom: 10, right: 20,
            color: 'rgba(255,255,255,0.4)', fontSize: 12, fontStyle: 'italic',
          }}>
            Click to continue ▸
          </div>
        )}
      </div>

      <style>{`@keyframes blink { 0%, 50% { opacity: 1; } 51%, 100% { opacity: 0; } }`}</style>
    </div>
  )
}

// ── Styles ──

const overlayStyle: React.CSSProperties = {
  position: 'fixed', inset: 0, zIndex: 3000,
  display: 'flex', flexDirection: 'column', justifyContent: 'flex-end',
  fontFamily: "'Segoe UI', sans-serif", cursor: 'pointer', userSelect: 'none',
}

const bgGradientStyle: React.CSSProperties = {
  position: 'absolute', inset: 0,
  background: 'linear-gradient(180deg, #1a1a2e 0%, #16213e 50%, #0f3460 100%)',
}

const dialogBoxStyle: React.CSSProperties = {
  position: 'relative', zIndex: 3001,
  margin: '0 auto 40px', width: 'min(90%, 800px)', minHeight: 140,
  background: 'rgba(10, 10, 30, 0.85)', borderRadius: 12,
  border: '1px solid rgba(255,255,255,0.1)',
  padding: '20px 28px', backdropFilter: 'blur(12px)',
  boxShadow: '0 8px 32px rgba(0,0,0,0.4)',
}

const choiceBtnStyle: React.CSSProperties = {
  background: 'rgba(15, 52, 96, 0.85)',
  border: '2px solid rgba(255,255,255,0.3)',
  color: '#fff', padding: '14px 24px', borderRadius: 8,
  fontSize: 16, fontFamily: "'Segoe UI', sans-serif",
  cursor: 'pointer', textAlign: 'left', transition: 'all 0.15s',
  backdropFilter: 'blur(8px)',
}
