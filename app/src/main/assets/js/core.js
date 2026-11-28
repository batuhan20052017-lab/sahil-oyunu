// Shared state + tiny helpers (no dependencies)
export const $ = id => document.getElementById(id);
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
export const rand = (a, b) => a + Math.random() * (b - a);
export const pick = a => a[Math.floor(Math.random() * a.length)];
export function angLerp(a, b, t) { const d = ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI; return a + d * t; }

export const G = {
  timers: [], chars: [], colliders: [], updaters: [], floors: [],
  time: 0, slowmo: 1, hitstop: 0, cutscene: false, controls: true, skip: false,
  player: null,
};
// game-time timers (respect slow motion + hitstop)
export const after = (t, fn) => G.timers.push({ t, r: fn });
export const wait = s => G.skip ? Promise.resolve() : new Promise(r => G.timers.push({ t: s, r: () => r(), skippable: true }));
export function until(fn) { return new Promise(r => { const u = () => { if (fn()) { G.updaters.splice(G.updaters.indexOf(u), 1); r(); } }; G.updaters.push(u); }); }
export function vibrate(ms) { try { if (window.Android) window.Android.vibrate(ms); else if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { } }
export const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { } },
};
// ground height: sand slopes into the sea, decks/piers sit on top
export function groundY(x, z) {
  let y = z < -3 ? Math.max(-0.8, (z + 3) * 0.12) : 0;
  for (const f of G.floors) if (Math.abs(x - f.x) <= f.hw && Math.abs(z - f.z) <= f.hd && f.y > y) y = f.y;
  return y;
}
export function addFloor(x, z, hw, hd, y) { G.floors.push({ x, z, hw, hd, y }); }
export function addCollider(x, z, hw, hd, tag) { const c = { x, z, hw, hd, tag }; G.colliders.push(c); return c; }
