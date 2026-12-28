import { filmUniforms, filmOptics, filmLight } from '../climate/glassFilm.js'
import { GLASS_RADIUS } from './plate.js'
import { opticalShader } from './opticalShader.js'

export const glassVertex = `
uniform vec2 atlas;
uniform vec3 plates[3];
varying vec2 local, pixel;
varying float span, card;
void main(){
  vec3 rect=plates[gl_InstanceID];
  card=float(gl_InstanceID);
  local=vec2(uv.x,1.-uv.y);
  span=rect.z;
  pixel=rect.xy+local*span;
  gl_Position=vec4((pixel/atlas)*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
}`

export const glassFragment =
  opticalShader +
  filmUniforms +
  `
uniform sampler2D sceneImage, contacts, oldImage;
uniform float dissolve, contactGain, fireLight;
uniform vec3 oldCrop;
uniform vec2 screen, origin, pointerView;
uniform vec3 tintBoost;
uniform float tint, backgroundBlur, density,glassEnhance,edgeShade;
uniform int tier;
uniform vec3 emission, cursor;
const float radiusRatio=${GLASS_RADIUS};
varying vec2 local, pixel;
varying float span, card;

// Stable in the material frame. The two scales model etched microfacets and
// very slight changes in polish. No per-frame random seed.
float hashGrain(vec2 p){
  vec3 t=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
  t+=dot(t,t.yzx+33.33);
  return fract((t.x+t.y)*t.z);
}
vec3 diffuseTransmission(vec2 pos, float radius){
  float lod=max(0.,log2(max(1.,radius*density/crop.z*1.38)));
  vec3 center=textureLod(sceneImage,pos,lod).rgb;
  if(tier==0 || radius<1.)return center;
  vec2 d=radius/(screen*crop.z);
  vec2 a=vec2(.81,.31)*d,b=vec2(-.31,.81)*d;
  float bias=max(0.,lod-.34);
  vec3 blur=textureLod(sceneImage,pos+a,bias).rgb+textureLod(sceneImage,pos-a,bias).rgb
           +textureLod(sceneImage,pos+b,bias).rgb+textureLod(sceneImage,pos-b,bias).rgb;
  if(tier==1)return center*.32+blur*.17;
  vec2 c=(a+b)*1.17,e=(a-b)*1.17;
  vec3 tail=textureLod(sceneImage,pos+c,lod).rgb+textureLod(sceneImage,pos-c,lod).rgb
           +textureLod(sceneImage,pos+e,lod).rgb+textureLod(sceneImage,pos-e,lod).rgb;
  return center*.24+blur*.14+tail*.05;
}
void main(){
  vec2 uv=local-.5;
  vec2 q=abs(uv)-(.5-radiusRatio);
  vec2 corner=max(q,0.);
  float inset=(radiusRatio-length(corner)-min(max(q.x,q.y),0.))*span;
  float aa=max(.52,.64/renderScale);
  float mask=smoothstep(-aa,aa,inset);
  if(mask<.001)discard;
  vec2 side=q.x>q.y ? vec2(1.,0.) : vec2(0.,1.);
  vec2 normal2=sign(uv+vec2(.000001))*(length(corner)>.00001?normalize(corner):side);
  float bevel=clamp(span*.031,3.0,14.);
  float edge=clamp(1.-max(inset,0.)/bevel,0.,1.);
  vec2 xy=(origin+pixel)/screen;
  vec2 pos=projectPhoto(xy);
  vec2 platePixel=local*span;
  // The virtual light has a broad face and a narrow reflection on the lip.
  // Express the pointer in each plate's own frame; distant cards stay quiet.
  vec2 focus=(cursor.xy-origin-pixel)/span;
  vec2 offset=focus+uv;
  vec2 outside=max(abs(offset)-.5,0.);
  float strength=cursor.z*(1.-smoothstep(.01,.67,length(outside)));
  float radial=exp(-dot(focus,focus)*6.8)*strength;
  float pool=exp(-dot(focus,focus)*17.)*strength;
  float stripe=dot(focus,vec2(.84,.54));
  float sweep=exp(-stripe*stripe*22.)*radial;
  vec2 mapSize=vec2(textureSize(contacts,0));
  vec2 contactUV=vec2(local.x,(local.y+card)/3.);
  contactUV.y=clamp(contactUV.y,card/3.+.5/mapSize.y,(card+1.)/3.-.5/mapSize.y);
  vec4 contact=texture2D(contacts,contactUV)*contactGain;
  float wet=smoothstep(.03,.9,contact.a);
  vec2 seed=floor(platePixel*renderScale)+card*41.;
  float grain=hashGrain(seed)+hashGrain(seed+17.77)-1.;
  float polish=hashGrain(floor(platePixel*.48)+card*61.)-.5;
  float rough=(1.-.86*wet)*(1.-.96*smoothstep(0.,.84,edge))*(1.-.46*pool);
  // Spherical roll of the polished lip, with a much weaker crown on the face.
  vec2 slope=normal2*(edge*.958)+uv*.041;
  slope+=vec2(grain,polish)*.003*rough;
  slope-=focus*radial*.47*(1.-edge);
  ${filmOptics}
  slope*=min(1.,.985/max(.0001,length(slope)));
  vec3 N=vec3(slope,sqrt(max(.0001,1.-dot(slope,slope))));
  vec3 I=normalize(vec3((xy-.5)*vec2(screen.x/screen.y,1.)*.126-pointerView*.046,-1.));
  // Air -> optical glass -> air. Carry displacement through the slab and
  // the small air gap between the rear face and the photograph.
  const float eta=1.51;
  vec3 inside=refract(I,N,1./eta);
  vec3 exitRay=refract(inside,vec3(0.,0.,1.),eta);
  float tir=1.-step(.1,dot(exitRay,exitRay));
  float depth=bevel*(1.24-.46*edge*edge);
  float gap=bevel*1.90;
  vec2 shift=inside.xy/max(.28,-inside.z)*depth
            +exitRay.xy/max(.35,-exitRay.z)*gap-I.xy/(-I.z)*(depth+gap);
  shift+=span*focus*.126*radial*(1.-edge);
  vec2 through=pos+shift/(screen*crop.z);
  float frost=clamp(span*.078,5.2,30.)*(1.+.012*polish)*rough;
  float spread=sqrt(frost*frost+backgroundBlur*backgroundBlur*.81+.31);
  vec3 transmitted=diffuseTransmission(through,spread);
  if(dissolve<1.){
    vec2 oldPos=(xy+shift/screen-.5)/oldCrop.z+.5-oldCrop.xy;
    float lod=log2(max(1.,spread*1.6*float(textureSize(oldImage,0).y)/screen.y));
    transmitted=mix(textureLod(oldImage,oldPos,lod).rgb,transmitted,dissolve);
  }
  float viewCos=clamp(dot(-I,N),0.,1.);
  float F=.0413+.9587*pow(1.-viewCos,5.);
  F=mix(F,1.,tir);
  vec3 R=reflect(I,N);
  vec2 refUV=vec2(.5)+R.xy*vec2(.49,.48)+.13*(pos-.5);
  vec3 mirror=textureLod(sceneImage,refUV,clamp(log2(max(1.,density*span*.042))*(1.-edge*.84),0.,6.)).rgb;
  if(dissolve<1.)mirror=mix(textureLod(oldImage,refUV,clamp(log2(max(1.,density*span*.042))*(1.-edge*.84),0.,6.)).rgb,mirror,dissolve);
  vec3 surround=mix(ground,sky,clamp(.58-.65*R.y,0.,1.));
  mirror=mix(mirror,surround,.32+.29*rough);
  vec2 delta=(lightAt-pos)*vec2(screen.x/screen.y,1.);
  vec3 L=normalize(vec3(delta+vec2(.0,-.12),.32));
  float highlight=pow(max(0.,dot(R,L)),mix(9.,48.,edge));
  float key=powerKey*sunAccess()*exp(-1.2*length(delta));
  // A soft environment reflection spans the face. The directional rim splits
  // into two arcs, with a hairline of occlusion on the unlit parts.
  vec2 axis=normalize(vec2(-.37,-.93)+.42*key*delta+pointerView*.16+offset*.52*strength);
  if(glassEnhance>0.){
    vec2 broad=vec2(.42*(.5-pos.x),-.8);
    vec2 direct=normalize(delta+vec2(.0001,-.08));
    vec2 litAxis=normalize(mix(broad,direct,.82*sourceTrust*sunAccess())+pointerView*.16+offset*.52*strength);
    axis=mix(axis,litAxis,glassEnhance);
  }
  float facing=dot(normal2,axis);
  float lobes=smoothstep(.18,.98,abs(facing));
  float glint=pow(max(0.,dot(normal2,normalize(delta+vec2(.001,-.07)))),4.);
  float line=exp(-pow(abs(inset-.72)/(.46+.37*aa),2.));
  float wall=exp(-max(0.,inset)*.98);
  float caustic=exp(-max(0.,inset)*5.7/bevel);
  float arc=smoothstep(.09,.98,abs(facing)+key*.21*glint);
  float reflectedLight=clamp(sqrt(luma(mirror))*1.25,.14,1.);
  vec3 lamp=mix(sky,sunlight,key);
  vec3 rim=mix(vec3(1.),balance(lamp),.26);
  float falloff=1.-.18*smoothstep(.28,.78,length(xy-vec2(.5,.42)));
  float depthControl=smoothstep(.18,.92,tint+tintBoost[int(card+.5)]);
  // Retain the large-scale hues behind the plate. Deep glass still provides
  // a dark reading surface at the high end of the existing depth control.
  float vignette=1.-edgeShade*smoothstep(.28,1.,length((xy-vec2(.5,.42))/vec2(.5,.58))*.707);
  // CSS tint is perceptual. Encode without rolling the highlights until
  // all reflection and contact terms have been combined.
  vec3 behind=encodeRGB(transmitted)*vignette;
  if(glassEnhance<1.)behind=mix(toScreen(transmitted)*falloff,behind,glassEnhance);
  behind=mix(behind,vec3(.027,.039,.067),shadeAmount);
  behind=mix(behind,vec3(.04,.055,.078),.022+.86*depthControl*depthControl);
  float glowLevel=(1.-.88*depthControl)*veil(.72);
  vec3 body=linearRGB(behind);
  vec3 reflected=mirror*(.32+.66*edge)+surround*.055;
  vec3 col=mix(body,reflected*veil(.64),F);
  vec3 milk=mix(vec3(1.),balance(mix(surround,transmitted,.5)),.23);
  float ambient=clamp(.18+sqrt(luma(sky+ground)*.54),.16,1.);
  vec2 tilt=pointerView*.10+strength*offset*.24;
  vec2 p=uv-tilt;
  float diagonal=dot(p,vec2(.79,.61));
  float silk=exp(-pow(abs(diagonal-.34)*3.45,2.));
  float topWash=exp(-dot(p+vec2(.48,.31),p+vec2(.48,.31))*10.);
  float foot=exp(-dot(p-vec2(.23,.53),p-vec2(.23,.53))*9.);
  float diffusion=(.019+.071*silk+.089*topWash+.055*foot)*ambient;
  float directWash=0.;
  if(glassEnhance>0.){
    vec2 d=delta-tilt;
    float poolLight=exp(-2.9*dot(d,d));
    float skyWash=clamp(.5-.48*R.y+.35*(.5-pos.y),0.,1.);
    float skyDiffusion=(.014+.077*skyWash+.035*silk*reflectedLight)*ambient*exposure;
    diffusion=mix(diffusion,skyDiffusion,glassEnhance);
    directWash=.11*poolLight*key*glassEnhance;
    milk=mix(milk,balance(surround),.22*glassEnhance);
  }
  float softEdge=exp(-max(inset,0.)/(.048*span));
  col+=milk*(diffusion+(.013+.039*lobes)*softEdge)*glowLevel;
  float shadow=shadeAt(xy);
  col*=1.-mix(1.18,.55,glassEnhance)*shadow;
  vec3 specular=sunlight*highlight*key*(.024+.33*edge)*veil(.50)*mix(1.,exposure,glassEnhance);
  specular+=rim*(.061*radial+.073*sweep+.07*softEdge*strength)*veil(.55)*(1.-.49*depthControl);
  col+=specular*(1.-1.18*shadow*(1.-glassEnhance))+milk*glowLevel*directWash;
  col*=1.-contact.b*.65;
  vec3 cool=mix(mix(sky,vec3(.52,.77,1.),.56),vec3(.46,1.,.09),fireLight);
  col+=(emission*contact.r+cool*contact.g)
       *(.15+edge*.51)*veil(.44);
  col+=wet*(.037+.18*edge)*rim*veil(.57);
  vec3 result=toScreen(col);
  ${filmLight}
  float edgeSpot=exp(-dot(focus,focus)*9.)*strength;
  float stripeLight=clamp(arc*(.63+.21*reflectedLight)+.2*key*glint+.80*edgeSpot,0.,1.);
  stripeLight=mix(stripeLight,.45+.18*reflectedLight+.7*edgeSpot,glassEnhance*(1.-sourceTrust));
  result*=1.-wall*(.58-.39*stripeLight);
  result=mix(result,vec3(.04,.032,.047),line*.55*(1.-stripeLight));
  float lit=line*.91*stripeLight+caustic*(.082*lobes+.18*edgeSpot)+.18*softEdge*edgeSpot;
  result=mix(result,clamp(rim,0.,1.),clamp(lit*(.63+.37*ambient)*(1.-shadeAmount*.38),0.,.97));
  result+=vec3(grain*.003+polish*.0009);
  gl_FragColor=vec4(result,mask);
}`
