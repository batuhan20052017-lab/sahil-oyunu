import * as THREE from 'three';
import { G, $ } from './core.js';
import { loadAssets, start, SFX, warmup } from './engine.js';
import { buildWorld } from './world.js';
import { weaponAttack } from './items.js';
import { runPrologue } from './prologue.js';

const fail = m => { const d = $('loadtxt'); if (d) { d.textContent = 'Error: ' + m; $('load').style.display = 'flex'; $('load').style.opacity = 1; } };
window.onerror = (m, s, l) => fail(m + ' @' + (s || '').split('/').pop() + ':' + l);
window.addEventListener('unhandledrejection', e => fail((e.reason && e.reason.message) || e.reason));
G.weaponAttack = weaponAttack; window.G = G; window.THREE = THREE;

const M = n => 'models/' + n + '.glb';
(async () => {
  await loadAssets({
    casual2: M('Male_Casual_2'), beach: M('Male_Beach'), punk: M('Male_Punk'), worker: M('Male_Worker'), hoodie: M('Male_Casual_Hoodie'), suit: M('Male_Suit'), girl: M('Female_Casual'),
    palm1: M('Palm1'), palm2: M('Palm2'), palm3: M('Palm3'), palm4: M('Palm4'),
    bush1: M('N_Bush_1'), bush2: M('N_Bush_2'), plant1: M('N_Plant_1'), plant3: M('N_Plant_3'), plant4: M('N_Plant_4'), plant5: M('N_Plant_5'), flowers: M('N_Flowers'), grass: M('N_Grass'), rock1: M('N_Rock_1'), rock2: M('N_Rock_2'), rock3: M('N_Rock_3'),
    b1Sign: M('B_1Story_Sign'), b2Two: M('B_2Story_2'), b2Balcony: M('B_2Story_Balcony'), b2Columns: M('B_2Story_Columns'), b2Sign: M('B_2Story_Sign'), b2Stairs: M('B_2Story_Stairs'), b2Wide: M('B_2Story_Wide'), bWide2: M('B_2Story_Wide_2Doors'), b3Balcony: M('B_3Story_Balcony'), b3Small: M('B_3Story_Small'), b4Center: M('B_4Story_Center'), b6Stack: M('B_6Story_Stack'), b2Center: M('B_2Story_Center'),
    crate: M('Crate'), boatSail: M('BoatSail'), cruise: M('Cruise'), boat: M('Boat'), streetlight: M('Streetlight'), pistol: M('Pistol'), torch: M('Torch'), trashcan: M('Trashcan'), bed: M('Bed'), chair: M('Chair'),
    sportsCar: M('SportsCar'), normalCar: M('NormalCar1'), taxi: M('Taxi'), suv: M('SUV'),
  }, p => { $('loadbar').style.width = (p * 100) + '%'; });
  buildWorld();
  warmup();
  start();
  await new Promise(r => setTimeout(r, 600)); // let the first frames (shader compile, uploads) happen behind the loading screen
  $('loadtxt').textContent = 'Tap to start';
  await new Promise(r => { const go = () => { removeEventListener('touchstart', go); removeEventListener('mousedown', go); removeEventListener('keydown', go); r(); }; addEventListener('touchstart', go); addEventListener('mousedown', go); addEventListener('keydown', go); });
  SFX.init();
  $('load').style.opacity = 0; setTimeout(() => { if ($('load').style.opacity === '0') $('load').style.display = 'none'; }, 800);
  await runPrologue();
})();
