// Light for the model. The sky is an environment map; how much of it each spot
// can see is worked out once, on the graphics card, from a height picture of
// the finished scene. At night a second picture holds the pools of lamp light.
// Every scenery material is patched to read both.
import * as THREE from "three";
import { rng, type Place } from "./data";

export interface Mood {
  /** where the sun or moon stands: degrees round from the right, degrees up */ sun: [number, number]; sunColor: string; sunPower: number;
  zenith: string; horizon: string; earth: string; sky: number; exposure: number;
  /** 0 day, 1 night: lamps and windows */ night: number; haze: string; /** how soft the sun's edge is */ soft?: number; /** the sky you see from the trackside, where it differs from the one that lights the land */ dome?: [zenith: string, horizon: string];
}
export const MOODS: Record<string, Mood> = {
  noon: { sun: [158, 47], sunColor: "#fff1de", sunPower: 3.5, zenith: "#7d9cbd", horizon: "#d8dcdb", earth: "#8f8776", sky: 1.12, exposure: .90, night: 0, haze: "#c7d0d4", dome: ["#3f77b8", "#cbdae4"] },
  morning: { sun: [155, 36], sunColor: "#ffe9cd", sunPower: 3.7, zenith: "#7b98b8", horizon: "#dfdfd9", earth: "#8b806d", sky: 1.08, exposure: .90, night: 0, haze: "#cdd2d1", dome: ["#3f79ba", "#dce1de"] },
  gold: { sun: [161, 27], sunColor: "#ffd6a6", sunPower: 4.1, zenith: "#7a8fae", horizon: "#e3d6c3", earth: "#85765f", sky: 1.05, exposure: .92, night: .08, haze: "#d3cabb", dome: ["#4377b3", "#ead8bc"] },
  grey: { sun: [150, 52], sunColor: "#f6f3ec", sunPower: 1.7, zenith: "#a3acb3", horizon: "#d6d9d9", earth: "#7b7a72", sky: 1.45, exposure: .92, night: .04, haze: "#c3c9cb", soft: 5, dome: ["#8f9ca6", "#d3d8d9"] },
  dusk: { sun: [168, 17], sunColor: "#ffcfa6", sunPower: 1.15, zenith: "#5e6674", horizon: "#b8a896", earth: "#5b564e", sky: 1.12, exposure: 1.06, night: .82, haze: "#7d7a80", dome: ["#2b3b5c", "#c08d72"] },
  night: { sun: [150, 46], sunColor: "#c3ccd8", sunPower: .8, zenith: "#28303c", horizon: "#555a62", earth: "#2c2b2a", sky: .86, exposure: 1.10, night: 1, haze: "#262b34", dome: ["#0e131d", "#39404c"] },
};

/** Shared by every patched material in one scene. */
export interface Uniforms { [k: string]: THREE.IUniform }
export const makeUniforms = (p: Place, mood: Mood): Uniforms => ({
  uRect: { value: new THREE.Vector4(p.rect.x0, p.rect.z0, p.rect.w, p.rect.h) }, uSky: { value: null }, uLamp: { value: null }, uHeight: { value: null }, uNoise: { value: noiseTexture() },
  uNight: { value: mood.night }, uTime: { value: 0 }, uFocus: { value: new THREE.Vector4(0, 0, 0, 0) }, uBaked: { value: 0 },
  uHaze: { value: new THREE.Color(mood.haze) }, uFog: { value: new THREE.Vector3(1e4, 2e4, 0) }, uWet: { value: 0 },
});

let noiseT: THREE.DataTexture | null = null;
/** Four tiling octaves of soft noise, one per channel. */
export function noiseTexture() {
  if (noiseT) return noiseT; const n = 256, d = new Uint8Array(n * n * 4), R = rng(4242);
  [8, 24, 64, 256].forEach((c, ch) => {
    const g = Array.from({ length: c * c }, () => R()), at = (i: number, j: number) => g[(((j % c) + c) % c) * c + (((i % c) + c) % c)];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let v = 0, a = .62, f = 1; for (let o = 0; o < (ch === 3 ? 1 : 3); o++) { const u = (x / n) * c * f, w = (y / n) * c * f, i = Math.floor(u), j = Math.floor(w), s = u - i, t = w - j, ss = s * s * (3 - 2 * s), tt = t * t * (3 - 2 * t); v += a * ((at(i, j) * (1 - ss) + at(i + 1, j) * ss) * (1 - tt) + (at(i, j + 1) * (1 - ss) + at(i + 1, j + 1) * ss) * tt); a *= .5; f *= 2; } d[(y * n + x) * 4 + ch] = Math.min(255, (ch === 3 ? v / .62 : v / 1.085) * 255); }
  });
  noiseT = new THREE.DataTexture(d, n, n); noiseT.wrapS = noiseT.wrapT = THREE.RepeatWrapping; noiseT.magFilter = THREE.LinearFilter; noiseT.minFilter = THREE.LinearMipmapLinearFilter; noiseT.generateMipmaps = true; noiseT.anisotropy = 8; noiseT.needsUpdate = true; return noiseT;
}

export interface Patch { key: string; vertPars?: string; vert?: string; pars?: string; color?: string; rough?: string; metal?: string; normal?: string; glow?: string; /** how lamps fade above the ground */ lamp?: number; /** ground reads its sky straight from the map; walls look a little outwards */ flat?: boolean; /** never fades away in front of the followed car */ solid?: boolean; /** the last word, after every light */ last?: string; /** lit as drawn, whichever way a face points: leaves */ leaf?: boolean; /** stands clear of everything: no baked shade */ open?: boolean }
const PARS = /* glsl */`
  varying vec3 vW; varying vec3 vWN; uniform vec4 uRect; uniform sampler2D uSky, uLamp, uHeight, uNoise; uniform float uNight, uTime, uBaked, uWet; uniform vec4 uFocus; uniform vec3 uHaze, uFog;
  vec2 mapUv(vec2 p){ return (p-uRect.xy)/uRect.zw; }
  vec4 nz(vec2 p){ return texture2D(uNoise,p); }
  float hash1(vec2 p){ p=fract(p*vec2(.1031,.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x); }`;
export function patch<T extends THREE.MeshStandardMaterial>(m: T, U: Uniforms, o: Patch): T {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>\nvarying vec3 vW; varying vec3 vWN; uniform float uTime;\n${o.vertPars ?? ""}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${o.vert ?? ""}`)
      .replace("#include <project_vertex>", `#include <project_vertex>
        vec4 w_=vec4(transformed,1.); vec3 n_=objectNormal;
        #ifdef USE_INSTANCING
          w_=instanceMatrix*w_; n_=mat3(instanceMatrix)*n_;
        #endif
        vW=(modelMatrix*w_).xyz; vWN=mat3(modelMatrix)*n_;`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\n${PARS}\n${o.pars ?? ""}`)
      .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>
        ${o.solid ? "" : `if(uFocus.w>0.){ vec3 e_=uFocus.xyz-cameraPosition; float l_=dot(e_,e_), t_=clamp(dot(vW-cameraPosition,e_)/l_,0.,1.); if(t_<.93){ float r_=length(vW-cameraPosition-e_*t_), k_=smoothstep(.25,1.05,r_/(.55+.5*(1.-t_))); if(k_<1. && k_*uFocus.w+1.-uFocus.w<hash1(floor(gl_FragCoord.xy))*.98+.01) discard; } }`}`)
      .replace("#include <normal_fragment_begin>", o.leaf ? "float faceDirection=1.; vec3 normal=normalize(vNormal); vec3 nonPerturbedNormal=normal;" : "#include <normal_fragment_begin>")
      .replace("#include <color_fragment>", `#include <color_fragment>\n${o.color ?? ""}`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>\n${o.rough ?? ""}`)
      .replace("#include <metalnessmap_fragment>", `#include <metalnessmap_fragment>\n${o.metal ?? ""}`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n${o.normal ?? ""}`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\n${o.glow ?? ""}`)
      .replace("#include <aomap_fragment>", `
        { vec3 wn_=normalize(vWN); ${o.leaf ? "" : "if(!gl_FrontFacing) wn_=-wn_;"} float up_=${o.flat ? "1." : "smoothstep(.35,.8,wn_.y)"};
          vec2 q_=mapUv(vW.xz+wn_.xz*.22*(1.-up_)); vec4 a_=texture2D(uSky,q_), g_=texture2D(uHeight,q_); float h_=max(0.,vW.y-g_.g);
          float wall_=h_<.8?mix(a_.r,a_.g,h_/.8):h_<2.5?mix(a_.g,a_.b,(h_-.8)/1.7):mix(a_.b,1.,smoothstep(2.5,9.,h_));
          float sky_=${o.open ? "1." : "mix(1.,mix(max(wall_,.24),a_.r,up_),uBaked)"};
          reflectedLight.indirectDiffuse*=sky_*mix(.86,1.,sky_); reflectedLight.indirectSpecular*=sky_;
          vec3 l_=texture2D(uLamp,mapUv(vW.xz+wn_.xz*.35*(1.-up_))).rgb*exp(-h_*${(o.lamp ?? .55).toFixed(2)}-max(0.,g_.g-vW.y-.15)*9.)*mix(.62,1.,up_);
          reflectedLight.directDiffuse+=l_*diffuseColor.rgb*(1.-metalnessFactor); }
${o.last ?? ""}`)
      .replace("#include <opaque_fragment>", `
        if(uFog.z>0.){ float f_=smoothstep(uFog.x,uFog.y,distance(vW.xz,cameraPosition.xz)); outgoingLight=mix(outgoingLight,uHaze,f_*f_*uFog.z); }
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `c:${o.key}`;
  return m;
}

/** A small painted sky, prefiltered so every rough surface can be lit by it. */
export function makeSky(renderer: THREE.WebGLRenderer, mood: Mood) {
  const g = new THREE.SphereGeometry(10, 48, 24), sc = new THREE.Scene(), [a, e] = mood.sun.map((v) => (v * Math.PI) / 180), dir = new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e));
  const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, toneMapped: false, uniforms: { z: { value: new THREE.Color(mood.zenith) }, h: { value: new THREE.Color(mood.horizon) }, g: { value: new THREE.Color(mood.earth) }, s: { value: new THREE.Color(mood.sunColor) }, d: { value: dir }, k: { value: mood.night } },
    vertexShader: "varying vec3 v; void main(){ v=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
    fragmentShader: "varying vec3 v; uniform vec3 z,h,g,s,d; uniform float k; void main(){ vec3 n=normalize(v); float y=n.y; vec3 c=y>0.?mix(h,z,pow(y,.45)):mix(h*.55,g*.42,smoothstep(0.,-.25,y)); float t=max(0.,dot(n,d)); c+=s*(pow(t,6.)*.35+pow(t,64.)*1.2)*(1.-k*.85); gl_FragColor=vec4(c,1.); }" });
  sc.add(new THREE.Mesh(g, m)); const pm = new THREE.PMREMGenerator(renderer), rt = pm.fromScene(sc, .02); pm.dispose();
  return { env: rt.texture, dir, dome: { g, m }, dispose() { rt.dispose(); g.dispose(); m.dispose(); } };
}

export interface Lamp { x: number; z: number; r: number; color: THREE.Color; power: number }
/** Look straight down at the finished scene, keep its heights, and work out how much sky every spot sees. */
export function bake(renderer: THREE.WebGLRenderer, scene: THREE.Scene, land: THREE.Object3D[], hide: THREE.Object3D[], p: Place, lamps: Lamp[], U: Uniforms, small: boolean) {
  const { rect: r } = p, big = small ? 1024 : 2048, w = r.w >= r.h ? big : Math.round((big * r.w) / r.h), h = r.w >= r.h ? Math.round((big * r.h) / r.w) : big;
  const rt = (a: number, b: number, type: THREE.TextureDataType, f: THREE.PixelFormat = THREE.RGBAFormat, depth = false) => new THREE.WebGLRenderTarget(a, b, { type, format: f, depthBuffer: depth, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
  const top = rt(w, h, THREE.HalfFloatType, THREE.RGBAFormat, true), ground = rt(w, h, THREE.HalfFloatType, THREE.RGBAFormat, true), both = rt(w, h, THREE.HalfFloatType), sky = rt(w >> 1, h >> 1, THREE.HalfFloatType), skyB = rt(w >> 1, h >> 1, THREE.HalfFloatType), lamp = rt(1024, Math.round((1024 * r.h) / r.w), THREE.HalfFloatType);
  const cam = new THREE.OrthographicCamera(r.x0, r.x0 + r.w, -r.z0, -(r.z0 + r.h), 1, 400); cam.position.set(0, 200, 0); cam.up.set(0, 0, -1); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
  const om = new THREE.ShaderMaterial({ side: THREE.DoubleSide, vertexShader: "varying float y; void main(){ vec4 q=vec4(position,1.);\n#ifdef USE_INSTANCING\nq=instanceMatrix*q;\n#endif\nq=modelMatrix*q; y=q.y; gl_Position=projectionMatrix*viewMatrix*q; }", fragmentShader: "varying float y; void main(){ gl_FragColor=vec4(y,0.,0.,1.); }" });
  const old = { t: renderer.getRenderTarget(), c: renderer.getClearColor(new THREE.Color()), a: renderer.getClearAlpha(), auto: renderer.shadowMap.autoUpdate, bg: scene.background, env: scene.environment }; renderer.shadowMap.autoUpdate = false; renderer.setClearColor(0, 1); scene.overrideMaterial = om;
  const vis = new Map<THREE.Object3D, boolean>(), only = (f: (o: THREE.Object3D) => boolean) => scene.children.forEach((o) => { if (!vis.has(o)) vis.set(o, o.visible); o.visible = vis.get(o)! && f(o); });
  const L = new Set(land), X = new Set(hide);
  only((o) => L.has(o)); renderer.setRenderTarget(ground); renderer.clear(); renderer.render(scene, cam);
  only((o) => !X.has(o)); renderer.setRenderTarget(top); renderer.clear(); renderer.render(scene, cam);
  vis.forEach((v, o) => (o.visible = v)); scene.overrideMaterial = null;
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), qs = new THREE.Scene(), qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); quad.frustumCulled = false; qs.add(quad);
  const VS = "varying vec2 u; void main(){ u=uv; gl_Position=vec4(position.xy,0.,1.); }", pass = (m: THREE.ShaderMaterial, t: THREE.WebGLRenderTarget, clear = true) => { quad.material = m; renderer.setRenderTarget(t); if (clear) renderer.clear(); renderer.autoClear = false; renderer.render(qs, qc); renderer.autoClear = true; };
  // the picture is stored top-down; flip so that v runs with z like every other map here
  const mm = new THREE.ShaderMaterial({ uniforms: { a: { value: top.texture }, b: { value: ground.texture } }, vertexShader: VS, fragmentShader: "varying vec2 u; uniform sampler2D a,b; void main(){ vec2 q=vec2(u.x,1.-u.y); gl_FragColor=vec4(texture2D(a,q).r,texture2D(b,q).r,0.,1.); }" }); pass(mm, both);
  const PASSES = small ? 4 : 8, am = new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, uniforms: { a: { value: both.texture }, k: { value: 0 }, sz: { value: new THREE.Vector2(r.w, r.h) } }, vertexShader: VS, fragmentShader: `
    varying vec2 u; uniform sampler2D a; uniform float k; uniform vec2 sz; const float ND=${PASSES}.*4.;
    float n1(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
    void main(){ vec4 c=texture2D(a,u); vec3 h=vec3(c.r+.02,c.g+.8,c.g+2.5), o=vec3(0.); float j=n1(gl_FragCoord.xy);
      for(int d=0;d<4;d++){ float t=6.2831853*(k*4.+float(d)+j)/ND; vec2 v=vec2(cos(t),sin(t)); vec3 m=vec3(0.); float s=.10*(1.+.5*j);
        for(int i=0;i<15;i++){ float y=texture2D(a,u+v*s/sz).r; vec3 e=(vec3(y)-h)/s; m=max(m,e); s*=1.42; }
        o+=1./(1.+m*m); }
      gl_FragColor=vec4(o/ND,1.); }` });
  for (let i = 0; i < PASSES; i++) { am.uniforms.k.value = i; pass(am, sky, i === 0); }
  const bm = (t: THREE.Texture, dx: number, dy: number) => new THREE.ShaderMaterial({ uniforms: { a: { value: t }, h: { value: both.texture }, d: { value: new THREE.Vector2(dx, dy) } }, vertexShader: VS, fragmentShader: "varying vec2 u; uniform sampler2D a,h; uniform vec2 d; void main(){ float y=texture2D(h,u).r; vec4 s=vec4(0.); float w=0.; for(int i=-2;i<=2;i++){ vec2 q=u+d*float(i); float k=exp(-float(i*i)*.3)*exp(-abs(texture2D(h,q).r-y)*5.); s+=texture2D(a,q)*k; w+=k; } gl_FragColor=s/w; }" });
  const b1 = bm(sky.texture, 2 / w, 0), b2 = bm(skyB.texture, 0, 2 / h); pass(b1, skyB); pass(b2, sky);
  // lamps: one soft disc each, added up
  const lg = new THREE.InstancedBufferGeometry(); lg.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); lg.setIndex([0, 1, 2, 0, 2, 3]); lg.instanceCount = lamps.length;
  lg.setAttribute("l", new THREE.InstancedBufferAttribute(new Float32Array(lamps.flatMap((q) => [((q.x - r.x0) / r.w) * 2 - 1, ((q.z - r.z0) / r.h) * 2 - 1, (q.r / r.w) * 2, (q.r / r.h) * 2])), 4)); lg.setAttribute("c", new THREE.InstancedBufferAttribute(new Float32Array(lamps.flatMap((q) => [q.color.r * q.power, q.color.g * q.power, q.color.b * q.power])), 3));
  const lm = new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: "attribute vec4 l; attribute vec3 c; varying vec2 u; varying vec3 k; void main(){ u=position.xy; k=c; gl_Position=vec4(l.xy+position.xy*l.zw,0.,1.); }", fragmentShader: "varying vec2 u; varying vec3 k; void main(){ float d=dot(u,u); if(d>1.) discard; float f=(1.-d); gl_FragColor=vec4(k*f*f/(1.+d*5.),1.); }" });
  renderer.setRenderTarget(lamp); renderer.clear(); if (lamps.length) { const q = new THREE.Mesh(lg, lm), s = new THREE.Scene(); q.frustumCulled = false; s.add(q); renderer.render(s, qc); }
  U.uSky.value = sky.texture; U.uHeight.value = both.texture; U.uLamp.value = lamp.texture; U.uBaked.value = 1;
  renderer.setRenderTarget(old.t); renderer.setClearColor(old.c, old.a); renderer.shadowMap.autoUpdate = old.auto;
  [om, mm, am, b1, b2, lm].forEach((m) => m.dispose()); quad.geometry.dispose(); lg.dispose(); top.dispose(); ground.dispose(); skyB.dispose();
  return { dispose() { sky.dispose(); both.dispose(); lamp.dispose(); } };
}
