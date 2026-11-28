// Core engine: renderer, input, camera, characters, combat, audio
import * as THREE from 'three';
import { GLTFLoader } from './lib/GLTFLoader.js';
import * as SkeletonUtils from './lib/SkeletonUtils.js';

export const $ = id => document.getElementById(id);
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
export const rand = (a, b) => a + Math.random() * (b - a);
export const wait = s => G.skip ? Promise.resolve() : new Promise(r => G.timers.push({ t: s, r: () => r() , skippable: true }));
export function angLerp(a, b, t) { let d = ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI; return a + d * t; }

// ---------------- global state ----------------
export const G = {
  timers: [], chars: [], colliders: [], updaters: [],
  time: 0, slowmo: 1, hitstop: 0, paused: false, cutscene: false, controls: true,
  player: null, enemiesActive: false,
};

// ---------------- renderer ----------------
export const canvas = $('c');
export const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const DPR = window.devicePixelRatio || 1;
let quality = Math.min(DPR, 1.6);
renderer.setPixelRatio(quality);
renderer.setSize(innerWidth, innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

export const scene = new THREE.Scene();
export const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 400);
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });

// lights
export const hemi = new THREE.HemisphereLight(0xbfe3ff, 0xd9b98a, 0.9);
scene.add(hemi);
export const sun = new THREE.DirectionalLight(0xfff0d6, 2.2);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 120 });
sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
export const sunDir = new THREE.Vector3(0.5, 1, 0.35).normalize();

// sky dome
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { top: { value: new THREE.Color(0x3a8fe0) }, mid: { value: new THREE.Color(0xa8dcff) }, bot: { value: new THREE.Color(0xffe2b8) }, sunC: { value: new THREE.Color(0xfff2c0) }, sunP: { value: new THREE.Vector3(0, 0.3, -1) }, stars: { value: 0 } },
  vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `uniform vec3 top,mid,bot,sunC,sunP; uniform float stars; varying vec3 vP;
    float h(vec3 p){return fract(sin(dot(p,vec3(12.9898,78.233,45.164)))*43758.5453);}
    void main(){ float y=vP.y; vec3 c = y>0.? mix(mid,top,smoothstep(0.,.6,y)) : mix(mid,bot,smoothstep(0.,-.15,y));
      c = mix(c, bot, smoothstep(.25,0.,abs(y))*.6);
      float s = max(dot(vP, normalize(sunP)),0.); c += sunC*(pow(s,180.)*2.+pow(s,8.)*.25);
      if(stars>0.){ vec3 q=floor(vP*300.); float st=step(.997,h(q))*smoothstep(0.,.2,y); c+=vec3(st)*stars; }
      gl_FragColor=vec4(c,1.); }`
});
export const sky = new THREE.Mesh(new THREE.SphereGeometry(300, 24, 12), skyMat);
sky.frustumCulled = false; scene.add(sky);
scene.fog = new THREE.Fog(0xa8dcff, 60, 220);

// time-of-day presets
export const TOD = {
  morning: { top: 0x3f8fd8, mid: 0xb9e2ff, bot: 0xffd9b0, sun: 0xfff0d6, sunI: 2.3, hemiS: 0xbfe3ff, hemiG: 0xd9b98a, hemiI: 0.95, fog: 0xbfe2ff, dir: [0.6, 0.8, 0.3], stars: 0, exp: 1.05 },
  sunset: { top: 0x2b2d6e, mid: 0xff8a5b, bot: 0xffc07a, sun: 0xffb070, sunI: 1.8, hemiS: 0xff9e7a, hemiG: 0x6b4a6e, hemiI: 0.8, fog: 0xf39a77, dir: [-0.9, 0.25, -0.5], stars: 0.2, exp: 1.1 },
  night: { top: 0x070b1e, mid: 0x1a2350, bot: 0x2d2a55, sun: 0xa8bcff, sunI: 0.85, hemiS: 0x6a7ac0, hemiG: 0x2a2040, hemiI: 0.9, fog: 0x141a3a, dir: [0.3, 0.9, -0.4], stars: 1, exp: 1.25 },
  dawn: { top: 0x3b5ba8, mid: 0xffa07a, bot: 0xffd6a0, sun: 0xffc890, sunI: 1.7, hemiS: 0xffc0a0, hemiG: 0x7a6070, hemiI: 0.8, fog: 0xffb895, dir: [0.9, 0.2, 0.3], stars: 0, exp: 1.05 },
};
let todFrom = null, todTo = TOD.morning, todT = 1, todDur = 1;
export function setTOD(name, dur = 0) { todFrom = currentTOD(); todTo = TOD[name]; todT = 0; todDur = Math.max(dur, 0.0001); }
let curTOD = null;
function currentTOD() { return curTOD ? { ...curTOD } : mixTOD(TOD.morning, TOD.morning, 1); }
function mixTOD(a, b, t) {
  const c = (x, y) => new THREE.Color(x).lerp(new THREE.Color(y), t);
  return { top: c(a.top, b.top), mid: c(a.mid, b.mid), bot: c(a.bot, b.bot), sun: c(a.sun, b.sun), hemiS: c(a.hemiS, b.hemiS), hemiG: c(a.hemiG, b.hemiG), fog: c(a.fog, b.fog),
    sunI: lerp(a.sunI, b.sunI, t), hemiI: lerp(a.hemiI, b.hemiI, t), stars: lerp(a.stars, b.stars, t), exp: lerp(a.exp, b.exp, t), dir: a.dir.map((v, i) => lerp(v, b.dir[i], t)) };
}
function applyTOD(dt) {
  if (todT < 1 || !curTOD) {
    todT = Math.min(1, todT + dt / todDur);
    const s = todT * todT * (3 - 2 * todT);
    curTOD = mixTOD(todFrom || todTo, todTo, todFrom ? s : 1);
    const u = skyMat.uniforms;
    u.top.value.copy(curTOD.top); u.mid.value.copy(curTOD.mid); u.bot.value.copy(curTOD.bot); u.sunC.value.copy(curTOD.sun); u.stars.value = curTOD.stars;
    sun.color.copy(curTOD.sun); sun.intensity = curTOD.sunI;
    hemi.color.copy(curTOD.hemiS); hemi.groundColor.copy(curTOD.hemiG); hemi.intensity = curTOD.hemiI;
    scene.fog.color.copy(curTOD.fog); renderer.toneMappingExposure = curTOD.exp;
    sunDir.set(...curTOD.dir).normalize(); u.sunP.value.copy(sunDir);
  }
}

// ---------------- materials helpers ----------------
export const M = (c, o = {}) => new THREE.MeshLambertMaterial({ color: c, ...o });
export function box(w, h, d, c, x, y, z, parent = scene, cast = true) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), typeof c === 'object' ? c : M(c));
  m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = true; parent.add(m); return m;
}
export function addCollider(x, z, hw, hd, tag) { const c = { x, z, hw, hd, tag }; G.colliders.push(c); return c; }

// ---------------- asset loading ----------------
const loader = new GLTFLoader();
export const ASSETS = {};
export async function loadAssets(list, onProgress) {
  let done = 0;
  await Promise.all(Object.entries(list).map(([k, url]) => new Promise((res, rej) => loader.load(url, g => { ASSETS[k] = g; done++; onProgress && onProgress(done / Object.keys(list).length); res(); }, undefined, rej))));
}

// ---------------- audio (procedural, tiny) ----------------
export const SFX = (() => {
  let ctx = null, master = null, waveGain = null;
  function init() {
    if (ctx) return; try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
    master = ctx.createGain(); master.gain.value = 0.7; master.connect(ctx.destination);
    // ocean waves: filtered noise with slow LFO
    const buf = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate); const d = buf.getChannelData(0); let last = 0;
    for (let i = 0; i < d.length; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; }
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700;
    waveGain = ctx.createGain(); waveGain.gain.value = 0.25;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.12; const lg = ctx.createGain(); lg.gain.value = 0.15; lfo.connect(lg); lg.connect(waveGain.gain); lfo.start();
    src.connect(lp); lp.connect(waveGain); waveGain.connect(master); src.start();
  }
  function noise(dur, freq, vol, type = 'lowpass', decay = 18) {
    if (!ctx) return; const n = Math.floor(ctx.sampleRate * dur); const b = ctx.createBuffer(1, n, ctx.sampleRate); const d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / n * decay / 4);
    const s = ctx.createBufferSource(); s.buffer = b; const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; const g = ctx.createGain(); g.gain.value = vol;
    s.connect(f); f.connect(g); g.connect(master); s.start();
  }
  function tone(f0, f1, dur, vol, type = 'sine') {
    if (!ctx) return; const o = ctx.createOscillator(); o.type = type; const g = ctx.createGain(); const t = ctx.currentTime;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(master); o.start(); o.stop(t + dur);
  }
  return {
    init,
    hit() { noise(0.12, 900, 0.9); tone(140, 50, 0.15, 0.6); },
    whoosh() { noise(0.18, 1800, 0.25, 'bandpass', 10); },
    step() { noise(0.05, 500, 0.05); },
    shot() { noise(0.25, 2500, 0.9, 'lowpass', 30); tone(90, 30, 0.2, 0.5, 'square'); },
    ui() { tone(660, 990, 0.08, 0.15, 'triangle'); },
    blip() { tone(520, 520, 0.03, 0.04, 'square'); },
    boom() { noise(1.2, 300, 1.2, 'lowpass', 8); tone(70, 25, 1, 0.8); },
    waves(v) { if (waveGain) waveGain.gain.value = v; },
    get ok() { return !!ctx; },
  };
})();
export function vibrate(ms) { try { if (window.Android) window.Android.vibrate(ms); else if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { } }

// ---------------- input ----------------
export const input = { mx: 0, my: 0, mag: 0, sprint: false, camDX: 0, camDY: 0, touchingCam: false, lastCamTouch: -10, punch: false, roll: false, act: false, keys: {} };
const joy = $('joy'), knob = $('knob');
let joyId = null, joyCX = 0, joyCY = 0, camId = null, camLX = 0, camLY = 0;
const JOY_R = 58;
function joyHome() { joy.style.left = '110px'; joy.style.top = (innerHeight - 110) + 'px'; }
joyHome(); addEventListener('resize', joyHome);
function isBtn(el) { return el && el.closest && el.closest('.b,#skip,#menu,#dlg'); }
addEventListener('touchstart', e => {
  SFX.init();
  for (const t of e.changedTouches) {
    if (isBtn(t.target)) continue;
    if (t.clientX < innerWidth * 0.42 && joyId === null && G.controls) {
      joyId = t.identifier; joyCX = t.clientX; joyCY = t.clientY; joy.style.left = joyCX + 'px'; joy.style.top = joyCY + 'px'; joy.classList.add('on');
    } else if (camId === null) { camId = t.identifier; camLX = t.clientX; camLY = t.clientY; input.touchingCam = true; }
  }
}, { passive: false });
addEventListener('touchmove', e => {
  e.preventDefault();
  for (const t of e.changedTouches) {
    if (t.identifier === joyId) {
      let dx = t.clientX - joyCX, dy = t.clientY - joyCY; const l = Math.hypot(dx, dy);
      if (l > JOY_R) { // drag the base along (GTA-style floating stick)
        joyCX += dx * (1 - JOY_R / l); joyCY += dy * (1 - JOY_R / l); dx *= JOY_R / l; dy *= JOY_R / l;
        joy.style.left = joyCX + 'px'; joy.style.top = joyCY + 'px';
      }
      knob.style.transform = `translate(${dx}px,${dy}px)`;
      input.mx = dx / JOY_R; input.my = dy / JOY_R;
    } else if (t.identifier === camId) {
      input.camDX += t.clientX - camLX; input.camDY += t.clientY - camLY; camLX = t.clientX; camLY = t.clientY; input.lastCamTouch = G.time;
    }
  }
}, { passive: false });
function tend(e) {
  for (const t of e.changedTouches) {
    if (t.identifier === joyId) { joyId = null; input.mx = input.my = 0; knob.style.transform = ''; joy.classList.remove('on'); joyHome(); }
    if (t.identifier === camId) { camId = null; input.touchingCam = false; input.lastCamTouch = G.time; }
  }
}
addEventListener('touchend', tend); addEventListener('touchcancel', tend);
function holdBtn(id, onDown, onUp) {
  const el = $(id);
  el.addEventListener('touchstart', e => { e.preventDefault(); e.stopPropagation(); SFX.init(); el.classList.add('dn'); onDown && onDown(); }, { passive: false });
  el.addEventListener('touchend', e => { e.preventDefault(); el.classList.remove('dn'); onUp && onUp(); });
  el.addEventListener('mousedown', () => { SFX.init(); onDown && onDown(); }); el.addEventListener('mouseup', () => onUp && onUp());
}
holdBtn('bPunch', () => input.punch = true);
holdBtn('bRoll', () => input.roll = true);
holdBtn('bSprint', () => input.sprint = true, () => input.sprint = false);
holdBtn('bAct', () => input.act = true);
// keyboard + mouse (desktop testing)
addEventListener('keydown', e => { input.keys[e.code] = true; SFX.init(); if (e.code === 'KeyJ' || e.code === 'Space') input.punch = true; if (e.code === 'KeyK') input.roll = true; if (e.code === 'KeyE') input.act = true; });
addEventListener('keyup', e => { input.keys[e.code] = false; });
let mDown = false; canvas.addEventListener('mousedown', e => { mDown = true; camLX = e.clientX; camLY = e.clientY; });
addEventListener('mouseup', () => mDown = false);
addEventListener('mousemove', e => { if (mDown) { input.camDX += e.clientX - camLX; input.camDY += e.clientY - camLY; camLX = e.clientX; camLY = e.clientY; input.lastCamTouch = G.time; } });
export function readMove() {
  const k = input.keys; let x = input.mx, y = input.my;
  const kx = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0), ky = (k.KeyS || k.ArrowDown ? 1 : 0) - (k.KeyW || k.ArrowUp ? 1 : 0);
  if (kx || ky) { x = kx; y = ky; }
  const m = Math.min(1, Math.hypot(x, y));
  return { x, y, m, sprint: input.sprint || k.ShiftLeft };
}

// ---------------- camera rig ----------------
export const cam = {
  yaw: 0, pitch: 0.32, dist: 5.6, targetDist: 5.6, height: 1.55,
  pos: new THREE.Vector3(), look: new THREE.Vector3(), mode: 'follow', shake: 0,
  scripted: null, // {from,to,lookFrom,lookTo,t,dur}
};
const _v = new THREE.Vector3(), _w = new THREE.Vector3();
export function camShot(pos, look, dur = 0) {
  cam.mode = 'shot';
  if (dur <= 0) { cam.pos.copy(pos); cam.look.copy(look); cam.scripted = null; }
  else cam.scripted = { from: cam.pos.clone(), to: pos.clone(), lf: cam.look.clone(), lt: look.clone(), t: 0, dur };
}
export function camFollow(snap = false) {
  cam.mode = 'follow';
  if (snap && G.player) { cam.yaw = G.player.root.rotation.y + Math.PI; }
}
export function shake(a) { cam.shake = Math.max(cam.shake, a); }
function updateCamera(dt) {
  if (cam.mode === 'follow' && G.player) {
    const p = G.player.root.position;
    cam.yaw -= input.camDX * 0.0065; cam.pitch = clamp(cam.pitch + input.camDY * 0.0045, -0.15, 1.1);
    // GTA-style auto recenter behind player while moving
    const moving = G.player.speed > 1.2;
    if (moving && G.time - input.lastCamTouch > 1.6 && !input.touchingCam) {
      const behind = G.player.root.rotation.y + Math.PI;
      cam.yaw = angLerp(cam.yaw, behind, 1 - Math.exp(-1.4 * dt));
      cam.pitch = damp(cam.pitch, 0.3, 1.2, dt);
    }
    cam.targetDist = G.player.speed > 6 ? 6.6 : 5.6;
    cam.dist = damp(cam.dist, cam.targetDist, 2, dt);
    _v.set(Math.sin(cam.yaw) * Math.cos(cam.pitch), Math.sin(cam.pitch), Math.cos(cam.yaw) * Math.cos(cam.pitch)).multiplyScalar(cam.dist);
    _w.set(p.x, p.y + cam.height, p.z);
    // keep the camera out of walls: march from the player towards the desired spot
    let free = cam.dist;
    for (let s = 0.4; s <= cam.dist; s += 0.25) {
      const px = _w.x + _v.x * s / cam.dist, py = _w.y + _v.y * s / cam.dist, pz = _w.z + _v.z * s / cam.dist;
      if (py < 3.3 && G.colliders.some(k => k.hw > 0.3 && Math.abs(px - k.x) < k.hw + 0.15 && Math.abs(pz - k.z) < k.hd + 0.15)) { free = Math.max(0.8, s - 0.3); break; }
    }
    cam.free = damp(cam.free || cam.dist, free, free < (cam.free || 0) ? 25 : 3, dt);
    const desired = _w.clone().addScaledVector(_v, cam.free / cam.dist); desired.y = Math.max(desired.y, 0.6);
    cam.pos.lerp(desired, 1 - Math.exp(-12 * dt));
    cam.look.lerp(_w, 1 - Math.exp(-16 * dt));
  } else if (cam.scripted) {
    const s = cam.scripted; s.t = Math.min(1, s.t + dt / s.dur); const e = s.t * s.t * (3 - 2 * s.t);
    cam.pos.lerpVectors(s.from, s.to, e); cam.look.lerpVectors(s.lf, s.lt, e);
    if (s.t >= 1) cam.scripted = null;
  }
  input.camDX = input.camDY = 0;
  camera.position.copy(cam.pos);
  if (cam.shake > 0) { camera.position.x += rand(-1, 1) * cam.shake; camera.position.y += rand(-1, 1) * cam.shake; cam.shake = Math.max(0, cam.shake - dt * 1.8); }
  camera.lookAt(cam.look);
}

// ---------------- characters ----------------
const CHAR_H = 1.8;
const scaleCache = {};
export class Char {
  constructor(type, opts = {}) {
    const g = ASSETS[type];
    this.root = new THREE.Group();
    this.model = SkeletonUtils.clone(g.scene);
    this.model.scale.setScalar(opts.scale || 1); // Quaternius modular characters are ~1.82m natively
    this.model.traverse(o => {
      if (o.isMesh) {
        o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false;
        const src = o.material; const m = new THREE.MeshLambertMaterial({ color: src.color.clone(), map: src.map || null });
        if (opts.tint && opts.tint[src.name] !== undefined) m.color.set(opts.tint[src.name]);
        m.userData.name = src.name; o.material = m;
      }
      if (o.isBone) { this.bones = this.bones || {}; this.bones[o.name] = o; }
    });
    this.root.add(this.model); scene.add(this.root);
    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = {};
    for (const clip of g.animations) this.actions[clip.name] = this.mixer.clipAction(clip);
    for (const n of ['Punch_Left', 'Punch_Right', 'Kick_Right', 'Kick_Left', 'Roll', 'HitRecieve', 'HitRecieve_2', 'Death', 'Interact', 'Wave', 'Gun_Shoot', 'Sword_Slash']) {
      const a = this.actions[n]; if (a) { a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true; }
    }
    this.name = opts.name || type; this.team = opts.team || 'npc';
    this.hp = this.maxHp = opts.hp || 100; this.dmg = opts.dmg || 12;
    this.speed = 0; this.vel = new THREE.Vector3(); this.facing = 0;
    this.state = 'idle'; this.stateT = 0; this.locked = 0; this.cur = null; this.loco = 'Idle';
    this.radius = 0.38; this.dead = false; this.ai = opts.ai || null; this.attackCd = rand(0.5, 1.5);
    this.walkSpeed = opts.walkSpeed || 1.7; this.runSpeed = opts.runSpeed || 4.6;
    this.pose = opts.pose || null; this.target = null; this.goal = null; this.goalCb = null;
    this.play('Idle', 0);
    this.mixer.update(rand(0, 2));
    G.chars.push(this);
  }
  get pos() { return this.root.position; }
  play(name, fade = 0.2, speed = 1) {
    const a = this.actions[name]; if (!a) return null;
    if (this.cur === a && a.loop !== THREE.LoopOnce) { a.timeScale = speed; return a; }
    a.reset(); a.timeScale = speed; a.enabled = true; a.setEffectiveWeight(1);
    if (this.cur && fade > 0) a.crossFadeFrom(this.cur, fade, false); else if (this.cur) this.cur.stop();
    a.play(); this.cur = a; return a;
  }
  oneShot(name, dur, speed = 1) { const a = this.play(name, 0.1, speed); this.locked = dur; this.loco = null; return a; }
  face(x, z, t = 1) { const a = Math.atan2(x - this.pos.x, z - this.pos.z); this.root.rotation.y = angLerp(this.root.rotation.y, a, t); }
  dist(o) { const p = o.pos || o; return Math.hypot(p.x - this.pos.x, p.z - this.pos.z); }
  moveTo(x, z, run = false) { if (G.skip) { this.pos.x = x; this.pos.z = z; return Promise.resolve(); } return new Promise(r => { this.goal = new THREE.Vector3(x, 0, z); this.goalRun = run; this.goalCb = r; }); }
  setLoco(spd) {
    let n = this.weapon === 'gun' ? (this.aiming ? 'Idle_Gun_Pointing' : 'Idle_Gun') : 'Idle', ts = 1;
    if (this.aiming && spd > 0.25) { n = 'Walk'; ts = 0.8; }
    else if (spd > 3.2) { n = 'Run'; ts = clamp(spd / 4.8, 0.8, 1.35); } else if (spd > 0.25) { n = 'Walk'; ts = clamp(spd / 1.6, 0.6, 1.4); }
    if (n !== this.loco || !this.cur || this.cur.getClip().name !== n) { this.play(n, 0.22, ts); this.loco = n; }
    else if (this.cur) this.cur.timeScale = ts;
  }
  hurt(dmg, from) {
    if (this.dead || this.iframes > 0) return false;
    this.hp -= dmg;
    if (from) { const dx = this.pos.x - from.pos.x, dz = this.pos.z - from.pos.z, l = Math.hypot(dx, dz) || 1; this.vel.x += dx / l * 4.5; this.vel.z += dz / l * 4.5; this.face(from.pos.x, from.pos.z); }
    flash(this);
    if (this.hp <= 0) { this.die(); }
    else { this.oneShot(Math.random() < 0.5 ? 'HitRecieve' : 'HitRecieve_2', 0.45, 1.3); }
    return true;
  }
  die(slow = false) { if (this.dead) return; this.dead = true; this.hp = 0; this.oneShot('Death', 999, slow ? 0.55 : 1); this.ai = null; this.goal = null; }
  remove() { scene.remove(this.root); G.chars.splice(G.chars.indexOf(this), 1); }
  update(dt) {
    this.stateT += dt; if (this.iframes > 0) this.iframes -= dt;
    if (this.locked > 0) { this.locked -= dt; if (this.locked <= 0 && !this.dead) { this.loco = null; } }
    // goal walking (scripted / followers)
    if (!this.dead && this.locked <= 0 && (this !== G.player || this.goal)) {
      let want = null;
      if (this.goal) {
        const d = this.dist(this.goal);
        if (d < 0.35) { this.goal = null; const cb = this.goalCb; this.goalCb = null; cb && cb(); }
        else want = { x: this.goal.x, z: this.goal.z, spd: this.goalRun ? this.runSpeed : this.walkSpeed };
      } else if (this.ai) want = this.ai(this, dt);
      if (want) {
        const dx = want.x - this.pos.x, dz = want.z - this.pos.z, l = Math.hypot(dx, dz);
        const sp = want.spd * clamp(l / 0.6, 0, 1);
        this.speed = damp(this.speed, sp, 8, dt);
        if (l > 0.05) { this.vel.x = damp(this.vel.x, dx / l * this.speed, 10, dt); this.vel.z = damp(this.vel.z, dz / l * this.speed, 10, dt); this.root.rotation.y = angLerp(this.root.rotation.y, Math.atan2(dx, dz), 1 - Math.exp(-10 * dt)); }
      } else { this.speed = damp(this.speed, 0, 10, dt); this.vel.x = damp(this.vel.x, 0, 8, dt); this.vel.z = damp(this.vel.z, 0, 8, dt); }
      if (!this.pose) this.setLoco(this.speed);
    }
    if (this.locked > 0 || this.dead) { this.vel.x = damp(this.vel.x, 0, 6, dt); this.vel.z = damp(this.vel.z, 0, 6, dt); }
    this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt;
    this.mixer.update(dt);
    if (this.pose) this.pose(this, dt);
  }
}
function flash(c) {
  c.model.traverse(o => { if (o.isMesh) o.material.emissive && o.material.emissive.setRGB(0.9, 0.2, 0.2); });
  setTimeout(() => c.model.traverse(o => { if (o.isMesh) o.material.emissive && o.material.emissive.setRGB(0, 0, 0); }), 90);
}
// sitting pose override (applied after animation)
export function sitPose(c) {
  const b = c.bones; if (!b) return;
  b.UpperLegL.rotateX(1.4); b.UpperLegR.rotateX(1.4); b.LowerLegL.rotateX(-1.4); b.LowerLegR.rotateX(-1.4);
}
export function attachToBone(c, boneName, obj) { const b = c.bones[boneName]; if (b) { b.add(obj); } return obj; }

// ---------------- collisions ----------------
function collide(c) {
  for (const k of G.colliders) {
    const dx = c.pos.x - k.x, dz = c.pos.z - k.z, ox = k.hw + c.radius - Math.abs(dx), oz = k.hd + c.radius - Math.abs(dz);
    if (ox > 0 && oz > 0) { if (ox < oz) c.pos.x += Math.sign(dx) * ox; else c.pos.z += Math.sign(dz) * oz; }
  }
}
function separate() {
  const cs = G.chars;
  for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
    const a = cs[i], b = cs[j]; if (a.dead || b.dead || a.ghost || b.ghost) continue;
    const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d = Math.hypot(dx, dz), m = a.radius + b.radius;
    if (d < m && d > 0.0001) { const p = (m - d) / 2, nx = dx / d, nz = dz / d; a.pos.x -= nx * p; a.pos.z -= nz * p; b.pos.x += nx * p; b.pos.z += nz * p; }
  }
}
export const bounds = { minX: -80, maxX: 150, minZ: -9, maxZ: 40 };

// ---------------- player controller + combat ----------------
const _fwd = new THREE.Vector3();
let combo = 0, comboT = 0;
export function updatePlayer(dt) {
  const p = G.player; if (!p || p.dead) return;
  if (p.goal || p.pose) { input.punch = input.roll = false; return; }
  const mv = G.controls ? readMove() : { x: 0, y: 0, m: 0, sprint: false };
  if (p.locked <= 0) {
    if (mv.m > 0.08) {
      const ang = Math.atan2(mv.x, mv.y) + cam.yaw; // camera-relative
      const target = p.aiming ? 1.6 : mv.sprint ? 7.2 : mv.m > 0.65 ? 4.6 : 1.8 * (mv.m / 0.65) + 0.4;
      p.speed = damp(p.speed, target, mv.sprint ? 5 : 7, dt);
      p.root.rotation.y = angLerp(p.root.rotation.y, ang, 1 - Math.exp(-12 * dt));
      _fwd.set(Math.sin(p.root.rotation.y), 0, Math.cos(p.root.rotation.y));
      p.vel.x = damp(p.vel.x, _fwd.x * p.speed, 12, dt); p.vel.z = damp(p.vel.z, _fwd.z * p.speed, 12, dt);
    } else { p.speed = damp(p.speed, 0, 9, dt); p.vel.x = damp(p.vel.x, 0, 10, dt); p.vel.z = damp(p.vel.z, 0, 10, dt); }
    p.setLoco(p.speed);
    if (p.speed > 3 && Math.random() < dt * p.speed * 0.6) SFX.step();
  }
  comboT -= dt; if (comboT < 0) combo = 0;
  if (input.roll && p.locked <= 0.15 && G.controls) {
    const dir = mv.m > 0.1 ? Math.atan2(mv.x, mv.y) + cam.yaw : p.root.rotation.y; p.root.rotation.y = dir;
    p.oneShot('Roll', 0.62, 1.35); p.iframes = 0.5; p.vel.set(Math.sin(dir) * 7, 0, Math.cos(dir) * 7); SFX.whoosh();
  } else if (input.punch && p.locked <= 0.12 && G.controls && G.weaponAttack && G.weaponAttack(p)) {
    // handled by equipped weapon
  } else if (input.punch && p.locked <= 0.12 && G.controls) {
    // auto-target nearest enemy in front-ish
    let best = null, bd = 3.2;
    for (const c of G.chars) if (c.team === 'enemy' && !c.dead) { const d = p.dist(c); if (d < bd) { bd = d; best = c; } }
    if (best) p.root.rotation.y = Math.atan2(best.pos.x - p.pos.x, best.pos.z - p.pos.z);
    const moves = ['Punch_Left', 'Punch_Right', 'Kick_Right'];
    const mvName = moves[combo % 3]; const heavy = combo % 3 === 2;
    p.oneShot(mvName, heavy ? 0.62 : 0.42, heavy ? 1.25 : 1.55); combo++; comboT = 0.9; SFX.whoosh();
    _fwd.set(Math.sin(p.root.rotation.y), 0, Math.cos(p.root.rotation.y));
    p.vel.x += _fwd.x * 2.2; p.vel.z += _fwd.z * 2.2;
    const delay = heavy ? 0.24 : 0.14;
    G.timers.push({ t: delay, r: () => strike(p, heavy ? p.dmg * 1.8 : p.dmg, heavy ? 1.7 : 1.45, heavy) });
  }
  input.punch = input.roll = false;
}
export function strike(att, dmg, range, heavy) {
  if (att.dead) return;
  const fx = Math.sin(att.root.rotation.y), fz = Math.cos(att.root.rotation.y);
  let hitAny = false;
  for (const c of G.chars) {
    if (c === att || c.dead) continue;
    const foe = att.team === 'enemy' ? (c.team === 'player' || c.team === 'ally') : c.team === 'enemy';
    if (!foe) continue;
    const dx = c.pos.x - att.pos.x, dz = c.pos.z - att.pos.z, d = Math.hypot(dx, dz);
    if (d < range && (dx * fx + dz * fz) / (d || 1) > 0.2) { if (c.hurt(dmg, att)) { hitAny = true; if (heavy) { c.vel.x += fx * 4; c.vel.z += fz * 4; } } }
  }
  if (hitAny) {
    SFX.hit();
    if (att === G.player || G.player && G.chars.some(c => c === G.player && c.dist(att) < 3)) { G.hitstop = heavy ? 0.09 : 0.055; shake(heavy ? 0.16 : 0.08); }
    if (att === G.player) vibrate(heavy ? 45 : 25);
    if (att.team === 'enemy' && G.player && G.chars.indexOf(G.player) >= 0 && att.target === G.player) vibrate(60);
    hudHP();
  }
}
// brawler AI used by enemies and allies
export function brawlerAI(self, dt) {
  const foes = G.chars.filter(c => !c.dead && (self.team === 'enemy' ? (c.team === 'player' || c.team === 'ally') : c.team === 'enemy'));
  if (!foes.length) return self.home ? { x: self.home.x, z: self.home.z, spd: self.walkSpeed } : null;
  if (!self.target || self.target.dead || Math.random() < dt * 0.3) { foes.sort((a, b) => self.dist(a) - self.dist(b)); self.target = foes[Math.random() < 0.8 ? 0 : Math.floor(Math.random() * foes.length)]; }
  const t = self.target, d = self.dist(t);
  self.attackCd -= dt;
  if (d < 1.35) {
    self.face(t.pos.x, t.pos.z, 1 - Math.exp(-10 * dt));
    if (self.attackCd <= 0) {
      self.attackCd = self.team === 'enemy' ? rand(1.3, 2.4) : rand(0.8, 1.6);
      const n = Math.random() < 0.5 ? 'Punch_Left' : 'Punch_Right';
      self.oneShot(n, 0.55, 1.1); // slower = telegraphed
      G.timers.push({ t: 0.26, r: () => strike(self, self.dmg, 1.5, false) });
    }
    return null;
  }
  // circle a little instead of dog-piling
  const side = (self.uid || 0) % 2 ? 1 : -1, ang = Math.atan2(self.pos.x - t.pos.x, self.pos.z - t.pos.z) + side * 0.25;
  return { x: t.pos.x + Math.sin(ang) * 1.1, z: t.pos.z + Math.cos(ang) * 1.1, spd: d > 5 ? self.runSpeed : self.walkSpeed * 1.4 };
}
export function hudHP() { const p = G.player; if (p) $('hpfill').style.width = Math.max(0, p.hp / p.maxHp * 100) + '%'; }

// ---------------- UI helpers ----------------
export const ui = {
  objective(t, small = 'GÖREV') { const o = $('obj'); if (!t) { o.classList.remove('on'); return; } o.innerHTML = `<small>${small}</small>${t}`; o.classList.add('on'); SFX.ui(); },
  hint(t, dur = 3) { const h = $('hint'); h.textContent = t; h.classList.add('on'); clearTimeout(h._t); h._t = setTimeout(() => h.classList.remove('on'), dur * 1000); },
  bars(on) { $('bars').classList.toggle('on', on); $('btns').classList.toggle('off', on); $('joy').classList.toggle('hide', on); G.controls = !on; },
  fade(to, dur = 0.8) { const f = $('fade'); f.style.transition = `opacity ${dur}s`; f.style.opacity = to; return wait(dur); },
  async loc(big, small, dur = 3) { const l = $('loc'); l.innerHTML = `<small>${small}</small>${big}`; l.style.opacity = 1; await wait(dur); l.style.opacity = 0; },
  hp(on) { $('hpbar').classList.toggle('on', on); hudHP(); },
  act(label, cb) { const b = $('bAct'); if (!label) { b.classList.remove('on'); G.actCb = null; return; } b.textContent = label; b.classList.add('on'); G.actCb = cb; },
  skippable: null,
};
let dlgResolve = null, typing = null;
export function skipMode(on) { const s = $('skip'); s.style.display = on ? 'block' : 'none'; if (!on) G.skip = false; }
$('skip').addEventListener('touchstart', e => { e.preventDefault(); e.stopPropagation(); doSkip(); }, { passive: false });
$('skip').addEventListener('click', () => doSkip());
function doSkip() { G.skip = true; for (const c of G.chars) if (c.goal) { c.pos.x = c.goal.x; c.pos.z = c.goal.z; c.goal = null; const cb = c.goalCb; c.goalCb = null; cb && cb(); } $('skip').style.display = 'none'; for (const t of G.timers.slice()) if (t.skippable) { G.timers.splice(G.timers.indexOf(t), 1); t.r(); } if (dlgResolve) { if (typing) { clearInterval(typing); typing = null; } $('dlg').classList.remove('on'); const r = dlgResolve; dlgResolve = null; r(); } }
export function say(who, en, tr, opts = {}) {
  return new Promise(res => {
    const d = $('dlg'); $('who').textContent = who; $('tr').textContent = tr || ''; const E = $('en'); E.textContent = '';
    d.classList.add('on'); let i = 0; const full = en;
    clearInterval(typing);
    typing = setInterval(() => { i += 2; E.textContent = full.slice(0, i); if (i % 6 === 0) SFX.blip(); if (i >= full.length) { clearInterval(typing); typing = null; } }, 22);
    dlgResolve = () => { if (typing) { clearInterval(typing); typing = null; E.textContent = full; return; } d.classList.remove('on'); dlgResolve = null; res(); };
    if (G.skip) { clearInterval(typing); typing = null; d.classList.remove('on'); dlgResolve = null; return res(); }
    if (opts.auto) G.timers.push({ t: opts.auto, r: () => { if (dlgResolve) { if (typing) { clearInterval(typing); typing = null; } dlgResolve(); } } });
  });
}
$('dlg').addEventListener('touchstart', e => { e.preventDefault(); dlgResolve && dlgResolve(); }, { passive: false });
$('dlg').addEventListener('click', () => dlgResolve && dlgResolve());
addEventListener('keydown', e => { if ((e.code === 'Enter' || e.code === 'KeyF') && dlgResolve) dlgResolve(); });

// ---------------- dynamic resolution + fps ----------------
let fN = 0, fT = 0, lowT = 0, highT = 0;
function perf(raw) {
  fN++; fT += raw;
  if (fT >= 0.5) {
    const fps = Math.round(fN / fT); const e = $('fps'); e.textContent = `${fps} FPS · ${quality.toFixed(2)}x`; e.style.color = fps >= 50 ? '#7f7' : fps >= 30 ? '#ff7' : '#f77';
    if (fps < 48) { lowT += fT; highT = 0; } else if (fps >= 58) { highT += fT; lowT = 0; } else { lowT = highT = 0; }
    if (lowT > 1.5 && quality > 0.75) { quality = Math.max(0.75, quality - 0.15); renderer.setPixelRatio(quality); renderer.setSize(innerWidth, innerHeight, false); lowT = 0; }
    if (highT > 6 && quality < Math.min(DPR, 1.6)) { quality = Math.min(Math.min(DPR, 1.6), quality + 0.1); renderer.setPixelRatio(quality); renderer.setSize(innerWidth, innerHeight, false); highT = 0; }
    fN = 0; fT = 0;
  }
}

// ---------------- main loop ----------------
const clock = new THREE.Clock();
let uid = 0;
export function start() {
  renderer.setAnimationLoop(() => {
    const raw = Math.min(clock.getDelta(), 0.1); perf(raw);
    let dt = Math.min(raw, 0.05) * G.slowmo;
    if (G.hitstop > 0) { G.hitstop -= raw; dt *= 0.05; }
    G.time += dt;
    // timers
    for (let i = G.timers.length - 1; i >= 0; i--) { const t = G.timers[i]; t.t -= dt; if (t.t <= 0) { G.timers.splice(i, 1); t.r(); } }
    applyTOD(raw);
    if (input.act && G.actCb) { const cb = G.actCb; ui.act(null); cb(); } input.act = false;
    updatePlayer(dt);
    for (const c of G.chars) { if (c.uid === undefined) c.uid = uid++; c.update(dt); }
    separate();
    for (const c of G.chars) { if (c.dead && c.ghost) continue; collide(c); c.pos.x = clamp(c.pos.x, bounds.minX, bounds.maxX); c.pos.z = clamp(c.pos.z, bounds.minZ, bounds.maxZ); }
    for (const u of G.updaters) u(dt, raw);
    updateCamera(raw);
    // shadow camera follows the view target
    const f = cam.look; sun.target.position.set(Math.round(f.x), 0, Math.round(f.z)); sun.position.copy(sun.target.position).addScaledVector(sunDir, 60);
    sky.position.copy(camera.position);
    renderer.render(scene, camera);
  });
}
