// Schedule-1 style hotbar inventory + weapons (GTA SA style lock-on for guns)
import * as THREE from 'three';
import { G, $, SFX, vibrate, shake, strike, rand, scene, input, ui, camera } from './engine.js';
import { makeBat, makeGun, flashAt, tracer } from './world.js';

export const ITEMS = {
  bat: { name: 'Beyzbol Sopası', icon: '🏏', kind: 'melee', make: makeBat },
  gun: { name: 'Tabanca', icon: '🔫', kind: 'gun', make: makeGun, ammo: 24 },
  beer: { name: 'Bira', icon: '🍺', kind: 'use' },
  glasses: { name: "Tony'nin Gözlüğü", icon: '🕶️', kind: 'keep' },
};

const N = 7;
export const inv = { slots: Array(N).fill(null), sel: -1 };
const bar = document.createElement('div'); bar.id = 'hotbar'; $('ui').appendChild(bar);
const css = document.createElement('style'); css.textContent = `
#hotbar{position:absolute;left:50%;bottom:10px;transform:translateX(-50%);display:flex;gap:5px;pointer-events:auto;z-index:4;transition:opacity .3s}
#hotbar.off{opacity:0;pointer-events:none}
#hotbar .s{width:48px;height:48px;border-radius:9px;background:rgba(15,18,30,.55);border:2px solid rgba(255,255,255,.25);position:relative;display:flex;align-items:center;justify-content:center;font-size:24px}
#hotbar .s.on{border-color:#ffb627;background:rgba(255,182,39,.28);transform:translateY(-4px)}
#hotbar .s i{position:absolute;left:4px;top:1px;font:700 10px monospace;color:rgba(255,255,255,.6);font-style:normal}
#hotbar .s b{position:absolute;right:3px;bottom:1px;font:700 10px monospace;color:#ffe1a8}
#hotbar .s.new{animation:pop .5s 3}
@keyframes pop{50%{transform:scale(1.18)}}
#itemname{position:absolute;left:50%;bottom:66px;transform:translateX(-50%);font-weight:900;font-size:13px;text-shadow:0 1px 3px #000;opacity:0;transition:opacity .3s}
#btns #bAim{width:64px;height:64px;right:calc(132px + env(safe-area-inset-right));bottom:186px;font-size:24px;display:none}
#reticle{position:absolute;width:44px;height:44px;margin:-22px 0 0 -22px;border:3px solid #ff4d4d;border-radius:50%;display:none;box-shadow:0 0 8px #ff4d4d;transition:width .1s,height .1s}
#reticle.green{border-color:#7f7;box-shadow:0 0 8px #7f7}`;
document.head.appendChild(css);
const nameEl = document.createElement('div'); nameEl.id = 'itemname'; $('ui').appendChild(nameEl);
const ret = document.createElement('div'); ret.id = 'reticle'; $('ui').appendChild(ret);
const aimB = document.createElement('div'); aimB.className = 'b'; aimB.id = 'bAim'; aimB.textContent = '🎯'; $('btns').appendChild(aimB);
aimB.addEventListener('touchstart', e => { e.preventDefault(); e.stopPropagation(); aimB.classList.add('dn'); input.aim = true; }, { passive: false });
aimB.addEventListener('touchend', e => { e.preventDefault(); aimB.classList.remove('dn'); input.aim = false; });
addEventListener('keydown', e => { if (e.code === 'KeyQ') input.aim = true; const n = +e.key; if (n >= 1 && n <= 7) select(n - 1); });
addEventListener('keyup', e => { if (e.code === 'KeyQ') input.aim = false; });

function render() {
  bar.innerHTML = inv.slots.map((s, i) => `<div class="s ${inv.sel === i ? 'on' : ''} ${s && s.isNew ? 'new' : ''}" data-i="${i}"><i>${i + 1}</i>${s ? ITEMS[s.id].icon : ''}${s && s.count > 1 ? `<b>${s.count}</b>` : s && s.ammo !== undefined ? `<b>${s.ammo}</b>` : ''}</div>`).join('');
  bar.querySelectorAll('.s').forEach(el => {
    const f = e => { e.preventDefault(); e.stopPropagation(); SFX.init(); select(+el.dataset.i); };
    el.addEventListener('touchstart', f, { passive: false }); el.addEventListener('mousedown', f);
  });
  inv.slots.forEach(s => s && (s.isNew = false));
}
export function give(id, extra = {}) {
  const i = inv.slots.findIndex(s => !s); if (i < 0) return false;
  inv.slots[i] = { id, isNew: true, ...(ITEMS[id].ammo ? { ammo: ITEMS[id].ammo } : {}), ...extra };
  render(); SFX.ui(); vibrate(20); return i;
}
export function hasItem(id) { return inv.slots.some(s => s && s.id === id); }
let held = null;
export function select(i) {
  const p = G.player; if (!p) return;
  if (inv.sel === i || !inv.slots[i]) i = -1; // tapping the active or an empty slot = empty hands
  inv.sel = i;
  if (held) { held.parent && held.parent.remove(held); held = null; }
  p.weapon = null;
  const s = inv.slots[i];
  if (s) {
    const it = ITEMS[s.id];
    if (it.make) {
      held = it.make(); const b = p.bones['WristR'];
      // bones are scaled by the model scale; compensate so props keep real size
      const k = 1 / p.model.scale.x; held.scale.setScalar(k);
      if (it.kind === 'melee') { held.position.set(0, 0.08 * k, 0); held.rotation.set(Math.PI / 2, 0, 0); }
      else { held.position.set(0, 0.08 * k, 0.05 * k); held.rotation.set(Math.PI / 2, 0, 0); }
      b.add(held);
    }
    if (it.kind === 'melee' || it.kind === 'gun') p.weapon = it.kind;
    nameEl.textContent = it.name; nameEl.style.opacity = 1; clearTimeout(nameEl._t); nameEl._t = setTimeout(() => nameEl.style.opacity = 0, 1300);
  }
  aimB.style.display = p.weapon === 'gun' ? 'flex' : 'none';
  p.loco = null; render(); SFX.ui();
}
export function current() { return inv.sel >= 0 ? inv.slots[inv.sel] : null; }
export function showHotbar(on) { bar.classList.toggle('off', !on); }
render();

// ---------- weapon attacks (called by engine when attack pressed) ----------
let lockT = null;
export function nearestEnemy(p, range, cone = -1) {
  let best = null, bd = range; const fx = Math.sin(p.root.rotation.y), fz = Math.cos(p.root.rotation.y);
  for (const c of G.chars) if (c.team === 'enemy' && !c.dead) { const dx = c.pos.x - p.pos.x, dz = c.pos.z - p.pos.z, d = Math.hypot(dx, dz); if (d < bd && (dx * fx + dz * fz) / d > cone) { bd = d; best = c; } }
  return best;
}
export function weaponAttack(p) {
  const s = current(); if (!s) return false; const it = ITEMS[s.id];
  if (it.kind === 'melee') {
    const t = nearestEnemy(p, 3.4); if (t) p.root.rotation.y = Math.atan2(t.pos.x - p.pos.x, t.pos.z - p.pos.z);
    p.oneShot('Sword_Slash', 0.62, 1.45); SFX.whoosh();
    p.vel.x += Math.sin(p.root.rotation.y) * 2; p.vel.z += Math.cos(p.root.rotation.y) * 2;
    G.timers.push({ t: 0.2, r: () => strike(p, p.dmg * 2.2, 2.1, true) });
    return true;
  }
  if (it.kind === 'gun') {
    if (s.ammo <= 0) { ui.hint('Mermi bitti! Sopaya geç (slot)', 1.5); SFX.blip(); return true; }
    const t = lockT || nearestEnemy(p, 18, 0.5);
    if (t) p.root.rotation.y = Math.atan2(t.pos.x - p.pos.x, t.pos.z - p.pos.z);
    p.oneShot('Gun_Shoot', 0.32, 1.6); s.ammo--; render();
    shoot(p, t, lockT ? 0.85 : 0.55, 34);
    return true;
  }
  return false;
}
const _a = new THREE.Vector3(), _b = new THREE.Vector3();
export function shoot(from, target, acc, dmg) {
  SFX.shot(); if (from === G.player) { vibrate(30); shake(0.06); }
  const fx = Math.sin(from.root.rotation.y), fz = Math.cos(from.root.rotation.y);
  _a.set(from.pos.x + fx * 0.6, 1.35, from.pos.z + fz * 0.6); flashAt(_a);
  if (target && !target.dead && Math.random() < acc) {
    _b.set(target.pos.x, 1.2, target.pos.z); tracer(_a.clone(), _b.clone()); target.hurt(dmg, from);
    if (from === G.player) { G.hitstop = 0.04; SFX.hit(); }
  } else { _b.set(_a.x + fx * 20 + rand(-2, 2), 1.2 + rand(-.5, .5), _a.z + fz * 20 + rand(-2, 2)); tracer(_a.clone(), _b.clone()); }
}
// lock-on update (hold 🎯 like GTA SA target button)
const _p = new THREE.Vector3();
G.updaters.push(dt => {
  const p = G.player; if (!p) return;
  if (input.aim && p.weapon === 'gun' && G.controls) {
    if (!lockT || lockT.dead || p.dist(lockT) > 22) lockT = nearestEnemy(p, 22);
    p.aiming = !!lockT;
    if (lockT) {
      p.root.rotation.y = Math.atan2(lockT.pos.x - p.pos.x, lockT.pos.z - p.pos.z);
      _p.set(lockT.pos.x, 1.2, lockT.pos.z).project(camera);
      ret.style.display = 'block'; ret.style.left = ((_p.x + 1) / 2 * innerWidth) + 'px'; ret.style.top = ((1 - _p.y) / 2 * innerHeight) + 'px';
      ret.className = lockT.hp / lockT.maxHp > 0.5 ? 'green' : '';
    } else ret.style.display = 'none';
  } else { lockT = null; p.aiming = false; ret.style.display = 'none'; }
});
