import { clamp } from './wind.js'

export const linear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
export const encode = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)

// Both shoulders join with unit slope. Retain some of the V5.8 rational
// tail to avoid rounding bright saturated colours to 255 too early.
const softness = 0.6
export function displayRGB(rgb, knee = 0.7, enhanced = true) {
  const peak = Math.max(0, ...rgb)
  if (peak <= knee) return rgb.map((c) => Math.round(255 * encode(clamp(c))))
  const x = Math.min(1e10, (peak - knee) / (1 - knee))
  const roll = x / (1 + x)
  const mapped = enhanced ? roll + (x / Math.hypot(1, x) - roll) * softness : roll
  const gain = (knee + (1 - knee) * mapped) / peak
  return rgb.map((c) => Math.round(255 * encode(clamp(c * gain))))
}
export const toneShader = `
 uniform float enhanced;
 vec3 linearRGB(vec3 c){
   return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(.04045,c));
 }
 vec3 encodeRGB(vec3 c){
   return mix(12.92*c,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));
 }
 vec3 toScreen(vec3 c){
   c=max(vec3(0.),c);
   float peak=max(c.r,max(c.g,c.b));
   float x=min(1.e10,max(0.,peak-shoulder)/(1.-shoulder));
   float mapped=x/(1.+x);
   if(enhanced>0.)mapped=mix(mapped,x*inversesqrt(1.+x*x),enhanced*${softness});
   float roll=shoulder+(1.-shoulder)*mapped;
   return encodeRGB(c*min(1.,roll/max(.00001,peak)));
 }
`
