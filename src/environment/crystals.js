// Eight sixfold crystal habits. The alpha channel holds areal coverage,
// grayscale stores alternating crystal facets. Generated once on demand.
let atlas
export function crystals() {
  if (atlas) return atlas
  const cell = 128
  atlas = document.createElement('canvas')
  atlas.width = cell * 4
  atlas.height = cell * 2
  const ctx = atlas.getContext('2d')
  for (let n = 0; n < 8; n++) {
    ctx.save()
    ctx.translate(((n % 4) + 0.5) * cell, (Math.floor(n / 4) + 0.5) * cell)
    ctx.lineCap = 'round'
    const line = (x, y, u, v, w, l) => {
      ctx.strokeStyle = 'rgb(' + l + ',' + l + ',' + l + ')'
      ctx.lineWidth = w
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(u, v)
      ctx.stroke()
    }
    for (let j = 0; j < 6; j++) {
      ctx.rotate(Math.PI / 3)
      const r = [12, 19, 27, 9, 35, 17, 23, 41][n]
      ctx.fillStyle = j % 2 ? '#c1c1c1' : '#fafafa'
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(r, 0)
      ctx.lineTo(0.5 * r, 0.866 * r)
      ctx.fill()
      line(r, 0, r * 0.5, r * 0.866, 3, 255)
      const width = [5, 7, 6, 4, 9, 10, 6, 4][n]
      const end = 54 + 2 * Math.cos(j * 7 + n)
      line(0, 0, end, 0, width, 199)
      line(0, -1, end, -1, width * 0.44, 255)
      const count = [5, 3, 2, 8, 1, 3, 5, 1][n]
      for (let b = 0; b < count; b++) {
        const x = 10 + b * (37 / count) + (n % 3) * 3
        const len = Math.min(x * 0.95, (56 - x) * 0.92) * (n % 2 ? 0.88 : 1.17)
        for (const sign of [-1, 1]) {
          line(x, 0, x + len * 0.5, sign * len * 0.866, width * 0.78, sign < 0 ? 255 : 211)
          if (len > 13 && n % 3 === 0) {
            line(x + len * 0.32, sign * len * 0.55, x + len * 0.69, sign * len * 0.55, 2.1, 238)
          }
        }
      }
    }
    ctx.restore()
  }
  return atlas
}

export const snowShader = `
uniform sampler2D ice;
void main(){
  vec2 q=2.*vUv-1.;
  float r=length(q);
  if(r>1.)discard;
  float blur=vLook.z;
  vec2 pos=projectPhoto(sampleAt);
  vec4 env=texture2D(photo,pos);
  float seed=vLook.w;
  float tile=floor(seed*7.999);
  vec2 coords=(vec2(mod(tile,4.),floor(tile*.25))+vUv)/vec2(4.,2.);
  float lod=clamp(log2(128./max(2.,vSize*renderScale))+.7*blur,0.,5.);
  vec4 facets=textureLod(ice,coords,lod);
  float focused=facets.a*(.78+.63*facets.r);
  float grain=1.-smoothstep(.18,.86,r);
  float bokeh=(1.-smoothstep(.44,.98,r))*(.71+.21*r);
  bokeh+=.067*exp(-pow(abs(r-.58)*8.,2.));
  float mask=mix(grain,focused,smoothstep(3.,8.,vSize*renderScale)*.94);
  mask=mix(mask,bokeh,smoothstep(.1,.88,blur));
  if(vLook.x>5.)mask=exp(-4.*r*r);
  vec2 key=pos-lightAt;
  float glint=exp(-3.*length(key))*pow(.5+.5*cos(6.*vShape.x+seed*9.),5.);
  vec3 iceLight=ambientLight(env,.81)*(enhanced>.5?diffuseAccess(sampleAt):1.)+keyLight(env)*(.44+glint*.88);
  vec3 col=vec3(.91,.969,1.)*iceLight+mix(ground,sky,.62)*.11;
  if(enhanced<.5)col*=1.-1.26*shadeAt(sampleAt);
  col=atmosphere(col*veil(.58),env,vDepth,.48);
  gl_FragColor=vec4(toScreen(col),fade*vLook.y*mask*particleVisibility()*(1.-.18*blur));
}`
