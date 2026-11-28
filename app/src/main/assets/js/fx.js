// Effects: particles, blood, decals, health bars, damage numbers, impacts, tracers, fire
import * as THREE from 'three';
import { G, $, rand, clamp, after, groundY } from './core.js';
import { scene, camera, canvasTex, env, canvas } from './gfx.js';

const dotTex = canvasTex(32, 32, g => { const r = g.createRadialGradient(16, 16, 0, 16, 16, 16); r.addColorStop(0, '#fff'); r.addColorStop(.6, '#fff'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 32, 32); });
const softTex = canvasTex(64, 64, g => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.35, 'rgba(255,255,255,.55)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });

// ---------------- generic particle pool (one draw call) ----------------
class Particles {
  constructor(n, { color, size, gravity = -14, drag = 0.5, tex = dotTex, additive = false, onGround = null, lit = true }) {
    this.n = n; this.i = 0; this.g = gravity; this.drag = drag; this.onGround = onGround; this.baseSize = size;
    this.pos = new Float32Array(n * 3).fill(-999); this.vel = new Float32Array(n * 3); this.life = new Float32Array(n); this.max = new Float32Array(n); this.sz = new Float32Array(n);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); geo.setAttribute('aSize', new THREE.BufferAttribute(this.sz, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: tex }, color: { value: new THREE.Color(color) }, k: { value: lit ? 1 : 0 }, light: { value: 1 }, hh: { value: 300 } }, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: `attribute float aSize; uniform float hh; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*mv; gl_PointSize = aSize * projectionMatrix[1][1] * hh / -mv.z; }`,
      fragmentShader: `uniform sampler2D map; uniform vec3 color; uniform float k, light; void main(){ vec4 t = texture2D(map, gl_PointCoord); if (t.a < .05) discard; gl_FragColor = vec4(color*mix(1., light, k), t.a); }`,
    });
    this.points = new THREE.Points(geo, this.mat); this.points.frustumCulled = false; this.points.renderOrder = 5; scene.add(this.points);
    G.updaters.push(dt => this.update(dt));
  }
  emit(x, y, z, vx, vy, vz, life, size) {
    const i = this.i; this.i = (i + 1) % this.n; const j = i * 3;
    this.pos[j] = x; this.pos[j + 1] = y; this.pos[j + 2] = z; this.vel[j] = vx; this.vel[j + 1] = vy; this.vel[j + 2] = vz; this.life[i] = this.max[i] = life; this.sz[i] = size || this.baseSize;
  }
  update(dt) {
    const { pos, vel, life, n } = this; let any = false; const d = Math.exp(-this.drag * dt);
    for (let i = 0; i < n; i++) {
      if (life[i] <= 0) continue; any = true; const j = i * 3;
      life[i] -= dt; vel[j + 1] += this.g * dt; vel[j] *= d; vel[j + 2] *= d;
      pos[j] += vel[j] * dt; pos[j + 1] += vel[j + 1] * dt; pos[j + 2] += vel[j + 2] * dt;
      if (this.onGround) { const gy = groundY(pos[j], pos[j + 2]); if (pos[j + 1] < gy + 0.02) { this.onGround(pos[j], gy, pos[j + 2], this.sz[i]); life[i] = 0; } }
      if (life[i] <= 0) pos[j + 1] = -999; else if (!this.onGround) this.sz[i] = this.baseSize * (0.4 + 1.6 * (1 - life[i] / this.max[i]));
    }
    this.mat.uniforms.light.value = 0.25 + env.light * 0.75; this.mat.uniforms.hh.value = canvas.height * 0.5;
    if (any || this._dirty) { this.points.geometry.attributes.position.needsUpdate = true; this.points.geometry.attributes.aSize.needsUpdate = true; } this._dirty = any;
  }
}

// ---------------- blood ----------------
const splatTex = canvasTex(128, 128, g => {
  g.fillStyle = '#fff';
  const blob = (x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
  blob(64, 64, 30); for (let i = 0; i < 16; i++) { const a = Math.random() * 7, d = 18 + Math.random() * 34; blob(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 4 + Math.random() * 11); }
  for (let i = 0; i < 14; i++) { const a = Math.random() * 7, d = 44 + Math.random() * 16; blob(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 1.5 + Math.random() * 3); }
});
const DEC = 110;
const decalGeo = new THREE.PlaneGeometry(1, 1); decalGeo.rotateX(-Math.PI / 2);
const decals = new THREE.InstancedMesh(decalGeo, new THREE.MeshLambertMaterial({ color: 0x7a0000, alphaMap: splatTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), DEC);
decals.frustumCulled = false; decals.count = 0; decals.renderOrder = 1; scene.add(decals);
let decI = 0; const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _e = new THREE.Euler();
const growing = [];
function setDecal(i, x, y, z, rot, s) { _e.set(0, rot, 0); _q.setFromEuler(_e); _s.set(s, 1, s); _p.set(x, y + 0.025 + i * 0.0004, z); _m.compose(_p, _q, _s); decals.setMatrixAt(i, _m); decals.instanceMatrix.needsUpdate = true; }
export function splat(x, y, z, size = rand(0.25, 0.6), grow = 0) {
  if (y < -0.25) return; // under water
  const i = decI; decI = (decI + 1) % DEC; decals.count = Math.min(DEC, decals.count + 1); const rot = rand(0, 6.3);
  if (grow > 0) growing.push({ i, x, y, z, rot, s: size * 0.25, to: size, k: 1 / grow }); else setDecal(i, x, y, z, rot, size);
}
G.updaters.push(dt => { for (let k = growing.length - 1; k >= 0; k--) { const g = growing[k]; g.s = Math.min(g.to, g.s + (g.to - g.s) * (1 - Math.exp(-g.k * 2.2 * dt)) + dt * 0.02); setDecal(g.i, g.x, g.y, g.z, g.rot, g.s); if (g.s >= g.to * 0.985) growing.splice(k, 1); } });
const bloodP = new Particles(420, { color: 0xa30a0a, size: 0.085, gravity: -15, drag: 0.6, onGround: (x, y, z, s) => { if (Math.random() < 0.4) splat(x, y, z, rand(0.12, 0.42)); } });
const mistP = new Particles(60, { color: 0xb01010, size: 0.5, gravity: -1.5, drag: 3, tex: softTex });
// spray blood from a point, biased along (dx,dz)
export function blood(x, y, z, dx = 0, dz = 0, amount = 12, power = 1) {
  const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
  for (let i = 0; i < amount; i++) {
    const sp = rand(1.5, 5.5) * power, a = rand(-0.9, 0.9), c = Math.cos(a), s = Math.sin(a);
    bloodP.emit(x + rand(-.08, .08), y + rand(-.1, .1), z + rand(-.08, .08), (dx * c - dz * s) * sp + rand(-.6, .6), rand(0.5, 4.2) * power, (dx * s + dz * c) * sp + rand(-.6, .6), 2.5, rand(0.05, 0.12));
  }
  for (let i = 0; i < Math.min(4, amount / 5); i++) mistP.emit(x, y, z, dx * rand(.5, 2) + rand(-.4, .4), rand(.2, 1), dz * rand(.5, 2) + rand(-.4, .4), rand(.25, .45), 0.35);
}
export function bloodPool(x, z, size = rand(1.3, 2)) { splat(x, groundY(x, z), z, size, 3.5); }
export function clearBlood() { decals.count = 0; decI = 0; growing.length = 0; }

// sand / dust puffs
const dustP = new Particles(90, { color: 0xe9d3a4, size: 0.3, gravity: 0.6, drag: 2.5, tex: softTex });
export function dust(x, y, z, n = 3, spread = 1) { for (let i = 0; i < n; i++) dustP.emit(x + rand(-.15, .15), y + 0.05, z + rand(-.15, .15), rand(-1, 1) * spread, rand(.2, .9), rand(-1, 1) * spread, rand(.35, .6), 0.25); }
const sparkP = new Particles(80, { color: new THREE.Color(4, 2.4, 0.8), size: 0.06, gravity: -9, drag: 1, additive: true, lit: false });
export function sparks(x, y, z, n = 6) { for (let i = 0; i < n; i++) sparkP.emit(x, y, z, rand(-3, 3), rand(1, 4), rand(-3, 3), rand(.15, .4), 0.06); }

// ---------------- impact flash / swing arc / muzzle / tracers ----------------
const starTex = canvasTex(128, 128, g => {
  g.translate(64, 64); const r = g.createRadialGradient(0, 0, 0, 0, 0, 60); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.25, 'rgba(255,240,200,.8)'); r.addColorStop(1, 'rgba(255,200,120,0)'); g.fillStyle = r;
  g.beginPath(); for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2, R = i % 2 ? 16 : 62 - (i % 4) * 8; g.lineTo(Math.cos(a) * R, Math.sin(a) * R); } g.fill();
  g.beginPath(); g.arc(0, 0, 22, 0, 7); g.fill();
});
function pooled(n, make) { const a = []; for (let i = 0; i < n; i++) { const o = make(); o.visible = false; scene.add(o); a.push(o); } let k = 0; return () => { const o = a[k]; k = (k + 1) % n; return o; }; }
const nextFlash = pooled(6, () => new THREE.Sprite(new THREE.SpriteMaterial({ map: starTex, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true, color: new THREE.Color(2.2, 2, 1.6) })));
const tweens = [];
G.updaters.push((dt, raw) => { for (let i = tweens.length - 1; i >= 0; i--) { const t = tweens[i]; t.t += (t.real ? raw : dt) / t.dur; if (t.t >= 1) { t.fn(1); t.end && t.end(); tweens.splice(i, 1); } else t.fn(t.t); } });
export function tween(dur, fn, end, real = false) { tweens.push({ t: 0, dur, fn, end, real }); }
export function impact(x, y, z, size = 1, color) {
  const s = nextFlash(); s.position.set(x, y, z); s.visible = true; s.material.rotation = rand(0, 6); s.material.color.set(color || 0xffffff).multiplyScalar(2.2);
  tween(0.14, t => { s.scale.setScalar(size * (0.5 + t * 1.3)); s.material.opacity = 1 - t * t; }, () => s.visible = false, true);
}
const arcTex = canvasTex(64, 8, g => { const r = g.createLinearGradient(0, 0, 64, 0); r.addColorStop(0, 'rgba(255,255,255,0)'); r.addColorStop(.7, 'rgba(255,255,255,.55)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 8); });
const nextArc = pooled(3, () => { const g = new THREE.RingGeometry(0.55, 1.75, 20, 1, -1.25, 2.5); g.rotateX(-Math.PI / 2); const uv = g.attributes.uv, p = g.attributes.position; for (let i = 0; i < uv.count; i++) { const r = Math.hypot(p.getX(i), p.getZ(i)); uv.setXY(i, (r - 0.55) / 1.2, 0.5); } return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: arcTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, color: new THREE.Color(1.6, 1.5, 1.3) })); });
export function swingArc(x, y, z, yaw, dir = 1) {
  const m = nextArc(); m.position.set(x, y, z); m.visible = true; m.rotation.set(0, yaw - Math.PI / 2, dir * 0.3, 'YXZ');
  tween(0.2, t => { m.material.opacity = (1 - t) * 0.9; m.rotation.y = yaw - Math.PI / 2 + (0.5 - t) * 1.5 * dir; }, () => m.visible = false);
}
const muzzleLight = new THREE.PointLight(0xffc070, 0, 14, 1.5); scene.add(muzzleLight);
const nextMuzzle = pooled(4, () => new THREE.Sprite(new THREE.SpriteMaterial({ map: starTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, color: new THREE.Color(3, 2.2, 1) })));
export function muzzle(pos) {
  const s = nextMuzzle(); s.position.copy(pos); s.visible = true; s.scale.setScalar(rand(0.5, 0.8)); s.material.rotation = rand(0, 6);
  muzzleLight.position.copy(pos); muzzleLight.intensity = 22;
  tween(0.07, t => { s.material.opacity = 1 - t; muzzleLight.intensity = 22 * (1 - t); }, () => { s.visible = false; muzzleLight.intensity = 0; }, true);
}
const UP = new THREE.Vector3(0, 1, 0), _d = new THREE.Vector3();
const nextTracer = pooled(8, () => new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1, 4), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3, 1.4), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })));
export function tracer(a, b) {
  const m = nextTracer(); _d.subVectors(b, a); const len = _d.length(); m.position.copy(a).addScaledVector(_d, 0.5); m.quaternion.setFromUnitVectors(UP, _d.normalize()); m.scale.set(1, len, 1); m.visible = true;
  tween(0.09, t => { m.material.opacity = 1 - t; }, () => m.visible = false, true);
}

// ---------------- health bars over heads ----------------
const barBg = new THREE.SpriteMaterial({ color: 0x000000, opacity: 0.6, transparent: true, depthTest: false, depthWrite: false, fog: false });
// warm-up dummies so every effect shader is compiled during loading, not mid-fight
{ const d = new THREE.Sprite(barBg); d.visible = false; scene.add(d); const f = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0xff3b30, depthTest: false, depthWrite: false, transparent: true, fog: false })); f.visible = false; scene.add(f); }
const _r = new THREE.Vector3();
const bars = [];
export function showHP(c) {
  if (c === G.player) return;
  if (!c.hpBar) {
    const bg = new THREE.Sprite(barBg), fill = new THREE.Sprite(new THREE.SpriteMaterial({ color: c.team === 'enemy' ? 0xff3b30 : 0x4cd964, depthTest: false, depthWrite: false, transparent: true, fog: false }));
    bg.renderOrder = 20; fill.renderOrder = 21; fill.center.set(0, 0.5); bg.scale.set(0.78, 0.1, 1); scene.add(bg, fill); c.hpBar = { bg, fill, t: 0, shown: 1 }; bars.push(c);
  }
  c.hpBar.t = 4; c.hpBar.bg.visible = c.hpBar.fill.visible = true;
}
G.updaters.push(dt => {
  _r.setFromMatrixColumn(camera.matrixWorld, 0);
  for (let i = bars.length - 1; i >= 0; i--) {
    const c = bars[i], b = c.hpBar; b.t -= dt;
    const frac = clamp(c.hp / c.maxHp, 0, 1); b.shown += (frac - b.shown) * Math.min(1, dt * 10);
    if (b.t <= 0 || c.removed || (c.dead && b.shown < 0.01)) { b.bg.visible = b.fill.visible = false; if (c.removed || c.dead) { scene.remove(b.bg, b.fill); bars.splice(i, 1); c.hpBar = null; } continue; }
    const y = c.pos.y + 2.12; b.bg.position.set(c.pos.x, y, c.pos.z);
    b.fill.position.set(c.pos.x, y, c.pos.z).addScaledVector(_r, -0.36); b.fill.scale.set(Math.max(0.001, 0.72 * b.shown), 0.062, 1);
    const a = Math.min(1, b.t * 2); b.fill.material.opacity = a;
  }
});

// floating damage numbers (DOM)
const _v = new THREE.Vector3();
export function dmgNumber(x, y, z, n, crit) {
  _v.set(x, y, z).project(camera); if (_v.z > 1) return;
  const d = document.createElement('div'); d.className = 'dmg' + (crit ? ' crit' : ''); d.textContent = Math.round(n);
  d.style.left = ((_v.x + 1) / 2 * innerWidth + rand(-14, 14)) + 'px'; d.style.top = ((1 - _v.y) / 2 * innerHeight) + 'px';
  $('ui').appendChild(d); requestAnimationFrame(() => d.classList.add('go')); setTimeout(() => d.remove(), 750);
}

// ---------------- fire ----------------
const fireTex = canvasTex(64, 64, g => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,220,1)'); r.addColorStop(.3, 'rgba(255,190,60,.9)'); r.addColorStop(.7, 'rgba(255,80,20,.4)'); r.addColorStop(1, 'rgba(255,40,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });
const smokeTex = canvasTex(64, 64, g => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(40,40,44,.6)'); r.addColorStop(1, 'rgba(30,30,34,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });
export function fire(x, y, z, size = 1, light = true, smoke = true) {
  const grp = new THREE.Group(); grp.position.set(x, y, z); scene.add(grp);
  const parts = [], n = Math.max(3, Math.round(9 * Math.min(size, 1.6)));
  for (let i = 0; i < n; i++) {
    const sm = smoke && i % 3 === 0;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: sm ? smokeTex : fireTex, blending: sm ? THREE.NormalBlending : THREE.AdditiveBlending, depthWrite: false, transparent: true, color: sm ? new THREE.Color(1, 1, 1) : new THREE.Color(1.3, 1.05, 0.8) }));
    s.userData = { life: rand(0, 1), speed: rand(0.8, 1.4), ox: rand(-0.5, 0.5) * size, oz: rand(-0.5, 0.5) * size, sm }; grp.add(s); parts.push(s);
  }
  // big fires borrow the scene's one ambient point light instead of adding lights (adding lights recompiles every shader)
  const pl = light && G.clubGlow && !G.clubGlow.userData.fire ? G.clubGlow : null;
  if (pl) { pl.userData.fire = true; pl.color.set(0xff7a2a); pl.position.set(x, y + 2.5, z - 6); pl.distance = 46; }
  const up = dt => {
    for (const s of parts) {
      const u = s.userData; u.life += dt * u.speed * (u.sm ? 0.4 : 1); if (u.life > 1) u.life -= 1;
      const l = u.life; s.position.set(u.ox * (1 - l * .5), l * (u.sm ? 4.5 : 2.2) * size, u.oz * (1 - l * .5));
      const sc = (u.sm ? 1 + l * 2.8 : 1.3 * (1 - l * 0.7)) * size; s.scale.set(sc, sc * (u.sm ? 1 : 1.5), 1);
      s.material.opacity = u.sm ? 0.55 * Math.sin(l * Math.PI) : 1 - l;
    }
    if (pl) pl.intensity = 34 + Math.sin(G.time * 17) * 5 + Math.sin(G.time * 7.3) * 7;
  };
  G.updaters.push(up);
  grp.userData.kill = () => { scene.remove(grp); G.updaters.splice(G.updaters.indexOf(up), 1); };
  return grp;
}
// soft additive glow (lamps, neon spill)
export function glow(x, y, z, size, color) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, color: new THREE.Color(color) }));
  s.position.set(x, y, z); s.scale.setScalar(size); scene.add(s); return s;
}
export { softTex, dotTex };
