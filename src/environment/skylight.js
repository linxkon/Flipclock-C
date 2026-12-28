import { occlusion } from '../depth/shader.js'
import { opticalShader } from './opticalShader.js'
import { Mesh, PlaneGeometry, ShaderMaterial } from 'three'

export function skylight(uniforms) {
  const mesh = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({
      uniforms,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      vertexShader: `
      varying vec2 st;
      void main(){st=vec2(uv.x,1.-uv.y);gl_Position=vec4(position.xy,0.,1.);}`,
      fragmentShader:
        opticalShader +
        occlusion +
        `
      varying vec2 st;
      uniform float clockTime,confidence,rainRate;
      uniform vec2 screen;
      uniform sampler2D scatter;
      void main(){
        vec2 p=projectPhoto(st);
        vec2 depth=terrainAt(p);
        float opening=1.-depth.g*smoothstep(.27,.72,depth.r);
        // Weak aerial perspective in middle-distance bands, excluding sky
        // and close silhouettes. No time-dependent fog simulation here.
        float valley=depth.g*smoothstep(.10,.29,depth.r)*(1.-smoothstep(.34,.63,depth.r));
        float mist=valley*smoothstep(.12,.5,p.y)*.112*fade;
        vec3 mistColor=toScreen((sky*.58+vec3(.28,.32,.37))*veil(.76));
        if(confidence==0.){
          gl_FragColor=vec4(mistColor,mist);
          return;
        }
        if(confidence<0.){
          // Rain veil, biased towards the sky and the soft edges of the pane.
          vec2 uv=p+vec2(sin(clockTime*.079+p.y*7.)*.021,.0);
          vec3 regionTint=texture2D(photo,uv).rgb;
          float haze=.46+.27*sin(uv.x*9.+uv.y*4.)+.19*cos(uv.y*14.-clockTime*.052);
          float edge=smoothstep(.27,.63,length(st-.5));
          vec3 col=mix(sky,regionTint,.46)+exposure*vec3(.034,.05,.062);
          float a=(.023+.091*haze+.088*edge)*(.59+.41*exposure);
          gl_FragColor=vec4(toScreen(col*veil(.73)),fade*a*(.26+.74*opening)*(.38+.62*rainRate)+mist*.55);
          return;
        }
        vec2 d=p-lightAt;
        float distanceToSky=length(vec2(d.x*screen.x/screen.y,d.y));
        float range=(1.-smoothstep(.07,.94,distanceToSky))*smoothstep(-.093,.09,d.y);
        vec2 drift=vec2(.008*sin(clockTime*.21),.003*cos(clockTime*.13))*d.y;
        vec3 field=texture2D(scatter,p+drift).rgb;
        float access=field.r*.66+.17*(texture2D(scatter,p+drift*2.).r+texture2D(scatter,p).r);
        float air=.91+.09*sin(clockTime*.29+13.*p.y+5.*p.x);
        float shafts=range*access*(.93-.52*field.b)*air;
        float bloom=field.g*exp(-distanceToSky*4.);
        float alpha=confidence*fade*sunAccess()*(enhanced>.5?1.:1.-shadeAt(st))*(.53*shafts+.25*bloom)*(1.-shadeAmount*.82);
        vec3 col=toScreen(mix(vec3(1.,.74,.44),sunlight,.72)*1.3*veil(.56));
        float rays=alpha/(1.+alpha)*opening;
        gl_FragColor=vec4(mix(mistColor,col,rays/max(.0001,rays+mist)),rays+mist);
      }`,
    }),
  )
  mesh.frustumCulled = false
  mesh.renderOrder = -2
  return mesh
}
