// Both import paths preserve the original and use the same crop/pixel limits.
export async function copies(image, w, h, makeCanvas, encode) {
  const width = image.naturalWidth || image.width
  const height = image.naturalHeight || image.height
  const scale = Math.min(
    Math.max(w / width, h / height),
    Math.sqrt(Math.min(w * h * 2, 12000000) / (width * height)),
    8192 / Math.max(width, height),
  )
  let pixels = width * height,
    display,
    thumb
  const canvas = makeCanvas()
  try {
    if (scale < 1) {
      canvas.width = Math.max(1, Math.round(width * scale))
      canvas.height = Math.max(1, Math.round(height * scale))
      const ctx = canvas.getContext('2d')
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
      display = await encode(canvas, 'image/webp', 0.9)
      if (display) pixels = canvas.width * canvas.height
    }
    const side = Math.min(width, height)
    canvas.width = canvas.height = 128
    canvas
      .getContext('2d')
      .drawImage(image, (width - side) / 2, (height - side) / 2, side, side, 0, 0, 128, 128)
    thumb = await encode(canvas, 'image/jpeg', 0.8)
  } finally {
    canvas.width = canvas.height = 0
  }
  return { display, thumb, pixels }
}
