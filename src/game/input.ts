// ──────────────────────────────────────────────
// Keyboard input tracking
//
// Extracted from systems.ts so space packs can read input without owning the
// listeners. This is the keyboard InputModel; a pointer model would add its own
// tracker alongside it.
// ──────────────────────────────────────────────

const keys = new Set<string>()
let inputSetup = false

const PREVENT_DEFAULT_CODES = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']

export function setupInput() {
  if (inputSetup) return
  inputSetup = true
  window.addEventListener('keydown', (e) => {
    keys.add(e.code)
    if (PREVENT_DEFAULT_CODES.includes(e.code)) {
      e.preventDefault()
    }
  })
  window.addEventListener('keyup', (e) => keys.delete(e.code))
}

export function isKeyDown(...codes: string[]): boolean {
  return codes.some((code) => keys.has(code))
}

/** Clears held keys, so a key held while a run ends does not leak into the next. */
export function clearHeldKeys() {
  keys.clear()
}
