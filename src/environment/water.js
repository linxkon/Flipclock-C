import { CanvasTexture, LinearMipmapLinearFilter, MirroredRepeatWrapping, SRGBColorSpace } from 'three'

// Textures cannot be shared across WebGL contexts. Share the source crop
// instead and release it when its last consumer (glass or rain) lets go.
const crops = new WeakMap()
function makeCrop(paper, stats, quality) {
  const [x, y, w, h] = stats.sourceRect
  const ratio = Math.min(1, [640, 1280, 2048][quality] / Math.max(w, h))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w * ratio))
  c.height = Math.max(1, Math.round(h * ratio))
  const ctx = c.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(paper, x, y, w, h, 0, 0, c.width, c.height)
  return c
}

export function lensTexture(paper, stats, quality) {
  if (!paper || !stats?.sourceRect) return null
  let entry = crops.get(stats)
  if (!entry || entry.quality !== quality) {
    entry = { canvas: makeCrop(paper, stats, quality), quality, users: 0 }
    crops.set(stats, entry)
  }
  entry.users++
  const tex = new CanvasTexture(entry.canvas)
  function release() {
    tex.removeEventListener('dispose', release)
    if (--entry.users === 0 && crops.get(stats) === entry) crops.delete(stats)
  }
  tex.addEventListener('dispose', release)
  tex.colorSpace = SRGBColorSpace
  tex.flipY = false
  tex.minFilter = LinearMipmapLinearFilter
  tex.wrapS = tex.wrapT = MirroredRepeatWrapping
  return tex
}

export const water = `
uniform sampler2D lens;
uniform float lensPixels;
void main(){
  vec2 q=vec2(vUv.x,1.-vUv.y)*2.-1.;
  float alpha=vLook.y;
  float seed=vLook.w;
  vec2 pos=projectPhoto(sampleAt);
  vec4 env=texture2D(photo,pos);
  vec3 local=env.rgb;
  float lum=sqrt(luma(local));
  if(vLook.x<2.){
    // Integrate the path over the shutter interval. The defocus disk
    // widens the streak and softens each end, reducing peak energy.
    float blur=vLook.z;
    float across=exp(-q.x*q.x*mix(6.3,3.5,blur));
    float tail=1.-smoothstep(.46-blur*.37,1.,abs(q.y));
    vec3 tint=ambientLight(env,.84)*(enhanced>.5?diffuseAccess(sampleAt):1.)+keyLight(env)*.57;
    float glint=.55+.39*q.y+.16*sin(seed*48.+q.y*3.);
    vec3 col=toScreen(atmosphere(tint*vec3(.83,.92,1.)*veil(.54),env,vDepth,.32));
    alpha*=across*tail*glint*(1.-.24*blur)*(.73+.27*lum);
    gl_FragColor=vec4(col,alpha*fade*particleVisibility());
    return;
  }
  if(vLook.x>6.5 && vLook.x<7.5){
    float end=max(0.,(abs(q.y)-1.)*vShape.y+1.);
    float edge=length(vec2(q.x,end));
    vec2 st=projectPhoto(vec2(gl_FragCoord.x/renderScale,screen.y-gl_FragCoord.y/renderScale)/screen);
    vec3 wet=textureLod(lens,st+vec2(q.x*(.005+.005*seed),0.),1.2).rgb;
    wet=toScreen((wet*.79+sky*(.034+.48*pow(max(0.,q.x),2.)))*veil(.87));
    gl_FragColor=vec4(wet,fade*alpha*(1.-smoothstep(.48,1.,edge)));
    return;
  }
  // Elliptical spherical cap, with a heavier foot and a pinned contact line.
  // Distort both the footprint and optical normals to avoid repeated stamps.
  float r;
  if(vLook.x>8.5){
    vec2 a=q-vec2(vClip.x,0.),b=q-vec2(vClip.y,0.);
    float da=length(a)-vClip.z,db=length(b)-vClip.w;
    float neck=max(.0001,vLook.z);
    float h=clamp(.5+.5*(db-da)/neck,0.,1.);
    float sdf=mix(db,da,h)-neck*h*(1.-h);
    r=max(0.,1.+sdf/max(.01,mix(vClip.w,vClip.z,h)));
    // The saddle shares one contact line. Its gradient flattens at the neck.
    q=mix(b/vClip.w,a/vClip.z,h);
  }else{
    q*=1.29;
    float phi=seed*6.283185;
    float asym=.018+.111*seed+.16*min(1.,vShape.y-1.);
    q.x=(q.x+.047*sin(phi+q.y*3.)+.026*q.y*q.y*cos(phi*7.))/(1.+asym*q.y);
    q.y+=.055*sin(phi*3.+q.x*3.)+.029*cos(phi+q.x*5.);
    r=length(q);
  }
  float aa=clamp(1.05/max(1.,vSize*renderScale),.02,.41);
  if(r>1.28)discard;
  float cover=1.-smoothstep(1.-aa,1.+aa,r);
  vec2 offset=vec2(.04,-.085);
  float shadow=(1.-smoothstep(.99,1.21,length(q+offset)))*.42;
  if(vLook.x>8.5)shadow=(1.-smoothstep(.99,1.24,r))*.37;
  float c=cos(vShape.x),s=sin(vShape.x);
  vec2 slope=mat2(c,s,-s,c)*vec2(q.x,q.y/sqrt(vShape.y));
  vec3 normal=normalize(vec3(slope*.91,sqrt(max(.0004,1.-r*r))));
  vec3 ray=refract(vec3(0.,0.,-1.),normal,1./1.333);
  vec2 ar=vec2(screen.y/screen.x,1.);
  // Beyond the focal point the image of the scene is inverted.
  float aperture=mix(.78,1.28,seed)*min(1.,screen.x/screen.y);
  vec2 through=pos+ar*aperture*ray.xy/max(.45,-ray.z);
  float lod=clamp(log2(max(1.,lensPixels*.44/max(1.,vSize)))-.94,0.,5.6);
  vec3 inside=textureLod(lens,through,lod).rgb;
  float fresnel=.02037+.97963*pow(1.-normal.z,5.);
  vec2 reflected=reflect(vec3(0.,0.,-1.),normal).xy;
  vec3 outside=textureLod(lens,vec2(.5,.5)+reflected*.49,lod+.38).rgb;
  vec3 L=normalize(vec3((lightAt-pos)/ar+vec2(.04,-.49)*(1.-enhanced*sourceTrust*.8),.41));
  float spec=pow(max(dot(normal,normalize(L+vec3(0.,0.,.55))),0.),mix(39.,91.,seed));
  float foot=exp(-pow(abs(r-.79)*7.,2.))*smoothstep(.12,.83,q.y);
  float crown=exp(-pow(abs(r-.88)*13.,2.))*smoothstep(.25,.86,-q.y);
  float edge=exp(-pow(abs(r-.94)*17.,2.));
  vec3 fill=.34*ambientLight(env,.92)+.53*sky;
  vec3 col=mix(inside,local,.115);
  col*=max(.04,.69+.32*q.y-.39*edge);
  col=mix(col,outside+.09*sky,fresnel);
  vec3 refracted=col*veil(.87)*(1.-1.45*shadeAt(sampleAt));
  if(enhanced>.5)fill*=diffuseAccess(sampleAt);
  vec3 direct=.96*keyLight(env);
  vec3 shine=fill+direct;
  vec3 reflectedLight=shine*(.43*foot+.26*crown);
  if(enhanced>.5){
    // Broad sky reflection survives cloud cover. keyLight already accounts
    // for solar transmission, local visibility and the measured source colour.
    float broad=.24*pow(max(normal.z,0.),6.);
    reflectedLight+=broad*(fill*2.1+vec3(.07,.09,.105))+spec*sourceTrust*direct*1.4;
  }else reflectedLight+=spec*(shine*2.1+vec3(.07,.09,.105));
  col=toScreen(refracted+reflectedLight*veil(.45));
  float a=cover*(.81+.16*edge)+shadow*(1.-cover);
  col=mix(vec3(.025,.033,.04),col,cover/max(.001,cover+shadow*(1.-cover)));
  gl_FragColor=vec4(col,fade*alpha*a);
}`
