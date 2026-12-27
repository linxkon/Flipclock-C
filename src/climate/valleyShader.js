import {
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  DataTexture,
  RedFormat,
  LinearFilter,
  RepeatWrapping,
} from 'three'
import { opticalShader } from '../environment/opticalShader.js'
import { occlusion } from '../depth/shader.js'
import { cloudNoise, SIDE } from './valley.js'

export const valleyFragment =
  opticalShader +
  occlusion +
  `
varying vec2 st;
uniform vec2 screen;
uniform sampler2D vaporMap;
uniform float valleyTime,cold;
float vapor(vec2 p){return texture2D(vaporMap,p).r;}
void main(){
  vec2 uv=projectPhoto(st);
  vec2 terrain=terrainAt(uv);
  float d=terrain.r;
  float basin=smoothstep(.07,.26,d)*(1.-smoothstep(.37,.68,d));
  float access=mix(.44,.025+.975*basin,terrain.g);
  vec2 p=uv*vec2(screen.x/screen.y,1.);
  float t=valleyTime;
  // Slowly advect the long ridges. Finer curls advance faster closer to the viewer.
  float bend=vapor(p*vec2(.35,.77)+vec2(-.008,.003)*t)-.5;
  float a=vapor(p*vec2(.68,2.45)+vec2(-.015*t,.22*bend));
  float b=vapor(p*vec2(1.27,5.34)+vec2(-.032*t+.12*a,-.16*bend+.006*t));
  float c=vapor(p*vec2(2.73,8.25)+vec2(-.041*t,.18*b+.3));
  float h=uv.y-.055*bend-.066*(a-.5);
  float band=exp(-14.*(h-.55)*(h-.55))+.58*exp(-61.*(h-.77)*(h-.77));
  float mist=(.11+.89*smoothstep(.23,.77,.52*a+.32*b+.16*c))*band;
  float sunDisk=exp(-3.5*length((uv-lightAt)*vec2(screen.x/screen.y,1.)));
  vec3 warm=vec3(.51,.54,.56)+.25*sky+.32*sunlight*sunDisk*powerKey*sunAccess();
  vec3 cool=vec3(.32,.48,.66)+.21*sky;
  vec3 localLight=texture2D(photo,uv).rgb;
  vec3 tone=mix(mix(warm,cool,cold),localLight,.11);
  float weight=mist*access*mix(1.,.48,cold);
  gl_FragColor=vec4(toScreen(tone*veil(.64)*(1.-shadeAt(st))),min(.9,weight*fade));
}`
export function valleyMesh(u) {
  const tex = new DataTexture(cloudNoise(), SIDE, SIDE, RedFormat)
  tex.wrapS = tex.wrapT = RepeatWrapping
  tex.minFilter = tex.magFilter = LinearFilter
  tex.needsUpdate = true
  const material = new ShaderMaterial({
    uniforms: { ...u, vaporMap: { value: tex } },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    vertexShader: `varying vec2 st;
    void main(){st=vec2(uv.x,1.-uv.y);gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: valleyFragment,
  })
  const mesh = new Mesh(new PlaneGeometry(2, 2), material)
  mesh.frustumCulled = false
  return mesh
}
