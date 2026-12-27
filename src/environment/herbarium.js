import atlasUrl from '../assets/herbarium.png'

// Coordinates of the sixteen isolated specimens in the original RGBA file.
// Each tile includes an empty border for filtering through the mip pyramid.
const rects = [
  [24, 6, 287, 299],
  [325, 11, 297, 292],
  [632, 5, 299, 299],
  [952, 5, 280, 299],
  [60, 321, 209, 301],
  [362, 320, 220, 303],
  [683, 314, 205, 308],
  [986, 315, 218, 307],
  [7, 629, 310, 289],
  [320, 630, 304, 291],
  [637, 629, 292, 292],
  [933, 629, 315, 290],
  [58, 934, 225, 314],
  [376, 933, 182, 315],
  [657, 934, 243, 313],
  [934, 935, 316, 309],
]
export const cell = 384
let art
// A stale decode may finish after the user has already left this mode.
export function releaseHerbarium() {
  if (!art) return
  for (const c of art.mips ?? [art.canvas]) c.width = c.height = 1
  art = null
}
export function herbarium() {
  if (art) return art
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = cell * 4
  const ctx = canvas.getContext('2d')
  const img = new Image()
  art = { canvas, ready: false }
  img.onload = () => {
    if (art?.canvas !== canvas) return
    for (const [i, [x, y, w, h]] of rects.entries()) {
      ctx.drawImage(
        img,
        x - 1,
        y - 1,
        w + 2,
        h + 2,
        (i % 4) * cell + (cell - w - 2) / 2,
        Math.floor(i / 4) * cell + Math.floor((cell - h - 2) / 2),
        w + 2,
        h + 2,
      )
    }
    art.mips = [canvas]
    for (let n = 1; n <= 4; n++) {
      const target = document.createElement('canvas')
      target.width = target.height = (cell * 4) >> n
      const c = target.getContext('2d')
      c.imageSmoothingQuality = 'high'
      c.drawImage(art.mips[n - 1], 0, 0, target.width, target.height)
      art.mips.push(target)
    }
    art.ready = true
  }
  img.src = atlasUrl
  return art
}
