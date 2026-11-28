// Schedule-1 style hotbar inventory + weapons (bat swings, GTA-style lock-on pistol)
import * as THREE from 'three';
import { G, $, rand, after, vibrate } from './core.js';
import { camera } from './gfx.js';
import { SFX, shake, strike, input, ui, cam, nearestFoe, lungeAt, attach } from './engine.js';
import { makeBat, makeGun } from './world.js';
import * as FX from './fx.js';

export const ITEMS = {
  bat: { name: 'Baseball Bat', icon: '🏏', kind: 'melee', make: makeBat },
  gun: { name: 'Pistol', icon: '🔫', kind: 'gun', make: makeGun, ammo: 24 },
  beer: { name: 'Beer', icon: '🍺', kind: 'use' },
  glasses: { name: "Tony's Shades", icon: '🕶️', kind: 'keep' },
};
// how each weapon sits in the right hand (bone-local): tuned by eye against the Idle_Sword / Idle_Gun poses
export const GRIP = {
  melee: { pos: [0, 0.07, 0.02], rot: [0, 0, 1.8] },
  gun: { pos: [0, 0.09, 0.03], rot: [0, 0, Math.PI / 2] },
};
window.GRIP = GRIP;
const N = 7;
export const inv = { slots: Array(N).fill(null), sel: -1 };
const bar = $('hotbar'), nameEl = $('itemname'), ret = $('reticle'), aimB = $('bAim');

function render() {
  bar.innerHTML = inv.slots.map((s, i) => `<div class="s ${inv.sel === i ? 'on' : ''} ${s && s.isNew ? 'new' : ''}" data-i="${i}"><i>${i + 1}</i>${s ? ITEMS[s.id].icon : ''}${s && s.ammo !== undefined ? `<b>${s.ammo}</b>` : ''}</div>`).join('');
  bar.querySelectorAll('.s').forEach(el => { const f = e => { e.preventDefault(); e.stopPropagation(); SFX.init(); select(+el.dataset.i); }; el.addEventListener('touchstart', f, { passive: false }); el.addEventListener('mousedown', f); });
  inv.slots.forEach(s => s && (s.isNew = false));
}
export function give(id, extra = {}) {
  const i = inv.slots.findIndex(s => !s); if (i < 0) return -1;
  inv.slots[i] = { id, isNew: true, ...(ITEMS[id].ammo ? { ammo: ITEMS[id].ammo } : {}), ...extra }; render(); SFX.ui(); vibrate(20); return i;
}
export const slotOf = id => inv.slots.findIndex(s => s && s.id === id);
let held = null;
export function holster() { if (inv.sel !== -1) select(inv.sel); }
export function select(i) {
  const p = G.player; if (!p) return;
  if (inv.sel === i || !inv.slots[i]) i = -1; // tapping the active or an empty slot = empty hands
  inv.sel = i;
  if (held) { held.parent && held.parent.remove(held); held = null; }
  p.weapon = null; p.aiming = false;
  const s = inv.slots[i];
  if (s) {
    const it = ITEMS[s.id];
    if (it.make) { const gr = GRIP[it.kind]; held = attach(p, 'WristR', it.make(), gr.pos, gr.rot); p.weapon = it.kind; }
    nameEl.textContent = it.name + (s.ammo !== undefined ? ` · ${s.ammo}` : ''); nameEl.style.opacity = 1; clearTimeout(nameEl._t); nameEl._t = setTimeout(() => nameEl.style.opacity = 0, 1400);
  }
  aimB.classList.toggle('on', p.weapon === 'gun');
  $('bPunch').textContent = p.weapon === 'gun' ? '🔫' : p.weapon === 'melee' ? '🏏' : '👊';
  p.loco = null; render(); SFX.ui();
}
export const current = () => inv.sel >= 0 ? inv.slots[inv.sel] : null;
export function showHotbar(on) { bar.classList.toggle('off', !on); }
addEventListener('keydown', e => { const n = +e.key; if (n >= 1 && n <= 7) select(n - 1); });
render();

// ---------------- attacks ----------------
let lockT = null, swing = 1;
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _p = new THREE.Vector3();
export function weaponAttack(p) {
  const s = current(); if (!s) return false; const it = ITEMS[s.id];
  if (it.kind === 'melee') {
    lungeAt(p, 3.8, 1.25);
    p.oneShot('Sword_Slash', 0.5, 1.7, 0.05); swing = -swing; SFX.whoosh();
    after(0.11, () => FX.swingArc(p.pos.x, p.pos.y + 1.25, p.pos.z, p.root.rotation.y, swing));
    after(0.16, () => strike(p, p.dmg * 2.4, 2.25, { heavy: true, bat: true, knock: 9, bloodN: 16 }));
    return true;
  }
  if (it.kind === 'gun') {
    if (s.ammo <= 0) { ui.hint('Out of ammo! Switch to the bat', 1.5); SFX.blip(); p.locked = 0.3; return true; }
    const t = lockT || nearestFoe(p, 20, 0.45);
    if (t) p.root.rotation.y = Math.atan2(t.pos.x - p.pos.x, t.pos.z - p.pos.z);
    p.oneShot(p.aiming ? 'Idle_Gun_Shoot' : 'Gun_Shoot', 0.26, 1.8, 0.04); s.ammo--; render();
    shoot(p, t, lockT ? 0.9 : 0.6, 34); cam.kick += 0.022;
    return true;
  }
  return false;
}
export function shoot(from, target, acc, dmg) {
  SFX.shot(); const mine = from === G.player; if (mine) { vibrate(35); shake(0.07); }
  const fx = Math.sin(from.root.rotation.y), fz = Math.cos(from.root.rotation.y);
  _a.set(from.pos.x + fx * 0.75, from.pos.y + 1.38, from.pos.z + fz * 0.75); FX.muzzle(_a);
  if (target && !target.dead && Math.random() < acc) {
    const head = mine && Math.random() < 0.22, hy = head ? 1.62 : rand(1.1, 1.4);
    _b.set(target.pos.x, target.pos.y + hy, target.pos.z); FX.tracer(_a, _b);
    if (target.hurt(head ? dmg * 3 : dmg, from, { gun: true, knock: head ? 5 : 2.5, bloodN: head ? 26 : 14, heavy: head, y: hy })) {
      FX.blood(target.pos.x + fx * 0.25, target.pos.y + hy, target.pos.z + fz * 0.25, fx, fz, head ? 22 : 10, 1.7); // exit spray
      FX.impact(_b.x - fx * 0.2, _b.y, _b.z - fz * 0.2, head ? 1.2 : 0.7, 0xff6655);
      if (mine) { G.hitstop = head ? 0.09 : 0.04; SFX.hit(head); if (head) ui.hint('HEADSHOT', 0.8); }
    }
  } else {
    const d = rand(12, 22); _b.set(_a.x + fx * d + rand(-2, 2), rand(0, 0.6), _a.z + fz * d + rand(-2, 2)); FX.tracer(_a, _b); FX.dust(_b.x, 0, _b.z, 3, 1.2);
  }
}
// hold 🎯 to lock on to the nearest enemy (GTA SA style)
G.updaters.push(() => {
  const p = G.player; if (!p) return;
  if (input.aim && p.weapon === 'gun' && G.controls && !p.dead) {
    if (!lockT || lockT.dead || p.dist(lockT) > 24) lockT = nearestFoe(p, 24);
    p.aiming = !!lockT;
    if (lockT) {
      if (p.locked <= 0) p.root.rotation.y = Math.atan2(lockT.pos.x - p.pos.x, lockT.pos.z - p.pos.z);
      _p.set(lockT.pos.x, lockT.pos.y + 1.25, lockT.pos.z).project(camera);
      ret.style.display = 'block'; ret.style.transform = `translate3d(${((_p.x + 1) / 2 * innerWidth) | 0}px,${((1 - _p.y) / 2 * innerHeight) | 0}px,0)`;
      ret.className = lockT.hp / lockT.maxHp > 0.5 ? 'green' : '';
    } else ret.style.display = 'none';
  } else { lockT = null; if (p.aiming) { p.aiming = false; p.loco = null; } ret.style.display = 'none'; }
});
