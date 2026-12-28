import { occlusion } from '../depth/shader.js'
import { opticalShader } from './opticalShader.js'
// Deform each leaf about its midrib. Normals include curl and torsion.
// Shadow and reflection instances reuse the exact same mesh and pose.
export const leafVertex = `
attribute vec4 centerSize;
attribute vec4 shape;      // heading, aspect, roll, parallax
attribute vec4 look;       // specimen, coverage, circle of confusion, variation
attribute vec4 motion;     // pitch, twist, dx, dy
attribute vec4 contact;    // glass left/top/width, 0 leaf, 1 glass shadow, 2 reflection, 3 terrain shadow
uniform vec2 screen,parallax,lightAt;
uniform float focal;
uniform vec3 crop;
varying vec4 vLook,vCard;
varying vec3 vN,vT,vWorld;
varying vec2 vUv,vStreak,vPos;
varying float vSize,vDistance;
mat2 rotate2(float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c);}
vec3 hull(vec2 p){
 float fold=sqrt(p.x*p.x+.00022);
 float leaf=look.w;
 float curl=(.35+.55*leaf)*p.y*p.y;
 float rib=fold*(.20+.18*leaf)-.007;
 float twist=motion.y*p.y*p.x*1.9;
 float wave=.027*sin(14.*p.y+8.*leaf)*fold+.013*cos(20.*p.x+2.*leaf)*abs(p.y);
 vec3 a=vec3(p.x,p.y*shape.y,rib+curl+twist+wave-.036);
 a.xz=rotate2(shape.z)*a.xz;
 a.yz=rotate2(motion.x)*a.yz;
 a.xy=rotate2(-shape.x)*a.xy;
 return a;
}
void main(){
 vec3 P=hull(position.xy);
 vT=normalize(hull(position.xy+vec2(.002,0))-P);
 vN=normalize(cross(vT,hull(position.xy+vec2(0,.002))-P));
 vLook=look;vCard=contact;vUv=uv;
 float z=centerSize.z;
 float d=focal/z;vDistance=d;
 float size=centerSize.w*d;vSize=size;
 vPos=(centerSize.xy+parallax*shape.w*vec2(1.,-1.))/screen;
 vStreak=rotate2(shape.x)*vec2(motion.z,-motion.w)/max(8.,size)*.004;
 vec2 origin=centerSize.xy+parallax*shape.w*vec2(1.,-1.);
 vec2 screenPoint=origin+vec2(P.x,-P.y)*size;
 vWorld=vec3(screenPoint,P.z);
 if(contact.w>.5 && contact.w<2.5){
  if(contact.w>1.5){
    screenPoint.y=contact.y-(screenPoint.y-contact.y)*.76+1.;
    screenPoint.x+=.1*(screenPoint.y-contact.y);
  }else{
    float lift=max(0.,contact.y-origin.y);
    screenPoint+=vec2(((vPos.x-.5)/crop.z+.5-crop.x-lightAt.x)*.54,.55)*(lift+size*.094);
  }
 }
 float eyeDepth=z-P.z*centerSize.w;
 vec2 offset=(screenPoint-screen*.5)*vec2(1.,-1.);
 vec3 world=vec3(offset*eyeDepth/focal,-eyeDepth);
 gl_Position=projectionMatrix*modelViewMatrix*vec4(world,1.);
}`
export const leafFragment =
  opticalShader +
  occlusion +
  `
uniform sampler2D leaves;
uniform vec2 screen;
uniform int filterSamples;
varying vec4 vLook,vCard;
varying vec3 vN,vT,vWorld;
varying vec2 vUv,vStreak,vPos;
varying float vSize,vDistance;
vec4 tap(vec2 uv,float lod){
 vec2 tile=vec2(mod(vLook.x+.01,4.),3.-floor((vLook.x+.01)/4.));
 return textureLod(leaves,(floor(tile+.02)+clamp(uv,.025,.975))*.25,lod);
}
vec4 filtered(vec2 uv,float radius,float lod){
 // Premultiplied filtering avoids a black fringe on translucent lobes.
 vec4 leaf=tap(uv,lod)*2.;
 if(radius<.43&&length(vStreak)<.006)return leaf*.5;
 float blur=radius/max(8.,vSize);
 vec2 dir=vec2(.95,.31);
 for(int i=0;i<10;i++){
   if(i>=filterSamples)break;
   float a=(float(i)+.5)/float(filterSamples);
   dir=mat2(-.73737,.67549,-.67549,-.73737)*dir;
   leaf+=tap(uv+dir*(blur*sqrt(a))+vStreak*(a*2.-1.),lod);
 }
 return leaf/float(filterSamples+2);
}
void main(){
 float pass=vCard.w;
 float delta=vWorld.y-vCard.y;
 vec2 pixel=vec2(gl_FragCoord.x/renderScale,screen.y-gl_FragCoord.y/renderScale);
 float below=pixel.y-vCard.y;
 float size=max(4.,vSize);
 float lod=clamp(log2(384./(size*renderScale))-.16,0.,4.65);
 float radius=vLook.z;
 if(pass>.5 && pass<2.5)radius+=pass>1.5?size*.045:size*.037;
 float bias=clamp(log2(1.+radius*.7),0.,3.5);
 vec4 sampleLeaf=filtered(vUv,radius,min(4.9,lod+bias));
 if(sampleLeaf.a<.008)discard;
 vec3 albedo=linearRGB(clamp(sampleLeaf.rgb/max(.0001,sampleLeaf.a),0.,1.));
 float coverage=sampleLeaf.a*vLook.y*fade;
 if(pass>2.5){
   vec2 st=projectPhoto(pixel/screen);
   vec2 field=terrainAt(st);
   float gap=vDistance-field.x;
   float surface=field.y*smoothstep(.12,.31,field.x)*smoothstep(-.035,.06,gap)
                 *(1.-smoothstep(.22,.71,gap));
   float key=texture2D(photo,st).a*powerKey*sunAccess();
   gl_FragColor=vec4(.035,.031,.045,coverage*surface*(.21+.31*key));
   return;
 }
 if(pass>.5){
  vec2 halfBox=vec2(.5*vCard.z);
  vec2 q=abs(pixel-vCard.xy-halfBox)-halfBox+vCard.z*plateRadius;
  if(length(max(q,0.))+min(max(q.x,q.y),0.)>vCard.z*plateRadius)discard;
  if(pass>1.5){
    vec3 reflection=toScreen((albedo*sky*.66+vec3(.012))*veil(.68));
    gl_FragColor=vec4(reflection,coverage*.23*exp(-max(0.,below)*6./size));
  }else{
    float soft=exp(-max(0.,below)*2./size);
    gl_FragColor=vec4(.025,.017,.016,coverage*.44*soft);
  }
  return;
 }
 if(vCard.z<=0.)coverage*=visibleAt(pixel,screen,vDistance);
 if(vCard.z>0.&&delta>0.){
   // Part of a leaf can lie behind the glass edge.
   coverage*=mix(.11,1.,smoothstep(-.069,.009,vWorld.z));
 }
 vec2 st=projectPhoto(vPos);
 vec4 env=texture2D(photo,st);
 vec3 surfaceNormal=normalize(vN);
 vec3 T=normalize(vT),B=normalize(cross(surfaceNormal,T));
 // Estimate small height gradients from pigment and veins at the visible mip.
 vec2 dv=vec2(max(.003,1./size),0.);
 float s1=luma(tap(vUv+dv,lod).rgb)-luma(tap(vUv-dv,lod).rgb);
 float s2=luma(tap(vUv+dv.yx,lod).rgb)-luma(tap(vUv-dv.yx,lod).rgb);
 vec3 N=normalize(surfaceNormal-.38*(T*s1+B*s2));
 if(!gl_FrontFacing){N=-N;albedo=mix(albedo,vec3(luma(albedo)),.16)*1.06;}
 vec2 deltaLight=(st-lightAt)*vec2(-screen.x/screen.y,1.);
 vec3 L=normalize(vec3(deltaLight.x,deltaLight.y+.26,-.53));
 float NdotL=dot(N,L);
 float back=max(0.,-NdotL),front=max(0.,NdotL);
 float horizon=smoothstep(-.86,.94,N.y);
 vec3 hemi=mix(ground,sky,horizon);
 float ambient=.24+1.03*sqrt(luma(hemi))+.24*sqrt(luma(env.rgb));
 float air=.5+.5*max(0.,N.y);
 float AO=.83+.17*smoothstep(0.,.19,abs(vUv.x-.50));
 vec3 hemiFill=mix(vec3(1.),balance(hemi),.52)*ambient*exposure;
 vec3 fill=mix(hemiFill,ambientLight(env,horizon),.39)*(.78+.22*air);
 vec3 key=balance(sunlight)*sunAccess()*powerKey*exposure*(.38+.75*env.a);
 float thin=clamp(.29+1.26*sqrt(luma(albedo)),.30,.98);
 float beam=.34+.91*exp(-length(deltaLight)*1.9);
 vec3 transmission=pow(albedo,vec3(.78,.82,.91))*key*vec3(1.15,.93,.64)*thin*back*beam;
 if(enhanced>.5)fill*=diffuseAccess(vPos);
 vec3 diffuse=albedo*AO*(fill+key*front*.88);
 float highlight=pow(max(dot(N,normalize(L+vec3(0.,0.,1.))),0.),15.);
 float rim=pow(1.-abs(N.z),3.);
 vec3 radiance=diffuse+transmission*2.16+key*(.045*highlight+.017*rim)+hemi*.026;
 radiance*=(enhanced>.5?1.:1.-1.35*shadeAt(vPos))*veil(.52)*(.82+.25*vLook.w);
 radiance=mix(radiance,vec3(luma(radiance)),.054+.136*(1.-powerKey));
 if(vCard.z>0.)radiance*=1.-.32*exp(-abs(delta)*12./size);
 gl_FragColor=vec4(toScreen(atmosphere(radiance,env,vDistance,.64)),coverage);
}`
