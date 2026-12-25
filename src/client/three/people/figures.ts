// Many people, one draw call: every figure is an instance of the same mesh, and
// its bones are a row in a small float texture. The mesh was draped as real cloth
// in Blender twice, standing and crouched; each joint's bend blends the folds and
// the shape between the two, so a kneeling man creases at the knee and hip and a
// standing one doesn't.
import * as THREE from "three";
import { Rig, type Bone, type Pose } from "./rig";

export interface Skin { geometry: THREE.InstancedBufferGeometry | THREE.BufferGeometry; rig: Rig; meta: Meta; folds: THREE.DataTexture; shade: THREE.DataTexture; zones: Record<string, HTMLCanvasElement> }
export interface Meta { bones: Bone[]; mats: string[]; at: Record<string, [number, number, number?, number?]>; isl: Record<string, [number, number, number, number][]>; ppmCap?: number; /** a flat piece across the shoulders, for the big print */ patch?: number[]; zones: string[]; ppm: number; flex: [number[], number[]]; lo: number[]; hi: number[]; dm: number; layout: [string, string, number, number][] }

const image = async (url: string) => { const r = await fetch(url); if (!r.ok) throw new Error(url); return createImageBitmap(await r.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" }); };
function pixels(im: ImageBitmap) { const c = document.createElement("canvas"); c.width = im.width; c.height = im.height; const g = c.getContext("2d", { willReadFrequently: true })!; g.drawImage(im, 0, 0); return g.getImageData(0, 0, c.width, c.height).data; }
/** Grey tiles of one sheet become the channels of one texture. */
function gather(px: Uint8ClampedArray, w: number, n: number, tiles: [number, number][]) {
  const out = new Uint8Array(n * n * 4).fill(255); tiles.forEach(([tx, ty], c) => { for (let y = 0; y < n; y++) for (let x = 0, i = ((ty * n + y) * w + tx * n) * 4, o = y * n * 4 + c; x < n; x++, i += 4, o += 4) out[o] = px[i]; });
  const t = new THREE.DataTexture(out, n, n, THREE.RGBAFormat); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true; return t;
}
async function unzip(url: string) {
  const r = await fetch(url); if (!r.ok) throw new Error(url); const raw = await r.arrayBuffer(), h = new Uint8Array(raw, 0, 2);
  // a server may already have undone the gzip on the way here
  return h[0] === 0x1f && h[1] === 0x8b ? new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer() : raw;
}
/** Our own mesh files: a JSON header, then columns of small integers stored as differences, low bytes before high ones, gzipped. */
export async function unpack<M extends { layout: [string, string, number, number][] }>(url: string) {
  const buf = await unzip(url), len = new DataView(buf).getUint32(0, true), meta: M = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len))), bytes = new Uint8Array(buf, 4 + len), A: Record<string, Int32Array> = {}; let at = 0;
  for (const [k, ty, rows, cols] of meta.layout) {
    const m = rows * cols, out = new Int32Array(m), two = ty[1] === "2";
    for (let c = 0; c < cols; c++) { let v = 0; for (let r = 0; r < rows; r++) { const q = c * rows + r, d = two ? ((bytes[at + q] | (bytes[at + m + q] << 8)) << 16) >> 16 : (bytes[at + q] << 24) >> 24; v += d; if (ty[0] === "u") v &= two ? 0xffff : 0xff; else v = two ? (v << 16) >> 16 : (v << 24) >> 24; out[r * cols + c] = v; } }
    A[k] = out; at += m * (two ? 2 : 1);
  }
  return { meta, A };
}

/** what each material is made of: roughness, metalness, cloth */
const STUFF: Record<string, [number, number, number]> = { suit: [.80, 0, 1], helmet: [.24, 0, 0], visor: [.07, .55, 0], glove: [.72, 0, .75], boot: [.70, 0, .6], pad: [.66, 0, .6], knit: [.95, 0, 1], plastic: [.45, 0, .3], skin: [.52, 0, -1], hair: [.65, 0, 0], shirt: [.86, 0, 1], trousers: [.9, 0, 1], cap: [.8, 0, 1], metal: [.35, .8, 0] };

export async function loadSkin(name: string, zones = true): Promise<Skin> {
  const base = `/models/people/${name}`, [{ meta, A }, n, o, z] = await Promise.all([unpack<Meta>(base + ".bin"), image(base + "-n.webp"), image(base + "-o.webp"), zones ? image(base + "-z.webp") : null]);
  const nv = A.m.length, g = new THREE.BufferGeometry(), F = (f: (i: number) => number, c: number) => new THREE.BufferAttribute(Float32Array.from({ length: nv * c }, (_, i) => f(i)), c), B = (k: string, c: number) => new THREE.BufferAttribute(Uint8Array.from(A[k]), c);
  g.setAttribute("position", F((i) => meta.lo[i % 3] + (A.p[i] / 16383) * (meta.hi[i % 3] - meta.lo[i % 3]), 3)); g.setAttribute("normal", new THREE.BufferAttribute(Int8Array.from(A.n), 3, true)); g.setAttribute("uv", F((i) => A.u[i] / 16383, 2));
  g.setAttribute("aJ", B("j", 4)); g.setAttribute("aW", new THREE.BufferAttribute(Uint8Array.from(A.w), 4, true)); g.setAttribute("aD", F((i) => (A.d[i] / 2047) * meta.dm, 3)); g.setAttribute("aE", F((i) => (A.e[i] / 127) * 2, 3)); g.setAttribute("aF", B("f", 4)); g.setAttribute("aG", new THREE.BufferAttribute(Uint8Array.from(A.g), 4, true));
  g.setAttribute("aM", F((i) => (STUFF[meta.mats[A.m[(i / 3) | 0]]] ?? STUFF.suit)[i % 3], 3)); g.setIndex(new THREE.BufferAttribute(Uint16Array.from(A.i), 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, .9, 0), 1.5); g.boundingBox = new THREE.Box3(new THREE.Vector3(-1.2, -.2, -1.2), new THREE.Vector3(1.2, 2.3, 1.2));
  const N = n.width / 2, folds = gather(pixels(n), n.width, N, [[0, 0], [1, 0], [0, 1], [1, 1]]), shade = gather(pixels(o), o.width, o.width / 2, [[0, 0], [1, 0], [0, 1]]), out: Record<string, HTMLCanvasElement> = {};
  if (z) {
    const px = pixels(z), k = z.height, w = z.width;
    meta.zones.forEach((name, i) => { const c = document.createElement("canvas"); c.width = c.height = k; const x = c.getContext("2d")!, im = x.createImageData(k, k), tx = Math.floor(i / 3) * k; for (let r = 0; r < k; r++) for (let q = 0; q < k; q++) { const o = (r * k + q) * 4; im.data[o] = im.data[o + 1] = im.data[o + 2] = 255; im.data[o + 3] = px[(r * w + tx + q) * 4 + (i % 3)]; } x.putImageData(im, 0, 0); out[name] = c; });
  }
  return { geometry: g, rig: new Rig(meta.bones, ...meta.flex), meta, folds, shade, zones: out };
}

const VERT = `
attribute vec4 aJ, aW, aF, aG; attribute vec3 aD, aE, aM; uniform highp sampler2D tBones; varying float vBend; varying vec3 vStuff, vTone; varying vec2 vU;
vec3 pP, pN;
void figure() {
  int r = gl_InstanceID, b0 = textureSize(tBones, 0).x - 3; vec4 fa = texelFetch(tBones, ivec2(b0, r), 0), fb = texelFetch(tBones, ivec2(b0 + 1, r), 0); float bend = 0.; mat3x4 m = mat3x4(0.);
  for (int i = 0; i < 4; i++) { int d = int(aF[i] + .5), j = int(aJ[i] + .5) * 3; bend += aG[i] * (d < 4 ? fa[d] : fb[d - 4]); m += aW[i] * mat3x4(texelFetch(tBones, ivec2(j, r), 0), texelFetch(tBones, ivec2(j + 1, r), 0), texelFetch(tBones, ivec2(j + 2, r), 0)); }
  vBend = clamp(bend, 0., 1.); vStuff = aM; vTone = texelFetch(tBones, ivec2(b0 + 2, r), 0).rgb; vU = uv; pP = vec4(position + aD * vBend, 1.) * m; pN = vec4(normal + aE * vBend, 0.) * m;
}`;

export class Figures {
  readonly mesh: THREE.InstancedMesh; readonly material: THREE.MeshStandardMaterial; readonly bones: THREE.DataTexture; private data: Float32Array; private width: number; private uni: Record<string, { value: any }>;
  constructor(readonly skin: Skin, readonly count: number, map: THREE.Texture) {
    this.width = skin.rig.n * 3 + 3; this.data = new Float32Array(this.width * count * 4); this.bones = new THREE.DataTexture(this.data, this.width, count, THREE.RGBAFormat, THREE.FloatType); this.bones.needsUpdate = true;
    const u = (this.uni = { tBones: { value: this.bones }, tFolds: { value: skin.folds }, tShade: { value: skin.shade } });
    const m = (this.material = new THREE.MeshStandardMaterial({ map, normalMap: skin.folds, roughness: 1, metalness: 0 }));
    const vert = (s: { vertexShader: string; uniforms: any }) => { Object.assign(s.uniforms, u); s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\n" + VERT).replace("#include <begin_vertex>", "vec3 transformed = pP;"); };
    m.onBeforeCompile = (s) => {
      vert(s); s.vertexShader = s.vertexShader.replace("#include <beginnormal_vertex>", "figure(); vec3 objectNormal = normalize(pN);");
      s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform sampler2D tFolds, tShade; varying float vBend; varying vec3 vStuff, vTone; varying vec2 vU;")
        .replace("#include <map_fragment>", "#include <map_fragment>\nvec4 sh = texture2D(tShade, vU); float ao = mix(sh.r, sh.g, vBend); diffuseColor.rgb *= sh.b * 2.; if (vStuff.z < 0.) diffuseColor.rgb *= vTone;")
        .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vStuff.x;").replace("#include <metalnessmap_fragment>", "float metalnessFactor = vStuff.y;")
        .replace("#include <normal_fragment_maps>", "vec4 fo = texture2D(tFolds, vU); vec2 fq = (mix(fo.xy, fo.zw, vBend) * 2. - 1.) * (1. + .28 * max(vStuff.z, 0.)); normal = normalize(tbn * vec3(fq, sqrt(max(.02, 1. - dot(fq, fq)))));")
        .replace("#include <aomap_fragment>", "reflectedLight.indirectDiffuse *= ao; reflectedLight.indirectSpecular *= ao; reflectedLight.directDiffuse *= mix(.55, 1., ao); reflectedLight.directSpecular *= ao * (1. - .8 * max(vStuff.z, 0.)); reflectedLight.indirectSpecular *= 1. - .5 * max(vStuff.z, 0.);\n { float nv = saturate(dot(normal, normalize(vViewPosition))); reflectedLight.indirectDiffuse += max(vStuff.z, 0.) * diffuseColor.rgb * irradiance * RECIPROCAL_PI * .55 * pow(1. - nv, 3.) * ao; }");
    };
    m.customProgramCacheKey = () => "figures";
    const mesh = (this.mesh = new THREE.InstancedMesh(skin.geometry, m, count)); mesh.castShadow = mesh.receiveShadow = true;
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); depth.onBeforeCompile = (s) => { vert(s); s.vertexShader = s.vertexShader.replace("vec3 transformed = pP;", "figure(); vec3 transformed = pP;"); }; depth.customProgramCacheKey = () => "figures-depth"; mesh.customDepthMaterial = depth;
    const id = new THREE.Matrix4(); for (let i = 0; i < count; i++) { mesh.setMatrixAt(i, id); this.tone(i, 1, 1, 1); }
  }
  /** Put figure i at a place and in a pose. The rig keeps that pose until the next call, for reading hands off it. */
  set(i: number, pose: Pose, root?: THREE.Matrix4) { this.skin.rig.write(pose, this.data, i, this.width); this.bones.needsUpdate = true; if (root) { this.mesh.setMatrixAt(i, root); this.mesh.instanceMatrix.needsUpdate = true; this.mesh.boundingSphere = null; } return this.skin.rig; }
  /** skin colour of one figure, multiplying the painted one */
  tone(i: number, r: number, g: number, b: number) { this.data.set([r, g, b, 1], (i + 1) * this.width * 4 - 4); this.bones.needsUpdate = true; }
  dispose() { this.bones.dispose(); this.material.dispose(); this.mesh.customDepthMaterial?.dispose(); this.mesh.dispose(); this.mesh.removeFromParent(); }
}
