import * as THREE from 'three';
import { G, $, loadAssets, start, sun, hemi, ui, SFX } from './engine.js';
import { buildWorld, sea, makeGun, makeBat } from './world.js';
import { weaponAttack } from './items.js';
import { runPrologue } from './prologue.js';

window.onerror = (m, s, l) => { const d = $('loadtxt'); if (d) d.textContent = 'Hata: ' + m + ' @' + (s || '').split('/').pop() + ':' + l; };
G.weaponAttack = weaponAttack; window.G = G; window.THREE = THREE;

(async () => {
  await loadAssets({
    casual2: 'models/Male_Casual_2.glb', beach: 'models/Male_Beach.glb', punk: 'models/Male_Punk.glb', worker: 'models/Male_Worker.glb',
    hoodie: 'models/Male_Casual_Hoodie.glb', suit: 'models/Male_Suit.glb', girl: 'models/Female_Casual.glb',
    palm1: 'models/Palm1.glb', palm2: 'models/Palm2.glb',
  }, p => { $('loadbar').style.width = (p * 100) + '%'; });
  G.world = buildWorld();
  // sea follows the light of the time of day
  G.updaters.push(() => {
    const k = Math.min(1, 0.15 + sun.intensity / 2.3 * 0.85);
    sea.uniforms.light.value = k; sea.uniforms.sunC.value.copy(sun.color);
  });
  start();
  $('loadtxt').textContent = 'Başlamak için dokun';
  await new Promise(r => { const go = () => { removeEventListener('touchstart', go); removeEventListener('mousedown', go); removeEventListener('keydown', go); r(); }; addEventListener('touchstart', go); addEventListener('mousedown', go); addEventListener('keydown', go); });
  SFX.init();
  try { document.documentElement.requestFullscreen && await document.documentElement.requestFullscreen(); } catch (e) { }
  $('load').style.opacity = 0; setTimeout(() => $('load').style.display = 'none', 800);
  await runPrologue({ gun: makeGun, bat: makeBat });
})();
