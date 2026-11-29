// Stylised characters: one procedural skinned mesh per character (rounded limbs, big head, drawn face),
// built on the shared animation rig. One draw call each.
import * as THREE from 'three';
import * as SkeletonUtils from './lib/SkeletonUtils.js';
import { addRim, canvasTex } from './gfx.js';
import { rand, pick } from './core.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const C = h => (h && h.isColor ? h : new THREE.Color(h));
const hex = c => '#' + new THREE.Color(c).getHexString();
const X = V(1, 0, 0), WHITE = new THREE.Color(1, 1, 1), UVW = [0.75, 0.975]; // UVW = a plain white texel
const SIDES = 18;

// Catmull-Rom between key rings (clamped so tapers never overshoot) -> smooth silhouettes instead of stacked cones
function smoothRings(rings, n) {
  if (n <= 1) return rings; const out = [], L = rings.length - 1;
  const cr = (a, b, c, d, t) => { const v = 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t); return Math.min(Math.max(v, Math.min(b, c)), Math.max(b, c)); };
  for (let i = 0; i < L; i++) {
    const r0 = rings[Math.max(0, i - 1)], r1 = rings[i], r2 = rings[i + 1], r3 = rings[Math.min(L, i + 2)]; out.push(r1);
    for (let k = 1; k < n; k++) {
      const t = k / n, src = t < 0.5 ? r1 : r2, wm = {};
      for (const [nm, w] of r1.w) wm[nm] = (wm[nm] || 0) + w * (1 - t); for (const [nm, w] of r2.w) wm[nm] = (wm[nm] || 0) + w * t;
      out.push({ p: V(cr(r0.p.x, r1.p.x, r2.p.x, r3.p.x, t), cr(r0.p.y, r1.p.y, r2.p.y, r3.p.y, t), cr(r0.p.z, r1.p.z, r2.p.z, r3.p.z, t)), rx: cr(r0.rx, r1.rx, r2.rx, r3.rx, t), rz: cr(r0.rz, r1.rz, r2.rz, r3.rz, t), c: src.c, tex: src.tex, w: Object.entries(wm).sort((a, b) => b[1] - a[1]).slice(0, 4) });
    }
  }
  out.push(rings[L]); return out;
}
class Builder {
  constructor(bi) { this.bi = bi; this.pos = []; this.nor = []; this.col = []; this.uv = []; this.si = []; this.sw = []; this.idx = []; }
  vert(p, n, c, u, v, w) {
    const i = this.pos.length / 3; this.pos.push(p.x, p.y, p.z); this.nor.push(n.x, n.y, n.z); this.col.push(c.r, c.g, c.b); this.uv.push(u, v);
    const si = [0, 0, 0, 0], sw = [0, 0, 0, 0]; let tot = 0; w.forEach(([nm, wt], k) => { si[k] = this.bi[nm]; sw[k] = wt; tot += wt; });
    this.si.push(...si); this.sw.push(sw[0] / tot, sw[1] / tot, sw[2] / tot, sw[3] / tot); return i;
  }
  // rings: [{ p, rx, rz, c, w, tex, ny }]  — a lofted tube; tex rings take their colour from the right half of the texture
  tube(rings, { ref = X, tan = null, capStart = false, capEnd = false, sides = SIDES, vRange = null, smooth = 1 } = {}) {
    rings = smoothRings(rings.slice(), smooth);
    const tanAt = i => { if (tan) return tan; const a = rings[Math.max(0, i - 1)].p, b = rings[Math.min(rings.length - 1, i + 1)].p; return b.clone().sub(a).normalize(); };
    const cap = (r, t, dir) => [[0.42, 0.92], [0.76, 0.66], [0.94, 0.32], [1.0, 0.03]].map(([d, s]) => ({ ...r, p: r.p.clone().addScaledVector(t, dir * d * Math.min(r.rx, r.rz)), rx: r.rx * s, rz: r.rz * s, ny: dir * d * 0.9 }));
    if (capStart) rings.unshift(...cap(rings[0], tanAt(0), -1).reverse());
    if (capEnd) rings.push(...cap(rings[rings.length - 1], tanAt(rings.length - 1), 1));
    const base = this.pos.length / 3, n = V(0, 0, 0), p = V(0, 0, 0);
    rings.forEach((r, i) => {
      const t = tanAt(i), u = ref.clone().addScaledVector(t, -ref.dot(t)).normalize(), v = t.clone().cross(u);
      for (let j = 0; j <= sides; j++) {
        const a = j / sides * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        p.copy(r.p).addScaledVector(u, ca * r.rx).addScaledVector(v, sa * r.rz);
        n.set(0, 0, 0).addScaledVector(u, ca * r.rz).addScaledVector(v, sa * r.rx).normalize(); if (r.ny) n.multiplyScalar(1 - Math.abs(r.ny) * 0.85).addScaledVector(t, r.ny).normalize();
        if (r.tex) this.vert(p, n, WHITE, 0.5 + j / sides * 0.5, vRange ? (r.p.y - vRange[0]) / (vRange[1] - vRange[0]) * 0.9 : 0.45, r.w);
        else this.vert(p, n, r.c, UVW[0], UVW[1], r.w);
      }
    });
    const S = sides + 1;
    for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < sides; j++) { const A = base + i * S + j, Bv = A + 1, Cv = A + S, D = Cv + 1; this.idx.push(A, Bv, Cv, Bv, D, Cv); }
  }
  // o: { rot:[x,y,z], phi:[a,b], theta:[start,len], face:true, W, H }
  ellipsoid(c, r, w, color, o = {}) {
    const W = o.W || 14, H = o.H || 9, phi0 = o.phi ? o.phi[0] : 0, phi1 = o.phi ? o.phi[1] : Math.PI, th0 = o.theta ? o.theta[0] : 0, thL = o.theta ? o.theta[1] : Math.PI * 2;
    const e = o.rot ? new THREE.Euler(...o.rot) : null, base = this.pos.length / 3, n = V(0, 0, 0), p = V(0, 0, 0), nn = V(0, 0, 0);
    for (let iy = 0; iy <= H; iy++) for (let ix = 0; ix <= W; ix++) {
      const th = th0 + thL * ix / W, ph = phi0 + (phi1 - (o.tilt || 0) * Math.sin(th) - phi0) * iy / H;
      n.set(Math.sin(ph) * Math.cos(th), Math.cos(ph), Math.sin(ph) * Math.sin(th));
      if (o.shape) { // boxier cross-section + jaw wider than the crown
        const q = o.shape.e, sx = Math.sign(n.x) * Math.pow(Math.abs(n.x), q), sy = Math.sign(n.y) * Math.pow(Math.abs(n.y), o.shape.ey || q), sz = Math.sign(n.z) * Math.pow(Math.abs(n.z), q), jw = 1 - o.shape.jaw * n.y;
        p.set(sx * r.x * jw, sy * r.y, sz * r.z * jw); nn.set(Math.sign(n.x) * Math.pow(Math.abs(n.x), 2 - q) / r.x, Math.sign(n.y) * Math.pow(Math.abs(n.y), 2 - q) / r.y + o.shape.jaw * 0.6, Math.sign(n.z) * Math.pow(Math.abs(n.z), 2 - q) / r.z).normalize();
      } else { p.set(n.x * r.x, n.y * r.y, n.z * r.z); nn.set(n.x / r.x, n.y / r.y, n.z / r.z).normalize(); }
      if (e) { p.applyEuler(e); nn.applyEuler(e); }
      p.add(c);
      if (o.face) { const f = n.z > 0.1, l = Math.hypot(n.x, n.y) || 1, k = f ? 1 : 0.992 / l; this.vert(p, nn, WHITE, 0.25 + n.x * k * 0.245, 0.5 + n.y * k * 0.49, w); }
      else this.vert(p, nn, color, UVW[0], UVW[1], w);
    }
    const S = W + 1;
    for (let iy = 0; iy < H; iy++) for (let ix = 0; ix < W; ix++) { const A = base + iy * S + ix, Bv = A + S, Cv = A + 1, D = Bv + 1; this.idx.push(A, Cv, Bv, Cv, D, Bv); }
  }
}

// ---------------- face + fabric texture (512x256: left = face on skin, right = torso fabric / bare chest) ----------------
const texCache = new Map();
function makeTexture(L) {
  const key = JSON.stringify([L.skin, L.face, L.top, L.topColor, L.pattern, L.chest]);
  if (texCache.has(key)) return texCache.get(key);
  const f = L.face || {}, skin = hex(L.skin), dark = '#1d1418';
  const t = canvasTex(512, 256, g => {
    g.fillStyle = skin; g.fillRect(0, 0, 256, 256);
    const cx = 128, ey = 118, ex = 36, brow = hex(f.brow !== undefined ? f.brow : L.hairColor !== undefined ? L.hairColor : 0x2a1a12);
    // stubble / blush
    if (f.stubble) { g.fillStyle = 'rgba(40,30,30,.16)'; g.beginPath(); g.ellipse(cx, 178, 74, 46, 0, 0, 7); g.fill(); }
    if (f.blush) { g.fillStyle = 'rgba(255,90,110,.28)'; for (const s of [-1, 1]) { g.beginPath(); g.ellipse(cx + s * 62, 150, 18, 11, 0, 0, 7); g.fill(); } }
    // eyes
    if (f.glasses !== 'shades') for (const s of [-1, 1]) {
      const x = cx + s * ex, rw = f.eyes === 'wide' ? 19 : 16, rh = f.eyes === 'tired' ? 12 : f.eyes === 'wide' ? 21 : 18;
      g.fillStyle = '#fff'; g.strokeStyle = dark; g.lineWidth = 4; g.beginPath(); g.ellipse(x, ey, rw, rh, 0, 0, 7); g.fill(); g.stroke();
      g.fillStyle = dark; g.beginPath(); g.arc(x + (f.lookX || 0) * 5 + s * -1, ey + (f.eyes === 'tired' ? 3 : 1), f.eyes === 'wide' ? 5 : 6.5, 0, 7); g.fill();
      if (f.eyes === 'tired') { g.fillStyle = skin; g.fillRect(x - rw - 4, ey - rh - 4, rw * 2 + 8, rh * 0.75); g.strokeStyle = dark; g.lineWidth = 4; g.beginPath(); g.moveTo(x - rw, ey - rh * 0.3); g.lineTo(x + rw, ey - rh * 0.3); g.stroke(); }
      if (f.lashes) { g.strokeStyle = dark; g.lineWidth = 4; g.beginPath(); g.moveTo(x + s * rw * 0.7, ey - rh * 0.6); g.lineTo(x + s * (rw + 9), ey - rh - 5); g.moveTo(x + s * rw, ey - 2); g.lineTo(x + s * (rw + 11), ey - 7); g.stroke(); }
    }
    // brows
    const by = ey - (f.eyes === 'wide' ? 34 : 29), tilt = { angry: 10, sad: -8, flat: 0, raised: -3 }[f.brows || 'flat'];
    g.strokeStyle = brow; g.lineWidth = f.thick ? 11 : 8; g.lineCap = 'round';
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(cx + s * (ex - 18), by + tilt); g.lineTo(cx + s * (ex + 18), by - tilt + (f.brows === 'raised' && s > 0 ? -7 : 0)); g.stroke(); }
    // glasses
    if (f.glasses === 'round') { g.strokeStyle = dark; g.lineWidth = 5; for (const s of [-1, 1]) { g.beginPath(); g.arc(cx + s * ex, ey, 25, 0, 7); g.stroke(); g.beginPath(); g.moveTo(cx + s * (ex + 25), ey - 3); g.lineTo(cx + s * 118, ey - 10); g.stroke(); } g.beginPath(); g.moveTo(cx - ex + 25, ey - 2); g.lineTo(cx + ex - 25, ey - 2); g.stroke(); }
    if (f.glasses === 'shades') { g.fillStyle = '#0c0c10'; for (const s of [-1, 1]) { g.beginPath(); g.roundRect(cx + s * ex - 27, ey - 16, 54, 34, 12); g.fill(); g.fillRect(cx + s * (ex + 24), ey - 10, s * 62, 6); } g.fillRect(cx - 14, ey - 12, 28, 7); g.fillStyle = 'rgba(255,255,255,.28)'; for (const s of [-1, 1]) { g.beginPath(); g.ellipse(cx + s * ex - 8, ey - 6, 9, 4, -0.5, 0, 7); g.fill(); } }
    // mouth
    const my = 176; g.strokeStyle = f.lips ? '#c2253f' : dark; g.lineWidth = f.lips ? 8 : 5; g.lineCap = 'round'; g.beginPath();
    const mo = f.mouth || 'flat';
    if (mo === 'smile') g.arc(cx, my - 12, 24, 0.25 * Math.PI, 0.75 * Math.PI); else if (mo === 'frown') g.arc(cx, my + 22, 24, 1.25 * Math.PI, 1.75 * Math.PI); else if (mo === 'smirk') { g.moveTo(cx - 20, my + 2); g.quadraticCurveTo(cx + 4, my + 6, cx + 24, my - 8); } else { g.moveTo(cx - 19, my); g.lineTo(cx + 19, my); }
    g.stroke();
    if (mo === 'grin') { g.fillStyle = '#fff'; g.strokeStyle = dark; g.lineWidth = 4; g.beginPath(); g.roundRect(cx - 24, my - 9, 48, 20, 9); g.fill(); g.stroke(); g.beginPath(); g.moveTo(cx - 24, my + 1); g.lineTo(cx + 24, my + 1); g.stroke(); }
    // facial hair
    const fh = hex(f.hair !== undefined ? f.hair : brow);
    if (f.mustache) { g.fillStyle = fh; g.beginPath(); g.ellipse(cx - 17, my - 15, 21, 9, 0.22, 0, 7); g.ellipse(cx + 17, my - 15, 21, 9, -0.22, 0, 7); g.fill(); }
    if (f.goatee) { g.fillStyle = fh; g.beginPath(); g.ellipse(cx, my + 30, 15, 21, 0, 0, 7); g.fill(); }
    if (f.beard) { g.fillStyle = fh; g.beginPath(); g.ellipse(cx, my + 26, 62, 34, 0, 0, Math.PI); g.fill(); g.fillRect(cx - 62, my - 4, 14, 32); g.fillRect(cx + 48, my - 4, 14, 32); }
    if (f.scar) { g.strokeStyle = 'rgba(120,30,30,.75)'; g.lineWidth = 4; g.beginPath(); g.moveTo(cx + 58, ey - 30); g.lineTo(cx + 70, ey + 34); g.stroke(); }
    // ---- right half: fabric / chest ----
    g.fillStyle = '#fff'; g.fillRect(256, 0, 256, 256);
    const fx0 = 256, front = 256 + 192, bodyH = 256 * 0.9, yOf = v => 256 - v * bodyH; // v: 0 = crotch, 1 = neck
    g.save(); g.beginPath(); g.rect(256, 256 - bodyH, 256, bodyH); g.clip();
    if (L.top === 'none') {
      g.fillStyle = skin; g.fillRect(fx0, 256 - bodyH, 256, bodyH);
      g.fillStyle = 'rgba(150,70,60,.75)'; for (const s of [-1, 1]) { g.beginPath(); g.arc(front + s * 27, yOf(0.74), 4.5, 0, 7); g.fill(); }
      g.strokeStyle = 'rgba(90,50,40,.55)'; g.lineWidth = 3; g.beginPath(); g.arc(front, yOf(0.3), 4, 0, 7); g.stroke();
      if (L.chest === 'hair') { g.strokeStyle = hex(L.hairColor || 0x333333); g.globalAlpha = 0.55; g.lineWidth = 2.5; for (let i = 0; i < 26; i++) { const x = front + rand(-30, 30), y = yOf(rand(0.62, 0.84)); g.beginPath(); g.arc(x, y, 4, rand(0, 3), rand(3, 6)); g.stroke(); } g.globalAlpha = 1; }
      if (L.chest === 'abs') { g.strokeStyle = 'rgba(70,35,25,.35)'; g.lineWidth = 3; g.beginPath(); g.moveTo(front, yOf(0.68)); g.lineTo(front, yOf(0.36)); for (const v of [0.6, 0.5, 0.42]) { g.moveTo(front - 18, yOf(v)); g.lineTo(front + 18, yOf(v)); } g.moveTo(front - 34, yOf(0.7)); g.quadraticCurveTo(front - 14, yOf(0.66), front - 2, yOf(0.7)); g.moveTo(front + 34, yOf(0.7)); g.quadraticCurveTo(front + 14, yOf(0.66), front + 2, yOf(0.7)); g.stroke(); }
    } else if (L.top === 'hawaii') {
      const p = L.pattern || [0xd7263d, 0xffe066, 0xffffff]; g.fillStyle = hex(p[0]); g.fillRect(fx0, 256 - bodyH, 256, bodyH);
      for (let i = 0; i < 46; i++) { const x = fx0 + rand(0, 256), y = rand(256 - bodyH, 256), r = rand(6, 11), col = hex(p[1 + i % (p.length - 1)]); for (const xx of [x, x - 256, x + 256]) { g.fillStyle = col; for (let k = 0; k < 5; k++) { g.beginPath(); g.ellipse(xx + Math.cos(k * 1.257) * r, y + Math.sin(k * 1.257) * r, r * 0.75, r * 0.45, k * 1.257, 0, 7); g.fill(); } g.fillStyle = hex(p[0]); g.beginPath(); g.arc(xx, y, r * 0.3, 0, 7); g.fill(); } }
      g.strokeStyle = 'rgba(0,0,0,.28)'; g.lineWidth = 3; g.beginPath(); g.moveTo(front, 256 - bodyH); g.lineTo(front, 256); g.stroke(); g.fillStyle = 'rgba(255,255,255,.85)'; for (const v of [0.2, 0.38, 0.56, 0.74]) { g.beginPath(); g.arc(front + 4, yOf(v), 3, 0, 7); g.fill(); }
      g.fillStyle = skin; g.beginPath(); g.moveTo(front - 20, yOf(1.0)); g.lineTo(front + 20, yOf(1.0)); g.lineTo(front, yOf(0.8)); g.fill();
    } else if (L.top === 'jacket') {
      g.fillStyle = hex(L.topColor); g.fillRect(fx0, 256 - bodyH, 256, bodyH);
      g.fillStyle = hex(L.shirt !== undefined ? L.shirt : 0x16161c); g.beginPath(); g.moveTo(front - 30, yOf(1.0)); g.lineTo(front + 30, yOf(1.0)); g.lineTo(front, yOf(0.45)); g.fill();
      g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 3; g.beginPath(); g.moveTo(front - 30, yOf(1.0)); g.lineTo(front, yOf(0.45)); g.lineTo(front + 30, yOf(1.0)); g.moveTo(front, yOf(0.45)); g.lineTo(front, yOf(0.02)); g.stroke();
      if (L.tie !== undefined) { g.fillStyle = hex(L.tie); g.beginPath(); g.moveTo(front - 6, yOf(0.98)); g.lineTo(front + 6, yOf(0.98)); g.lineTo(front + 8, yOf(0.6)); g.lineTo(front, yOf(0.5)); g.lineTo(front - 8, yOf(0.6)); g.fill(); }
    } else if (L.print) { g.fillStyle = hex(L.topColor); g.fillRect(fx0, 256 - bodyH, 256, bodyH); g.fillStyle = hex(L.print[1]); g.font = 'bold 30px Trebuchet MS, sans-serif'; g.textAlign = 'center'; g.fillText(L.print[0], front, yOf(0.62)); }
    g.restore();
  });
  texCache.set(key, t); return t;
}

// ---------------- geometry ----------------
// Proportions follow the Schedule I look: big wide-jawed head sitting on a short thick neck stump, narrow sloped
// shoulders, a soft pear-shaped torso with a belly, skinny arms, flared shorts, chunky feet.
function buildGeometry(L, J, bi) {
  const B = new Builder(bi), skin = C(L.skin), belly = 0.25 + (L.belly || 0) * 0.85, bulk = L.bulk || 0, slim = L.slim || 0;
  const topC = L.top === 'none' ? skin : C(L.topColor !== undefined ? L.topColor : 0xffffff), botC = C(L.bottomColor !== undefined ? L.bottomColor : 0x2c6fd6), hairC = C(L.hairColor !== undefined ? L.hairColor : 0x2a1a12);
  const texTorso = L.top === 'none' || L.top === 'hawaii' || L.top === 'jacket' || !!L.print, sleeveTex = L.top === 'hawaii';
  const sx = 1 - slim * 0.12, zc = J.Hips.z - 0.012, bare = L.top === 'none' || L.top === 'tank';
  // ---- torso + neck stump (one continuous surface) ----
  const tr = (y, rx, rz, w, c, zo = 0, tex = false) => ({ p: V(0, y, zc + zo), rx: rx * sx, rz: rz * sx, w, c, tex });
  const T = texTorso, hy = J.Hips.y, neckTop = J.Neck.y + 0.04;
  B.tube([
    tr(hy - 0.085, 0.03, 0.03, [['Hips', 1]], botC), tr(hy - 0.06, 0.12, 0.1, [['Hips', 1]], botC), tr(hy - 0.01, 0.174, 0.134, [['Hips', 1]], botC),
    tr(hy + 0.035, 0.178 + belly * 0.012, 0.14 + belly * 0.02, [['Hips', 1]], botC, belly * 0.008),
    tr(hy + 0.0365, 0.177 + belly * 0.013, 0.139 + belly * 0.022, [['Hips', 0.85], ['Abdomen', 0.15]], topC, belly * 0.009, T),
    tr(hy + 0.06, 0.174 + belly * 0.025, 0.137 + belly * 0.045, [['Hips', 0.6], ['Abdomen', 0.4]], topC, belly * 0.02, T),
    tr(J.Abdomen.y + 0.03, 0.17 + belly * 0.06, 0.134 + belly * 0.125, [['Abdomen', 1]], topC, belly * 0.06, T),
    tr(J.Torso.y, 0.164 + belly * 0.035 + bulk * 0.03, 0.13 + belly * 0.075 + bulk * 0.01, [['Abdomen', 0.4], ['Torso', 0.6]], topC, belly * 0.034, T),
    tr(J.Torso.y + 0.13, 0.16 + bulk * 0.055, 0.122 + bulk * 0.03, [['Torso', 0.6], ['Chest', 0.4]], topC, 0.003, T),
    tr(J.Chest.y + 0.02, 0.15 + bulk * 0.06, 0.112 + bulk * 0.022, [['Chest', 1]], topC, 0, T),
    tr(J.Chest.y + 0.075, 0.122 + bulk * 0.045, 0.1 + bulk * 0.01, [['Chest', 1]], topC, 0, T),
    ...(L.top === 'tank' ? [tr(J.Chest.y + 0.0765, 0.1215 + bulk * 0.045, 0.0995 + bulk * 0.01, [['Chest', 1]], skin)] : []),
    tr(J.Neck.y - 0.012, 0.102 + bulk * 0.02, 0.094, [['Chest', 0.6], ['Neck', 0.4]], L.top === 'tank' ? skin : topC, 0, T),
    ...(L.top === 'none' ? [] : [tr(J.Neck.y - 0.0105, 0.1015 + bulk * 0.02, 0.0935, [['Chest', 0.6], ['Neck', 0.4]], skin)]),
    tr(neckTop, 0.088 + bulk * 0.012, 0.086, [['Neck', 0.4], ['Head', 0.6]], skin, 0, L.top === 'none'),
  ], { vRange: [hy - 0.03, neckTop + 0.012], smooth: 3 });
  // ---- arms: skinny, small round shoulders ----
  for (const S of ['L', 'R']) {
    const sh = J['UpperArm' + S], el = J['LowerArm' + S], wr = J['Wrist' + S], ua = 'UpperArm' + S, la = 'LowerArm' + S, at = (a, b, t) => a.clone().lerp(b, t);
    const sleeve = L.top === 'tee' || L.top === 'hawaii' ? 0.6 : L.top === 'jacket' || L.top === 'long' ? 9 : 0, k = 1 - slim * 0.1;
    const R = (p, r, w, covered, extra = 0.012) => ({ p, rx: (r + (covered ? extra : 0)) * k, rz: (r + (covered ? extra : 0)) * k, w, c: covered ? topC : skin, tex: covered && sleeveTex });
    const rs = [R(at(sh, el, 0.0), 0.052 + bulk * 0.03, [[ua, 1]], sleeve > 0), R(at(sh, el, 0.45), 0.046 + bulk * 0.036, [[ua, 1]], sleeve > 0.45)];
    if (sleeve > 0 && sleeve < 1) rs.push(R(at(sh, el, sleeve), 0.045 + bulk * 0.03, [[ua, 1]], true, 0.02), R(at(sh, el, sleeve + 0.01), 0.044 + bulk * 0.028, [[ua, 1]], false));
    rs.push(R(at(sh, el, 1), 0.041 + bulk * 0.015, [[ua, 0.5], [la, 0.5]], sleeve > 1), R(at(el, wr, 0.35), 0.042 + bulk * 0.02, [[la, 1]], sleeve > 1), R(at(el, wr, 0.97), 0.035 + bulk * 0.006, [[la, 1]], sleeve > 1));
    B.tube(rs, { ref: V(0, 0, 1), capStart: true, sides: 12, smooth: 2 });
    const dir = wr.clone().sub(el).normalize();
    B.ellipsoid(wr.clone().addScaledVector(dir, 0.058), V(0.064, 0.034, 0.05), [['Wrist' + S, 1]], skin, { W: 12, H: 8 });
  }
  // ---- legs: flared shorts ("skirt"), thin shins ----
  for (const S of ['L', 'R']) {
    const hip = J['UpperLeg' + S], knee = J['LowerLeg' + S], foot = J['Foot' + S], ank = V(foot.x, 0.1, foot.z), ul = 'UpperLeg' + S, ll = 'LowerLeg' + S, at = (a, b, t) => a.clone().lerp(b, t);
    const cover = L.bottom === 'pants' ? 9 : L.bottom === 'shorts' ? 0.86 : 0.55, k = 1 - slim * 0.08, pants = cover > 1;
    const R = (p, r, w, cov, extra = 0.013) => ({ p, rx: (r + (cov ? extra : 0)) * k, rz: (r + (cov ? extra : 0)) * k, w, c: cov ? botC : skin });
    const rs = [R(at(hip, knee, -0.04), 0.094, [[ul, 1]], true), R(at(hip, knee, 0.4), 0.082 + bulk * 0.012, [[ul, 1]], true, pants ? 0.013 : 0.022)];
    if (!pants) rs.push(R(at(hip, knee, cover), 0.072 + bulk * 0.01, [[ul, 1]], true, 0.036), R(at(hip, knee, cover + 0.012), 0.07 + bulk * 0.01, [[ul, 1]], false));
    rs.push(R(at(hip, knee, 1), 0.06 + bulk * 0.006, [[ul, 0.5], [ll, 0.5]], pants), R(at(knee, ank, 0.32), 0.061 + bulk * 0.01, [[ll, 1]], pants), R(at(knee, ank, 1), 0.046, [[ll, 1]], pants, 0.02));
    B.tube(rs, { ref: X, capStart: true, capEnd: true, sides: 14, smooth: 2 });
    const fw = [['Foot' + S, 1]], fc = V(foot.x, 0.055, foot.z + 0.08), shoe = L.shoes || 'sandals', sc = C(L.shoeColor !== undefined ? L.shoeColor : 0x7a4a2a);
    if (shoe === 'sandals') { B.ellipsoid(fc, V(0.058, 0.044, 0.132), fw, skin, { W: 12, H: 7 }); B.ellipsoid(V(fc.x, 0.02, fc.z), V(0.068, 0.022, 0.15), fw, sc, { W: 12, H: 5 }); B.ellipsoid(V(fc.x, 0.066, fc.z + 0.03), V(0.064, 0.034, 0.03), fw, sc, { W: 10, H: 5 }); }
    else if (shoe === 'bare') B.ellipsoid(fc, V(0.06, 0.047, 0.135), fw, skin, { W: 12, H: 7 });
    else { B.ellipsoid(V(fc.x, 0.068, fc.z), V(0.068, 0.064, 0.15), fw, sc, { W: 12, H: 7 }); B.ellipsoid(V(fc.x, 0.024, fc.z), V(0.072, 0.026, 0.158), fw, C(shoe === 'sneakers' ? 0xf4f4f4 : 0x15151a), { W: 12, H: 5 }); }
  }
  // ---- head: big, slightly boxy, jaw as wide as the crown; sits right on the neck stump ----
  const hw = [['Head', 1]], hs = (L.headSize || 1) * 1.06, hr = V(0.198 * hs, 0.222 * hs, 0.2 * hs), shape = { e: 0.82, ey: 0.9, jaw: 0.055 }, hc = V(0, neckTop - 0.035 + hr.y * 0.93, J.Head.z + 0.014);
  B.ellipsoid(hc, hr, hw, WHITE, { face: true, W: 26, H: 16, shape });
  for (const s of [-1, 1]) B.ellipsoid(V(s * hr.x * 1.02, hc.y - 0.02, hc.z - 0.012), V(0.028, 0.05, 0.036), hw, skin, { W: 8, H: 6 });
  const hair = L.hair || 'short', cap = (scale, phiMax, tilt, col, dy = 0.004, theta) => B.ellipsoid(V(hc.x, hc.y + dy, hc.z - 0.004), V(hr.x * scale, hr.y * scale, hr.z * scale), hw, col, { phi: [0, phiMax], tilt, theta, W: 26, H: 9, shape });
  if (hair === 'short' || hair === 'pomp' || hair === 'ponytail' || hair === 'bob') cap(1.05, hair === 'bob' ? 0.64 * Math.PI : 0.5 * Math.PI, hair === 'bob' ? 0.75 : 0.6, hairC);
  if (hair === 'pomp') B.ellipsoid(V(0, hc.y + hr.y * 0.84, hc.z + hr.z * 0.5), V(0.14 * hs, 0.078 * hs, 0.125 * hs), hw, hairC, { W: 12, H: 8 });
  if (hair === 'ponytail') { B.ellipsoid(V(0, hc.y + 0.02, hc.z - hr.z * 1.2), V(0.062, 0.072, 0.062), hw, hairC, { W: 10, H: 7 }); B.ellipsoid(V(0, hc.y - 0.12, hc.z - hr.z * 1.28), V(0.056, 0.15, 0.056), hw, hairC, { W: 10, H: 8 }); }
  if (hair === 'mohawk') for (let i = 0; i < 6; i++) { const a = 0.75 - i * 0.37; B.ellipsoid(V(0, hc.y + Math.cos(a) * (hr.y + 0.03), hc.z + Math.sin(a) * (hr.z + 0.03)), V(0.032, 0.09, 0.064), hw, hairC, { rot: [a, 0, 0], W: 8, H: 6 }); }
  if (hair === 'old') cap(1.05, 0.66 * Math.PI, 0, hairC, -0.006, [0.86 * Math.PI, 1.28 * Math.PI]);
  // ---- hats ----
  const hat = L.hat, hatC = C(L.hatColor !== undefined ? L.hatColor : 0x4f7d2a), up = V(0, 1, 0), ring = (y, r, c, ny = 0) => ({ p: V(0, y, hc.z - 0.004), rx: r, rz: r * (hr.z / hr.x), c, w: hw, ny });
  if (hat === 'bucket') { const y0 = hc.y + hr.y * 0.46, R1 = hr.x * 0.99; cap(1.09, 0.4 * Math.PI, 0, hatC, 0.014); B.tube([ring(y0 + 0.03, R1, hatC), ring(y0 - 0.05, R1 * 1.5, hatC, 0.5), ring(y0 - 0.066, R1 * 1.47, hatC, -0.8), ring(y0 + 0.005, R1 * 0.97, hatC.clone().multiplyScalar(0.8), -0.8)], { tan: up, sides: 24 }); }
  if (hat === 'cap') { cap(1.085, 0.42 * Math.PI, 0.25, hatC, 0.012); B.ellipsoid(V(0, hc.y + hr.y * 0.36, hc.z + hr.z * 1.08), V(0.135, 0.016, 0.135), hw, hatC, { W: 12, H: 5 }); }
  if (hat === 'tophat' || hat === 'fedora') {
    const y0 = hc.y + hr.y * 0.66, top = hat === 'tophat', br = top ? 0.285 : 0.32, cr = top ? 0.162 : 0.178, ch = top ? 0.32 : 0.155, band = C(L.bandColor !== undefined ? L.bandColor : 0xc0392b);
    B.tube([ring(y0, 0.03, hatC, -1), ring(y0, br, hatC, -1), ring(y0 + 0.022, br, hatC, 1), ring(y0 + 0.022, cr, hatC, 0.6), ring(y0 + 0.024, cr * 1.01, band), ring(y0 + 0.085, cr * 1.01, band), ring(y0 + 0.087, cr, hatC), ring(y0 + ch, cr * (top ? 1.1 : 0.94), hatC), ring(y0 + ch + 0.012, cr * 0.9, hatC, 0.8), ring(y0 + ch + 0.014, 0.01, hatC, 1)], { tan: up, sides: 24 });
  }
  if (hat === 'band') B.ellipsoid(V(hc.x, hc.y, hc.z), V(hr.x * 1.035, hr.y * 1.035, hr.z * 1.035), hw, hatC, { phi: [0.3 * Math.PI, 0.4 * Math.PI], W: 26, H: 3, shape });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(B.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(B.nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(B.col, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(B.uv, 2));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(B.si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(B.sw, 4)); g.setIndex(B.idx);
  g.boundingSphere = new THREE.Sphere(V(0, 1, 0), 2.2);
  return g;
}

// ---------------- public: build a character from a look ----------------
const geoCache = new Map();
export function buildToon(rig, L) {
  const model = SkeletonUtils.clone(rig.scene); const skinned = []; model.traverse(o => { if (o.isSkinnedMesh) skinned.push(o); });
  const src = skinned[0], skeleton = src.skeleton, bi = {}, J = {}, m4 = new THREE.Matrix4();
  skeleton.bones.forEach((b, i) => { bi[b.name] = i; J[b.name] = V(0, 0, 0).setFromMatrixPosition(m4.copy(skeleton.boneInverses[i]).invert().premultiply(src.bindMatrixInverse)); });
  const key = JSON.stringify(L, (k, v) => (k === 'face' ? undefined : v)); let geo = geoCache.get(key); if (!geo) { geo = buildGeometry(L, J, bi); geoCache.set(key, geo); }
  const mat = addRim(new THREE.MeshLambertMaterial({ map: makeTexture(L), vertexColors: true }), 0.9);
  const mesh = new THREE.SkinnedMesh(geo, mat); mesh.castShadow = true; mesh.frustumCulled = false;
  const parent = src.parent; for (const s of skinned) s.parent.remove(s); parent.add(mesh); mesh.bind(skeleton, src.bindMatrix);
  const bones = {}; skeleton.bones.forEach(b => bones[b.name] = b);
  // ankle position in the shin's bind space: lets procedural poses drag the IK feet along (engine.snapFeet)
  const footLocal = {}; for (const S of ['L', 'R']) footLocal[S] = J['Foot' + S].clone().applyMatrix4(src.bindMatrix).applyMatrix4(skeleton.boneInverses[bi['LowerLeg' + S]]);
  return { model, mesh, mat, bones, footLocal };
}

// ---------------- the cast ----------------
const SKIN = [0xf2c9a0, 0xe0a878, 0xc68a5a, 0x9a6238, 0x6e4426, 0xf6d6b8];
export const LOOKS = {
  player: { skin: 0xe2ad80, hair: 'pomp', hairColor: 0x3a2416, top: 'tank', topColor: 0xf6f6f2, bottom: 'shorts', bottomColor: 0xd7263d, shoes: 'sneakers', shoeColor: 0xfafafa, height: 0.93, face: { brows: 'flat', thick: true, mouth: 'flat' } },
  sam: { skin: 0xe9b48c, hair: 'old', hairColor: 0xf2f2f2, top: 'none', chest: 'hair', belly: 1, bottom: 'trunks', bottomColor: 0x1f4fb0, shoes: 'sandals', hat: 'tophat', hatColor: 0xffffff, bandColor: 0xc0392b, height: 0.92, face: { brows: 'raised', thick: true, brow: 0xe6e6e6, mouth: 'smirk', mustache: true, goatee: true, hair: 0xf2f2f2, eyes: 'tired' } },
  tony: { skin: 0xf0c49c, hair: 'mohawk', hairColor: 0xe0222e, top: 'tank', topColor: 0x18181d, bottom: 'shorts', bottomColor: 0x3d6aa8, shoes: 'sneakers', shoeColor: 0x18181d, slim: 0.4, height: 0.93, face: { glasses: 'shades', mouth: 'grin', brows: 'angry', brow: 0x8a1a22 } },
  mike: { skin: 0x7a4a2c, hair: 'bald', top: 'none', chest: 'abs', bulk: 1, bottom: 'shorts', bottomColor: 0x55585f, shoes: 'sneakers', shoeColor: 0xd7263d, hat: 'band', hatColor: 0xffd23f, height: 1.04, headSize: 0.95, face: { brows: 'angry', thick: true, brow: 0x1a1210, mouth: 'frown', mustache: true, hair: 0x1a1210 } },
  rico: { skin: 0xc98f5e, hair: 'short', hairColor: 0x1c1410, top: 'hawaii', pattern: [0x1f9e8a, 0xffe066, 0xff7a59], topColor: 0x1f9e8a, bottom: 'shorts', bottomColor: 0xcdb98a, shoes: 'sandals', hat: 'bucket', hatColor: 0x5a8f2e, slim: 0.7, height: 0.9, face: { glasses: 'round', mouth: 'flat', brows: 'sad', mustache: true, hair: 0x1c1410, stubble: true } },
  lola: { skin: 0xd9a070, hair: 'ponytail', hairColor: 0x5a2e16, top: 'tank', topColor: 0xff5d9e, bottom: 'trunks', bottomColor: 0x8fd0f0, shoes: 'sandals', shoeColor: 0xffffff, slim: 1, height: 0.86, face: { lashes: true, lips: true, mouth: 'smile', blush: true, brows: 'raised' } },
  don: { skin: 0xd9a47c, hair: 'short', hairColor: 0xbfbfbf, top: 'jacket', topColor: 0xf4f0e6, shirt: 0x16161c, tie: 0xa81c30, bottom: 'pants', bottomColor: 0xf4f0e6, shoes: 'shoes', shoeColor: 0x2a1a12, belly: 0.55, hat: 'fedora', hatColor: 0xf4f0e6, bandColor: 0x16161c, height: 0.98, face: { brows: 'angry', thick: true, brow: 0x999999, mouth: 'frown', mustache: true, hair: 0xbfbfbf, scar: true, eyes: 'tired' } },
};
// Miami-vice mobsters: loud shirts or pastel jackets, slacks, shades
export function corleoneLook(i = Math.floor(rand(0, 99))) {
  const jacket = i % 3 === 0, pat = pick([[0x16161c, 0xd7263d, 0xf2c14e], [0x3a1d5c, 0xff8fb1, 0xffffff], [0x0f3d3e, 0xffe066, 0xff7a59], [0x7a1022, 0x111111, 0xf2c14e]]);
  return { skin: pick(SKIN.slice(0, 4)), hair: pick(['short', 'pomp', 'bald', 'short']), hairColor: pick([0x14100e, 0x2a1a12, 0x3d2b1f]), top: jacket ? 'jacket' : 'hawaii', pattern: pat, topColor: jacket ? pick([0xff9ec4, 0x9ee0d8, 0xf2e3b8]) : pat[0], shirt: 0x1c1c22, bottom: 'pants', bottomColor: pick([0xf4f0e6, 0x23232b, 0xe8dcc0]), shoes: 'shoes', shoeColor: 0x1a1210, bulk: i % 4 === 1 ? 0.6 : 0.15, belly: i % 5 === 2 ? 0.5 : 0, height: 0.95 + (i % 3) * 0.02,
    face: { glasses: i % 2 ? 'shades' : 'none', brows: 'angry', thick: true, mouth: pick(['frown', 'flat', 'smirk']), mustache: i % 3 === 1, stubble: true, scar: i % 4 === 0 } };
}
export function beachgoerLook() {
  const female = Math.random() < 0.45, hc = pick([0x14100e, 0x3a2416, 0x8a5a2b, 0xd9b45a, 0x6a2a1a]);
  return female
    ? { skin: pick(SKIN), hair: pick(['ponytail', 'bob', 'ponytail']), hairColor: hc, top: 'tank', topColor: pick([0xff5d73, 0xffd23f, 0x36c9c6, 0xffffff, 0xb07cff]), bottom: 'trunks', bottomColor: pick([0x2c6fd6, 0xf4f0e6, 0xff8fb1, 0x1c1c22]), shoes: pick(['sandals', 'bare']), shoeColor: 0xffffff, slim: 1, height: rand(0.83, 0.9), hat: Math.random() < 0.25 ? 'bucket' : undefined, hatColor: pick([0xffffff, 0xff8fb1, 0xffe066]), face: { lashes: true, lips: true, mouth: pick(['smile', 'flat']), blush: Math.random() < 0.5, glasses: Math.random() < 0.35 ? 'shades' : 'none' } }
    : { skin: pick(SKIN), hair: pick(['short', 'pomp', 'bald', 'short']), hairColor: hc, top: pick(['none', 'hawaii', 'tee', 'tank']), chest: pick(['hair', undefined]), pattern: [pick([0xd7263d, 0x2c6fd6, 0xff8a3d, 0x2f9e6a]), 0xffe066, 0xffffff], topColor: pick([0xffffff, 0xffd23f, 0x36c9c6, 0xff8a3d]), bottom: pick(['trunks', 'shorts']), bottomColor: pick([0xd7263d, 0x2c6fd6, 0x2f9e6a, 0xff8a3d, 0x1c1c22]), shoes: pick(['sandals', 'bare']), belly: Math.random() < 0.35 ? rand(0.4, 1) : 0, bulk: Math.random() < 0.2 ? 0.7 : 0, height: rand(0.88, 0.98), hat: Math.random() < 0.3 ? pick(['cap', 'bucket']) : undefined, hatColor: pick([0xffffff, 0xd7263d, 0x2c6fd6]), face: { mouth: pick(['smile', 'flat', 'smirk']), mustache: Math.random() < 0.3, glasses: pick(['none', 'none', 'shades', 'round']), stubble: Math.random() < 0.4 } };
}
