// Slim arcs from one car to another: whose race a car is minding. They are
// drawn over the finished picture, so blur, fog and buildings never touch them,
// and sized in screen pixels, so they read the same from any height. White with
// a dark edge on every ground: ink arcs were tried on pale sand and looked like
// more road.
import * as THREE from "three";

/** Car keys, and how much it matters from 0 to 1. The pulse travels to `from`. */
export interface Link { from: string; to: string; weight: number }
const MOST = 8, SLOTS = 20, STEPS = 48;
interface Arc { id: string; from: string; to: string; want: number; w: number; k: number; a: THREE.Vector3; b: THREE.Vector3; ph: number }

export class Links {
  private arcs = new Map<string, Arc>(); private scene = new THREE.Scene(); private geo = new THREE.InstancedBufferGeometry(); private mat: THREE.ShaderMaterial;
  private A = new THREE.InstancedBufferAttribute(new Float32Array(SLOTS * 3), 3); private B = new THREE.InstancedBufferAttribute(new Float32Array(SLOTS * 3), 3); private K = new THREE.InstancedBufferAttribute(new Float32Array(SLOTS * 4), 4);
  constructor() {
    const q: number[] = [], ix: number[] = []; for (let i = 0; i <= STEPS; i++) { q.push(i / STEPS, -1, 0, i / STEPS, 1, 0); if (i < STEPS) { const o = i * 2; ix.push(o, o + 1, o + 2, o + 2, o + 1, o + 3); } }
    this.geo.setAttribute("position", new THREE.Float32BufferAttribute(q, 3)); this.geo.setIndex(ix); for (const [n, a] of [["a", this.A], ["b", this.B], ["k", this.K]] as const) { a.setUsage(THREE.DynamicDrawUsage); this.geo.setAttribute(n, a); }
    this.mat = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, side: THREE.DoubleSide, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: { px: { value: 1 }, time: { value: 0 }, beat: { value: 1 } },
      vertexShader: `attribute vec3 a,b; attribute vec4 k; uniform float px,time,beat; varying float s,hc,g,t,o;
        vec3 P(float u){ return mix(a,b,u)+vec3(0.,k.z*4.*u*(1.-u),0.); }
        void main(){ t=position.x; vec4 v=viewMatrix*vec4(P(t),1.); vec3 d=mat3(viewMatrix)*(P(t+.01)-P(t-.01)), n=cross(d,v.xyz); n/=max(length(n),1e-6);
          g=beat*exp(-pow((t-1.12+1.24*fract(time/2.8+k.w))/.075,2.)); hc=k.y*.5*mix(1.,.62,t)*(1.+1.1*g); float w=hc+3.2; s=position.y*w; o=k.x; v.xyz+=n*s*px*max(-v.z,.02); gl_Position=projectionMatrix*v; }`,
      fragmentShader: `varying float s,hc,g,t,o; void main(){ float d=abs(s), c=1.-smoothstep(hc-.55,hc+.55,d), e=(1.-smoothstep(hc+.5,hc+2.6,d))*.78; float al=(c+e*(1.-c))*mix(o,1.,g*step(.02,o)*min(1.,o*2.))*smoothstep(0.,.025,t)*smoothstep(1.,.975,t); vec3 col=mix(vec3(.071,.075,.078),vec3(1.),c/max(c+e*(1.-c),1e-4)); gl_FragColor=vec4(col*al,al); }` });
    const m = new THREE.Mesh(this.geo, this.mat); m.frustumCulled = false; this.scene.add(m);
  }
  /** Follow the cars, and ease arcs in and out as the list changes. */
  update(dt: number, list: Link[], where: Map<string, { p: THREE.Vector3 }>, roof: number, /** 0 whole view, 1 behind a car, where arcs stay low enough to see */ low: number, clock: number, cam: THREE.PerspectiveCamera, height: number, still: boolean) {
    if (!list.length && !this.arcs.size) return; for (const a of this.arcs.values()) a.want = 0;
    for (const l of [...list].sort((x, y) => y.weight - x.weight).slice(0, MOST)) { if (l.from === l.to || !(l.weight > 0) || !where.has(l.from) || !where.has(l.to)) continue; const id = `${l.from}>${l.to}`; let a = this.arcs.get(id); if (!a) { if (this.arcs.size >= SLOTS) continue; let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; this.arcs.set(id, (a = { id, from: l.from, to: l.to, want: 0, w: Math.min(1, l.weight), k: 0, a: new THREE.Vector3(), b: new THREE.Vector3(), ph: (h % 97) / 97 })); } a.want = Math.min(1, l.weight); }
    let n = 0; for (const a of this.arcs.values()) {
      a.k += ((a.want > 0 ? 1 : 0) - a.k) * (1 - Math.exp(-dt / 240)); if (a.want > 0) a.w += (a.want - a.w) * (1 - Math.exp(-dt / 300)); if (!a.want && a.k < .01) { this.arcs.delete(a.id); continue; }
      const p = where.get(a.from)?.p, q = where.get(a.to)?.p; if (p) a.a.copy(p).setY(p.y + roof); if (q) a.b.copy(q).setY(q.y + roof);
      this.A.setXYZ(n, a.a.x, a.a.y, a.a.z); this.B.setXYZ(n, a.b.x, a.b.y, a.b.z); this.K.setXYZW(n, a.k * (.42 + .53 * a.w), (1.5 + 3 * a.w) * (.5 + .5 * a.k), THREE.MathUtils.lerp(Math.min(9, roof * .8 + a.a.distanceTo(a.b) * .24), Math.min(1.5, .12 + a.a.distanceTo(a.b) * .07), low) * (.75 + .25 * a.k), a.ph); n++;
    }
    this.geo.instanceCount = n; this.A.needsUpdate = this.B.needsUpdate = this.K.needsUpdate = true; const u = this.mat.uniforms; u.px.value = (2 * Math.tan((cam.fov * Math.PI) / 360)) / Math.max(1, height); u.time.value = clock; u.beat.value = still ? 0 : 1;
  }
  render(r: THREE.WebGLRenderer, cam: THREE.Camera) { if (!this.arcs.size) return; const auto = r.autoClear; r.autoClear = false; r.setRenderTarget(null); r.render(this.scene, cam); r.autoClear = auto; }
  dispose() { this.geo.dispose(); this.mat.dispose(); }
}
