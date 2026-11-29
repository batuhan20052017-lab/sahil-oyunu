// World building: static batching, ground + sea, props, Key West, endless highway
import * as THREE from 'three';
import { G, rand, pick, clamp, lerp, addFloor, addCollider } from './core.js';
import { scene, camera, env, canvasTex, M, noiseTex } from './gfx.js';
import { ASSETS, bounds } from './engine.js';
import * as FX from './fx.js';

// =====================================================================
// Static batching: bake many props into a few vertex-coloured meshes
// =====================================================================
const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _c = new THREE.Color(), _nm = new THREE.Matrix3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _cc = new THREE.Vector3();
const hash3 = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
const swayMat = (() => {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  m.onBeforeCompile = sh => {
    sh.uniforms.uT = env.time;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aExt; uniform float uT;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n float ph = uT*1.4 + position.x*.31 + position.z*.23; transformed.x += sin(ph)*aExt*.22; transformed.z += cos(ph*.8)*aExt*.14; transformed.y += sin(ph*1.7)*aExt*.05;');
  };
  return m;
})();
const winMat = (() => {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = sh => {
    sh.uniforms.uGlow = env.winGlow;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aExt; varying float vLit;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vLit = aExt;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLit; uniform float uGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += vec3(1.0,.72,.36) * vLit * uGlow * 1.9;');
  };
  return m;
})();
const solidMat = new THREE.MeshLambertMaterial({ vertexColors: true });
const solid2Mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
export const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true });
G.updaters.push(() => glowMat.color.setScalar(lerp(0.85, 2.3, env.winGlow.value)));
const KIND = { solid: solidMat, solid2: solid2Mat, sway: swayMat, win: winMat, glow: glowMat };

export class Batch {
  constructor(parent = scene, cell = 60) { this.parent = parent; this.cell = cell; this.cells = new Map(); this.meshes = []; }
  bucket(kind, cast, x) { const key = kind + (cast ? 'c' : 'n') + (this.cell ? Math.floor(x / this.cell) : 0); let b = this.cells.get(key); if (!b) this.cells.set(key, b = { kind, cast, pos: [], nor: [], col: [], ext: [] }); return b; }
  // o: tint {matName: hex}, cast, sway, h, windows, glow [names], vib
  add(obj, o = {}) {
    obj.updateMatrixWorld(true); const cast = o.cast !== false; const base = obj.getWorldPosition(new THREE.Vector3());
    obj.traverse(m => {
      if (!m.isMesh) return;
      const geo = m.geometry, pos = geo.attributes.position, nor = geo.attributes.normal, idx = geo.index, mats = Array.isArray(m.material) ? m.material : [m.material];
      const groups = Array.isArray(m.material) && geo.groups.length ? geo.groups : [{ start: 0, count: idx ? idx.count : pos.count, materialIndex: 0 }];
      _nm.getNormalMatrix(m.matrixWorld); const st = m.userData.stripes;
      for (const gr of groups) {
        const mat = mats[gr.materialIndex] || mats[0], name = mat.name || '';
        let kind = mat.glow || (o.glow && o.glow.includes(name)) ? 'glow' : o.windows && /^(Glass|Windows)$/.test(name) ? 'win' : o.sway ? 'sway' : mat.double ? 'solid2' : 'solid';
        _c.copy(mat.color); if (o.tint && o.tint[name] !== undefined) _c.set(o.tint[name]); else if (!mat.stub) _c.offsetHSL(0, o.vib === undefined ? 0.1 : o.vib, 0.02);
        const b = this.bucket(kind, cast && kind !== 'glow', base.x); const cr = _c.r, cg = _c.g, cb = _c.b;
        for (let i = gr.start; i < gr.start + gr.count; i += 3) {
          let ext = 0, r = cr, g = cg, bl = cb;
          const i0 = idx ? idx.getX(i) : i, i1 = idx ? idx.getX(i + 1) : i + 1, i2 = idx ? idx.getX(i + 2) : i + 2;
          if (st) { _a.fromBufferAttribute(pos, i0); _b.fromBufferAttribute(pos, i1); _cc.fromBufferAttribute(pos, i2); const cx = (_a.x + _b.x + _cc.x) / 3, cz = (_a.z + _b.z + _cc.z) / 3; const k = st.mode === 'x' ? Math.floor(cx / st.w + 100) : Math.floor(((Math.atan2(cz, cx) + Math.PI) / (Math.PI * 2)) * st.n - 0.001); const sc = st.colors[((k % st.colors.length) + st.colors.length) % st.colors.length]; r = sc.r; g = sc.g; bl = sc.b; }
          for (const vi of [i0, i1, i2]) {
            _v.fromBufferAttribute(pos, vi).applyMatrix4(m.matrixWorld); b.pos.push(_v.x, _v.y, _v.z);
            _n.fromBufferAttribute(nor, vi).applyMatrix3(_nm).normalize(); b.nor.push(_n.x, _n.y, _n.z);
            b.col.push(r, g, bl);
            if (kind === 'sway') { const hh = clamp((_v.y - base.y) / (o.h || 4), 0, 1); ext = hh * hh * o.sway; b.ext.push(ext); }
          }
          if (kind === 'win') { const n = b.pos.length; const cx = (b.pos[n - 9] + b.pos[n - 6] + b.pos[n - 3]) / 3, cy = (b.pos[n - 8] + b.pos[n - 5] + b.pos[n - 2]) / 3, cz = (b.pos[n - 7] + b.pos[n - 4] + b.pos[n - 1]) / 3; const h = hash3(Math.round(cx / 2.3), Math.round(cy / 2.6), Math.round(cz / 2.3)); const lit = h > 0.42 ? 0.45 + h * 0.55 : 0.03; b.ext.push(lit, lit, lit); }
        }
      }
    });
    return obj;
  }
  build() {
    for (const b of this.cells.values()) {
      if (!b.pos.length) continue;
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
      if (b.ext.length) g.setAttribute('aExt', new THREE.Float32BufferAttribute(b.ext, 1));
      const m = new THREE.Mesh(g, KIND[b.kind]); m.castShadow = b.cast; m.receiveShadow = b.kind === 'solid' || b.kind === 'solid2'; if (b.kind === 'sway') m.frustumCulled = true;
      this.parent.add(m); this.meshes.push(m);
    }
    this.cells.clear(); return this;
  }
}
// bake one object (any hierarchy) into a single movable vertex-coloured mesh group
export function bake(obj, o = {}) { const g = new THREE.Group(); const b = new Batch(g, 0); const p = obj.position.clone(), r = obj.rotation.clone(); obj.position.set(0, 0, 0); b.add(obj, o); b.build(); obj.position.copy(p); obj.rotation.copy(r); g.position.copy(p); return g; }

// ---------- procedural part helpers (stub materials, only used for baking) ----------
const stub = (c, f) => ({ color: c && c.isColor ? c : new THREE.Color(c), name: '', stub: true, ...(f || {}) });
function part(p, geo, c, x, y, z, rx = 0, ry = 0, rz = 0, f) { const m = new THREE.Mesh(geo, stub(c, f)); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); p.add(m); return m; }
const bx = (p, w, h, d, c, x, y, z, rx, ry, rz, f) => part(p, new THREE.BoxGeometry(w, h, d), c, x, y, z, rx, ry, rz, f);
const cy = (p, rt, rb, h, c, x, y, z, seg = 10, rx, ry, rz, f) => part(p, new THREE.CylinderGeometry(rt, rb, h, seg), c, x, y, z, rx, ry, rz, f);
const sp = (p, r, c, x, y, z, f, sx = 1, sy = 1, sz = 1) => { const m = part(p, new THREE.SphereGeometry(r, 12, 8), c, x, y, z, 0, 0, 0, f); m.scale.set(sx, sy, sz); return m; };
function tri(p, w, hgt, c, x, y, z) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-w / 2, 0, 0, w / 2, 0, 0, 0, hgt, 0], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3)); return part(p, g, c, x, y, z, 0, 0, 0, { double: true }); }
const shade = (hex, k) => { const c = new THREE.Color(hex); c.offsetHSL(0, 0, k); return c; };
const cols = (...a) => a.map(c => new THREE.Color(c));
const grp = (x = 0, y = 0, z = 0, ry = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; return g; };
// box with n (even) stripes across its local x axis
function striped(p, w, h, d, colors, n, x, y, z, rx = 0, ry = 0, rz = 0, f) { n += n % 2; const m = part(p, new THREE.BoxGeometry(w, h, d, n, 1, 1), colors[0], x, y, z, rx, ry, rz, f); m.userData.stripes = { mode: 'x', w: w / n, colors: cols(...colors) }; return m; }
function planks(p, w, h, d, hex, x, y, z, along = 'x', pw = 0.3) { // a board surface made of individual planks
  const n = Math.max(1, Math.round((along === 'x' ? w : along === 'z' ? d : h) / pw));
  for (let i = 0; i < n; i++) { const k = (i + 0.5) / n - 0.5, c = shade(hex, rand(-0.045, 0.045)); if (along === 'x') bx(p, w / n - 0.012, h, d, c, x + k * w, y, z); else if (along === 'z') bx(p, w, h, d / n - 0.012, c, x, y, z + k * d); else bx(p, w, h / n - 0.012, d, c, x, y + k * h, z); }
}

// ---------- model placement ----------
const boxCache = {};
export function model(key, o = {}) {
  const src = ASSETS[key].scene; const g = new THREE.Group(), m = src.clone(true);
  if (o.zup) { m.rotation.x = -Math.PI / 2; }
  if (!boxCache[key]) { m.updateMatrixWorld(true); boxCache[key] = new THREE.Box3().setFromObject(m); }
  const b = boxCache[key], sz = b.getSize(new THREE.Vector3()); const s = o.h ? o.h / sz.y : o.wid ? o.wid / sz.x : o.len ? o.len / Math.max(sz.x, sz.z) : (o.s || 1);
  const w = new THREE.Group(); w.add(m); w.scale.setScalar(s); w.position.y = -b.min.y * s; g.add(w); g.userData.size = sz.multiplyScalar(s); g.userData.maxZ = b.max.z * s; return g;
}
let B = null; // current static batch
export function place(key, x, y, z, o = {}) { const g = model(key, o); g.position.set(x, y, z); g.rotation.y = o.ry || 0; (o.batch || B).add(g, o); return g; }
function put(g, o) { B.add(g, o); return g; }

// ---------- textures ----------
const speck = (g, w, h, n, colsA, s = 1.5) => { for (let i = 0; i < n; i++) { g.fillStyle = pick(colsA); g.globalAlpha = rand(0.15, 0.6); g.fillRect(rand(0, w), rand(0, h), rand(1, s), rand(1, s)); } g.globalAlpha = 1; };
const TEX = {
  sand: r => canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#f3deb0'; g.fillRect(0, 0, w, h); speck(g, w, h, 5200, ['#fff4d6', '#e2c58f', '#d9b97f', '#fbeccb', '#c9a871'], 2); g.strokeStyle = 'rgba(190,150,95,.16)'; g.lineWidth = 3; for (let i = 0; i < 9; i++) { g.beginPath(); const y = i * 30 + 8; g.moveTo(0, y); for (let x = 0; x <= w; x += 16) g.lineTo(x, y + Math.sin(x * 0.049 + i) * 5); g.stroke(); } }, r),
  planks: r => canvasTex(256, 256, (g, w, h) => { for (let i = 0; i < 8; i++) { const l = 50 + rand(-7, 7); g.fillStyle = `hsl(28,38%,${l}%)`; g.fillRect(i * 32, 0, 32, h); g.strokeStyle = 'rgba(70,40,15,.22)'; g.lineWidth = 1; for (let k = 0; k < 5; k++) { const x = i * 32 + rand(3, 29); g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + rand(-4, 4), 80, x + rand(-4, 4), 170, x + rand(-3, 3), 256); g.stroke(); } g.fillStyle = 'rgba(40,22,8,.75)'; g.fillRect(i * 32, 0, 2, h); const o = (i * 97) % 256; g.fillRect(i * 32, o, 32, 2); g.fillStyle = 'rgba(30,20,10,.6)'; g.fillRect(i * 32 + 7, o + 6, 2, 2); g.fillRect(i * 32 + 23, o + 6, 2, 2); } }, r),
  asphalt: r => canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#5c5f68'; g.fillRect(0, 0, w, h); speck(g, w, h, 4200, ['#72757e', '#4a4c54', '#80838c', '#41434a'], 2); g.strokeStyle = 'rgba(25,25,28,.5)'; g.lineWidth = 1; for (let i = 0; i < 4; i++) { g.beginPath(); let x = rand(0, w), y = rand(0, h); g.moveTo(x, y); for (let k = 0; k < 7; k++) { x += rand(-22, 22); y += rand(6, 26); g.lineTo(x, y); } g.stroke(); } }, r),
  concrete: r => canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#d6cfbf'; g.fillRect(0, 0, w, h); speck(g, w, h, 2600, ['#e8e2d4', '#beb6a4', '#c9c2b0'], 2); g.strokeStyle = 'rgba(110,100,85,.55)'; g.lineWidth = 2; for (let i = 0; i <= 2; i++) { g.beginPath(); g.moveTo(i * 128, 0); g.lineTo(i * 128, h); g.moveTo(0, i * 128); g.lineTo(w, i * 128); g.stroke(); } }, r),
  grass: r => canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#5a9a48'; g.fillRect(0, 0, w, h); speck(g, w, h, 5200, ['#6aa852', '#4a863c', '#78b45e', '#427a36', '#63a04c'], 3); }, r),
};
function strip(tex, len, wid, x, y, z, tile, color = 0xffffff) { // textured ground strip running along x
  const t = tex([len / tile, wid / tile]); const m = new THREE.Mesh(new THREE.PlaneGeometry(len, wid), new THREE.MeshLambertMaterial({ map: t, color })); m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); m.receiveShadow = true; return m;
}
export function sign(text, w, h, { bg = '#b23a48', fg = '#ffe1a8', font = 'bold 48px Trebuchet MS, sans-serif', neon = null, lit = false } = {}) {
  const tw = 512, th = Math.round(512 * h / w);
  const t = canvasTex(tw, th, (g) => { if (!neon) { g.fillStyle = bg; g.fillRect(0, 0, tw, th); g.strokeStyle = fg; g.lineWidth = 5; g.strokeRect(6, 6, tw - 12, th - 12); } g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; if (neon) { g.shadowColor = neon; g.shadowBlur = 22; g.fillStyle = neon; g.fillText(text, tw / 2, th / 2); g.shadowBlur = 8; g.fillStyle = '#fff'; g.globalAlpha = 0.85; } else g.fillStyle = fg; g.fillText(text, tw / 2, th / 2, tw - 30); });
  const mat = neon || lit ? new THREE.MeshBasicMaterial({ map: t, transparent: !!neon, depthWrite: !neon }) : new THREE.MeshLambertMaterial({ map: t });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  if (neon || lit) G.updaters.push(() => mat.color.setScalar(lerp(neon ? 0.75 : 0.9, neon ? 1.9 : 1.3, env.winGlow.value)));
  return m;
}

// =====================================================================
// Ground + sea
// =====================================================================
function sandMesh(len, x0) {
  const g = new THREE.PlaneGeometry(len, 56, Math.round(len / 4), 56); g.rotateX(-Math.PI / 2); g.translate(x0, 0, -6);
  const pos = g.attributes.position, uv = g.attributes.uv, col = []; const c = new THREE.Color(), wet = new THREE.Color(0.66, 0.6, 0.52), dry = new THREE.Color(1, 1, 1), deep = new THREE.Color(0.5, 0.56, 0.55);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const n = Math.sin(x * 0.31) * Math.cos(z * 0.47) * 0.5 + Math.sin(x * 1.7 + z * 2.3) * 0.25;
    pos.setY(i, z < -3 ? (z + 3) * 0.12 : Math.max(0, n * 0.02) * Math.min(1, (z + 3) / 4));
    const w = THREE.MathUtils.smoothstep(z + Math.sin(x * 0.35) * 0.5, -6.6, -2.4); c.copy(wet).lerp(dry, w); if (z < -6.5) c.lerp(deep, THREE.MathUtils.smoothstep(-z, 6.5, 14));
    const v = 1 + n * 0.035; col.push(c.r * v, c.g * v, c.b * v); uv.setXY(i, x / 5, z / 5);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: TEX.sand(), vertexColors: true })); m.material.map.wrapS = m.material.map.wrapT = THREE.RepeatWrapping; m.receiveShadow = true; return m;
}
export const LEVEL = -0.3;
export const sea = (() => {
  const mat = new THREE.ShaderMaterial({
    fog: true, transparent: true, depthWrite: false,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { t: { value: 0 }, level: { value: LEVEL }, light: { value: 1 }, deep: { value: new THREE.Color(0x0a5f9a) }, shallow: { value: new THREE.Color(0x36d6c4) }, skyA: { value: new THREE.Color() }, skyB: { value: new THREE.Color() }, sunD: { value: new THREE.Vector3() }, sunC: { value: new THREE.Color() }, nz: { value: null } }]),
    vertexShader: `uniform float t, level; varying vec3 vW;
      #include <fog_pars_vertex>
      float wav(vec2 p){ return sin(p.x*.22+t*1.0)*.5 + sin(p.y*.31-t*1.25+p.x*.07)*.35 + sin((p.x+p.y)*.55+t*1.9)*.15; }
      void main(){ vec4 w = modelMatrix*vec4(position,1.); float depth = level - min(0., (w.z+3.)*.12); float amp = .15*smoothstep(.15, 3., depth); w.y = level + wav(w.xz)*amp; vW = w.xyz;
        vec4 mvPosition = viewMatrix*w; gl_Position = projectionMatrix*mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `uniform float t, level, light; uniform vec3 deep, shallow, skyA, skyB, sunD, sunC; uniform sampler2D nz; varying vec3 vW;
      #include <fog_pars_fragment>
      void main(){
        vec2 p = vW.xz; float depth = vW.y - min(0., (vW.z+3.)*.12);
        vec3 nA = texture2D(nz, p*.045 + vec2(t*.016, t*.009)).rgb, nB = texture2D(nz, p*.11 - vec2(t*.021, -t*.013)).rgb;
        vec2 g = (nA.rg - .5)*.34 + (nB.gb - .5)*.2;
        float ph = dot(p, vec2(.8,.6))*.9 + t*1.3; g += vec2(.8,.6)*.04*cos(ph);
        vec3 N = normalize(vec3(-g.x, 1., -g.y)); vec3 V = normalize(cameraPosition - vW);
        float fres = .03 + .97*pow(1.-max(dot(N,V),0.), 5.);
        vec3 base = mix(shallow, deep, smoothstep(0., 3.4, depth));
        base += pow(nA.b*nB.r*2.6, 4.)*.5*(1.-smoothstep(0., 2.4, depth))*shallow;
        vec3 R = reflect(-V, N); vec3 refl = mix(skyA, skyB, clamp(R.y*1.5, 0., 1.));
        vec3 c = mix(base*light, refl, fres*.8);
        float sd = max(dot(R, sunD), 0.); c += sunC*(pow(sd, 260.)*7. + pow(sd, 20.)*.2*nA.r);
        float edge = 1.-smoothstep(0., .1 + .05*sin(p.x*.7+t*1.3), depth);
        float band = smoothstep(.5, 1., sin(depth*7. - t*1.4 + nA.g*5.)) * (1.-smoothstep(.12, 1.25, depth)) * nB.b*1.6;
        float foam = clamp(edge + band, 0., 1.);
        c = mix(c, vec3(.3+.8*light), foam*.88);
        float a = smoothstep(-.02, .1, depth); a = max(a*(.7 + .3*smoothstep(0.,1.6,depth)), foam*a);
        gl_FragColor = vec4(c, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  mat.uniforms.nz.value = noiseTex;
  const near = new THREE.PlaneGeometry(720, 64, 240, 42); near.rotateX(-Math.PI / 2); near.translate(0, 0, -34.5);
  const far = new THREE.PlaneGeometry(1600, 700, 8, 4); far.rotateX(-Math.PI / 2); far.translate(0, 0, -416);
  const a = new THREE.Mesh(near, mat), b = new THREE.Mesh(far, mat); a.frustumCulled = b.frustumCulled = false; a.renderOrder = b.renderOrder = 2; scene.add(a, b);
  G.updaters.push((dt, raw) => {
    const u = mat.uniforms; u.t.value += raw; u.level.value = LEVEL + Math.sin(u.t.value * 0.55) * 0.045; a.position.x = b.position.x = Math.round(camera.position.x / 3) * 3;
    u.light.value = 0.12 + env.light * 0.9; u.sunD.value.copy(env.sunDir); u.sunC.value.copy(env.sunColor); u.skyA.value.copy(env.mid); u.skyB.value.copy(env.top);
  });
  return mat;
})();

// =====================================================================
// Props
// =====================================================================
export function umbrella(x, z, a = 0xff5d73, b = 0xffffff, h = 2.5, r = 1.65, tilt = 0.07) {
  const g = grp(x, 0, z, rand(0, 6)); g.rotation.z = tilt;
  cy(g, 0.035, 0.035, h, 0xf1f1f1, 0, h / 2, 0, 6);
  const top = part(g, new THREE.ConeGeometry(r, 0.62, 12, 1, true), a, 0, h + 0.05, 0, 0, 0, 0, { double: true }); top.userData.stripes = { mode: 'ang', n: 12, colors: cols(a, b) };
  const val = part(g, new THREE.CylinderGeometry(r, r * 1.01, 0.16, 12, 1, true), a, 0, h - 0.33, 0, 0, 0, 0, { double: true }); val.userData.stripes = { mode: 'ang', n: 12, colors: cols(b, a) };
  sp(g, 0.06, 0xf1f1f1, 0, h + 0.4, 0);
  return put(g);
}
export function lounger(x, z, col = 0x3fb8c8, ry = 0, towel = null) {
  const g = grp(x, 0, z, ry);
  for (const sx of [-0.31, 0.31]) { bx(g, 0.05, 0.05, 1.95, 0xf4f4f4, sx, 0.3, 0); for (const sz of [-0.8, 0.75]) bx(g, 0.05, 0.3, 0.05, 0xf4f4f4, sx, 0.15, sz); }
  bx(g, 0.6, 0.07, 1.25, col, 0, 0.36, 0.33); bx(g, 0.6, 0.07, 0.78, col, 0, 0.58, -0.62, 0.72);
  if (towel) striped(g, 0.5, 0.02, 1.0, [towel, 0xffffff], 6, 0, 0.41, 0.4);
  return put(g);
}
function towel(x, z, a, b, ry = 0) { const g = grp(x, 0, z, ry); striped(g, 0.95, 0.025, 1.8, [a, b], 8, 0, 0.02, 0); return put(g, { cast: false }); }
function surfboard(x, z, col, stripe, lean = 0.22, ry = 0) { const g = grp(x, 0, z, ry); const b = grp(0, 1.0, 0); b.rotation.x = lean; g.add(b); sp(b, 1, col, 0, 0, 0, null, 0.27, 1.05, 0.035); bx(b, 0.06, 1.9, 0.075, stripe, 0, 0, 0); return put(g); }
function beachBall(x, z) { const g = grp(x, 0.22, z, rand(0, 6)); g.rotation.z = 0.5; const s = sp(g, 0.22, 0xffffff, 0, 0, 0); s.userData.stripes = { mode: 'ang', n: 6, colors: cols(0xff4d5a, 0xffffff, 0x2f8fff, 0xffffff, 0xffd23f, 0xffffff) }; return put(g); }
function cooler(x, z, ry = 0, col = 0x2c6fd6) { const g = grp(x, 0, z, ry); bx(g, 0.7, 0.42, 0.42, col, 0, 0.21, 0); bx(g, 0.74, 0.1, 0.46, 0xf4f4f4, 0, 0.47, 0); bx(g, 0.3, 0.03, 0.05, 0x333333, 0, 0.56, 0); return put(g); }
function bench(x, y, z, ry = 0) { const g = grp(x, y, z, ry); for (const sx of [-0.8, 0.8]) { bx(g, 0.08, 0.45, 0.5, 0x3b4a44, sx, 0.225, 0); bx(g, 0.08, 0.5, 0.08, 0x3b4a44, sx, 0.7, 0.24); } planks(g, 1.9, 0.05, 0.5, 0xb47a45, 0, 0.47, 0, 'z', 0.125); planks(g, 1.9, 0.36, 0.05, 0xb47a45, 0, 0.78, 0.27, 'y', 0.12); return put(g); }
function stringLights(g, x1, y1, z1, x2, y2, z2, n = 9, colsA = [0xffd27a, 0xff7aa8, 0x7ad8ff, 0xfff2b0]) {
  for (let i = 0; i <= n; i++) { const k = i / n, sag = Math.sin(k * Math.PI) * 0.35; sp(g, 0.055, colsA[i % colsA.length], lerp(x1, x2, k), lerp(y1, y2, k) - sag, lerp(z1, z2, k), { glow: true }); }
  const mid = bx(g, Math.hypot(x2 - x1, z2 - z1), 0.012, 0.012, 0x222222, (x1 + x2) / 2, (y1 + y2) / 2 - 0.15, (z1 + z2) / 2, 0, Math.atan2(-(z2 - z1), x2 - x1), 0);
}
export function makeBeer() { const g = new THREE.Group(); const c = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.033, 0.13, 8), M(0xc98a2b)); g.add(c); const l = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.05, 8), M(0xf5f0e0)); l.position.y = 0.01; g.add(l); const n = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.03, 0.07, 8), M(0xc98a2b)); n.position.y = 0.1; g.add(n); return g; }
let batSrc = null, gunSrc = null; // built once, then cloned (clones share geometry + material)
export function makeBat() {
  if (!batSrc) {
    const pts = [[0.018, 0], [0.026, 0.01], [0.017, 0.03], [0.015, 0.3], [0.02, 0.48], [0.031, 0.66], [0.035, 0.8], [0.033, 0.86], [0.02, 0.885], [0, 0.89]].map(p => new THREE.Vector2(p[0], p[1]));
    batSrc = new THREE.Group(); const m = new THREE.Mesh(new THREE.LatheGeometry(pts, 10), M(0xc9935a)); m.castShadow = true; batSrc.add(m);
    const tape = new THREE.Mesh(new THREE.CylinderGeometry(0.0185, 0.0175, 0.24, 8), M(0x22252b)); tape.position.y = 0.15; batSrc.add(tape);
  }
  return batSrc.clone();
}
export function makeGun() { if (!gunSrc) { gunSrc = bake(model('pistol', { len: 0.24 }), { vib: 0 }); gunSrc.children.forEach(c => c.castShadow = false); } const g = new THREE.Group(); g.add(gunSrc.clone()); return g; }

// ---------- structures ----------
function shack(x, z) {
  const g = grp(x, 0, z); const W = 5.6, D = 4.6, H = 2.7, wall = 0xd9a066;
  planks(g, W, 0.25, D, 0x9a6a3f, 0, 0.125, 0, 'x', 0.4);                      // floor
  planks(g, W, H, 0.14, wall, 0, 0.25 + H / 2, D / 2, 'y', 0.3);               // back wall
  planks(g, 0.14, H, D, wall, -W / 2, 0.25 + H / 2, 0, 'y', 0.3);              // left wall
  planks(g, 0.14, H, D * 0.3, wall, W / 2, 0.25 + H / 2, -D * 0.35, 'y', 0.3); // right wall with window gap
  planks(g, 0.14, H, D * 0.3, wall, W / 2, 0.25 + H / 2, D * 0.35, 'y', 0.3);
  planks(g, 0.14, 0.9, D * 0.4, wall, W / 2, 0.7, 0, 'y', 0.3); planks(g, 0.14, 0.6, D * 0.4, wall, W / 2, 0.25 + H - 0.3, 0, 'y', 0.3);
  bx(g, 0.16, 0.08, D * 0.4 + 0.1, 0xf4f1e6, W / 2 + 0.02, 1.16, 0); for (const sz of [-1, 1]) bx(g, 0.06, 1.2, 0.5, 0x2f8f83, W / 2 + 0.1, 1.75, sz * (D * 0.2 + 0.28), 0, sz * 0.5);
  planks(g, 1.9, H, 0.14, wall, -1.85, 0.25 + H / 2, -D / 2, 'y', 0.3); planks(g, 1.9, H, 0.14, wall, 1.85, 0.25 + H / 2, -D / 2, 'y', 0.3); planks(g, 1.8, 0.6, 0.14, wall, 0, 0.25 + H - 0.3, -D / 2, 'y', 0.3); // front, door gap
  for (const [px, pz] of [[-W / 2, -D / 2], [W / 2, -D / 2], [-W / 2, D / 2], [W / 2, D / 2]]) bx(g, 0.2, H + 0.3, 0.2, 0x7a5230, px, 0.25 + H / 2, pz);
  // gable roof + ribs
  for (const s of [-1, 1]) { const r = grp(s * 1.55, H + 0.95, 0); r.rotation.z = -s * 0.42; g.add(r); bx(r, 3.5, 0.08, D + 1.2, 0x2f8f83, 0, 0, 0); for (let i = -5; i <= 5; i++) bx(r, 3.5, 0.05, 0.07, 0x277a70, 0, 0.06, i * 0.5); }
  bx(g, 0.18, 0.12, D + 1.3, 0xf4f1e6, 0, H + 1.63, 0);
  for (const zz of [-D / 2 - 0.02, D / 2 + 0.02]) tri(g, W + 0.2, 1.4, shade(wall, -0.04), 0, 0.25 + H, zz);
  // porch
  planks(g, W, 0.18, 2.0, 0xa87548, 0, 0.09, -D / 2 - 1.0, 'x', 0.4);
  for (const sx of [-W / 2 + 0.15, W / 2 - 0.15]) bx(g, 0.14, 2.5, 0.14, 0x7a5230, sx, 1.25, -D / 2 - 1.85);
  striped(g, W + 0.3, 0.05, 2.3, [0xffb627, 0xfff6e0], 12, 0, 2.62, -D / 2 - 1.0, -0.16, 0, 0, { double: true });
  // interior + dressing
  bx(g, 1.6, 0.02, 2.2, 0xb23a48, 0.6, 0.262, 0.2);
  surfboard(x + W / 2 + 0.45, z + 1.2, 0xff7a59, 0xffffff, 0.28, Math.PI / 2); surfboard(x + W / 2 + 0.5, z + 1.75, 0x36c9c6, 0xffe066, 0.3, Math.PI / 2);
  sp(g, 0.11, 0xffd27a, 1.9, 2.25, -D / 2 - 1.5, { glow: true }); bx(g, 0.02, 0.4, 0.02, 0x222222, 1.9, 2.5, -D / 2 - 1.5);
  stringLights(g, -W / 2, 2.55, -D / 2 - 1.9, W / 2, 2.55, -D / 2 - 1.9, 10);
  put(g);
  place('bed', x - 1.75, 0.25, z + 1.05, { len: 2.05, tint: { Red: 0x2f6fb0, DarkRed: 0x265a90 } });
  place('crate', x + 2.1, 0.25, z + 1.6, { h: 0.6 }); place('crate', x - 2.2, 0.18, z - 3.6, { h: 0.55, ry: 0.4 });
  const s = sign("SAM'S PLACE", 2.1, 0.5, { bg: '#2f8f83', fg: '#fff3d0' }); s.position.set(x, 2.95, z - D / 2 - 2.0); s.rotation.y = Math.PI; scene.add(s);
  addFloor(x, z, W / 2, D / 2, 0.25); addFloor(x, z - D / 2 - 1.0, W / 2, 1.0, 0.18);
  addCollider(x, z + D / 2, W / 2, 0.12); addCollider(x - W / 2, z, 0.12, D / 2); addCollider(x + W / 2, z, 0.12, D / 2); addCollider(x - 1.85, z - D / 2, 0.95, 0.12); addCollider(x + 1.85, z - D / 2, 0.95, 0.12);
  addCollider(x - 1.75, z + 1.05, 0.5, 1.0).low = true;
}
function samSpot(x, z) {
  umbrella(x + 0.9, z + 0.5, 0x1f5fbf, 0xffffff, 2.7, 1.9, 0.06);
  const g = grp(x, 0, z, Math.PI); // deck chair facing the sea
  for (const sx of [-0.33, 0.33]) { bx(g, 0.05, 0.05, 1.0, 0x8a5a2b, sx, 0.26, 0.1, 0.5); bx(g, 0.05, 0.05, 1.25, 0x8a5a2b, sx, 0.55, -0.12, -1.0); bx(g, 0.05, 0.05, 0.6, 0x8a5a2b, sx, 0.58, 0.28); }
  striped(g, 0.62, 0.03, 0.6, [0xd7263d, 0xffffff], 6, 0, 0.45, 0.12, 0.12);
  striped(g, 0.62, 0.03, 0.85, [0xd7263d, 0xffffff], 6, 0, 0.83, -0.33, -1.0);
  put(g);
  cooler(x + 1.05, z - 0.25, 0.2); place('crate', x - 0.95, 0, z + 0.1, { h: 0.45, ry: 0.3 });
  const r = grp(x - 0.95, 0.45, z + 0.1, 0.3); bx(r, 0.4, 0.22, 0.14, 0x33363d, 0, 0.11, 0); cy(r, 0.07, 0.07, 0.02, 0x9aa0a8, -0.1, 0.11, -0.075, 10, Math.PI / 2); cy(r, 0.07, 0.07, 0.02, 0x9aa0a8, 0.1, 0.11, -0.075, 10, Math.PI / 2); bx(r, 0.01, 0.3, 0.01, 0xaaaaaa, 0.17, 0.3, 0, 0, 0, -0.3); put(r);
  towel(x - 2.4, z - 0.6, 0x36c9c6, 0xffffff, 0.3); beachBall(x - 2.9, z + 1.2);
  addCollider(x + 1.05, z - 0.25, 0.36, 0.24).low = true;
}
function gym(x, z) {
  const g = grp(x, 0, z), W = 12, D = 8;
  planks(g, W, 0.3, D, 0xa9774a, 0, 0.15, 0, 'x', 0.4);
  bx(g, 2.2, 0.1, 0.9, 0x9a6a3f, 0, 0.1, -D / 2 - 0.45); bx(g, 0.9, 0.1, 2.2, 0x9a6a3f, -W / 2 - 0.45, 0.1, 0);
  for (const px of [-W / 2 + 0.2, 0, W / 2 - 0.2]) for (const pz of [-D / 2 + 0.2, D / 2 - 0.2]) bx(g, 0.22, 3.3, 0.22, 0x6b4a2b, px, 1.95, pz);
  for (const pz of [-D / 2 + 0.2, D / 2 - 0.2]) bx(g, W + 0.6, 0.2, 0.2, 0x6b4a2b, 0, 3.65, pz);
  for (let i = -5; i <= 5; i++) bx(g, 0.12, 0.16, D + 0.8, 0x7a5230, i * 1.15, 3.83, 0);
  striped(g, W * 0.62, 0.04, D + 0.4, [0xffb627, 0xfff6e0], 12, -W * 0.17, 3.95, 0, 0, 0, 0, { double: true });
  // rubber mats
  bx(g, 3.2, 0.03, 2.6, 0x2b2e35, -3.3, 0.315, -1.0); bx(g, 2.6, 0.03, 2.6, 0x2b2e35, 3.2, 0.315, 1.2);
  // bench press
  const bp = grp(-3.4, 0.3, -1.1); g.add(bp); bx(bp, 0.4, 0.1, 1.5, 0x15171c, 0, 0.5, 0.1); bx(bp, 0.3, 0.42, 0.3, 0x8a8f99, 0, 0.23, 0.5); bx(bp, 0.3, 0.42, 0.3, 0x8a8f99, 0, 0.23, -0.4);
  for (const sx of [-0.45, 0.45]) { bx(bp, 0.07, 1.25, 0.07, 0xd7263d, sx, 0.62, -0.6); bx(bp, 0.07, 0.07, 0.16, 0xd7263d, sx, 1.15, -0.52); }
  cy(bp, 0.022, 0.022, 2.0, 0xc8ccd4, 0, 1.2, -0.5, 8, 0, 0, Math.PI / 2); for (const sx of [-0.8, -0.72, 0.72, 0.8]) cy(bp, 0.26, 0.26, 0.06, 0x191b20, sx, 1.2, -0.5, 14, 0, 0, Math.PI / 2);
  // squat rack
  const sr = grp(-4.3, 0.3, 2.2); g.add(sr); for (const sx of [-0.6, 0.6]) { bx(sr, 0.09, 2.3, 0.09, 0x23262d, sx, 1.15, 0); bx(sr, 0.09, 0.09, 1.2, 0x23262d, sx, 0.05, 0.3); } bx(sr, 1.3, 0.09, 0.09, 0x23262d, 0, 2.3, 0); cy(sr, 0.022, 0.022, 2.1, 0xc8ccd4, 0, 1.5, 0.12, 8, 0, 0, Math.PI / 2); for (const sx of [-0.92, -0.84, 0.84, 0.92]) cy(sr, 0.28, 0.28, 0.06, 0x2f6fb0, sx, 1.5, 0.12, 14, 0, 0, Math.PI / 2);
  // dumbbell rack
  const dr = grp(0.2, 0.3, 3.35); g.add(dr); bx(dr, 2.6, 0.07, 0.5, 0x23262d, 0, 0.75, 0, 0.25); bx(dr, 2.6, 0.07, 0.5, 0x23262d, 0, 0.35, 0.05, 0.25); for (const sx of [-1.25, 1.25]) bx(dr, 0.08, 0.95, 0.5, 0x23262d, sx, 0.47, 0);
  for (let i = 0; i < 6; i++) for (const yy of [0.84, 0.44]) { const d = grp(-1.0 + i * 0.4, yy, yy > 0.5 ? -0.02 : 0.03); dr.add(d); cy(d, 0.018, 0.018, 0.3, 0xc8ccd4, 0, 0, 0, 6, Math.PI / 2); const r = 0.06 + i * 0.008; cy(d, r, r, 0.08, 0x15171c, 0, 0, -0.13, 10, Math.PI / 2); cy(d, r, r, 0.08, 0x15171c, 0, 0, 0.13, 10, Math.PI / 2); }
  // bag frame, pull-up bar, plates, kettlebells, boombox
  bx(g, 0.14, 3.2, 0.14, 0x23262d, 4.6, 1.9, 1.2); bx(g, 1.9, 0.12, 0.12, 0x23262d, 3.7, 3.4, 1.2);
  for (const sx of [1.2, 2.6]) bx(g, 0.1, 2.5, 0.1, 0x23262d, sx, 1.55, -3.3); cy(g, 0.03, 0.03, 1.5, 0xc8ccd4, 1.9, 2.75, -3.3, 8, 0, 0, Math.PI / 2);
  for (let i = 0; i < 4; i++) cy(g, 0.3 - i * 0.03, 0.3 - i * 0.03, 0.07, i % 2 ? 0xd7263d : 0x191b20, 5.2, 0.34 + i * 0.075, -2.6, 14);
  for (let i = 0; i < 3; i++) { sp(g, 0.13, 0x15171c, -0.6 + i * 0.4, 0.43, -3.2); part(g, new THREE.TorusGeometry(0.07, 0.018, 6, 10), 0x15171c, -0.6 + i * 0.4, 0.58, -3.2); }
  const bb = grp(5.1, 0.3, 3.2, -0.5); g.add(bb); bx(bb, 0.75, 0.36, 0.22, 0x2b2e35, 0, 0.9, 0); for (const sx of [-0.22, 0.22]) cy(bb, 0.12, 0.12, 0.03, 0xaab0ba, sx, 0.9, -0.115, 12, Math.PI / 2); bx(bb, 0.2, 0.08, 0.02, 0xff5d73, 0, 1.0, -0.115, 0, 0, 0, { glow: true });
  stringLights(g, -W / 2, 3.45, -D / 2 + 0.05, 0, 3.45, -D / 2 + 0.05, 9); stringLights(g, 0, 3.45, -D / 2 + 0.05, W / 2, 3.45, -D / 2 + 0.05, 9);
  put(g);
  place('crate', x + 5.1, 0.3, z + 3.2, { h: 0.72, ry: -0.5 });
  place('plant5', x - W / 2 - 0.8, 0, z - D / 2 - 0.6, { h: 1.1 }); place('plant4', x + W / 2 + 0.9, 0, z - D / 2 - 0.3, { h: 0.9 });
  const s = sign('MUSCLE SHACK', 4.6, 0.9, { bg: '#b23a48', fg: '#ffe1a8', font: 'bold 60px Trebuchet MS, sans-serif' }); s.position.set(x, 3.25, z - D / 2 - 0.1); s.rotation.y = Math.PI; scene.add(s);
  // swinging bag (dynamic)
  const bag = new THREE.Group(); bag.position.set(x + 3.2, 3.4, z + 1.2); scene.add(bag);
  const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.75, 5), M(0x888888)); chain.position.y = -0.4; bag.add(chain);
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.25, 1.15, 14), M(0xc0392b)); body.position.y = -1.35; body.castShadow = true; bag.add(body);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.275, 0.275, 0.12, 14), M(0x1c1c1c)); band.position.y = -0.95; bag.add(band);
  G.gymBag = { obj: bag, x: x + 3.2, z: z + 1.2 };
  addFloor(x, z, W / 2, D / 2, 0.3); addFloor(x, z - D / 2 - 0.45, 1.1, 0.45, 0.14); addFloor(x - W / 2 - 0.45, z, 0.45, 1.1, 0.14);
  addCollider(x + 0.2, z + 3.35, 1.3, 0.3).low = true; addCollider(x - 3.4, z - 1.1, 0.5, 0.85).low = true; addCollider(x - 4.3, z + 2.2, 0.7, 0.35).low = true; addCollider(x + 5.1, z + 3.2, 0.45, 0.4).low = true; addCollider(x + 3.2, z + 1.2, 0.2, 0.2).low = true; addCollider(x + 4.6, z + 1.2, 0.12, 0.12).low = true;
}
function pier(x) {
  const g = grp(x, 0, 0), y = 0.34, z0 = -1.2, z1 = -21;
  planks(g, 2.7, 0.09, z0 - z1, 0xb98a5a, 0, y, (z0 + z1) / 2, 'z', 0.36); planks(g, 5, 0.09, 4.6, 0xb98a5a, 0, y, z1 - 2.3, 'z', 0.36);
  bx(g, 2.7, 0.07, 1.3, 0xa87548, 0, 0.16, z0 + 0.55, 0.27);
  for (const sx of [-1.28, 1.28]) bx(g, 0.12, 0.22, z0 - z1, 0x7a5230, sx, y - 0.14, (z0 + z1) / 2);
  for (let zz = z0 - 1.5; zz > z1 - 4.5; zz -= 3.6) for (const sx of [-1.3, 1.3]) cy(g, 0.11, 0.13, 3.4, 0x6b4a2b, zz < z1 ? sx * 1.85 : sx, y - 1.45, zz, 8);
  for (let zz = z0 - 1.5; zz > z1 + 1; zz -= 3.6) { cy(g, 0.05, 0.05, 1.0, 0x6b4a2b, 1.3, y + 0.5, zz, 6); if (zz - 3.6 > z1 + 1) bx(g, 0.03, 0.03, 3.6, 0xe8dcc0, 1.3, y + 0.92, zz - 1.8); }
  bx(g, 0.1, 2.9, 0.1, 0x3b4a44, -2.3, y + 1.45, z1 - 4.3); sp(g, 0.14, 0xffe2a0, -2.3, y + 2.95, z1 - 4.3, { glow: true });
  const bn = grp(1.6, y + 0.04, z1 - 3.9, Math.PI); g.add(bn); for (const sx of [-0.7, 0.7]) bx(bn, 0.08, 0.42, 0.45, 0x3b4a44, sx, 0.21, 0); planks(bn, 1.6, 0.05, 0.45, 0xb47a45, 0, 0.44, 0, 'z', 0.11);
  cy(g, 0.16, 0.13, 0.3, 0x2c6fd6, -1.5, y + 0.2, z1 - 3.2, 10); cy(g, 0.012, 0.02, 2.7, 0x33261a, -0.9, y + 1.15, z1 - 4.9, 5, -0.95);
  put(g);
  place('boat', x + 5.5, 0.02, 0.5, { len: 3.6, ry: 0.5, tint: { Wood: 0x3fa7d6, DarkWood: 0xf4f1e6 } });
  addFloor(x, (z0 + z1) / 2, 1.35, (z0 - z1) / 2, y + 0.045); addFloor(x, z1 - 2.3, 2.5, 2.3, y + 0.045);
  G.pier = { x, z1: z1 - 4.2 };
}
function lifeguardTower(x, z) {
  const g = grp(x, 0, z), H = 1.9;
  for (const [sx, sz] of [[-1.3, -1.2], [1.3, -1.2], [-1.3, 1.2], [1.3, 1.2]]) bx(g, 0.16, H, 0.16, 0xf4f1e6, sx, H / 2, sz, 0, 0, sx * 0.04);
  bx(g, 2.9, 0.06, 0.1, 0xf4f1e6, 0, 0.9, -1.2, 0, 0, 0.5); bx(g, 2.9, 0.06, 0.1, 0xf4f1e6, 0, 0.9, 1.2, 0, 0, -0.5);
  planks(g, 3.6, 0.12, 3.6, 0xf2c7a5, 0, H, 0, 'x', 0.3);
  bx(g, 2.5, 1.9, 2.1, 0xff8fb1, 0, H + 1.0, 0.55); bx(g, 2.6, 0.5, 2.2, 0x36c9c6, 0, H + 0.3, 0.55);
  bx(g, 1.3, 0.8, 0.06, 0x8ee6e0, 0, H + 1.3, -0.52); bx(g, 1.5, 0.06, 0.5, 0xfff6e0, 0, H + 1.78, -0.75, 0.5);
  bx(g, 3.3, 0.1, 3.2, 0x36c9c6, 0, H + 2.1, 0.3, -0.14); bx(g, 3.4, 0.06, 0.2, 0xfff6e0, 0, H + 2.34, -1.3, -0.14);
  for (const sx of [-1.7, 1.7]) for (const sz of [-1.7, 0, 1.7]) bx(g, 0.07, 0.9, 0.07, 0xfff6e0, sx, H + 0.5, sz); for (const sx of [-1.7, 1.7]) bx(g, 0.05, 0.05, 3.5, 0xfff6e0, sx, H + 0.95, 0); bx(g, 1.2, 0.05, 0.05, 0xfff6e0, -1.1, H + 0.95, -1.7); bx(g, 1.2, 0.05, 0.05, 0xfff6e0, 1.1, H + 0.95, -1.7);
  bx(g, 1.1, 0.08, 3.45, 0xf2c7a5, 0, H / 2 + 0.02, -3.2, -0.596); for (let i = 0; i < 6; i++) bx(g, 1.1, 0.05, 0.08, 0xd9a983, 0, H - (i + 0.5) * 0.32 + 0.08, -1.8 - (i + 0.5) * 0.47);
  bx(g, 0.04, 2.2, 0.04, 0xdddddd, 1.6, H + 2.9, 1.5); bx(g, 0.02, 0.4, 0.6, 0xff3b30, 1.6, H + 3.75, 1.2, 0, 0, 0, { double: true });
  put(g);
  const s = sign('LIFEGUARD', 1.9, 0.36, { bg: '#fff6e0', fg: '#e23d4f', font: 'bold 64px Trebuchet MS, sans-serif' }); s.position.set(x, H + 0.3, z - 0.57); s.rotation.y = Math.PI; scene.add(s);
  solid(x, z, 1.8, 1.8, H + 0.06); for (let i = 0; i < 6; i++) addFloor(x, z - 1.8 - (i + 0.5) * 0.47, 0.55, 0.24, H - (i + 0.5) * 0.32 + 0.11);
  const hut = addCollider(x, z + 0.55, 1.25, 1.05); hut.low = true; hut.bottom = H;
}
function roundTable(g, x, y, z, top = 0xf4f1e6) { cy(g, 0.5, 0.5, 0.05, top, x, y + 0.74, z, 16); cy(g, 0.04, 0.04, 0.72, 0x23262d, x, y + 0.37, z, 6); cy(g, 0.26, 0.28, 0.04, 0x23262d, x, y + 0.02, z, 12); sp(g, 0.06, 0xffc86e, x, y + 0.85, z, { glow: true }); }
function corleoneClub(x, z) {
  // main building
  place('bWide2', x, 0.2, z, { len: 25, ry: Math.PI, windows: true, tint: { Main: 0xfdf1e3, Bricks: 0xf7c9d6, Dark: 0x2b2b33, White: 0xffffff, Black: 0x1c1c22, Windows: 0x3a4a5c, Glass: 0x3a4a5c } });
  const g = grp(x, 0, z), FZ = -4.3; // FZ = front face (towards the sea)
  // terrace
  planks(g, 27, 0.2, 9.4, 0xcfa873, 0, 0.1, FZ - 4.7, 'x', 0.45); bx(g, 27.2, 0.14, 0.5, 0xb89060, 0, 0.07, FZ - 9.6); bx(g, 6, 0.1, 0.9, 0xb89060, 0, 0.05, FZ - 10.1);
  // neon trims
  bx(g, 25.2, 0.09, 0.09, 0xff4fd8, 0, 9.55, FZ - 0.05, 0, 0, 0, { glow: true }); bx(g, 25.2, 0.07, 0.07, 0x4fd8ff, 0, 5.05, FZ - 0.12, 0, 0, 0, { glow: true });
  for (const sx of [-12.55, 12.55]) bx(g, 0.09, 9.3, 0.09, 0xff4fd8, sx, 4.9, FZ - 0.05, 0, 0, 0, { glow: true });
  // entrance canopy + rope posts + carpet
  bx(g, 5.2, 0.14, 2.6, 0x1c1c22, 0, 3.3, FZ - 1.3); bx(g, 5.3, 0.06, 0.06, 0xffd27a, 0, 3.2, FZ - 2.6, 0, 0, 0, { glow: true });
  for (const sx of [-2.4, 2.4]) cy(g, 0.07, 0.07, 3.1, 0xd9b45a, sx, 1.75, FZ - 2.45, 8);
  bx(g, 2.2, 0.02, 6.5, 0x9e1b32, 0, 0.215, FZ - 3.4);
  for (const sx of [-1.4, 1.4]) for (const sz of [-3.2, -5.4]) { cy(g, 0.04, 0.04, 0.95, 0xd9b45a, sx, 0.67, FZ + sz, 6); sp(g, 0.07, 0xd9b45a, sx, 1.17, FZ + sz); }
  for (const sx of [-1.4, 1.4]) bx(g, 0.04, 0.04, 2.2, 0x9e1b32, sx, 1.02, FZ - 4.3);
  // tables + parasols
  const tables = [[-9, -3.2], [-5.2, -6.4], [-10, -7.2], [5.4, -3.4], [9.2, -6.6], [5.2, -7.4]];
  for (const [tx, tz] of tables) { roundTable(g, tx, 0.2, FZ + tz); }
  // bar
  bx(g, 4.6, 1.1, 0.7, 0x2b2b33, -9.6, 0.75, FZ - 0.75); bx(g, 4.8, 0.08, 0.9, 0xd9b45a, -9.6, 1.33, FZ - 0.8); bx(g, 4.4, 0.05, 0.05, 0xff4fd8, -9.6, 0.4, FZ - 1.12, 0, 0, 0, { glow: true });
  for (let i = 0; i < 7; i++) cy(g, 0.045, 0.045, 0.3, pick([0x2f9e6a, 0xc98a2b, 0x7ad8ff, 0xd7263d]), -11.4 + i * 0.6, 1.52, FZ - 0.55, 6);
  // pool
  stringLights(g, -13, 3.6, FZ - 9.3, -4.5, 3.6, FZ - 9.3, 12, [0xffd27a]); stringLights(g, 4.5, 3.6, FZ - 9.3, 13, 3.6, FZ - 9.3, 12, [0xffd27a]);
  for (const sx of [-13, -4.5, 4.5, 13]) cy(g, 0.06, 0.06, 3.5, 0x2b2b33, sx, 1.95, FZ - 9.3, 6);
  put(g);
  for (const [tx, tz] of tables) { umbrella(x + tx + 0.05, z + FZ + tz + 0.05, 0x1c1c22, 0xd9b45a, 2.75, 1.5, 0); place('chair', x + tx - 0.85, 0.2, z + FZ + tz, { h: 0.95, ry: Math.PI / 2, tint: { Wood: 0x2b2b33 } }); place('chair', x + tx + 0.85, 0.2, z + FZ + tz, { h: 0.95, ry: -Math.PI / 2, tint: { Wood: 0x2b2b33 } }); addCollider(x + tx, z + FZ + tz, 0.55, 0.55).low = true; }
  for (const sx of [-12.6, 12.6]) { place('palm3', x + sx, 0.2, z + FZ - 1.0, { h: 7.5, sway: 1, tint: PALM }); place('plant4', x + sx * 0.52, 0.2, z + FZ - 0.7, { h: 1.0 }); }
  const s = sign('CORLEONE BEACH CLUB', 13, 1.5, { neon: '#ff4fd8', font: 'italic bold 46px Georgia, serif' }); s.position.set(x, 7.6, z + FZ - 0.25); s.rotation.y = Math.PI; scene.add(s);
  addFloor(x, z + FZ - 4.7, 13.5, 4.7, 0.2); addFloor(x, z + FZ - 9.85, 13.6, 0.5, 0.1);
  addCollider(x, z, 12.6, 4.3); solid(x - 9.6, z + FZ - 0.75, 2.4, 0.5, 1.32);
}

// ---------- town ----------
const PALM = { Green: 0x3f9a45, DarkGreen: 0x2c7a3a, Wood: 0x8a6444, Coconuts: 0x5a3d26 };
const PASTEL = [[0xffc2cf, 0xf79fb4], [0xbfe8d4, 0x95d4b8], [0xffe3a3, 0xf5cc74], [0xbcdcff, 0x93c2f5], [0xffcfa8, 0xf5ae7c], [0xdcc8f7, 0xc3a8ee], [0xfdf1e3, 0xf0dcc4], [0xa8e6e0, 0x7fd1ca]];
const BLD = ['b2Balcony', 'b2Sign', 'b2Columns', 'b2Two', 'b3Balcony', 'b2Wide', 'b1Sign', 'b2Stairs', 'b3Small', 'b2Center', 'b4Center'];
function building(key, x, frontZ, wid, ci, o = {}) {
  const p = PASTEL[ci % PASTEL.length], g = model(key, { wid }); g.position.set(x, 0.16, frontZ + g.userData.maxZ); g.rotation.y = Math.PI;
  B.add(g, { windows: true, vib: 0.05, tint: { Main: p[0], Bricks: p[1], Dark: 0x8c8478, White: 0xffffff, Light: 0xfff6e0, Wood: 0x9a5a3a, DarkWood: 0x6b3f2a, Black: 0x33333a, DarkBrown: 0x5a3d26, Windows: 0x5d7fa0, Glass: 0x5d7fa0 }, ...o }); return g;
}
function town(x0, x1) {
  let x = x0, i = 0;
  while (x < x1) {
    const key = BLD[(i * 7 + 3) % BLD.length]; const wid = key === 'b2Wide' ? 15.5 : key === 'b3Small' ? 8 : 9 + (i % 3) * 0.6;
    building(key, x + wid / 2, 46, wid, i * 3 + 1, { cast: false }); x += wid + (i % 4 === 3 ? 2.4 : 0.3); i++;
  }
  for (let xx = x0 + 6, k = 0; xx < x1; xx += 27, k++) building(k % 2 ? 'b6Stack' : 'b4Center', xx, 60 + (k % 3) * 3, 12, k * 5 + 2, { cast: false });
}
// something you can climb: a platform (walls higher than a step block you; jump + grab to get up) with a collider that only acts from the ground
function solid(x, z, hw, hd, top) { addFloor(x, z, hw, hd, top); const c = addCollider(x, z, hw, hd); c.low = true; c.top = top; return c; }
function crates(x, z) {
  place('crate', x, 0, z, { h: 1.0 }); place('crate', x + 1.02, 0, z + 0.05, { h: 1.0, ry: 0.06 }); place('crate', x + 1.0, 1.0, z + 0.04, { h: 0.95, ry: -0.1 }); place('crate', x + 0.2, 0, z + 1.04, { h: 0.7, ry: 0.3 });
  solid(x, z, 0.5, 0.5, 1.0); solid(x + 1.01, z + 0.05, 0.5, 0.5, 1.95); solid(x + 0.2, z + 1.04, 0.36, 0.36, 0.7);
}
const CARS = [['normalCar', { Blue: 0x3fa7d6 }], ['taxi', {}], ['suv', { White: 0xf4f1e6 }], ['normalCar', { Blue: 0xff8fb1 }], ['sportsCar', { Orange: 0xffd23f, DarkOrange: 0xe0b020 }], ['suv', { White: 0x2b2b33 }], ['normalCar', { Blue: 0x7fd1ca }]];
// chop the roof off a baked car (front = local -z) and fit an open cabin: tub, seats, dash, wheel, windshield
export const SEAT = { y: 0.44, z: 0.14, x: 0.4 };
function convertible(car) {
  const BELT = 0.875;
  for (const m of car.children) {
    const g = m.geometry, P = g.attributes.position, keep = [];
    for (let i = 0; i < P.count; i += 3) { const a = P.getY(i), b = P.getY(i + 1), c = P.getY(i + 2); if (Math.min(a, b, c) > BELT - 0.005) continue; keep.push(i); for (let j = 0; j < 3; j++) if (P.getY(i + j) > BELT) P.setY(i + j, BELT); }
    const ng = new THREE.BufferGeometry();
    for (const [name, at] of Object.entries(g.attributes)) { const n = at.itemSize, arr = new at.array.constructor(keep.length * 3 * n); keep.forEach((i, k) => arr.set(at.array.subarray(i * n, (i + 3) * n), k * 3 * n)); ng.setAttribute(name, new THREE.BufferAttribute(arr, n, at.normalized)); }
    ng.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.6, 0), 3.2); g.dispose(); m.geometry = ng;
  }
  const g = new THREE.Group(), red = 0xd7263d, dark = 0x17171b, seat = 0xf4ead6, trim = 0xd9cdb4;
  bx(g, 1.6, 0.08, 2.5, dark, 0, 0.33, 0.3); for (const s of [-1, 1]) bx(g, 0.07, 0.42, 1.72, trim, s * 0.795, 0.565, -0.04);
  bx(g, 1.62, 0.5, 0.34, dark, 0, 0.63, -0.8); bx(g, 1.62, 0.04, 0.4, red, 0, 0.872, -0.83); bx(g, 0.5, 0.1, 0.08, 0x26262c, -SEAT.x, 0.8, -0.63, 0.5);
  bx(g, 1.62, 0.5, 0.75, red, 0, 0.63, 1.2); bx(g, 1.62, 0.04, 0.82, red, 0, 0.872, 1.22); bx(g, 1.36, 0.1, 0.3, 0xe6d8b8, 0, 0.91, 0.98); bx(g, 1.3, 0.06, 0.2, 0xd4c4a0, 0, 0.98, 0.98);
  bx(g, 0.2, 0.2, 1.3, dark, 0, 0.44, 0.1); cy(g, 0.018, 0.018, 0.2, 0xc8c8cc, 0, 0.62, -0.12, 6); sp(g, 0.04, 0x111114, 0, 0.73, -0.12);
  for (const s of [-1, 1]) { bx(g, 0.6, 0.14, 0.58, seat, s * SEAT.x, SEAT.y - 0.07, SEAT.z); bx(g, 0.6, 0.66, 0.13, seat, s * SEAT.x, 0.76, SEAT.z + 0.36, -0.2); bx(g, 0.5, 0.04, 0.14, trim, s * SEAT.x, 0.78, SEAT.z + 0.37, -0.2); bx(g, 0.3, 0.17, 0.1, seat, s * SEAT.x, 1.17, SEAT.z + 0.45, -0.1); }
  part(g, new THREE.TorusGeometry(0.165, 0.024, 6, 16), 0x111114, -SEAT.x, 0.93, -0.46, 0.45); cy(g, 0.02, 0.02, 0.3, 0x26262c, -SEAT.x, 0.87, -0.58, 6, 0.45 + Math.PI / 2);
  for (const s of [-1, 1]) bx(g, 0.05, 0.6, 0.05, red, s * 0.78, 1.08, -0.72, 0.76); bx(g, 1.61, 0.05, 0.05, red, 0, 1.3, -0.515); bx(g, 1.56, 0.04, 0.04, 0xc8c8cc, 0, 0.885, -0.925);
  car.add(bake(g));
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(1.52, 0.58), new THREE.MeshBasicMaterial({ color: 0x9fd8e8, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false }));
  glass.position.set(0, 1.085, -0.72); glass.rotation.x = 0.76 - Math.PI; car.add(glass);
}
function carModel(key, tint = {}, o = {}) { return model(key, { zup: true, len: key === 'suv' ? 4.7 : 4.4, ...o }); }
function parkedCar(x, z, k, ry = Math.PI / 2) { const [key, tint] = CARS[k % CARS.length]; const g = carModel(key); g.position.set(x, 0.03, z); g.rotation.y = ry; B.add(g, { tint: { Windows: 0x1b2430, Grey: 0x2a2a2e, Black: 0x121214, Headlights: 0xfff2c0, TailLights: 0xd7263d, ...tint }, vib: 0.05 }); const along = Math.abs(Math.sin(ry)) > 0.5; solid(x, z, along ? 2.15 : 0.9, along ? 0.9 : 2.15, 0.84); addFloor(x, z, along ? 0.95 : 0.8, along ? 0.8 : 0.95, 1.28); }
function streetlight(x, z, pools) { place('streetlight', x, 0.16, z, { h: 5.2, glow: ['Light', 'Glass'], tint: { Green: 0x24443a, Light: 0xffe2a0, Glass: 0xfff2d0 } }); pools.push([x, z]); }
function roadStrip(len, xc, parent = scene, withTown = true) {
  const add = m => { parent.add(m); return m; };
  add(strip(TEX.planks, len, 4.6, xc, 0.14, 24.3, 2.2));                                   // boardwalk
  add(strip(TEX.grass, len, 4.6, xc, 0.02, 28.9, 3));                                      // green strip
  add(strip(TEX.concrete, len, 2.4, xc, 0.16, 32.2, 2.4));                                 // sidewalk
  add(strip(TEX.asphalt, len, 9.2, xc, 0.03, 38, 6));                                      // road
  add(strip(TEX.concrete, len, withTown ? 3.4 : 2.4, xc, 0.16, withTown ? 44.3 : 43.8, 2.4));
  if (withTown) { const back = new THREE.Mesh(new THREE.PlaneGeometry(len + 300, 120), M(0xb9b2a2)); back.rotation.x = -Math.PI / 2; back.position.set(xc, 0.0, 104); add(back); }
  const trim = new THREE.Mesh(new THREE.BoxGeometry(len, 0.22, 0.2), M(0x8a5a2b)); trim.position.set(xc, 0.06, 21.95); add(trim);
  const trim2 = new THREE.Mesh(new THREE.BoxGeometry(len, 0.3, 0.25), M(0xcfc7b6)); trim2.position.set(xc, 0.05, 26.7); trim2.receiveShadow = true; add(trim2);
  for (const zz of [33.4, 42.6]) { const curb = new THREE.Mesh(new THREE.BoxGeometry(len, 0.2, 0.22), M(0xbfb8a8)); curb.position.set(xc, 0.08, zz); add(curb); }
  const n = Math.floor(len / 6), dash = new THREE.InstancedMesh(new THREE.BoxGeometry(2.6, 0.012, 0.16), new THREE.MeshLambertMaterial({ color: 0xf3cf52 }), n), m4 = new THREE.Matrix4();
  for (let i = 0; i < n; i++) { m4.makeTranslation(xc - len / 2 + 3 + i * 6, 0.045, 38); dash.setMatrixAt(i, m4); } dash.frustumCulled = false; add(dash);
  for (const zz of [33.75, 42.25]) { const l = new THREE.Mesh(new THREE.BoxGeometry(len, 0.012, 0.1), new THREE.MeshLambertMaterial({ color: 0xe8e8e8 })); l.position.set(xc, 0.045, zz); add(l); }
}
function lightPools(list, parent = scene, color = 0xffc070, k = 0.5) {
  const geo = new THREE.PlaneGeometry(1, 1); geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({ map: FX.softTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color, opacity: 0 });
  const im = new THREE.InstancedMesh(geo, mat, list.length), m4 = new THREE.Matrix4(), s = new THREE.Vector3(), q = new THREE.Quaternion();
  list.forEach(([x, z, sz = 13, y = 0.2], i) => { s.set(sz, 1, sz); m4.compose(new THREE.Vector3(x, y + i * 0.001, z), q, s); im.setMatrixAt(i, m4); }); im.frustumCulled = false; im.renderOrder = 3; parent.add(im);
  G.updaters.push(() => { mat.opacity = env.winGlow.value * k; im.visible = env.winGlow.value > 0.02; });
}

// =====================================================================
// KEY WEST
// =====================================================================
export const POI = {
  shack: { x: -22, z: 13 }, bed: { x: -23.75, z: 14.05 }, door: { x: -22, z: 9.6 }, sam: { x: -4, z: 4.2 }, gym: { x: 18, z: 12 }, tony: { x: 22.4, z: 14.6 }, bag: { x: 21.2, z: 13.2 }, mike: { x: 20.2, z: 13.2 },
  pier: { x: -40 }, rico: { x: -40.9, z: -24.6 }, club: { x: 100, z: 20 }, fight: { x: 100, z: 1 }, car: { x: 40, z: 35.4 }, tower: { x: 52, z: 7 },
};
export function buildWorld() {
  B = new Batch();
  scene.add(sandMesh(360, 35));
  roadStrip(360, 35);
  addFloor(35, 24.3, 180, 2.3, 0.14); addFloor(35, 32.2, 180, 1.2, 0.16); addFloor(35, 44.3, 180, 1.7, 0.16); addFloor(35, 21.85, 180, 0.2, 0.07);
  shack(POI.shack.x, POI.shack.z); samSpot(POI.sam.x, POI.sam.z); gym(POI.gym.x, POI.gym.z); pier(POI.pier.x); lifeguardTower(POI.tower.x, POI.tower.z); crates(POI.tower.x + 5.5, POI.tower.z + 3); crates(POI.gym.x + 9.5, POI.gym.z + 4.5); crates(POI.shack.x + 5.2, POI.shack.z + 2.2); corleoneClub(POI.club.x, POI.club.z);
  town(-140, 205);
  // promenade: palms, lamps, benches, hedges
  const pools = [];
  for (let x = -128, i = 0; x < 200; x += 9.5, i++) {
    place('palm' + (1 + i % 4), x + rand(-1, 1), 0.02, 28.9 + rand(-0.8, 0.8), { h: rand(7, 9.5), ry: rand(0, 6), sway: 1, tint: PALM, cast: Math.abs(x - 35) < 200 });
    if (i % 2) place(pick(['bush1', 'bush2']), x + 4.5, 0.02, 28.6 + rand(-1, 1), { h: rand(0.8, 1.2), ry: rand(0, 6), tint: { Green: 0x4fa84a } }); else place('flowers', x + 4.6, 0.02, 28.4 + rand(-1, 1), { h: 0.7, ry: rand(0, 6), tint: { Cyan: pick([0xff6fa8, 0xffd23f, 0xff8a3d]), Green: 0x4fa84a } });
    if (i % 5 === 2) place('plant5', x - 3, 0.02, 30, { h: 1.2, ry: rand(0, 6) });
  }
  for (let x = -120, i = 0; x < 195; x += 22, i++) { streetlight(x, 32.4, pools); if (i % 2) bench(x + 6, 0.14, 25.6, 0); else place('trashcan', x + 2.2, 0.16, 32.6, { h: 1.05 }); }
  for (const [x, k] of [[-64, 0], [-41, 1], [-12, 2], [9, 3], [58, 5], [76, 6], [118, 0], [131, 5]]) parkedCar(x, 35.4, k);
  for (const [x, k] of [[-52, 4], [-20, 6], [22, 1], [66, 3], [91, 2], [104, 5], [110, 5]]) parkedCar(x, 40.7, k, -Math.PI / 2);
  // beach dressing
  const spots = [[-12, 0.5, 0xff5d73], [-9, 8, 0xffb627], [6, -0.5, 0x36c9c6], [30, 2, 0xff8fb1], [36, 9, 0x2f8fff], [60, 0, 0xffb627], [66, 10, 0xff5d73], [-52, 2, 0x36c9c6], [-58, 10, 0xff8fb1], [-66, 1, 0xffb627], [44, 15, 0x7fd1ca], [-30, 3, 0x2f8fff]];
  for (const [x, z, c] of spots) { umbrella(x, z, c, 0xffffff); lounger(x - 1.0, z - 0.6, 0xf4f1e6, Math.PI + rand(-0.15, 0.15), c); lounger(x + 0.9, z - 0.7, 0xf4f1e6, Math.PI + rand(-0.15, 0.15), null); if (Math.random() < 0.5) cooler(x + 0.1, z + 0.6, rand(0, 3), pick([0xd7263d, 0x2c6fd6, 0x2f9e6a])); if (Math.random() < 0.4) beachBall(x + rand(-2, 2), z - 2); }
  for (const [x, z, a, b] of [[-17, 4, 0xff8a3d, 0xffffff], [12, 5, 0x2f8fff, 0xffe066], [48, -1, 0xff5d73, 0xffffff], [72, 4, 0x36c9c6, 0xffffff], [-46, 6, 0xffd23f, 0xff5d73]]) towel(x, z, a, b, rand(-0.4, 0.4));
  for (const [x, z] of [[14.5, 6.6], [15.1, 6.6], [15.7, 6.7]]) surfboard(x, z, pick([0xff7a59, 0x36c9c6, 0xffe066]), 0xffffff, 0.2, 0);
  // volleyball court
  { const g = grp(-36, 0, 14); for (const sx of [-4.6, 4.6]) cy(g, 0.06, 0.06, 2.5, 0xf4f1e6, sx, 1.25, 0, 8); bx(g, 9.2, 0.06, 0.03, 0xf4f1e6, 0, 2.45, 0); bx(g, 9.2, 0.06, 0.03, 0xf4f1e6, 0, 1.5, 0); for (let i = -11; i <= 11; i++) bx(g, 0.015, 0.95, 0.015, 0xdddddd, i * 0.4, 1.97, 0); for (let k = 0; k < 4; k++) bx(g, 9.2, 0.015, 0.015, 0xdddddd, 0, 1.62 + k * 0.22, 0); for (const sz of [-4.5, 4.5]) bx(g, 9.4, 0.02, 0.06, 0x2c6fd6, 0, 0.02, sz); for (const sx of [-4.7, 4.7]) bx(g, 0.06, 0.02, 9, 0x2c6fd6, sx, 0.02, 0); put(g, { cast: false }); const ball = grp(-34, 0.12, 11.5); sp(ball, 0.12, 0xfff6e0, 0, 0, 0); put(ball); }
  // dune plants along the boardwalk
  for (let i = 0; i < 70; i++) { const x = rand(-125, 195), z = rand(19, 21.4); if (Math.abs(x - POI.shack.x) < 5 && z < 16.5) continue; place(pick(['grass', 'grass', 'plant1', 'plant3']), x, 0, z, { h: rand(0.5, 1.0), ry: rand(0, 6), sway: 0.5, h0: 1, tint: { Green: 0x8fb04a, DarkGreen: 0x7a9a3a }, cast: false }); }
  for (const [x, z] of [[-27, 9], [-16.5, 15], [9, 17], [27, 17.5], [70, 18], [-70, 17], [-48, -3], [120, 16], [136, 12]]) place('palm' + pick([1, 2, 3, 4]), x, 0, z, { h: rand(6, 8.5), ry: rand(0, 6), sway: 1, tint: PALM });
  for (const [x, z] of [[-29, 16], [2, 18.5], [84, 16], [-75, 6], [140, 6], [38, 19]]) place(pick(['rock1', 'rock2', 'rock3']), x, -0.05, z, { h: rand(0.6, 1.2), ry: rand(0, 6), tint: { Rock: 0xa8a39a } });
  // torches in front of the club (lit at night by the prologue)
  G.torchSpots = [[POI.club.x - 14.5, 5.6], [POI.club.x + 14.5, 5.6], [POI.club.x - 7, 1.5], [POI.club.x + 7, 1.5]];
  for (const [x, z] of G.torchSpots) place('torch', x, 0, z, { h: 1.7 });
  B.build();
  lightPools([...pools.map(p => [p[0], p[1] - 2.5, 15, 0.2]), [POI.pier.x - 2.3, -25.3, 7, 0.4], [POI.shack.x + 1.9, 8.2, 6, 0.22], [POI.gym.x, 7.2, 14, 0.05]]);
  lightPools([[POI.club.x, 8, 36, 0.24], [POI.club.x - 9, 12, 14, 0.42], [POI.club.x + 9, 12, 14, 0.42]], scene, 0xff5fd0, 0.38);
  // boats
  for (const [x, z, s] of [[-70, -48, 9], [10, -70, 11], [75, -55, 8], [150, -80, 12]]) { const b = bake(model('boatSail', { len: s })); b.position.set(x, LEVEL - 0.1, z); b.rotation.y = rand(0, 6); scene.add(b); G.updaters.push(() => { b.position.y = LEVEL - 0.12 + Math.sin(G.time * 0.9 + x) * 0.13; b.rotation.z = Math.sin(G.time * 0.7 + x) * 0.05; }); }
  const ship = bake(model('cruise', { len: 95 })); ship.position.set(-160, LEVEL - 1.5, -330); ship.rotation.y = Math.PI / 2; scene.add(ship); G.updaters.push(dt => { ship.position.x += dt * 1.2; });
  // Sam's car (dynamic)
  G.carObj = bake(carModel('sportsCar'), { tint: { Orange: 0xd7263d, DarkOrange: 0xa81c30, Windows: 0x1b2430, Grey: 0x2a2a2e, Black: 0x121214, Headlights: 0xfff2c0, TailLights: 0xff3b30 } }); G.carObj.children.forEach(m => m.castShadow = true);
  convertible(G.carObj); G.carObj.traverse(m => { if (m.isMesh && !m.material.transparent) m.castShadow = true; });
  G.carObj.position.set(POI.car.x, 0.03, POI.car.z); G.carObj.rotation.y = Math.PI / 2; scene.add(G.carObj); G.carCol = solid(POI.car.x, POI.car.z, 2.15, 0.9, 0.84);
  // movement limits: the sea, except along the pier
  G.clampPos = c => { const p = G.pier; if (c.pos.z < bounds.minZ) { if (Math.abs(c.pos.x - p.x) < (c.pos.z < -20.8 ? 2.4 : 1.4) && c.pos.z > p.z1 - 0.3) { const hw = c.pos.z < -21 ? 2.2 : 1.1; c.pos.x = clamp(c.pos.x, p.x - hw, p.x + hw); c.pos.z = Math.max(c.pos.z, p.z1); } else c.pos.z = bounds.minZ; } };
}
export function lightTorches() { return G.torchSpots.map(([x, z]) => FX.fire(x, 1.75, z, 0.38, false, false)); }

// =====================================================================
// Endless coastal highway (finale): two leap-frogging segments
// =====================================================================
export function buildHighway(x0) {
  const L = 240, segs = [];
  const make = () => {
    const g = new THREE.Group(); g.add(sandMesh(L, L / 2)); roadStrip(L, L / 2, g, false);
    const far = strip(TEX.grass, L, 120, L / 2, 0.02, 105, 3); g.add(far);
    const b = new Batch(g, 0), pools = []; B = b;
    for (let x = 6, i = 0; x < L; x += 12, i++) { place('palm' + (1 + i % 4), x, 0.02, 28.9 + (i % 3 - 1) * 0.6, { h: 7 + (i % 4) * 0.7, ry: i * 1.3, sway: 1, tint: PALM }); if (i % 2) place('bush' + (1 + i % 2), x + 6, 0.02, 28.6, { h: 1, tint: { Green: 0x4fa84a } }); }
    for (let x = 20; x < L; x += 40) { streetlight(x, 32.4, pools); }
    for (let x = 15, i = 0; x < L; x += 17, i++) { place('palm' + (1 + (i + 2) % 4), x, 0.02, 47 + (i % 4) * 3, { h: 8 + (i % 3), ry: i * 2.1, sway: 1, tint: PALM, cast: false }); place(pick(['bush1', 'bush2', 'plant5', 'rock2']), x + 8, 0.02, 46 + (i % 5) * 2.5, { h: 1.1, cast: false, tint: { Green: 0x4fa84a } }); }
    for (const [x, z, c] of [[40, 4, 0xff5d73], [120, 8, 0x36c9c6], [200, 2, 0xffb627]]) { umbrella(x, z, c, 0xffffff); lounger(x - 1, z - 0.6, 0xf4f1e6, Math.PI, c); }
    b.build(); lightPools(pools.map(p => [p[0], p[1] - 2.5, 15, 0.2]), g);
    scene.add(g); return g;
  };
  segs.push(make(), make()); segs[0].position.x = x0; segs[1].position.x = x0 + L; B = null;
  const s = sign('MIAMI  214 mi', 5, 1.3, { bg: '#1f7a4a', fg: '#ffffff', font: 'bold 60px Trebuchet MS, sans-serif' }); s.position.set(x0 + 330, 4.2, 44.6); s.rotation.y = -Math.PI / 2 - 0.5; scene.add(s);
  for (const sx of [-1.8, 1.8]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.14, 3.6, 0.14), M(0x8a8f99)); p.position.set(x0 + 330 + sx * 0.5, 1.8, 44.6 + sx * 0.85); scene.add(p); }
  return { update(carX) { for (const g of segs) if (g.position.x + L < carX - 110) g.position.x += 2 * L; } };
}
