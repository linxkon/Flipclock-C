// All terms live in plate coordinates. The original substrate is visible
// below the warm stroke. A bead bends its own transmitted ray.
export const filmUniforms = `
uniform sampler2D climateAtlas,wipeField;
uniform float filmPower,iceMode,growth;
`
export const filmOptics = `
  float film=0.,crystal=0.,drop=0.,rimWater=0.,clearance=0.;
  vec2 dropletNormal=vec2(0.);
  if(filmPower>0.){
    vec2 texel=1./vec2(textureSize(climateAtlas,0));
    vec2 atlasUV=vec2(local.x,(clamp(local.y,.007,.993)+card)/3.);
    vec4 material=texture2D(climateAtlas,atlasUV);
    float heat=texture2D(wipeField,atlasUV).r;
    clearance=smoothstep(.03,.83,heat);
    float water=(1.-clearance)*filmPower;
    float distanceFromEdge=max(0.,inset/span);
    float seal=1.-smoothstep(.01,.33,distanceFromEdge);
    float arrival=material.b/max(.001,material.g);
    float front=growth-.75*heat;
    float frozen=iceMode*smoothstep(arrival-.035,arrival+.035,front);
    crystal=frozen*material.g*water*(.6+.4*seal);
    float moisture=material.a;
    film=water*(.18+moisture)*(.56+.44*seal);
    film*=mix(.46+.54*growth,.58+seal*.42,iceMode);
    float edgeWater=4.*clearance*(1.-clearance);
    rimWater=filmPower*edgeWater*(.22+material.r*.78);
    float height=material.r;
    float appear=smoothstep(.12,.73,height+.35*growth-.34-.49*clearance);
    drop=appear*water*(1.-.69*iceMode);
    dropletNormal=vec2(texture2D(climateAtlas,atlasUV-vec2(texel.x,0.)).r-
                        texture2D(climateAtlas,atlasUV+vec2(texel.x,0.)).r,
                        texture2D(climateAtlas,atlasUV-vec2(0.,texel.y)).r-
                        texture2D(climateAtlas,atlasUV+vec2(0.,texel.y)).r);
    rough*=clamp(1.+film*.87+crystal*.59-clearance*.63*filmPower-drop*.82,.16,2.);
    slope+=dropletNormal*drop*.44+vec2(grain,polish)*(.044*crystal+.008*film);
  }
`
export const filmLight = `
  if(filmPower>0.){
    vec3 silver=mix(vec3(.81,.91,.96),vec3(.71,.87,1.),iceMode);
    vec3 vapor=mix(silver,sqrt(max(vec3(0.),sky)),.24);
    float glitter=clamp(.84+grain*.14+polish*.12+radial*.66,.35,1.33);
    float bright=.94-.33*depthControl;
    result=mix(result,vapor*bright,clamp(film*(.37+.12*grain),0.,.52));
    result=mix(result,silver*glitter,clamp(crystal*1.32,0.,.94));
    float glint=dot(dropletNormal,normalize(vec2(-.47,-.83)+delta*.5));
    glint=mix(glint,dot(dropletNormal,axis)*(.36+.64*sourceTrust*sunAccess()),glassEnhance);
    result*=1.-drop*(.27+.29*max(-glint,0.));
    result+=silver*drop*(.12+.76*max(glint,0.)+.18*pow(max(-glint,0.),2.));
    result+=silver*(rimWater*.21+crystal*.08*glitter);
  }
`
