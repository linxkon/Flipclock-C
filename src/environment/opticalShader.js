import { toneShader } from './tone.js'
// Photo probes and lens mips are sRGB textures, decoded by WebGL during
// sampling. The transparent canvases expect display RGB and straight alpha.
// Only coverage is blended by the browser over the untouched DOM photograph.
export const opticalShader = `
 uniform sampler2D photo, cloudField;
 // solar attenuates the directional source once. The local shadow map
 // represents the weaker loss of indirect light and photo transmission.
 uniform float cloudActive,solar,sourceTrust;
 float shadeAt(vec2 xy){
   return cloudActive>.5?texture2D(cloudField,xy).a:0.;
 }
 float sunAccess(){return cloudActive>.5?solar:1.;}
 uniform float plateRadius;
 uniform float fade,exposure,shadeAmount,powerKey,renderScale,shoulder;
 uniform vec2 lightAt;
 uniform vec3 crop,sky,ground,sunlight;
 float luma(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
 vec2 projectPhoto(vec2 p){return (p-.5)/crop.z+.5-crop.xy;}
 ${toneShader}
 vec3 balance(vec3 c){return clamp((c+.08)/(luma(c)+.08),.4,1.85);}
 vec3 ambientLight(vec4 env,float up){
   vec3 hemi=mix(ground,sky,up);
   float value=luma(env.rgb);
   vec3 tint=clamp((.16+.60*hemi+.4*env.rgb)/(.16+value),.37,1.92);
   return mix(vec3(1.),tint,.28)*(.52+.66*sqrt(value))*exposure;
 }
 float diffuseAccess(vec2 xy){return 1.-.55*shadeAt(xy);}
 vec3 keyLight(vec4 env){
   return sunlight*(sunAccess()*powerKey*env.a*exposure);
 }
 // CSS veil is a perceptual adjustment. Emission has a weaker response.
 float veil(float weight){
   float factor=1.-weight*shadeAmount;
   return factor*factor;
 }
 vec3 atmosphere(vec3 col,vec4 env,float depth,float density){
   float haze=smoothstep(.0,.90,1.-depth)*density;
   return mix(col,mix(env.rgb,sky,.17)*veil(.92),haze);
 }
`
