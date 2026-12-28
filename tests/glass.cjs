const assert = require('node:assert/strict')

// Execute the shipping shaders, with one 256px square plate over a known
// 512px image. A control run sets the index of refraction to air.
module.exports = async function checkGlass(page) {
  const { glassVertex, glassFragment } = await import('../src/environment/glassShader.js')
  const result = await page.evaluate(
    ([vert, frag]) => {
      const c = document.createElement('canvas')
      c.width = c.height = 256
      const gl = c.getContext('webgl2', { antialias: false })
      function texture(unit, n, fill) {
        gl.activeTexture(gl.TEXTURE0 + unit)
        gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
        const bytes = new Uint8Array(n * n * 4)
        for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) bytes.set(fill(i, j), 4 * (j * n + i))
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          unit ? gl.RGBA8 : gl.SRGB8_ALPHA8,
          n,
          n,
          0,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          bytes,
        )
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
        gl.generateMipmap(gl.TEXTURE_2D)
      }
      texture(0, 512, (x, y) => [
        x >= 256 ? 208 : 18,
        x >= 138 && x < 150 ? 238 : 0,
        y < 256 ? 154 : 12,
        255,
      ])
      texture(1, 1, () => [255, 0, 0, 0])
      function run(f) {
        const prog = gl.createProgram()
        const attach = (type, code) => {
          const shader = gl.createShader(type)
          gl.shaderSource(shader, code)
          gl.compileShader(shader)
          if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader))
          gl.attachShader(prog, shader)
        }
        attach(
          gl.VERTEX_SHADER,
          `#version 300 es
        #define varying out
        #define uv (vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2)))
      ` + vert,
        )
        attach(
          gl.FRAGMENT_SHADER,
          `#version 300 es
        precision highp float;
        #define varying in
        #define texture2D texture
        out vec4 displayColour;
        #define gl_FragColor displayColour
      ` + f,
        )
        gl.linkProgram(prog)
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(prog))
        gl.useProgram(prog)
        const u = (name) => gl.getUniformLocation(prog, name)
        gl.uniform2f(u('screen'), 512, 512)
        gl.uniform2f(u('atlas'), 256, 256)
        gl.uniform2f(u('origin'), 128, 128)
        gl.uniform3f(u('plates[0]'), 0, 0, 256)
        gl.uniform3f(u('crop'), 0, 0, 1)
        gl.uniform3f(u('emission'), 1, 0.4, 0)
        gl.uniform1i(u('contacts'), 1)
        gl.uniform1i(u('tier'), 2)
        gl.uniform1f(u('renderScale'), 1)
        gl.uniform1f(u('dissolve'), 1)
        gl.uniform1f(u('tint'), 0.29)
        gl.uniform1f(u('shoulder'), 0.72)
        gl.uniform1f(u('enhanced'), 1)
        gl.uniform1f(u('glassEnhance'), 1)
        gl.uniform1f(u('exposure'), 1)
        gl.uniform1f(u('density'), 1)
        const draw = () => {
          gl.clear(gl.COLOR_BUFFER_BIT)
          gl.drawArraysInstanced(gl.TRIANGLES, 0, 3, 1)
        }
        const pixel = (x, y) => {
          const p = new Uint8Array(4)
          gl.readPixels(x, 255 - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, p)
          return [...p]
        }
        draw()
        const data = {
          corner: pixel(0, 0),
          left: pixel(64, 90),
          right: pixel(192, 90),
          middle: pixel(126, 90),
          stripe: [1, 2, 3, 4].map((x) => pixel(x, 100)[1]),
        }
        gl.uniform3f(u('cursor'), 192, 218, 1)
        draw()
        data.hover = pixel(64, 90)
        data.far = pixel(216, 215)
        gl.uniform3f(u('cursor'), 0, 0, 0)
        draw()
        data.unlit = pixel(216, 215)
        gl.uniform1f(u('contactGain'), 1)
        draw()
        data.lit = pixel(64, 90)
        gl.uniform1f(u('contactGain'), 0)
        gl.uniform1f(u('tint'), 0.85)
        draw()
        data.dark = pixel(192, 90)
        gl.uniform1f(u('sourceTrust'), 1)
        gl.uniform1f(u('powerKey'), 1)
        gl.uniform1f(u('cloudActive'), 1)
        gl.uniform1i(u('cloudField'), 1)
        gl.uniform3f(u('sunlight'), 1, 0.86, 0.72)
        gl.uniform2f(u('lightAt'), 0.2, 0.45)
        data.rim = [1, 0.15].map((solar) => {
          gl.uniform1f(u('solar'), solar)
          draw()
          return pixel(3, 102)[0]
        })
        return data
      }
      const normal = run(frag)
      const air = run(frag.replace(/const float eta=[0-9.]+;/, 'const float eta=1.;'))
      return { normal, air }
    },
    [glassVertex, glassFragment],
  )
  const { normal: n, air } = result
  assert(n.corner[3] === 0 && n.left[3] === 255)
  assert(
    n.right[0] > n.middle[0] + 12 && n.middle[0] > n.left[0] + 12,
    'frosted step must spread across centre',
  )
  assert(n.dark[0] < n.right[0] * 0.6, 'plate depth must attenuate transmission')
  assert(n.lit[0] > n.left[0] + 28, 'local illumination absent')
  assert(n.hover[0] > n.left[0] + 16, 'cursor must illuminate nearby glass')
  assert(Math.abs(n.far[0] - n.unlit[0]) < 12, 'cursor must remain local')
  assert(n.rim[0] > n.rim[1] + 5 && n.rim[1] > 0, JSON.stringify(n.rim))
  const contrast = Math.max(...n.stripe.map((value, i) => value - air.stripe[i]))
  assert(contrast > 25, JSON.stringify(result))
  console.log('Glass refraction, mask, frost, tint and light OK', contrast)
}
