// Render the production rain fragment shader over a known four-colour field.
// WebGL reads from the lower left. Lens textures store row zero at the top.
const assert = require('node:assert/strict')
module.exports = async function checkLens(page) {
  const { fragmentShader } = await import('../src/environment/material.js')
  const render = (code, solar = null, enhanced = true, sunlight = [1, 0.9, 0.75], power = 1) =>
    page.evaluate(
      ([fragment, solar, enhanced, sunlight, power]) => {
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = 128
        const gl = canvas.getContext('webgl2')
        const program = gl.createProgram()
        const compile = (type, text) => {
          const obj = gl.createShader(type)
          gl.shaderSource(obj, text)
          gl.compileShader(obj)
          if (!gl.getShaderParameter(obj, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(obj))
          gl.attachShader(program, obj)
        }
        compile(
          gl.VERTEX_SHADER,
          `#version 300 es
      out vec2 vUv,sampleAt,vShape;
      out vec4 vLook,vClip;
      out float vDepth,vSize;
      void main(){
        vUv=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));
        gl_Position=vec4(vUv*2.-1.,0.,1.);
        sampleAt=vec2(.5);vShape=vec2(0.,1.);
        vLook=vec4(5.,1.,0.,.4);vClip=vec4(0.);
        vDepth=1.;vSize=96.;
      }`,
        )
        compile(
          gl.FRAGMENT_SHADER,
          `#version 300 es
      precision highp float;
      #define varying in
      #define texture2D texture
      out vec4 colour;
      #define gl_FragColor colour
    ` + fragment,
        )
        gl.linkProgram(program)
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program))
        gl.useProgram(program)
        const loc = (name) => gl.getUniformLocation(program, name)
        gl.uniform2f(loc('screen'), 128, 128)
        gl.uniform3f(loc('crop'), 0, 0, 1)
        gl.uniform1f(loc('fade'), 1)
        gl.uniform4f(loc('photoRect'), 0, 0, 1, 1)
        gl.uniform1f(loc('shoulder'), 0.7)
        gl.uniform1f(loc('enhanced'), Number(enhanced))
        gl.uniform1f(loc('exposure'), 1)
        gl.uniform1f(loc('renderScale'), 1)
        gl.uniform1f(loc('lensPixels'), 64)
        const tex = gl.createTexture()
        gl.bindTexture(gl.TEXTURE_2D, tex)
        const field = new Uint8Array(64 * 64 * 4)
        for (let y = 0; y < 64; y++)
          for (let x = 0; x < 64; x++) {
            field.set([x < 32 ? 255 : 0, y < 32 ? 255 : 0, 0, 255], (x + 64 * y) * 4)
          }
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, 64, 64, 0, gl.RGBA, gl.UNSIGNED_BYTE, field)
        gl.generateMipmap(gl.TEXTURE_2D)
        if (solar !== null) {
          gl.uniform1f(loc('solar'), solar)
          gl.uniform1f(loc('cloudActive'), 1)
          gl.uniform1f(loc('sourceTrust'), 1)
          gl.uniform1f(loc('powerKey'), power)
          gl.uniform2f(loc('lightAt'), 0.5, 0.6)
          gl.uniform3fv(loc('sunlight'), sunlight)
          gl.uniform3f(loc('sky'), 0.25, 0.32, 0.5)
          gl.uniform1i(loc('cloudField'), 1)
          gl.activeTexture(gl.TEXTURE1)
          gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
          gl.texImage2D(
            gl.TEXTURE_2D,
            0,
            gl.RGBA,
            1,
            1,
            0,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            new Uint8Array([0, 0, 0, Math.round(36 * (1 - solar))]),
          )
        }
        gl.drawArrays(gl.TRIANGLES, 0, 3)
        const read = (x, y) => {
          const pixel = new Uint8Array(4)
          gl.readPixels(x, 127 - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
          return [...pixel]
        }
        return [read(46, 46), read(82, 46), read(46, 82), read(82, 82), read(2, 2), read(64, 64)]
      },
      [code, solar, enhanced, sunlight, power],
    )
  const pixels = await render(fragmentShader('rain'))
  const [tl, tr, bl, br, corner] = pixels
  assert(tl[3] > 160 && corner[3] === 0)
  assert(tr[0] > tl[0] + 80 && br[0] > bl[0] + 80, 'left half must appear on the right')
  assert(bl[1] > tl[1] + 80 && br[1] > tr[1] + 80, 'top half must appear below')
  const clear = (await render(fragmentShader('rain'), 1))[5]
  const cloudy = (await render(fragmentShader('rain'), 0.15))[5]
  assert(
    clear[2] > cloudy[2] + 20 && cloudy[2] > 0 && clear[3] === cloudy[3],
    JSON.stringify({ clear, cloudy }),
  )
  console.log('GLSL lens inversion, solar transmission and alpha OK', clear, cloudy)
  const glint = async (rgb, power) => (await render(fragmentShader('rain'), 1, true, rgb, power))[5]
  const warm = await glint([1, 0.55, 0.1], 1)
  const cool = await glint([0.1, 0.55, 1], 1)
  const ambient = await glint([1, 0.55, 0.1], 0)
  assert(warm[0] > cool[0] + 20 && cool[2] > warm[2] + 20)
  assert(warm[0] > ambient[0] + 8 && cool[2] > ambient[2] + 20 && ambient[2] > 0)
  assert(warm[3] === cool[3] && cool[3] === ambient[3])
  console.log('Droplet source colour, energy and coverage OK', warm, cool, ambient)
  const { opticalShader } = await import('../src/environment/opticalShader.js')
  const { occlusion } = await import('../src/depth/shader.js')
  const masks = await render(
    opticalShader +
      occlusion +
      `
    void main(){
      vec2 pixel=vec2(gl_FragCoord.x,128.-gl_FragCoord.y);
      float farLayer=visibleAt(pixel,vec2(128.),.33);
      float glass=visibleAt(pixel,vec2(128.),1.);
      gl_FragColor=vec4(farLayer,glass,0.,1.);
    }`,
  )
  assert(masks[0][0] < 8 && masks[0][1] === 255, 'close object blocks only distant layer')
  assert(masks[1][0] === 255 && masks[2][0] === 255, 'open and low-confidence areas stay transparent')
  console.log('GLSL depth, glass and confidence checks OK')
  const { displayRGB } = await import('../src/environment/lighting.js')
  for (const enhanced of [true, false])
    for (const samples of [
      [
        [0.0008, 0.0031, 0.032],
        [0.05, 0.1, 0.65],
        [0.89, 0.73, 0.4],
        [3.2, 1.4, 0.6],
      ],
      [
        [5, 0.07, 0.01],
        [1.24, 0.65, 0.11],
        [0.99, 1, 1.1],
        [12, 12, 12],
      ],
    ]) {
      const code = samples.map((c) => 'toScreen(vec3(' + c.map((f) => f.toFixed(6)).join(',') + '))')
      const gpu = await render(
        opticalShader +
          `
    void main(){
      vec3 col=gl_FragCoord.y>64. ? (gl_FragCoord.x<64. ? ${code[0]} : ${code[1]})
                                 : (gl_FragCoord.x<64. ? ${code[2]} : ${code[3]});
      gl_FragColor=vec4(col,1.);
    }`,
        null,
        enhanced,
      )
      samples.forEach((rgb, i) =>
        displayRGB(rgb, 0.7, enhanced).forEach((value, k) => {
          assert(Math.abs(gpu[i][k] - value) <= 1, 'GLSL and CPU colour mismatch')
        }),
      )
    }
  console.log('CPU and GPU colour response OK')
}
