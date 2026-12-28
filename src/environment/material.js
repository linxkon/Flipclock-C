import { occlusion } from '../depth/shader.js'
import { opticalShader } from './opticalShader.js'
import { water } from './water.js'
import { snowShader } from './crystals.js'

const varying = `
 varying vec2 vUv,sampleAt,vShape;
 varying vec4 vLook,vClip;
 varying float vDepth,vSize;
 uniform vec2 screen;
`
export const vertexShader =
  varying +
  `
 attribute vec4 centerSize, shape, look, clipBox;
 uniform float focal;
 uniform vec2 parallax;
 void main(){
  vUv=uv;
  vLook=look;
  vShape=shape.xy;
  vClip=clipBox;
  float z=centerSize.z;
  float scale=focal/z;
  vDepth=scale;
  vSize=centerSize.w*scale;
  vec3 P=vec3(position.xy*centerSize.w,0.);
  if(look.x==5.)P*=1.29;
  P.y*=shape.y;
  float c=cos(shape.x),s=sin(shape.x);
  P.xy=mat2(c,-s,s,c)*P.xy;
  vec2 origin=vec2(centerSize.x-.5*screen.x,.5*screen.y-centerSize.y)+parallax*shape.w;
  sampleAt=origin*vec2(1.,-1.)/screen+.5;
  vec3 world=vec3(origin/scale,-z)+P;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(world,1.);
 }`

const common =
  varying +
  opticalShader +
  occlusion +
  `
  float particleVisibility(){
    vec2 pixel=vec2(gl_FragCoord.x/renderScale,screen.y-gl_FragCoord.y/renderScale);
    return visibleAt(pixel,screen,vDepth);
  }
`
const fire = `
uniform sampler2D lens;
void main(){
  vec2 q=vUv*2.-1.;
  float r=length(q);
  if(r>1.)discard;
  vec4 env=texture2D(photo,projectPhoto(sampleAt));
  float lum=sqrt(luma(env.rgb));
  vec3 light=mix(vec3(.46,1.,.09),vec3(1.,.48,.028),smoothstep(.06,.93,vLook.w));
  light*=mix(vec3(1.),balance(env.rgb),.14);
  float blur=vLook.z;
  float halo=exp(-4.6*r*r)*.16+exp(-22.*r*r)*.35;
  vec2 shape=mix(vec2(.84,1.23),vec2(1.),blur);
  float core=exp(-dot(q*shape,q*shape)*mix(198.,22.,blur*blur));
  float disc=1.-smoothstep(.14,.35,r);
  core=mix(core,disc*.79,smoothstep(.71,.98,blur));
  float alpha=vLook.y*fade;
  if(vLook.x>9.5){
    vec2 pixel=vec2(gl_FragCoord.x,screen.y*renderScale-gl_FragCoord.y)/renderScale;
    vec2 st=projectPhoto(pixel/screen);
    vec2 field=terrainAt(st);
    float gap=vDepth-field.r;
    float range=field.g*smoothstep(.12,.31,field.r)*smoothstep(-.055,.04,gap)
               *(1.-smoothstep(.22,.65,gap));
    if(range<.002)discard;
    // Resolve the incoming direction against the local slope. Only shade
    // pixels of the receiving photograph, leaving the airborne core alone.
    vec2 stepUV=vec2(2.)/(screen*crop.z);
    vec2 grad=vec2(terrainAt(st+vec2(stepUV.x,0.)).x-field.x,
                   terrainAt(st+vec2(0.,stepUV.y)).x-field.x);
    vec2 delta=(sampleAt-pixel/screen)*screen/max(1.,vSize);
    float incidence=max(0.,dot(normalize(vec3(-grad*6.,1.)),normalize(vec3(delta,.16+max(gap,0.)))));
    vec2 lensUV=(sceneUV(st)-photoRect.xy)/max(photoRect.zw,vec2(.0001));
    vec3 base=texture2D(lens,lensUV).rgb;
    vec3 albedo=.19+.81*sqrt(base);
    float energy=(1.-smoothstep(.58,1.,r))/(1.+6.8*r*r+12.*gap*gap);
    vec3 bounce=base*veil(.94)*(enhanced>.5?diffuseAccess(pixel/screen):1.)+light*albedo*(.38+.62*incidence)*.76;
    float dark=1.-smoothstep(.18,.78,luma(base));
    gl_FragColor=vec4(toScreen(bounce),min(1.,alpha*range*energy*dark*.68));
    return;
  }
  if(vLook.x>7.){
    vec2 pixel=vec2(gl_FragCoord.x,screen.y*renderScale-gl_FragCoord.y)/renderScale;
    vec2 p=(pixel-vClip.xy)/vClip.z;
    vec2 edge=abs(p-.5)-(.5-plateRadius);
    float d=plateRadius-length(max(edge,0.))-min(max(edge.x,edge.y),0.);
    if(d<0.)discard;
    float bevel=exp(-d*vClip.z*.62);
    light=mix(light,env.rgb,.18);
    alpha*=halo*.79+bevel*.76*exp(-4.*r*r)+.18*exp(-r*r*49.);
  }else{
    alpha*=particleVisibility()*(halo+core*1.37)*(1.-.25*blur)*(1.15-.43*lum);
    light=mix(light,vec3(2.3,2.1,.92),core*.87);
  }
  light=atmosphere(light*veil(.13),env,vDepth,.24);
  gl_FragColor=vec4(toScreen(light),min(1.,alpha)*(1.-smoothstep(.72,1.,r)));
}`
const dust = `
uniform sampler2D scatter;
uniform float confidence;
void main(){
  vec2 q=vUv*2.-1.,pos=projectPhoto(sampleAt);
  float r=length(q);
  vec4 env=texture2D(photo,pos);
  float illumination=texture2D(scatter,pos).r*confidence*(enhanced>.5?1.:sunAccess());
  vec2 delta=pos-lightAt;
  float beam=illumination*exp(-length(delta)*2.25);
  vec3 tint=vec3(1.,.86,.65)*ambientLight(env,.83)*(enhanced>.5?diffuseAccess(sampleAt):1.)+keyLight(env)*(.52+1.45*beam);
  float blur=vLook.z;
  float core=mix(exp(-r*r*19.),1.-smoothstep(.21,.86,r),blur*blur);
  float alpha=(core+.17*exp(-r*r*4.))*(.31+.19*exposure+beam*1.44*(enhanced>.5?sunAccess():1.));
  vec3 col=toScreen(atmosphere(tint*(enhanced>.5?1.:1.-shadeAt(sampleAt))*veil(.59),env,vDepth,.42));
  gl_FragColor=vec4(col,alpha*vLook.y*fade*particleVisibility()*(1.-smoothstep(.74,1.,r)));
}`
export function fragmentShader(mode) {
  return common + { rain: water, snow: snowShader, fire, air: dust }[mode]
}
