// Core gameplay engine: input, camera, characters, combat, AI, audio, HUD, main loop
import * as THREE from 'three';
import { GLTFLoader } from './lib/GLTFLoader.js';
import { buildToon, LOOKS } from './toon.js';
import { G, $, clamp, damp, rand, angLerp, after, wait, vibrate, groundY, store } from './core.js';
import { renderer, scene, camera, sun, env, frame, canvas, addRim, nextQuality } from './gfx.js';
import * as FX from './fx.js';

// ---------------- asset loading ----------------
const loader = new GLTFLoader();
export const ASSETS = {};
export async function loadAssets(list, onProgress) {
  let done = 0; const n = Object.keys(list).length;
  await Promise.all(Object.entries(list).map(([k, url]) => new Promise((res, rej) => loader.load(url, g => { ASSETS[k] = g; done++; onProgress && onProgress(done / n); res(); }, undefined, () => rej(new Error('load ' + url))))));
}

// ---------------- audio (procedural) ----------------
export const SFX = (() => {
  let ctx = null, master = null, waveGain = null;
  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
    master = ctx.createGain(); master.gain.value = 0.75; master.connect(ctx.destination);
    const buf = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate), d = buf.getChannelData(0); let last = 0;
    for (let i = 0; i < d.length; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; }
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700;
    waveGain = ctx.createGain(); waveGain.gain.value = 0.25;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.12; const lg = ctx.createGain(); lg.gain.value = 0.15; lfo.connect(lg); lg.connect(waveGain.gain); lfo.start();
    src.connect(lp); lp.connect(waveGain); waveGain.connect(master); src.start();
  }
  function noise(dur, freq, vol, type = 'lowpass', decay = 18, q = 1) {
    if (!ctx) return; const n = Math.floor(ctx.sampleRate * dur), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / n * decay / 4);
    const s = ctx.createBufferSource(); s.buffer = b; const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; const g = ctx.createGain(); g.gain.value = vol;
    s.connect(f); f.connect(g); g.connect(master); s.start();
  }
  function tone(f0, f1, dur, vol, type = 'sine') {
    if (!ctx) return; const o = ctx.createOscillator(); o.type = type; const g = ctx.createGain(), t = ctx.currentTime;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(master); o.start(); o.stop(t + dur);
  }
  return {
    init,
    hit(heavy) { noise(0.1, heavy ? 700 : 1100, 0.9); tone(heavy ? 120 : 160, 45, heavy ? 0.22 : 0.14, heavy ? 0.9 : 0.55); },
    bat() { noise(0.05, 2600, 0.8, 'bandpass', 30, 2); noise(0.14, 500, 1.0); tone(210, 60, 0.2, 0.9, 'triangle'); },
    squelch() { noise(0.18, 420, 0.5, 'lowpass', 10); },
    whoosh() { noise(0.2, 1500, 0.3, 'bandpass', 9, 0.7); },
    step() { noise(0.05, 480, 0.05); },
    shot() { noise(0.28, 3200, 1.0, 'lowpass', 34); noise(0.5, 500, 0.5, 'lowpass', 12); tone(110, 28, 0.22, 0.6, 'square'); },
    ui() { tone(660, 990, 0.08, 0.14, 'triangle'); },
    blip() { tone(520, 520, 0.03, 0.035, 'square'); },
    boom() { noise(1.3, 280, 1.3, 'lowpass', 8); tone(70, 22, 1.1, 0.9); },
    grunt() { tone(rand(150, 190), 90, 0.16, 0.25, 'sawtooth'); },
    waves(v) { if (waveGain) waveGain.gain.value = v; },
  };
})();

// ---------------- input ----------------
export const input = { mx: 0, my: 0, sprint: false, camDX: 0, camDY: 0, touchingCam: false, lastCamTouch: -10, attack: false, attackHeld: false, act: false, aim: false, keys: {} };
const joy = $('joy'), knob = $('knob');
let joyId = null, joyCX = 0, joyCY = 0, camId = null, camLX = 0, camLY = 0;
const JOY_R = 54;
function joyHome() { joyCX = 98; joyCY = innerHeight - 104; joy.style.left = joyCX + 'px'; joy.style.top = joyCY + 'px'; }
joyHome(); addEventListener('resize', joyHome);
const isUI = el => el && el.closest && el.closest('.b,#skip,#menu,#dlg,#hotbar,#gfx');
function joyMove(t) {
  let dx = t.clientX - joyCX, dy = t.clientY - joyCY; const l = Math.hypot(dx, dy);
  if (l > JOY_R) { dx *= JOY_R / l; dy *= JOY_R / l; }
  knob.style.transform = `translate3d(${dx}px,${dy}px,0)`; input.mx = dx / JOY_R; input.my = dy / JOY_R;
  knob.classList.toggle('max', l >= JOY_R * 0.86);
}
function camStart(t) { if (camId === null) { camId = t.identifier; camLX = t.clientX; camLY = t.clientY; input.touchingCam = true; } }
addEventListener('touchstart', e => {
  SFX.init();
  for (const t of e.changedTouches) {
    if (isUI(t.target)) continue;
    // the stick is fixed: touches near it steer, every other touch (anywhere on screen) turns the camera
    if (joyId === null && G.controls && Math.hypot(t.clientX - joyCX, t.clientY - joyCY) < JOY_R * 2.3) { joyId = t.identifier; joy.classList.add('on'); joyMove(t); }
    else camStart(t);
  }
}, { passive: false });
addEventListener('touchmove', e => {
  e.preventDefault();
  for (const t of e.changedTouches) {
    if (t.identifier === joyId) joyMove(t);
    else if (t.identifier === camId) { input.camDX += t.clientX - camLX; input.camDY += t.clientY - camLY; camLX = t.clientX; camLY = t.clientY; input.lastCamTouch = G.time; }
  }
}, { passive: false });
function tend(e) {
  for (const t of e.changedTouches) {
    if (t.identifier === joyId) { joyId = null; input.mx = input.my = 0; knob.style.transform = ''; knob.classList.remove('max'); joy.classList.remove('on'); }
    if (t.identifier === camId) { camId = null; input.touchingCam = false; input.lastCamTouch = G.time; }
  }
}
addEventListener('touchend', tend); addEventListener('touchcancel', tend);
// drag = true: a touch that starts on this button also turns the camera (hold fire and aim, like GTA)
export function holdBtn(el, onDown, onUp, drag = false) {
  el.addEventListener('touchstart', e => { e.preventDefault(); e.stopPropagation(); SFX.init(); el.classList.add('dn'); if (drag) camStart(e.changedTouches[0]); onDown && onDown(); }, { passive: false });
  const up = e => { e.preventDefault(); el.classList.remove('dn'); onUp && onUp(); };
  el.addEventListener('touchend', up); el.addEventListener('touchcancel', up);
  el.addEventListener('mousedown', () => { SFX.init(); onDown && onDown(); }); el.addEventListener('mouseup', () => onUp && onUp());
}
holdBtn($('bPunch'), () => { input.attack = true; input.attackHeld = true; }, () => input.attackHeld = false, true);
holdBtn($('bAct'), () => input.act = true);
holdBtn($('bJump'), () => input.jump = true, null, true);
holdBtn($('bCam'), () => nextCamMode());
holdBtn($('bAim'), () => input.aim = true, () => input.aim = false, true);
holdBtn($('gfx'), () => nextQuality());
addEventListener('keydown', e => { input.keys[e.code] = true; SFX.init(); if (e.code === 'KeyJ') input.attack = true; if (e.code === 'Space') input.jump = true; if (e.code === 'KeyV') nextCamMode(); if (e.code === 'KeyE') input.act = true; if (e.code === 'KeyQ') input.aim = true; });
addEventListener('keyup', e => { input.keys[e.code] = false; if (e.code === 'KeyQ') input.aim = false; });
let mDown = false; canvas.addEventListener('mousedown', e => { mDown = true; camLX = e.clientX; camLY = e.clientY; });
addEventListener('mouseup', () => mDown = false);
addEventListener('mousemove', e => { if (mDown) { input.camDX += e.clientX - camLX; input.camDY += e.clientY - camLY; camLX = e.clientX; camLY = e.clientY; input.lastCamTouch = G.time; } });
function readMove() {
  const k = input.keys; let x = input.mx, y = input.my;
  const kx = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0), ky = (k.KeyS || k.ArrowDown ? 1 : 0) - (k.KeyW || k.ArrowUp ? 1 : 0);
  if (kx || ky) { x = kx; y = ky; }
  return { x, y, m: (kx || ky) && !k.ShiftLeft && k.KeyC ? 0.4 : Math.min(1, Math.hypot(x, y)) };
}

// ---------------- camera rig ----------------
export const cam = { yaw: 0, pitch: 0.3, dist: 5.4, height: 1.55, pos: new THREE.Vector3(0, 3, -6), look: new THREE.Vector3(), mode: 'follow', shake: 0, kick: 0, scripted: null, free: 5.4, fov: 55 };
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _d = new THREE.Vector3();
// view presets the camera button cycles through; values blend smoothly
export const CAM_MODES = [
  { name: 'CLOSE', dist: 3.3, height: 1.62, pitch: 0.2, fov: 60 },
  { name: 'MEDIUM', dist: 5.4, height: 1.55, pitch: 0.28, fov: 55 },
  { name: 'FAR', dist: 9.5, height: 1.6, pitch: 0.44, fov: 52 },
  { name: 'TOP-DOWN', dist: 19, height: 0.9, pitch: 1.0, fov: 34, fixed: Math.PI },
];
cam.modeIdx = clamp(+store.get('cam', 1) || 0, 0, CAM_MODES.length - 1); cam.h = CAM_MODES[cam.modeIdx].height; cam.dist = CAM_MODES[cam.modeIdx].dist; cam.pitch = CAM_MODES[cam.modeIdx].pitch;
export function nextCamMode() { cam.modeIdx = (cam.modeIdx + 1) % CAM_MODES.length; store.set('cam', cam.modeIdx); cam.swap = 1.4; ui.hint('Camera: ' + CAM_MODES[cam.modeIdx].name, 1.4); SFX.ui(); }
export function camShot(pos, look, dur = 0) {
  cam.mode = 'shot';
  if (dur <= 0 || G.skip) { cam.pos.copy(pos); cam.look.copy(look); cam.scripted = null; }
  else cam.scripted = { from: cam.pos.clone(), to: pos.clone(), lf: cam.look.clone(), lt: look.clone(), t: 0, dur };
}
export function camFollow(snap = false) { cam.mode = 'follow'; cam.scripted = null; if (snap && G.player) { cam.yaw = G.player.root.rotation.y + Math.PI; cam.pitch = CAM_MODES[cam.modeIdx].pitch; } }
export function shake(a) { cam.shake = Math.max(cam.shake, a); }
function updateCamera(dt) {
  let fov = 55;
  if (cam.mode === 'follow' && G.player) {
    const pl = G.player, p = pl.pos, M = CAM_MODES[cam.modeIdx], fixed = M.fixed !== undefined;
    cam.swap = Math.max(0, (cam.swap || 0) - dt);
    if (fixed) { cam.yaw = angLerp(cam.yaw, M.fixed, 1 - Math.exp(-2.6 * dt)); cam.pitch = damp(cam.pitch, M.pitch, 2.6, dt); }
    else {
      cam.yaw -= input.camDX * 0.0062; cam.pitch = clamp(cam.pitch + input.camDY * 0.0042, -0.12, 1.1);
      if (cam.swap > 0) cam.pitch = damp(cam.pitch, M.pitch, 3, dt);
      else if (pl.speed > 1.2 && G.time - input.lastCamTouch > 1.4 && !input.touchingCam && !pl.aiming) { cam.yaw = angLerp(cam.yaw, pl.root.rotation.y + Math.PI, 1 - Math.exp(-1.5 * dt)); cam.pitch = damp(cam.pitch, M.pitch, 1.2, dt); }
      if (pl.aiming) cam.yaw = angLerp(cam.yaw, pl.root.rotation.y + Math.PI - 0.25, 1 - Math.exp(-6 * dt));
    }
    const aim = pl.aiming && !fixed, want = aim ? Math.min(M.dist, 3.6) : M.dist + (pl.speed > 6.2 && !fixed ? 0.8 : 0); cam.dist = damp(cam.dist, want, 2.6, dt); cam.h = damp(cam.h, M.height, 2.6, dt);
    fov = M.fov + (pl.speed > 6.2 && !fixed ? 6 : 0); if (aim) fov = 48;
    _v.set(Math.sin(cam.yaw) * Math.cos(cam.pitch), Math.sin(cam.pitch), Math.cos(cam.yaw) * Math.cos(cam.pitch));
    _w.set(p.x, p.y + cam.h, p.z);
    if (aim) { _w.x += Math.cos(cam.yaw) * 0.55; _w.z -= Math.sin(cam.yaw) * 0.55; }
    let free = cam.dist;
    if (!fixed) for (let s = 0.4; s <= cam.dist; s += 0.25) {
      const px = _w.x + _v.x * s, py = _w.y + _v.y * s, pz = _w.z + _v.z * s;
      if (py < 3.3 && G.colliders.some(k => !k.low && k.hw > 0.3 && Math.abs(px - k.x) < k.hw + 0.15 && Math.abs(pz - k.z) < k.hd + 0.15)) { free = Math.max(0.9, s - 0.3); break; }
    }
    cam.free = damp(cam.free, free, free < cam.free ? 25 : 3, dt);
    _d.copy(_w).addScaledVector(_v, cam.free); _d.y = Math.max(_d.y, groundY(_d.x, _d.z) + 0.35);
    cam.pos.lerp(_d, 1 - Math.exp(-13 * dt)); cam.look.lerp(_w, 1 - Math.exp(-18 * dt));
  } else if (cam.scripted) {
    const s = cam.scripted; s.t = Math.min(1, s.t + dt / s.dur); const e = s.t * s.t * (3 - 2 * s.t);
    cam.pos.lerpVectors(s.from, s.to, e); cam.look.lerpVectors(s.lf, s.lt, e); if (s.t >= 1) cam.scripted = null;
  }
  input.camDX = input.camDY = 0;
  cam.fov = damp(cam.fov, fov, 3.5, dt); if (Math.abs(camera.fov - cam.fov) > 0.05) { camera.fov = cam.fov; camera.updateProjectionMatrix(); }
  camera.position.copy(cam.pos);
  if (cam.shake > 0) { camera.position.x += rand(-1, 1) * cam.shake; camera.position.y += rand(-1, 1) * cam.shake; cam.shake = Math.max(0, cam.shake - dt * 1.6); }
  camera.lookAt(cam.look);
  if (cam.kick > 0.0005) { camera.rotateX(cam.kick); cam.kick *= Math.exp(-14 * dt); }
}

// ---------------- characters ----------------
const ONE_SHOTS = ['Punch_Left', 'Punch_Right', 'Kick_Right', 'Kick_Left', 'Roll', 'HitRecieve', 'HitRecieve_2', 'Death', 'Interact', 'Wave', 'Gun_Shoot', 'Sword_Slash', 'Idle_Gun_Shoot'];
let uid = 0;
export class Char {
  // look: a key of LOOKS or a look object (see toon.js)
  constructor(look, opts = {}) {
    const L = typeof look === 'string' ? LOOKS[look] : look, rig = ASSETS.rig, t = buildToon(rig, L);
    this.root = new THREE.Group(); this.model = t.model; this.model.scale.setScalar((L.height || 1) * (opts.scale || 1));
    this.bones = t.bones; this.footLocal = t.footLocal; this.mats = [t.mat]; this.mesh = t.mesh;
    this.root.add(this.model); scene.add(this.root);
    this.mixer = new THREE.AnimationMixer(this.model); this.actions = {};
    for (const clip of rig.animations) this.actions[clip.name] = this.mixer.clipAction(clip);
    for (const n of ONE_SHOTS) { const a = this.actions[n]; if (a) { a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true; } }
    this.uid = uid++; this.name = opts.name || (typeof look === 'string' ? look : 'npc'); this.team = opts.team || 'npc';
    this.hp = this.maxHp = opts.hp || 100; this.dmg = opts.dmg || 12;
    this.speed = 0; this.vel = new THREE.Vector3(); this.locked = 0; this.cur = null; this.loco = null;
    this.radius = 0.38; this.dead = false; this.ai = opts.ai || null; this.attackCd = rand(0.4, 1.4);
    this.walkSpeed = opts.walkSpeed || 1.7; this.runSpeed = opts.runSpeed || 4.6;
    this.pose = null; this.target = null; this.goal = null; this.goalCb = null; this.weapon = null; this.iframes = 0; this.stepT = 0; this.air = false; this.vy = 0; this.height = (L.height || 1) * (opts.scale || 1);
    this.play('Idle', 0); this.mixer.update(rand(0, 2));
    G.chars.push(this);
  }
  get pos() { return this.root.position; }
  play(name, fade = 0.2, speed = 1) {
    const a = this.actions[name]; if (!a) return null;
    if (this.cur === a && a.loop !== THREE.LoopOnce) { a.timeScale = speed; return a; }
    a.reset(); a.timeScale = speed; a.enabled = true; a.setEffectiveWeight(1);
    if (this.cur && this.cur !== a && fade > 0) a.crossFadeFrom(this.cur, fade, false); else if (this.cur && this.cur !== a) this.cur.stop();
    a.play(); this.cur = a; return a;
  }
  oneShot(name, dur, speed = 1, fade = 0.1) { const a = this.play(name, fade, speed); this.locked = dur; this.loco = null; return a; }
  face(x, z, t = 1) { this.root.rotation.y = angLerp(this.root.rotation.y, Math.atan2(x - this.pos.x, z - this.pos.z), t); }
  dist(o) { const p = o.pos || o; return Math.hypot(p.x - this.pos.x, p.z - this.pos.z); }
  moveTo(x, z, run = false) { if (G.skip) { this.pos.x = x; this.pos.z = z; return Promise.resolve(); } return new Promise(r => { this.goal = new THREE.Vector3(x, 0, z); this.goalRun = run; this.goalCb = r; }); }
  setLoco(spd) {
    let n = this.weapon === 'gun' ? (this.aiming ? 'Idle_Gun_Pointing' : 'Idle_Gun') : this.weapon === 'melee' ? 'Idle_Sword' : 'Idle', ts = 1;
    if (this.aiming && spd > 0.25) { n = 'Walk'; ts = 0.8; }
    else if (spd > 3.2) { n = 'Run'; ts = clamp(spd / 4.8, 0.8, 1.4); } else if (spd > 0.25) { n = 'Walk'; ts = clamp(spd / 1.6, 0.6, 1.4); }
    if (n !== this.loco) { this.play(n, 0.2, ts); this.loco = n; } else if (this.cur) this.cur.timeScale = ts;
  }
  flash() { for (const m of this.mats) m.emissive.setRGB(0.9, 0.25, 0.2); setTimeout(() => { for (const m of this.mats) m.emissive.setRGB(0, 0, 0); }, 80); }
  // o: { knock, bloodN, heavy, y (hit height), gun }
  hurt(dmg, from, o = {}) {
    if (this.dead || this.iframes > 0 || this.invuln) return false;
    this.hp -= dmg;
    let dx = 0, dz = 0;
    if (from) { dx = this.pos.x - from.pos.x; dz = this.pos.z - from.pos.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; const k = o.knock === undefined ? 4.5 : o.knock; this.vel.x += dx * k; this.vel.z += dz * k; if (!o.gun) this.face(from.pos.x, from.pos.z); }
    const hy = this.pos.y + (o.y || rand(1.15, 1.5));
    this.flash();
    FX.blood(this.pos.x, hy, this.pos.z, dx, dz, o.bloodN === undefined ? 8 : o.bloodN, o.heavy ? 1.25 : 0.9);
    FX.showHP(this);
    if (from === G.player) FX.dmgNumber(this.pos.x, hy + 0.5, this.pos.z, dmg, o.heavy);
    if (this === G.player) { hudHP(); vibrate(55); const d = $('hurt'); d.style.opacity = 0.6; clearTimeout(d._t); d._t = setTimeout(() => d.style.opacity = 0, 130); }
    if (this.hp <= 0) this.die({ dx, dz, heavy: o.heavy, gun: o.gun, by: from });
    else { this.oneShot(o.heavy ? 'HitRecieve_2' : 'HitRecieve', o.heavy ? 0.6 : 0.42, 1.25); if (Math.random() < 0.5) SFX.grunt(); }
    return true;
  }
  die(o = {}) {
    if (this.dead) return; this.dead = true; this.hp = 0; this.ai = null; this.goal = null; this.aiming = false;
    this.oneShot('Death', 9999, o.slow ? 0.6 : 1.05, 0.08);
    const dx = o.dx || 0, dz = o.dz || 0;
    if (o.heavy) { this.vel.x += dx * 7; this.vel.z += dz * 7; }
    FX.blood(this.pos.x, this.pos.y + 1.3, this.pos.z, dx, dz, o.heavy ? 34 : 22, 1.3); SFX.squelch();
    after(0.25, () => FX.blood(this.pos.x, this.pos.y + 0.9, this.pos.z, dx, dz, 12, 0.8));
    after(1.0, () => { this.ghost = true; FX.bloodPool(this.pos.x - dx * 0.5, this.pos.z - dz * 0.5); });
    if (o.by === G.player && !G.cutscene && G.slowmo === 1) { G.slowmo = 0.3; FX.tween(0.28, () => { }, () => { if (G.slowmo === 0.3) G.slowmo = 1; }, true); }
    FX.showHP(this);
  }
  remove() { this.removed = true; scene.remove(this.root); const i = G.chars.indexOf(this); if (i >= 0) G.chars.splice(i, 1); }
  update(dt) {
    if (this.iframes > 0) this.iframes -= dt;
    if (this.locked > 0) { this.locked -= dt; if (this.locked <= 0 && !this.dead) this.loco = null; }
    if (!this.dead && this.locked <= 0 && (this !== G.player || this.goal)) {
      let want = null;
      if (this.goal) {
        if (this.dist(this.goal) < 0.35) { this.goal = null; const cb = this.goalCb; this.goalCb = null; cb && cb(); }
        else want = { x: this.goal.x, z: this.goal.z, spd: this.goalRun ? this.runSpeed : this.walkSpeed };
      } else if (this.ai) want = this.ai(this, dt);
      if (want) {
        const dx = want.x - this.pos.x, dz = want.z - this.pos.z, l = Math.hypot(dx, dz);
        this.speed = damp(this.speed, want.spd * clamp(l / 0.6, 0, 1), 8, dt);
        if (l > 0.05) { this.vel.x = damp(this.vel.x, dx / l * this.speed, 10, dt); this.vel.z = damp(this.vel.z, dz / l * this.speed, 10, dt); this.root.rotation.y = angLerp(this.root.rotation.y, Math.atan2(dx, dz), 1 - Math.exp(-10 * dt)); }
      } else { this.speed = damp(this.speed, 0, 10, dt); this.vel.x = damp(this.vel.x, 0, 8, dt); this.vel.z = damp(this.vel.z, 0, 8, dt); }
      if (!this.pose && !this.air) this.setLoco(this.speed);
    }
    if (this.locked > 0 || this.dead) { const k = this.dead ? 3.2 : 6; this.vel.x = damp(this.vel.x, 0, k, dt); this.vel.z = damp(this.vel.z, 0, k, dt); }
    const ox = this.pos.x, oz = this.pos.z;
    this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt;
    if (!this.fixedY) {
      const lim = this.pos.y + (this.air ? 0.06 : 0.5); let gy = groundY(this.pos.x, this.pos.z);
      if (gy > lim) { // a ledge too high to step onto acts as a wall (slide along it)
        if (groundY(this.pos.x, oz) <= lim) this.pos.z = oz; else if (groundY(ox, this.pos.z) <= lim) this.pos.x = ox; else { this.pos.x = ox; this.pos.z = oz; }
        gy = groundY(this.pos.x, this.pos.z); if (gy > lim) { this.pos.y = gy; this.air = false; this.vy = 0; }
      }
      if (this.air) {
        this.vy -= 22 * dt; this.pos.y += this.vy * dt;
        if (this.vy <= 0 && this.pos.y <= gy) { this.pos.y = gy; this.air = false; const v = this.vy; this.vy = 0; this.loco = null; if (this.onLand) this.onLand(v); }
      } else if (gy < this.pos.y - 0.6) { this.air = true; this.vy = 0; this.loco = 'Air'; }
      else this.pos.y = Math.abs(gy - this.pos.y) > 1.5 ? gy : damp(this.pos.y, gy, 16, dt);
    }
    // LOD: characters far away or behind the camera are hidden and animate at a quarter rate
    const cx = this.pos.x - camera.position.x, cz = this.pos.z - camera.position.z, d2 = cx * cx + cz * cz;
    const hide = this !== G.player && !this.fixedY && (d2 > 3600 || (d2 > 36 && cx * G.camFx + cz * G.camFz < -0.35 * Math.sqrt(d2)));
    if (hide !== this.hidden) { this.hidden = hide; this.root.visible = !hide; }
    if (hide) { this.lodT = (this.lodT || 0) + dt; if ((this.lodN = ((this.lodN || 0) + 1) % 4)) return; dt = this.lodT; this.lodT = 0; }
    const lean = this.air && !this.dead ? 0.24 : 0; if (Math.abs(this.model.rotation.x - lean) > 0.002) this.model.rotation.x = damp(this.model.rotation.x, lean, 9, dt);
    this.mixer.update(dt);
    if (this.pose) this.pose(this, dt);
  }
}
const _fv = new THREE.Vector3(), _aq = new THREE.Quaternion(), _a1 = new THREE.Vector3(), _a2 = new THREE.Vector3(), _q0 = new THREE.Quaternion();
// the rig's feet are IK bones parented to the root, so any pose that bends the legs has to carry them along
export function snapFeet(c) {
  for (const S of ['L', 'R']) { const ll = c.bones['LowerLeg' + S], f = c.bones['Foot' + S]; ll.updateWorldMatrix(true, false); _fv.copy(c.footLocal[S]).applyMatrix4(ll.matrixWorld); f.parent.worldToLocal(_fv); f.position.copy(_fv); }
}
// point a bone (towards its child) along a world-space direction; k blends from the animated pose
export function aimBone(c, name, child, x, y, z, k = 1) {
  const b = c.bones[name]; b.parent.updateWorldMatrix(true, false); b.parent.getWorldQuaternion(_aq).invert();
  _a2.set(x, y, z).normalize().applyQuaternion(_aq); _a1.copy(c.bones[child].position).normalize(); _q0.setFromUnitVectors(_a1, _a2); b.quaternion.slerp(_q0, k);
}
export function sitPose(c) { const b = c.bones; b.UpperLegL.rotateX(1.4); b.UpperLegR.rotateX(1.4); b.LowerLegL.rotateX(-1.4); b.LowerLegR.rotateX(-1.4); snapFeet(c); }
// seated in a car: legs stretched under the dash; the driver holds the wheel
export function carPose(c) {
  const b = c.bones, fx = Math.sin(c.root.rotation.y), fz = Math.cos(c.root.rotation.y);
  b.UpperLegL.rotateX(1.35); b.UpperLegR.rotateX(1.35); b.LowerLegL.rotateX(-0.55); b.LowerLegR.rotateX(-0.55); snapFeet(c);
  if (c.driver) for (const [S, s] of [['L', 1], ['R', -1]]) { const w = Math.sin(G.time * 1.3) * 0.05 * s; aimBone(c, 'UpperArm' + S, 'LowerArm' + S, fx * 0.8 + fz * s * 0.12, -0.62 + w, fz * 0.8 - fx * s * 0.12); aimBone(c, 'LowerArm' + S, 'Wrist' + S, fx - fz * s * 0.22, 0.2 + w, fz + fx * s * 0.22); }
}
// hanging from a ledge: arms straight up to the edge, legs dangling; blends out while climbing
export function hangPose(c) {
  const h = c.hang, k = h ? 1 - (h.t || 0) : 1, fx = Math.sin(c.root.rotation.y), fz = Math.cos(c.root.rotation.y), b = c.bones;
  for (const [S, s] of [['L', 1], ['R', -1]]) { aimBone(c, 'UpperArm' + S, 'LowerArm' + S, fx * 0.22 + fz * s * 0.1, 1, fz * 0.22 - fx * s * 0.1, k); aimBone(c, 'LowerArm' + S, 'Wrist' + S, fx * 0.12, 1, fz * 0.12, k); }
  const sw = Math.sin(G.time * 2.2) * 0.06; b.UpperLegL.rotateX((0.3 + sw) * k); b.UpperLegR.rotateX((-0.12 - sw) * k); b.LowerLegL.rotateX(-0.5 * k); b.LowerLegR.rotateX(-0.25 * k); snapFeet(c);
}
// attach a prop to a bone (bones are unscaled, so props keep real-world units)
export function attach(c, bone, obj, pos = [0, 0, 0], rot = [0, 0, 0]) { obj.position.set(...pos); obj.rotation.set(...rot); c.bones[bone].add(obj); return obj; }

// ---------------- collisions ----------------
function collide(c) {
  for (const k of G.colliders) {
    if ((k.top !== undefined && c.pos.y > k.top - 0.45) || (k.bottom !== undefined && c.pos.y < k.bottom - 0.5)) continue;
    const dx = c.pos.x - k.x, dz = c.pos.z - k.z, ox = k.hw + c.radius - Math.abs(dx), oz = k.hd + c.radius - Math.abs(dz);
    if (ox > 0 && oz > 0) { if (ox < oz) c.pos.x += Math.sign(dx || 1) * ox; else c.pos.z += Math.sign(dz || 1) * oz; }
  }
}
function separate() {
  const cs = G.chars;
  for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
    const a = cs[i], b = cs[j]; if (a.ghost || b.ghost) continue;
    const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d = Math.hypot(dx, dz), m = a.radius + b.radius;
    if (d < m && d > 0.0001) { const p = (m - d) / 2, nx = dx / d, nz = dz / d; a.pos.x -= nx * p; a.pos.z -= nz * p; b.pos.x += nx * p; b.pos.z += nz * p; }
  }
}
export const bounds = { minX: -80, maxX: 150, minZ: -8.5, maxZ: 43.5 };

// ---------------- combat ----------------
const isFoe = (a, c) => a.team === 'enemy' ? (c.team === 'player' || c.team === 'ally') : c.team === 'enemy';
export function nearestFoe(p, range, cone = -1) {
  let best = null, bd = range; const fx = Math.sin(p.root.rotation.y), fz = Math.cos(p.root.rotation.y);
  for (const c of G.chars) if (!c.dead && c !== p && isFoe(p, c)) { const dx = c.pos.x - p.pos.x, dz = c.pos.z - p.pos.z, d = Math.hypot(dx, dz); if (d < bd && (d < 0.01 || (dx * fx + dz * fz) / d > cone)) { bd = d; best = c; } }
  return best;
}
// o: { heavy, knock, bloodN, bat }
export function strike(att, dmg, range, o = {}) {
  if (att.dead) return false;
  const fx = Math.sin(att.root.rotation.y), fz = Math.cos(att.root.rotation.y); let hit = null;
  for (const c of G.chars) {
    if (c === att || c.dead || !isFoe(att, c)) continue;
    const dx = c.pos.x - att.pos.x, dz = c.pos.z - att.pos.z, d = Math.hypot(dx, dz);
    if (d < range && (dx * fx + dz * fz) / (d || 1) > 0.15 && c.hurt(dmg, att, o)) { hit = c; FX.impact(c.pos.x - dx / (d || 1) * 0.3, c.pos.y + 1.3, c.pos.z - dz / (d || 1) * 0.3, o.heavy ? 1.5 : 0.9); }
  }
  if (hit) {
    if (o.bat) SFX.bat(); else SFX.hit(o.heavy);
    if (att === G.player || hit === G.player) { G.hitstop = o.heavy ? 0.11 : 0.06; shake(o.heavy ? 0.2 : 0.09); }
    if (att === G.player) vibrate(o.heavy ? 50 : 25);
  }
  return !!hit;
}
// snap to the nearest enemy and close the gap, like GTA's melee lock
export function lungeAt(p, range = 3.4, stop = 0.95) {
  const t = nearestFoe(p, range, 0.2) || nearestFoe(p, 2.2);
  if (t) { p.root.rotation.y = Math.atan2(t.pos.x - p.pos.x, t.pos.z - p.pos.z); const d = p.dist(t); if (d > stop + 0.2) { const k = Math.min(7, (d - stop) * 7); p.vel.x += Math.sin(p.root.rotation.y) * k; p.vel.z += Math.cos(p.root.rotation.y) * k; } }
  else { p.vel.x += Math.sin(p.root.rotation.y) * 1.5; p.vel.z += Math.cos(p.root.rotation.y) * 1.5; }
  return t;
}
let combo = 0, comboT = 0;
function playerAttack(p) {
  if (G.weaponAttack && G.weaponAttack(p)) return;
  lungeAt(p);
  const step = combo % 3, heavy = step === 2, name = ['Punch_Left', 'Punch_Right', 'Kick_Right'][step];
  p.oneShot(name, heavy ? 0.6 : 0.36, heavy ? 1.3 : 1.65, 0.06); combo++; comboT = 0.85; SFX.whoosh();
  after(heavy ? 0.22 : 0.12, () => strike(p, heavy ? p.dmg * 1.9 : p.dmg, heavy ? 1.75 : 1.5, { heavy, knock: heavy ? 8 : 3.5, bloodN: heavy ? 12 : 5 }));
}
function grab(p, top) {
  // snap to the wall's axis, find the exact edge, then hang from it
  let fx = Math.sin(p.root.rotation.y), fz = Math.cos(p.root.rotation.y); if (Math.abs(fx) > Math.abs(fz)) { fx = Math.sign(fx); fz = 0; } else { fz = Math.sign(fz); fx = 0; }
  let d = 0; while (d < 1.2 && groundY(p.pos.x + fx * d, p.pos.z + fz * d) < top - 0.05) d += 0.04;
  p.pos.x += fx * (d - 0.34); p.pos.z += fz * (d - 0.34); p.pos.y = top - 1.98 * p.height; p.root.rotation.y = Math.atan2(fx, fz);
  p.hang = { top, fx, fz, t: 0 }; p.air = false; p.fixedY = true; p.vy = 0; p.vel.set(0, 0, 0); p.speed = 0; p.pose = hangPose; p.play('Idle', 0.1, 0.3); p.loco = null; SFX.step(); vibrate(15);
  if (!G.hangHint) { G.hangHint = true; ui.hint('⤴ again to climb up · pull the stick back to drop', 3.5); }
}
function climb(p) {
  const h = p.hang; if (!h || h.climbing) return; h.climbing = true; const y0 = p.pos.y, x0 = p.pos.x, z0 = p.pos.z; SFX.whoosh();
  FX.tween(0.62, t => { const u = Math.min(1, t / 0.62), e = u * u * (3 - 2 * u), f = Math.max(0, (t - 0.5) / 0.5); h.t = e; p.pos.y = y0 + (h.top - y0) * e; p.pos.x = x0 + h.fx * 0.8 * f * f; p.pos.z = z0 + h.fz * 0.8 * f * f; },
    () => { p.pos.y = h.top; p.hang = null; p.pose = null; p.fixedY = false; p.loco = null; });
}
function drop(p) { p.hang = null; p.pose = null; p.fixedY = false; p.air = true; p.vy = 0; p.loco = 'Air'; p.play('Run', 0.1, 0.4); }
function jump(p) {
  if (p.air || p.locked > 0.1 || p.fixedY || p.goal) return;
  const fx = Math.sin(p.root.rotation.y), fz = Math.cos(p.root.rotation.y);
  p.air = true; p.vy = 7.3; p.airT = 0; if (p.speed < 3.2) { p.vel.x += fx * 2.4; p.vel.z += fz * 2.4; }
  p.play('Run', 0.08, 0.45); p.loco = 'Air'; SFX.whoosh();
}
function updatePlayer(dt) {
  const p = G.player; if (!p || p.dead) return;
  if (!p.onLand) p.onLand = v => { SFX.step(); if (p.pos.y < 0.2) FX.dust(p.pos.x, p.pos.y, p.pos.z, v < -9 ? 6 : 3, 0.8); if (v < -11) { shake(0.08); p.speed *= 0.4; p.vel.multiplyScalar(0.4); } };
  const jp = input.jump; input.jump = false;
  if (p.hang) {
    input.attack = false; const mv = readMove();
    if (jp) climb(p);
    else if (!p.hang.climbing && mv.m > 0.5) { const ang = Math.atan2(mv.x, mv.y) + cam.yaw; if (Math.sin(ang) * p.hang.fx + Math.cos(ang) * p.hang.fz < -0.45) drop(p); }
    return;
  }
  if (jp && G.controls && !p.pose) jump(p);
  if (p.air && G.controls && !p.goal) {
    // some air control, and grab any ledge that is within reach in front of us
    const mv = readMove(); p.airT = (p.airT || 0) + dt;
    if (mv.m > 0.1) { const ang = Math.atan2(mv.x, mv.y) + cam.yaw, sp = Math.max(2.5, Math.hypot(p.vel.x, p.vel.z)); p.vel.x = damp(p.vel.x, Math.sin(ang) * sp, 2.5, dt); p.vel.z = damp(p.vel.z, Math.cos(ang) * sp, 2.5, dt); p.root.rotation.y = angLerp(p.root.rotation.y, ang, 1 - Math.exp(-6 * dt)); }
    if (p.airT > 0.08 && p.vy < 6) { const fx = Math.sin(p.root.rotation.y), fz = Math.cos(p.root.rotation.y), top = Math.max(groundY(p.pos.x + fx * 0.5, p.pos.z + fz * 0.5), groundY(p.pos.x + fx * 0.8, p.pos.z + fz * 0.8)), rel = top - p.pos.y; if (rel > 0.8 * p.height && rel < 2.12 * p.height) grab(p, top); }
    input.attack = false; return;
  }
  if (p.goal || p.pose || !G.controls) { input.attack = false; if (!p.goal && !p.pose && p.locked <= 0 && !p.fixedY) { p.speed = damp(p.speed, 0, 9, dt); p.vel.x = damp(p.vel.x, 0, 10, dt); p.vel.z = damp(p.vel.z, 0, 10, dt); p.setLoco(p.speed); } return; }
  const mv = readMove();
  if (p.locked <= 0) {
    if (mv.m > 0.08) {
      const ang = Math.atan2(mv.x, mv.y) + cam.yaw;
      const target = p.aiming ? 1.7 : mv.m < 0.45 ? 0.9 + mv.m * 2.4 : mv.m < 0.86 ? 4.8 : 7.5;
      p.speed = damp(p.speed, target, target > 6 ? 4 : 7, dt);
      if (!p.aiming) p.root.rotation.y = angLerp(p.root.rotation.y, ang, 1 - Math.exp(-12 * dt));
      p.vel.x = damp(p.vel.x, Math.sin(ang) * p.speed, 12, dt); p.vel.z = damp(p.vel.z, Math.cos(ang) * p.speed, 12, dt);
    } else { p.speed = damp(p.speed, 0, 9, dt); p.vel.x = damp(p.vel.x, 0, 10, dt); p.vel.z = damp(p.vel.z, 0, 10, dt); }
    p.setLoco(p.speed);
    if (p.speed > 1) { p.stepT -= dt * p.speed; if (p.stepT <= 0) { p.stepT = 2.3; SFX.step(); if (p.speed > 6.2 && p.pos.y < 0.1) FX.dust(p.pos.x, p.pos.y, p.pos.z, 2, 0.6); } }
  }
  comboT -= dt; if (comboT < 0) combo = 0;
  if ((input.attack || (input.attackHeld && p.weapon === 'gun')) && p.locked <= 0.1) playerAttack(p);
  input.attack = false;
}
// melee AI used by enemies and allies
export function brawlerAI(self, dt) {
  if (!self.target || self.target.dead || Math.random() < dt * 0.3) {
    let best = null, bd = 60; for (const c of G.chars) if (!c.dead && isFoe(self, c)) { const d = self.dist(c); if (d < bd) { bd = d; best = c; } }
    self.target = best;
  }
  const t = self.target; if (!t) return self.home ? { x: self.home.x, z: self.home.z, spd: self.walkSpeed } : null;
  const d = self.dist(t), reach = self.weapon === 'melee' ? 1.7 : 1.35; self.attackCd -= dt;
  if (d < reach) {
    self.face(t.pos.x, t.pos.z, 1 - Math.exp(-10 * dt));
    if (self.attackCd <= 0) {
      self.attackCd = self.team === 'enemy' ? rand(1.3, 2.3) : rand(0.8, 1.5);
      if (self.weapon === 'melee') { self.oneShot('Sword_Slash', 0.75, 1.0); after(0.34, () => { if (!self.dead) { SFX.whoosh(); strike(self, self.dmg * 1.5, 2.0, { heavy: true, bat: true, knock: 6, bloodN: 12 }); } }); }
      else { self.oneShot(Math.random() < 0.5 ? 'Punch_Left' : 'Punch_Right', 0.55, 1.1); after(0.26, () => !self.dead && strike(self, self.dmg, 1.5, { knock: 3, bloodN: 5 })); }
    }
    return null;
  }
  const side = self.uid % 2 ? 1 : -1, ang = Math.atan2(self.pos.x - t.pos.x, self.pos.z - t.pos.z) + side * 0.3;
  return { x: t.pos.x + Math.sin(ang) * 1.05, z: t.pos.z + Math.cos(ang) * 1.05, spd: d > 5 ? self.runSpeed : self.walkSpeed * 1.5 };
}
export function hudHP() { const p = G.player; if (p) $('hpfill').style.width = Math.max(0, p.hp / p.maxHp * 100) + '%'; }

// ---------------- objective marker: world beacon + screen-edge arrow ----------------
export const marker = (() => {
  const g = new THREE.Group(); g.visible = false; scene.add(g);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.9, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.7, 0.3), transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.07; g.add(ring);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 26, 12, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.15, 0.25), transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  beam.position.y = 16.2; g.add(beam);
  const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.5, 4), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.8, 0.3) })); arrow.rotation.x = Math.PI; g.add(arrow);
  const nav = $('nav'), navA = $('navA'), navD = $('navD'); let target = null; const v = new THREE.Vector3();
  G.updaters.push(dt => {
    if (!target) return;
    const tx = target.pos ? target.pos.x : target.x, tz = target.pos ? target.pos.z : target.z, ty = groundY(tx, tz);
    g.position.set(tx, ty, tz); arrow.position.y = 2.65 + Math.sin(G.time * 3) * 0.15; arrow.rotation.y += dt * 2.5; ring.scale.setScalar(1 + Math.sin(G.time * 4) * 0.08); beam.material.opacity = 0.22 + Math.sin(G.time * 2) * 0.06;
    const p = G.player, dist = p ? Math.hypot(tx - p.pos.x, tz - p.pos.z) : 0;
    if (G.cutscene || !p) { nav.style.opacity = 0; return; }
    v.set(tx, ty + 2.3, tz).project(camera); let sx = v.x, sy = v.y; const behind = v.z > 1; if (behind) { sx = -sx; sy = -sy; }
    const mx = 0.86, my = 0.72, lo = 0.4, on = !behind && Math.abs(sx) < mx && sy < my && sy > -lo;
    if (on && dist < 7) { nav.style.opacity = 0; return; }
    if (!on) { const k = Math.max(Math.abs(sx) / mx, sy > 0 ? sy / my : -sy / lo, 0.0001); sx /= k; sy /= k; if (behind && sy > -lo * 0.99) sy = -lo; }
    if (sy < -0.02) sx = clamp(sx, -0.5, 0.52);
    nav.style.opacity = 1; nav.style.transform = `translate3d(${((sx + 1) / 2 * innerWidth) | 0}px,${((1 - sy) / 2 * innerHeight) | 0}px,0)`;
    nav.classList.toggle('edge', !on); navA.style.transform = on ? 'rotate(180deg)' : `rotate(${Math.atan2(sx, sy)}rad)`; navD.textContent = Math.round(dist) + ' m';
  });
  return { on(c) { target = c; g.visible = true; }, show(x, z) { target = { x, z }; g.visible = true; }, hide() { target = null; g.visible = false; nav.style.opacity = 0; } };
})();

// ---------------- HUD ----------------
export const ui = {
  objective(t, small = 'OBJECTIVE') { const o = $('obj'); if (!t) { o.classList.remove('on'); return; } o.innerHTML = `<small>${small}</small>${t}`; o.classList.add('on'); SFX.ui(); },
  hint(t, dur = 3) { const h = $('hint'); h.textContent = t; h.classList.add('on'); clearTimeout(h._t); h._t = setTimeout(() => h.classList.remove('on'), dur * 1000); },
  bars(on) { $('bars').classList.toggle('on', on); $('btns').classList.toggle('off', on); $('joy').classList.toggle('hide', on); G.controls = !on; if (on) { input.mx = input.my = 0; input.aim = false; } },
  fade(to, dur = 0.8) { const f = $('fade'); f.style.transition = `opacity ${dur}s`; f.style.opacity = to; return wait(dur); },
  async loc(big, small, dur = 3) { const l = $('loc'); l.innerHTML = `<small>${small}</small>${big}`; l.style.opacity = 1; await wait(dur); l.style.opacity = 0; },
  hp(on) { $('hpbar').classList.toggle('on', on); hudHP(); },
  act(label, cb) { const b = $('bAct'); if (!label) { b.classList.remove('on'); G.actCb = null; return; } b.textContent = label; b.classList.add('on'); G.actCb = cb; },
};
let dlgResolve = null, typing = null;
export function skipMode(on) { $('skip').style.display = on ? 'block' : 'none'; if (!on) G.skip = false; }
function doSkip() {
  G.skip = true; $('skip').style.display = 'none';
  for (const c of G.chars) if (c.goal) { c.pos.x = c.goal.x; c.pos.z = c.goal.z; c.goal = null; const cb = c.goalCb; c.goalCb = null; cb && cb(); }
  for (const t of G.timers.slice()) if (t.skippable) { G.timers.splice(G.timers.indexOf(t), 1); t.r(); }
  if (dlgResolve) { clearInterval(typing); typing = null; $('dlg').classList.remove('on'); const r = dlgResolve; dlgResolve = null; r(); }
}
holdBtn($('skip'), doSkip);
export function say(who, text, opts = {}) {
  return new Promise(res => {
    if (G.skip) return res();
    const d = $('dlg'), E = $('en'); $('who').textContent = who; E.textContent = ''; d.classList.add('on'); let i = 0;
    clearInterval(typing); typing = setInterval(() => { i += 2; E.textContent = text.slice(0, i); if (i % 6 === 0) SFX.blip(); if (i >= text.length) { clearInterval(typing); typing = null; } }, 22);
    const mine = dlgResolve = () => { if (typing) { clearInterval(typing); typing = null; E.textContent = text; return; } d.classList.remove('on'); dlgResolve = null; res(); };
    if (opts.auto) after(opts.auto, () => { if (dlgResolve === mine) { clearInterval(typing); typing = null; mine(); } });
  });
}
$('dlg').addEventListener('touchstart', e => { e.preventDefault(); dlgResolve && dlgResolve(); }, { passive: false });
$('dlg').addEventListener('click', () => dlgResolve && dlgResolve());
addEventListener('keydown', e => { if ((e.code === 'Enter' || e.code === 'KeyF') && dlgResolve) dlgResolve(); });

// compile every shader + upload character geometry while the loading screen is still up
export function warmup() {
  const d = new Char('don', { team: 'npc' }); d.pos.set(0, -40, 0); d.fixedY = d.ghost = true;
  try { renderer.compile(scene, camera); } catch (e) { }
  setTimeout(() => d.remove(), 1500);
}

// ---------------- main loop ----------------
const clock = new THREE.Clock();
export function start() {
  renderer.setAnimationLoop(() => {
    const raw = Math.min(clock.getDelta(), 0.1);
    let dt = Math.min(raw, 0.05) * G.slowmo;
    if (G.hitstop > 0) { G.hitstop -= raw; dt *= 0.04; }
    G.time += dt;
    for (let i = G.timers.length - 1; i >= 0; i--) { const t = G.timers[i]; t.t -= dt; if (t.t <= 0) { G.timers.splice(i, 1); t.r(); } }
    if (input.act && G.actCb) { const cb = G.actCb; ui.act(null); cb(); } input.act = false;
    updatePlayer(dt);
    for (const c of G.chars) c.update(dt);
    separate();
    for (const c of G.chars) { if (c.ghost || c.fixedY) continue; collide(c); c.pos.x = clamp(c.pos.x, bounds.minX, bounds.maxX); c.pos.z = Math.min(c.pos.z, bounds.maxZ); if (G.clampPos) G.clampPos(c); else c.pos.z = Math.max(c.pos.z, bounds.minZ); }
    for (let i = G.updaters.length - 1; i >= 0; i--) { const u = G.updaters[i]; if (u) u(dt, raw); }
    updateCamera(raw);
    camera.getWorldDirection(_v); G.camFx = _v.x; G.camFz = _v.z;
    const f = cam.look; sun.target.position.set(Math.round(f.x), 0, Math.round(f.z)); sun.position.copy(sun.target.position).addScaledVector(env.sunDir, 70);
    frame(raw);
  });
}
