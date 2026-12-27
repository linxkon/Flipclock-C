// Use the same displacement field for wallpaper and weather. Distances
// are inverse distances: a larger value is closer to the viewer.
export const projection = `
uniform sampler2D depthField;
uniform vec4 photoRect;
uniform vec2 displacement;
vec2 sceneUV(vec2 p){
  vec2 uv=photoRect.xy+p*photoRect.zw;
  if(photoRect.z>0. && dot(displacement,displacement)>0.)
    uv+=displacement*(texture2D(depthField,uv).b-.36);
  return uv;
}
`
export const occlusion =
  projection +
  `
vec2 terrainAt(vec2 p){
  if(photoRect.z<=0.)return vec2(0.);
  return texture2D(depthField,sceneUV(p)).rg;
}
float visibleAt(vec2 pixel,vec2 resolution,float d){
  if(d>=.94 || photoRect.z<=0.)return 1.;
  vec2 terrain=terrainAt(projectPhoto(pixel/resolution));
  return 1.-.98*terrain.g*smoothstep(-.075,.075,terrain.r-d);
}
`
