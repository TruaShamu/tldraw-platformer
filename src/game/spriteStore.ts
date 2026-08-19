import { create } from 'zustand'

interface SpriteLibrary {
  sprites: Record<string, string>  // key → dataUrl
  addSprite: (key: string, dataUrl: string) => void
  removeSprite: (key: string) => void
  renameSprite: (oldKey: string, newKey: string) => void
}

export const useSpriteStore = create<SpriteLibrary>((set, get) => ({
  sprites: {},

  addSprite: (key, dataUrl) =>
    set((s) => ({ sprites: { ...s.sprites, [key]: dataUrl } })),

  removeSprite: (key) =>
    set((s) => {
      const { [key]: _, ...rest } = s.sprites
      return { sprites: rest }
    }),

  renameSprite: (oldKey, newKey) =>
    set((s) => {
      const url = s.sprites[oldKey]
      if (!url) return s
      const { [oldKey]: _, ...rest } = s.sprites
      return { sprites: { ...rest, [newKey]: url } }
    }),
}))

export function loadImageAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}
