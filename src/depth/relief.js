import {
  WebGLRenderer,
  Scene,
  Camera,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  CanvasTexture,
  DataTexture,
  LinearFilter,
  Vector4,
  Vector2,
} from 'three'
import { projection } from './shader.js'

export function depthTexture(map) {
  const tex = new DataTexture(map.data, map.width, map.height)
  tex.minFilter = tex.magFilter = LinearFilter
  tex.needsUpdate = true
  return tex
}

// Keep CSS zoom, blur, overscan and opacity on the same parent as the photo.
// Reproject only while the pointer offset changes. At rest the DOM image
// remains available at full resolution, including after WebGL context loss.
export class Relief {
  canvas = document.createElement('canvas')
  shift = new Vector2()
  init() {
    const canvas = this.canvas
    canvas.className = 'relief'
    const context = canvas.getContext('webgl2', {
      alpha: false,
      depth: false,
      antialias: false,
      powerPreference: 'low-power',
    })
    if (!context) throw Error()
    canvas.addEventListener('webglcontextlost', () => {
      this.failed = true
      this.clear()
    })
    const renderer = (this.renderer = new WebGLRenderer({ canvas, context }))
    renderer.debug.onShaderError = () => {
      this.failed = true
    }
    const uniforms = (this.u = {
      depthField: { value: null },
      base: { value: null },
      photoRect: { value: new Vector4() },
      displacement: { value: this.shift },
    })
    const mesh = new Mesh(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({
        uniforms,
        depthWrite: false,
        depthTest: false,
        vertexShader: `varying vec2 st;
        void main(){st=vec2(uv.x,1.-uv.y);gl_Position=vec4(position.xy,0.,1.);}`,
        fragmentShader:
          projection +
          `
        varying vec2 st;
        uniform sampler2D base;
        void main(){
          vec2 p=(sceneUV(st)-photoRect.xy)/photoRect.zw;
          gl_FragColor=vec4(texture2D(base,p).rgb,1.);
        }`,
      }),
    )
    mesh.frustumCulled = false
    this.scene = new Scene()
    this.scene.add(mesh)
    this.camera = new Camera()
  }
  clear() {
    this.canvas.remove()
    this.shift.set(0, 0)
    this.paper = null
    if (this.u) {
      for (const name of ['base', 'depthField']) {
        this.u[name].value?.dispose()
        this.u[name].value = null
      }
      if (!this.failed) this.renderer.setSize(1, 1, false)
    }
  }
  update(g, view, q, mx, my) {
    if (this.failed) return
    const { paper, crop } = g
    try {
      if (this.paper && paper !== this.paper && this.canvas.isConnected && g.transition) {
        // Freeze the departing surface before moving the shared canvas.
        const still = this.canvas.cloneNode(false)
        this.renderer.render(this.scene, this.camera)
        still.getContext('2d')?.drawImage(this.canvas, 0, 0)
        this.canvas.before(still)
      }
    } catch {
      this.clear()
    }
    if (!paper || !view || !q || view.map.confidence < 0.08 || Math.abs(mx) + Math.abs(my) < 0.002) {
      if (this.paper) this.clear()
      return
    }
    try {
      if (!this.renderer) this.init()
      const u = this.u
      const key = [crop.x, crop.y, crop.w, crop.h, innerWidth, innerHeight, devicePixelRatio, q].join(
        ',',
      )
      if (this.paper !== paper || this.key !== key) {
        this.clear()
        this.paper = paper
        this.key = key
        const ratio = Math.min(
          devicePixelRatio,
          2,
          Math.sqrt((q === 1 ? 3200000 : 6000000) / (innerWidth * innerHeight)),
          4096 / Math.max(innerWidth, innerHeight),
        )
        const source = document.createElement('canvas')
        source.width = Math.max(1, Math.round(innerWidth * ratio))
        source.height = Math.max(1, Math.round(innerHeight * ratio))
        const ctx = source.getContext('2d', { alpha: false })
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(paper, crop.x, crop.y, crop.w, crop.h, 0, 0, source.width, source.height)
        this.renderer.setSize(source.width, source.height, false)
        const photo = (u.base.value = new CanvasTexture(source))
        photo.flipY = false
        photo.generateMipmaps = false
        photo.minFilter = LinearFilter
        u.depthField.value = depthTexture(view.map)
        u.photoRect.value.set(
          crop.x / paper.naturalWidth,
          crop.y / paper.naturalHeight,
          crop.w / paper.naturalWidth,
          crop.h / paper.naturalHeight,
        )
        paper.after(this.canvas)
      }
      this.shift.set(
        (mx * 8 * u.photoRect.value.z) / innerWidth,
        (my * 8 * u.photoRect.value.w) / innerHeight,
      )
      this.renderer.render(this.scene, this.camera)
      if (this.failed) this.clear()
    } catch {
      this.failed = true
      this.clear()
    }
  }
}
