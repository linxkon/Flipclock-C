import { copies } from './copies.js'

self.onmessage = async ({ data: { blob, w, h } }) => {
  let image
  try {
    image = await createImageBitmap(blob)
    self.postMessage(
      await copies(
        image,
        w,
        h,
        () => new OffscreenCanvas(1, 1),
        (canvas, type, quality) => canvas.convertToBlob({ type, quality }),
      ),
    )
  } catch {
    self.postMessage(null)
  } finally {
    image?.close()
  }
}
