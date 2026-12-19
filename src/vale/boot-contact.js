// Small, soft contact shadows under the wizard's moving boots. A pair of
// local volumes samples the already resolved scene depth. Nothing is drawn
// on hidden floors, neighbouring steps or the other side of a broken wall.
import * as T from 'three';

const vertexShader = /* glsl */ `
  attribute vec4 foot;
  attribute vec2 heading;
  uniform mat4 clipFromWorld;
  uniform sampler2D tDepth;
  uniform vec2 nearFar;
  varying vec4 base;
  varying vec2 axis;
  void main(){
    base=foot;
    axis=heading;
    // A blade or a near wall covering the whole ankle is not a receiver.
    vec4 pin=clipFromWorld*vec4(foot.xyz+vec3(0.,.13,0.),1.);
    float z=textureLod(tDepth,.5+.5*pin.xy/pin.w,0.).r;
    float sampleDist=nearFar.x*nearFar.y/(nearFar.y+(nearFar.x-nearFar.y)*z);
    base.w*=1.-smoothstep(.15,.24,pin.w-sampleDist);
    vec2 lateral=vec2(-heading.y,heading.x);
    vec2 offset=heading*position.x*.325+lateral*position.z*.213;
    vec3 world=foot.xyz+vec3(offset.x,position.y*.126,offset.y);
    gl_Position=clipFromWorld*vec4(world,1.);
  }
`;
const fragmentShader = /* glsl */ `
  uniform mat4 worldFromClip;
  uniform sampler2D tDepth;
  uniform sampler2D tDrawn;
  uniform vec2 uSize;
  uniform vec4 uShock;
  varying vec4 base;
  varying vec2 axis;
  void main(){
    vec2 uv=gl_FragCoord.xy/uSize;
    float z=texelFetch(tDepth,ivec2(gl_FragCoord.xy),0).r;
    vec4 p=worldFromClip*vec4(uv*2.-1.,z*2.-1.,1.);
    vec3 rel=p.xyz/p.w-base.xyz;
    vec3 n=cross(dFdx(rel),dFdy(rel));
    float up=n.y*inversesqrt(max(1.e-20,dot(n,n)));
    float h=1.-smoothstep(.054,.122,abs(rel.y));
    float strength=base.w*h*smoothstep(.36,.87,up);
    if(strength<.001)discard;
    // Skip the moving band of the blast where colour and depth disagree.
    if(uShock.w>0.){
      float d=length((uv-uShock.xy)*vec2(uSize.x/uSize.y,1.));
      float edge=abs(d-uShock.z)/(.02+.08*uShock.z);
      strength*=smoothstep(1.8,2.9,edge);
    }
    vec2 lateral=vec2(-axis.y,axis.x);
    vec2 at=vec2(dot(rel.xz,axis),dot(rel.xz,lateral));
    float arch=max(0.,abs(at.x)-.081);
    float core=exp(-115.*arch*arch-170.*at.y*at.y);
    float falloff=max(0.,1.-dot(at*vec2(3.09,4.71),at*vec2(3.09,4.71)));
    vec3 c=textureLod(tDrawn,uv,0.).rgb;
    float lit=1.-smoothstep(1.18,3.,max(max(c.r,c.g),c.b));
    float amount=(.20*core+.153*falloff*falloff)*strength*lit;
    gl_FragColor=vec4(vec3(1.)-amount*vec3(1.,.98,.89),1.);
  }
`;
const clamp=T.MathUtils.clamp;
const sides=['Left','Right'];

export function createBootContacts(ctx,stage,uniforms) {
  const {world,veil}=ctx;
  const box=new T.BoxGeometry(2,2,2);
  const geo=new T.InstancedBufferGeometry();
  geo.setAttribute('position',box.attributes.position);
  geo.setIndex(box.index);
  const foot=new T.InstancedBufferAttribute(new Float32Array(32*4),4).setUsage(T.DynamicDrawUsage);
  const heading=new T.InstancedBufferAttribute(new Float32Array(32*2),2).setUsage(T.DynamicDrawUsage);
  geo.setAttribute('foot',foot);
  geo.setAttribute('heading',heading);
  geo.instanceCount=0;
  const clip=new T.Matrix4(),inverse=new T.Matrix4(),nearFar=new T.Vector2();
  const {tDepth,tDrawn,uSize,uShock}=uniforms;
  const pass=new T.ShaderMaterial({
    name:'Bellwater boot contacts', vertexShader,fragmentShader,
    uniforms:{tDepth,tDrawn,uSize,uShock,nearFar:{value:nearFar},
      clipFromWorld:{value:clip},worldFromClip:{value:inverse}},
    side:T.BackSide,depthTest:false,depthWrite:false,transparent:true,
    blending:T.CustomBlending,blendSrc:T.DstColorFactor,blendDst:T.ZeroFactor,
  });
  const mesh=new T.Mesh(geo,pass);
  mesh.name='Bellwater · footfalls';
  mesh.frustumCulled=false;
  mesh.renderOrder=1;
  stage.add(mesh);
  const ankle=new T.Vector3(),toe=new T.Vector3(),v=new T.Vector3(),dir=new T.Vector3();
  const circle=veil?.uniforms.uVeil.value;
  const rig=new WeakMap();
  let enabled=true;
  function blocked(eye,point) {
    dir.subVectors(point,eye);
    const distance=dir.length();
    if(distance<.32)return true;
    dir.multiplyScalar(1/distance);
    const end=distance-.13;
    return world.stoneRay?.(eye,dir,end)!=null || world.coverRay?.(eye,dir,end)!=null || !!ctx.walls?.cross(eye,point);
  }
  function prepare(camera) {
    geo.instanceCount=0;
    mesh.visible=false;
    if(!enabled || !ctx.players || Math.abs(uniforms.uDoom.value)>.001)return;
    const eye=camera.position;
    const gain=ctx.quality==='high'?.65:1;
    let count=0;
    for(const a of ctx.players){
      const model=a.model;
      if(!a.hp||a.id===ctx.hideActor||!a.w.grounded||!model?.body.visible||model.is.fly||model.is.dead)continue;
      const distance=eye.distanceToSquared(a.p);
      if(distance>19**2||distance<.47)continue;
      v.copy(a.p).project(camera);
      if(v.z< -1||v.z>1||Math.abs(v.x)>1.3||Math.abs(v.y)>1.23)continue;
      if(a.id && blocked(eye,v.copy(a.p).setY(a.p.y+.93)))continue;
      let alpha=gain*clamp((19-Math.sqrt(distance))*.2,0,1);
      if(circle && circle.z>=0){
        const edge=circle.z-Math.hypot(a.p.x-circle.x,a.p.z-circle.y);
        alpha*=clamp((edge-.6)/1.5,0,1);
        if(alpha===0)continue;
      }
      if(!rig.has(model))rig.set(model,sides.map(s=>[model.bones[s+'Foot'],model.bones[s+'ToeBase']]));
      for(const [joint,tip] of rig.get(model)){
        if(!joint || !tip || count>=foot.count)continue;
        ankle.setFromMatrixPosition(joint.matrixWorld);
        toe.setFromMatrixPosition(tip.matrixWorld);
        const dx=toe.x-ankle.x,dz=toe.z-ankle.z;
        const len=Math.hypot(dx,dz);
        if(len<.065||len>.28)continue;
        const x=ankle.x+dx*.43,z=ankle.z+dz*.43;
        if((x-a.p.x)**2+(z-a.p.z)**2>1.2)continue;
        const y=world.walk(x,z,a.p.y);
        if(y<world.waterAt(x,z)-.005||Math.abs(a.p.y-y)>.18)continue;
        const lift=Math.min(ankle.y-.106,toe.y-.028)-y;
        const strength=alpha*clamp((.16-lift)*8,0,1)*clamp((.12+lift)*14,0,1);
        if(!(strength>.01)|| (a.id&&blocked(eye,ankle)))continue;
        foot.setXYZW(count,x,y,z,strength);
        heading.setXY(count,dx/len,dz/len);
        count++;
      }
    }
    if(!count)return;
    clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    inverse.copy(clip).invert();
    nearFar.set(camera.near,camera.far);
    mesh.visible=true;
    geo.instanceCount=count;
    foot.needsUpdate=heading.needsUpdate=true;
  }
  return {
    prepare,
    dispose(){mesh.removeFromParent();geo.dispose();box.dispose();pass.dispose();},
    get count(){return geo.instanceCount;},
    get enabled(){return enabled;},
    set enabled(value){enabled=Boolean(value);},
  };
}
