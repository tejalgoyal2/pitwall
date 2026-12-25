// The last look: lens blur away from the subject, as if the model were small
// and the camera close, a little bloom from the lamps, and a soft tone curve.
import * as THREE from "three";

export class Finish {
  private rt: THREE.WebGLRenderTarget; private a: THREE.WebGLRenderTarget; private b: THREE.WebGLRenderTarget; private c: THREE.WebGLRenderTarget; private d: THREE.WebGLRenderTarget;
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); private sc = new THREE.Scene(); private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private down: THREE.ShaderMaterial; private blur: THREE.ShaderMaterial; private out: THREE.ShaderMaterial;
  /** exposure, how strong the lens blur is, bloom */ u: Record<string, THREE.IUniform>;
  constructor(private r: THREE.WebGLRenderer, samples = 4) {
    const t = (depth = false) => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: depth, samples: depth ? samples : 0, stencilBuffer: depth });
    this.rt = t(true); this.rt.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedInt248Type); this.rt.depthTexture.format = THREE.DepthStencilFormat; this.a = t(); this.b = t(); this.c = t(); this.d = t();
    const vs = "varying vec2 u; void main(){ u=uv; gl_Position=vec4(position.xy,0.,1.); }", mk = (f: string, uniforms: Record<string, THREE.IUniform>) => new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: `varying vec2 u; ${f}`, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
    this.down = mk("uniform sampler2D t; uniform vec2 p; void main(){ vec4 s=vec4(0.); for(int i=0;i<4;i++){ vec2 o=vec2(float(i&1)*2.-1.,float(i>>1)*2.-1.)*p; s+=min(texture2D(t,u+o),vec4(12.)); } gl_FragColor=s*.25; }", { t: { value: null }, p: { value: new THREE.Vector2() } });
    this.blur = mk("uniform sampler2D t; uniform vec2 p; void main(){ vec4 s=texture2D(t,u)*.227; s+=(texture2D(t,u+p*1.385)+texture2D(t,u-p*1.385))*.316; s+=(texture2D(t,u+p*3.23)+texture2D(t,u-p*3.23))*.0703; gl_FragColor=s; }", { t: { value: null }, p: { value: new THREE.Vector2() } });
    this.u = { t: { value: null }, h: { value: null }, q: { value: null }, z: { value: null }, expo: { value: 1 }, lens: { value: 0 }, bloom: { value: 0 }, near: { value: 1 }, far: { value: 100 }, focus: { value: 50 }, range: { value: 20 }, vig: { value: 0 }, asp: { value: 1 } };
    this.out = mk(`uniform sampler2D t,h,q,z; uniform float expo,lens,bloom,near,far,focus,range,vig,asp;
      vec3 rrt(vec3 v){ vec3 a=v*(v+.0245786)-.000090537,b=v*(.983729*v+.4329510)+.238081; return a/b; }
      vec3 aces(vec3 c){ const mat3 A=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777),B=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602); return clamp(B*rrt(A*c),0.,1.); }
      float n1(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
      void main(){ float d=texture2D(z,u).r, l=2.*near*far/(far+near-(d*2.-1.)*(far-near)); vec4 s=texture2D(t,u), m=texture2D(h,u), w=texture2D(q,u);
        float k=lens*clamp(abs(1./l-1./focus)*focus*focus/range,0.,1.); if(d>=1.) k=0.; k*=smoothstep(.0,.12,s.a);
        vec4 c=k<.5?mix(s,m,k*2.):mix(m,w,k*2.-1.); c.rgb+=w.rgb*bloom+m.rgb*bloom*.5; float a=clamp(c.a,0.,1.);
        vec3 r=a>.001?c.rgb/max(a,.001):c.rgb; r=aces(r*expo/.6*.92); r=pow(r,vec3(1./2.2)); float y=dot(r,vec3(.299,.587,.114)); r=mix(vec3(y),r,.97);
        vec2 v=(u-.5)*vec2(asp,1.); r*=1.-vig*smoothstep(.25,1.1,length(v)); r+=(n1(gl_FragCoord.xy)-.5)/255.; gl_FragColor=vec4(r*a,a); }`, this.u);
    this.quad.frustumCulled = false; this.sc.add(this.quad);
  }
  size(w: number, h: number) { this.rt.setSize(w, h); const e = [2, 2, 6, 6]; [this.a, this.b, this.c, this.d].forEach((t, i) => t.setSize(Math.max(2, Math.round(w / e[i])), Math.max(2, Math.round(h / e[i])))); }
  private pass(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) { this.quad.material = m; this.r.setRenderTarget(to); this.r.render(this.sc, this.cam); }
  render(scene: THREE.Scene, cam: THREE.PerspectiveCamera, to: THREE.WebGLRenderTarget | null = null) {
    const { r } = this; r.setRenderTarget(this.rt); r.clear(); r.render(scene, cam); const auto = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false;
    const { width: w, height: h } = this.rt, D = (t: THREE.Texture, to2: THREE.WebGLRenderTarget, x: number, y: number) => { this.down.uniforms.t.value = t; this.down.uniforms.p.value.set(x, y); this.pass(this.down, to2); }, B = (t: THREE.Texture, to2: THREE.WebGLRenderTarget, x: number, y: number) => { this.blur.uniforms.t.value = t; this.blur.uniforms.p.value.set(x, y); this.pass(this.blur, to2); };
    if (this.u.lens.value > 0 || this.u.bloom.value > 0) { D(this.rt.texture, this.a, .5 / w, .5 / h); B(this.a.texture, this.b, 1.1 / this.a.width, 0); B(this.b.texture, this.a, 0, 1.1 / this.a.height); D(this.a.texture, this.c, 1 / this.a.width, 1 / this.a.height); B(this.c.texture, this.d, 1.2 / this.c.width, 0); B(this.d.texture, this.c, 0, 1.2 / this.c.height); }
    this.u.t.value = this.rt.texture; this.u.h.value = this.a.texture; this.u.q.value = this.c.texture; this.u.z.value = this.rt.depthTexture; this.u.near.value = cam.near; this.u.far.value = cam.far; this.u.asp.value = w / h; this.pass(this.out, to); r.setRenderTarget(null); r.shadowMap.autoUpdate = auto;
  }
  dispose() { [this.rt, this.a, this.b, this.c, this.d].forEach((t) => t.dispose()); [this.down, this.blur, this.out].forEach((m) => m.dispose()); this.quad.geometry.dispose(); }
}
