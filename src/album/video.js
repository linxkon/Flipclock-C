// Preload a decoded frame for the fade. Only the visible slide starts playback.
export function createVideo() {
  const video = document.createElement('video')
  video.muted = video.defaultMuted = true
  video.loop = video.playsInline = true
  video.preload = 'auto'
  video.disablePictureInPicture = true
  // Some WebKit decoders report playback but stay at time zero after preload.
  // Seek just inside the first frame only if the playhead never advanced.
  video.addEventListener(
    'playing',
    () => {
      setTimeout(() => {
        if (video.isConnected && !video.paused && video.currentTime === 0 && video.seekable.length)
          video.currentTime = 0.001
      }, 300)
    },
    { once: true },
  )
  return video
}

export function loadVideo(video, url) {
  return new Promise((resolve, reject) => {
    function finish() {
      clearTimeout(timer)
      video.onloadeddata = video.onerror = video.onemptied = null
      if (video.readyState >= 2 && video.videoWidth && video.videoHeight) resolve()
      else reject(Error('Cannot decode video'))
    }
    const timer = setTimeout(finish, 15000)
    video.onloadeddata = video.onerror = video.onemptied = finish
    video.src = url
  })
}

export function unloadVideo(video) {
  video.pause()
  video.removeAttribute('src')
  video.load()
}

export async function videoPreview(blob) {
  const video = createVideo()
  const url = URL.createObjectURL(blob)
  try {
    await loadVideo(video, url)
    const { videoWidth: width, videoHeight: height } = video
    // Keep the whole frame for focus editing. The strip crops it in CSS.
    const scale = Math.min(1, 480 / Math.max(width, height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height)
    const thumb = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.84))
    if (!thumb) throw Error('Cannot create video preview')
    return { thumb, pixels: width * height }
  } finally {
    unloadVideo(video)
    URL.revokeObjectURL(url)
  }
}
