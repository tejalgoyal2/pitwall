// The last step of a picture: render in real light values, let the brightest
// things bleed a little, then develop it like film (AgX), with grain and vignette.
import * as THREE from "three";

const QUAD = "varying vec2 u; void main(){ u=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }";
export interface Post { size(w: number, h: number): void; render(scene: THREE.Scene, cam: THREE.Camera, t: number): void; set(p: Partial<{ expo: number; bloom: number; punch: number; sat: number; wb: THREE.Vector3 }>): void; dispose(): void }

export function createPost(r: THREE.WebGLRenderer, samples = 4): Post {
  const main = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples }), small = [0, 1, 2, 3].map(() => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false })), tmp = [0, 1, 2, 3].map(() => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }));
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const mk = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) => new THREE.ShaderMaterial({ vertexShader: QUAD, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
  const down = mk("uniform sampler2D t; uniform vec2 px; uniform float cut; varying vec2 u; vec3 s(vec2 o){ vec3 c=min(texture2D(t,u+o*px).rgb,vec3(40.)); float l=max(c.r,max(c.g,c.b)); return c*max(l-cut,0.)/max(l,.0001); } void main(){ gl_FragColor=vec4((s(vec2(-1.,-1.))+s(vec2(1.,-1.))+s(vec2(-1.,1.))+s(vec2(1.,1.)))*.25,1.); }", { t: { value: null }, px: { value: new THREE.Vector2() }, cut: { value: 0 } });
  const blur = mk("uniform sampler2D t; uniform vec2 d; varying vec2 u; void main(){ vec3 c=texture2D(t,u).rgb*.1964; c+=(texture2D(t,u+d*1.41).rgb+texture2D(t,u-d*1.41).rgb)*.2969; c+=(texture2D(t,u+d*3.29).rgb+texture2D(t,u-d*3.29).rgb)*.0945; c+=(texture2D(t,u+d*5.18).rgb+texture2D(t,u-d*5.18).rgb)*.0104; gl_FragColor=vec4(c,1.); }", { t: { value: null }, d: { value: new THREE.Vector2() } });
  const last = mk(`uniform sampler2D t,b0,b1,b2,b3; uniform float expo,bloom,time,punch,sat; uniform vec2 res; uniform vec3 wb; varying vec2 u;
    vec3 agx(vec3 v){ const mat3 i=mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104); const float lo=-12.47393,hi=4.026069; v=i*v; v=clamp(log2(max(v,1e-10)),lo,hi); v=(v-lo)/(hi-lo); vec3 a=v*v,b=a*a; return 15.5*b*a-40.14*b*v+31.96*b-6.868*a*v+.4298*a+.1191*v-.00232; }
    vec3 out_(vec3 v){ const mat3 o=mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116); return o*v; }
    float h(vec2 p){ p=fract(p*vec2(127.1,311.7)); p+=dot(p,p+34.5); return fract(p.x*p.y); }
    void main(){ vec3 c=texture2D(t,u).rgb; vec3 b=texture2D(b0,u).rgb*.30+texture2D(b1,u).rgb*.28+texture2D(b2,u).rgb*.24+texture2D(b3,u).rgb*.18; c+=b*bloom; vec2 q=u-.5; c*=wb*expo*(1.-dot(q,q)*.42);
      c=agx(c); float l=dot(c,vec3(.2126,.7152,.0722)); c=pow(max(c,0.),vec3(punch)); c=l+(c-l)*sat; c=out_(c); c+=(h(u*res+fract(time)*61.)-.5)*.018; gl_FragColor=vec4(clamp(c,0.,1.),1.); }`,
    { t: { value: main.texture }, b0: { value: small[0].texture }, b1: { value: small[1].texture }, b2: { value: small[2].texture }, b3: { value: small[3].texture }, expo: { value: 1 }, bloom: { value: .1 }, time: { value: 0 }, punch: { value: 1.18 }, sat: { value: 1.22 }, wb: { value: new THREE.Vector3(1, 1, 1) }, res: { value: new THREE.Vector2() } });
  const s = new THREE.Scene(), q = new THREE.Mesh(g, down), c = new THREE.Camera(); q.frustumCulled = false; s.add(q);
  const pass = (m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) => { q.material = m; r.setRenderTarget(to); r.render(s, c); };
  return {
    size(w, h) { main.setSize(w, h); last.uniforms.res.value.set(w, h); small.forEach((x, i) => { const k = 4 << i, a = Math.max(2, Math.round(w / k)), b = Math.max(2, Math.round(h / k)); x.setSize(a, b); tmp[i].setSize(a, b); }); },
    set(p) { for (const k in p) last.uniforms[k].value = (p as any)[k]; },
    render(scene, cam, t) {
      const auto = r.toneMapping; r.toneMapping = THREE.NoToneMapping; r.setRenderTarget(main); r.render(scene, cam);
      if (last.uniforms.bloom.value > 0) small.forEach((x, i) => { const from = i ? small[i - 1] : main; down.uniforms.t.value = from.texture; down.uniforms.px.value.set(1 / from.width, 1 / from.height); down.uniforms.cut.value = i ? 0 : 1.1; pass(down, x); blur.uniforms.t.value = x.texture; blur.uniforms.d.value.set(1 / x.width, 0); pass(blur, tmp[i]); blur.uniforms.t.value = tmp[i].texture; blur.uniforms.d.value.set(0, 1 / x.height); pass(blur, x); });
      last.uniforms.time.value = t; pass(last, null); r.toneMapping = auto;
    },
    dispose() { main.dispose(); [...small, ...tmp].forEach((x) => x.dispose()); [down, blur, last].forEach((m) => m.dispose()); g.dispose(); },
  };
}
