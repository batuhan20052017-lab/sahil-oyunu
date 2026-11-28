// Key West prologue world
import * as THREE from 'three';
import { scene, box, M, addCollider, ASSETS, G, rand, sunDir } from './engine.js';

const geoCache = {};
function tex(draw, w = 256, h = 64) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }

// ---------- ground ----------
function ground() {
  // sand with vertex color noise + wet band
  const g = new THREE.PlaneGeometry(320, 30, 160, 15); g.rotateX(-Math.PI / 2); g.translate(35, 0, 9);
  const pos = g.attributes.position, col = []; const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const n = Math.sin(x * 0.31) * Math.cos(z * 0.47) * 0.5 + Math.sin(x * 1.7 + z * 2.3) * 0.25 + rand(-0.15, 0.15);
    pos.setY(i, z > -3 ? Math.max(0, (z + 3) * 0.012 + n * 0.05) : (z + 3) * 0.12);
    const wet = THREE.MathUtils.smoothstep(z, -6, -2.2);
    c.setRGB(0.96 + n * 0.03, 0.80 + n * 0.03, 0.55 + n * 0.02).lerp(new THREE.Color(0.68, 0.56, 0.4), 1 - wet);
    col.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
  const sand = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true })); sand.receiveShadow = true; scene.add(sand);
  // grass
  const gg = new THREE.PlaneGeometry(320, 16, 80, 6); gg.rotateX(-Math.PI / 2); gg.translate(35, 0.04, 30);
  const gp = gg.attributes.position, gc = [];
  for (let i = 0; i < gp.count; i++) { const v = rand(-0.06, 0.06); const edge = THREE.MathUtils.smoothstep(gp.getZ(i), 22, 24.5); c.setRGB(0.36 + v, 0.62 + v, 0.28 + v).lerp(new THREE.Color(0.85, 0.76, 0.55), 1 - edge); gc.push(c.r, c.g, c.b); }
  gg.setAttribute('color', new THREE.Float32BufferAttribute(gc, 3));
  const grass = new THREE.Mesh(gg, new THREE.MeshLambertMaterial({ vertexColors: true })); grass.receiveShadow = true; scene.add(grass);
  // grass tufts (instanced)
  const tuft = new THREE.ConeGeometry(0.12, 0.45, 4); tuft.translate(0, 0.22, 0);
  const im = new THREE.InstancedMesh(tuft, M(0x4f8f3a), 700); const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  for (let i = 0; i < 700; i++) { s.setScalar(rand(0.6, 1.4)); q.setFromEuler(new THREE.Euler(rand(-.2, .2), rand(0, 6), rand(-.2, .2))); m4.compose(new THREE.Vector3(rand(-120, 190), 0, rand(23, 33)), q, s); im.setMatrixAt(i, m4); }
  scene.add(im);
  // road
  const road = box(320, 0.08, 7, 0x3a3c44, 35, 0.04, 37.5, scene, false);
  const dash = new THREE.InstancedMesh(new THREE.BoxGeometry(2.4, 0.02, 0.22), new THREE.MeshBasicMaterial({ color: 0xf3d36b }), 60);
  for (let i = 0; i < 60; i++) { m4.makeTranslation(-120 + i * 5.3, 0.1, 37.5); dash.setMatrixAt(i, m4); } scene.add(dash);
  box(320, 0.18, 1.2, 0xc9c2b4, 35, 0.09, 33.4, scene, false);
}

// ---------- sea ----------
export const sea = (() => {
  const g = new THREE.PlaneGeometry(420, 140, 120, 40); g.rotateX(-Math.PI / 2); g.translate(35, 0, -70);
  const mat = new THREE.ShaderMaterial({
    fog: true, transparent: false,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { t: { value: 0 }, deep: { value: new THREE.Color(0x0b5f8a) }, shallow: { value: new THREE.Color(0x2fd0c8) }, light: { value: 1 }, sunD: { value: new THREE.Vector3() }, sunC: { value: new THREE.Color(1, 1, 1) } }]),
    vertexShader: `uniform float t; varying vec3 vW; varying float vH; #include <fog_pars_vertex>
      void main(){ vec3 p=position; float h = sin(p.x*.18+t*1.1)*.18 + sin(p.z*.27-t*1.3+p.x*.05)*.14 + sin((p.x+p.z)*.6+t*2.)*.04;
        p.y += h*smoothstep(-2.,-12.,p.z) + h*.4; vH=h; vec4 w=modelMatrix*vec4(p,1.); vW=w.xyz; vec4 mvPosition=viewMatrix*w; gl_Position=projectionMatrix*mvPosition; #include <fog_vertex> }`,
    fragmentShader: `uniform float t,light; uniform vec3 deep,shallow,sunD,sunC; varying vec3 vW; varying float vH; #include <fog_pars_fragment>
      void main(){ float sh = smoothstep(-28.,-4.,vW.z); vec3 c = mix(deep, shallow, sh);
        float foam = smoothstep(.6,1.,sin(vW.z*2.2 - t*1.6 + sin(vW.x*.4)*1.5)*.5+.5) * smoothstep(-9.,-4.5,vW.z);
        foam += smoothstep(-5.6,-4.6,vW.z+sin(vW.x*.35+t*.8)*.5)*.9;
        c += vec3(.05,.08,.09)*vH*3.;
        float sp = pow(max(0.,sin(vW.x*3.1+t*2.)*sin(vW.z*2.7-t*1.7)),18.)*1.2;
        float l2=light*light; c = c*l2 + sunC*sp*l2; c = mix(c, vec3(.95,.98,1.)*l2, clamp(foam,0.,1.)*.7);
        gl_FragColor=vec4(c,1.); #include <tonemapping_fragment> #include <colorspace_fragment> #include <fog_fragment> }`,
  });
  const fx = s => s.replace(/#include <([a-z_]+)>/g, '\n#include <$1>\n'); mat.vertexShader = fx(mat.vertexShader); mat.fragmentShader = fx(mat.fragmentShader);
  const m = new THREE.Mesh(g, mat); m.position.y = -0.35; scene.add(m);
  G.updaters.push(dt => { mat.uniforms.t.value += dt; });
  return mat;
})();

// ---------- props ----------
export function palm(x, z, s = 1, kind = 1) {
  const p = ASSETS['palm' + kind].scene.clone(); p.position.set(x, 0, z); p.scale.setScalar(s * (kind === 1 ? 1.6 : 1.4)); p.rotation.y = rand(0, 6);
  p.traverse(o => { if (o.isMesh) { o.castShadow = true; o.material = new THREE.MeshLambertMaterial({ color: o.material.color, map: o.material.map }); } }); scene.add(p);
  addCollider(x, z, 0.25, 0.25); return p;
}
function stripedTex(a, b, n = 8) { return tex((g, w, h) => { for (let i = 0; i < n; i++) { g.fillStyle = i % 2 ? b : a; g.fillRect(i * w / n, 0, w / n, h); } }, 128, 8); }
export function umbrella(x, z, a = '#ff5d73', b = '#ffffff', h = 2.6) {
  const g = new THREE.Group(); box(0.07, h, 0.07, 0xeeeeee, 0, h / 2, 0, g);
  const cone = new THREE.Mesh(new THREE.ConeGeometry(1.6, 0.55, 12, 1, true), new THREE.MeshLambertMaterial({ map: stripedTex(a, b, 12), side: THREE.DoubleSide }));
  cone.position.y = h; cone.castShadow = true; g.add(cone); g.position.set(x, 0, z); g.rotation.z = 0.08; scene.add(g); return g;
}
export function lounger(x, z, col = 0x3fb8c8, rot = 0) {
  const g = new THREE.Group(); const b = box(0.7, 0.08, 1.9, col, 0, 0.32, 0, g); const back = box(0.7, 0.08, 0.7, col, 0, 0.55, -0.95, g); back.rotation.x = 0.8;
  for (const [lx, lz] of [[-.3, .8], [.3, .8], [-.3, -.8], [.3, -.8]]) box(0.05, 0.3, 0.05, 0xdddddd, lx, 0.15, lz, g, false);
  g.position.set(x, 0, z); g.rotation.y = rot; scene.add(g); return g;
}
export function makeBeer() { const g = new THREE.Group(); const c = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.12, 8), M(0xd8b04a)); g.add(c); const l = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.04, 8), M(0xffffff)); l.position.y = 0.02; g.add(l); return g; }
export function makeBat() { const g = new THREE.Group(); const m = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.022, 0.85, 8), M(0xb07a45)); m.position.y = 0.32; g.add(m); const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.16, 6), M(0x222222)); grip.position.y = -0.08; g.add(grip); return g; }
export function makeGun() { const g = new THREE.Group(); box(0.05, 0.08, 0.22, 0x2a2a2e, 0, 0.03, 0.06, g, false); box(0.045, 0.12, 0.06, 0x3a2a20, 0, -0.04, -0.02, g, false).rotation.x = -0.25; return g; }

// fire (sprites)
const fireTex = tex((g, w, h) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,220,1)'); r.addColorStop(.3, 'rgba(255,190,60,.9)'); r.addColorStop(.7, 'rgba(255,80,20,.4)'); r.addColorStop(1, 'rgba(255,40,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); }, 64, 64);
const smokeTex = tex((g) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(60,60,60,.55)'); r.addColorStop(1, 'rgba(40,40,40,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); }, 64, 64);
let fireLights = 0;
export function fire(x, y, z, size = 1, light = true) {
  const grp = new THREE.Group(); grp.position.set(x, y, z); scene.add(grp);
  const parts = [];
  const n = Math.round(10 * size);
  for (let i = 0; i < n; i++) {
    const smoke = i % 3 === 0;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: smoke ? smokeTex : fireTex, blending: smoke ? THREE.NormalBlending : THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: true }));
    s.userData = { life: rand(0, 1), speed: rand(0.8, 1.4), ox: rand(-0.5, 0.5) * size, oz: rand(-0.5, 0.5) * size, smoke };
    grp.add(s); parts.push(s);
  }
  let pl = null;
  if (light && fireLights < 3) { pl = new THREE.PointLight(0xff7a2a, 3 * size, 9 * size, 1.6); pl.position.y = 1; grp.add(pl); fireLights++; }
  G.updaters.push(dt => {
    for (const s of parts) {
      const u = s.userData; u.life += dt * u.speed * (u.smoke ? 0.45 : 1); if (u.life > 1) u.life -= 1;
      const l = u.life; s.position.set(u.ox * (1 - l * .5), l * (u.smoke ? 4 : 2.2) * size, u.oz * (1 - l * .5));
      const sc = (u.smoke ? 1 + l * 2.5 : 1.3 * (1 - l * 0.7)) * size; s.scale.set(sc, sc * (u.smoke ? 1 : 1.5), 1);
      s.material.opacity = u.smoke ? 0.6 * Math.sin(l * Math.PI) : 1 - l;
    }
    if (pl) pl.intensity = (2.6 + Math.sin(G.time * 17) * 0.5 + Math.sin(G.time * 7.3) * 0.6) * size;
  });
  return grp;
}
export function flashAt(pos) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: fireTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  s.position.copy(pos); s.scale.setScalar(0.8); scene.add(s); G.timers.push({ t: 0.06, r: () => scene.remove(s) });
}
export function tracer(a, b) {
  const g = new THREE.BufferGeometry().setFromPoints([a, b]); const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xfff0a0, transparent: true, opacity: 0.9 }));
  scene.add(l); G.timers.push({ t: 0.05, r: () => scene.remove(l) });
}

// objective marker (glowing ring + arrow)
export const marker = (() => {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.85, 32), new THREE.MeshBasicMaterial({ color: 0xffc83d, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.06; g.add(ring);
  const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.5, 4), new THREE.MeshBasicMaterial({ color: 0xffc83d })); arrow.rotation.x = Math.PI; arrow.position.y = 2.6; g.add(arrow);
  g.visible = false; scene.add(g);
  let follow = null;
  G.updaters.push(dt => { if (!g.visible) return; if (follow) g.position.set(follow.pos.x, 0, follow.pos.z); arrow.position.y = 2.6 + Math.sin(G.time * 3) * 0.15; arrow.rotation.y += dt * 2; ring.scale.setScalar(1 + Math.sin(G.time * 4) * 0.08); });
  return { show(x, z) { follow = null; g.position.set(x, 0, z); g.visible = true; }, on(c) { follow = c; g.visible = true; }, hide() { g.visible = false; follow = null; } };
})();

// ---------- buildings ----------
function shack(x, z) {
  const g = new THREE.Group(); g.position.set(x, 0, z); scene.add(g);
  const wood = M(0xd9a46a), dark = M(0x9b6a40);
  box(5, 0.25, 4.4, dark, 0, 0.12, 0, g); // floor
  box(5, 2.8, 0.2, wood, 0, 1.5, 2.1, g); box(0.2, 2.8, 4.4, wood, -2.4, 1.5, 0, g); box(0.2, 2.8, 4.4, wood, 2.4, 1.5, 0, g);
  box(1.6, 2.8, 0.2, wood, -1.7, 1.5, -2.1, g); box(1.6, 2.8, 0.2, wood, 1.7, 1.5, -2.1, g); box(1.8, 0.7, 0.2, wood, 0, 2.55, -2.1, g);
  const roof = box(5.8, 0.18, 5.2, 0x5f8a7a, 0, 3.05, 0, g); roof.rotation.x = 0.12;
  box(1.1, 0.35, 2.1, 0xe9e2d0, -1.6, 0.42, 0.9, g); box(1.1, 0.12, 0.6, 0xffffff, -1.6, 0.66, 1.6, g); // bed
  box(0.6, 0.6, 0.6, 0x8a6a40, 1.7, 0.45, 1.5, g); // crate
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.4), new THREE.MeshBasicMaterial({ map: tex((c, w, h) => { c.fillStyle = '#2f6f63'; c.fillRect(0, 0, w, h); c.fillStyle = '#ffe9b0'; c.font = 'bold 40px sans-serif'; c.textAlign = 'center'; c.fillText("SAM'S PLACE", w / 2, 46); }) }));
  sign.position.set(0, 2.55, -2.22); sign.rotation.y = Math.PI; g.add(sign);
  addCollider(x, z + 2.1, 2.5, 0.2); addCollider(x - 2.4, z, 0.2, 2.2); addCollider(x + 2.4, z, 0.2, 2.2); addCollider(x - 1.7, z - 2.1, 0.8, 0.2); addCollider(x + 1.7, z - 2.1, 0.8, 0.2);
  return g;
}
function samSpot(x, z) {
  umbrella(x + 0.8, z + 0.3, '#2c5aa0', '#ffffff', 2.8);
  const ch = new THREE.Group(); ch.position.set(x, 0, z); scene.add(ch);
  box(0.75, 0.08, 0.7, 0x9b3d3d, 0, 0.42, 0, ch); const bk = box(0.75, 0.75, 0.08, 0x9b3d3d, 0, 0.8, 0.36, ch); bk.rotation.x = -0.2;
  for (const [lx, lz] of [[-.32, -.3], [.32, -.3], [-.32, .3], [.32, .3]]) box(0.05, 0.42, 0.05, 0xcccccc, lx, 0.21, lz, ch, false);
  box(0.7, 0.55, 0.45, 0xe8e8e8, x + 1.0, 0.28, z - 0.2); box(0.72, 0.1, 0.47, 0x2c5aa0, x + 1.0, 0.58, z - 0.2); // cooler
  addCollider(x + 1.0, z - 0.2, 0.36, 0.24);
}
function gym(x, z) {
  const g = new THREE.Group(); g.position.set(x, 0, z); scene.add(g);
  box(11, 0.3, 7.5, 0x8c6a46, 0, 0.15, 0, g); // deck
  for (const [px, pz] of [[-5.3, -3.6], [5.3, -3.6], [-5.3, 3.6], [5.3, 3.6]]) box(0.25, 3.4, 0.25, 0x6b4a2b, px, 1.85, pz, g);
  const shade = box(11.4, 0.12, 7.9, new THREE.MeshLambertMaterial({ map: stripedTex('#ffb627', '#ffffff', 16) }), 0, 3.6, 0, g);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 0.8), new THREE.MeshBasicMaterial({ map: tex((c, w, h) => { c.fillStyle = '#b23a48'; c.fillRect(0, 0, w, h); c.fillStyle = '#ffe1a8'; c.font = 'bold 44px sans-serif'; c.textAlign = 'center'; c.fillText('MUSCLE SHACK', w / 2, 47); }) }));
  sign.position.set(0, 3.1, -3.75); sign.rotation.y = Math.PI; g.add(sign);
  // bench + barbell
  box(0.45, 0.35, 1.6, 0x222222, -3, 0.5, -0.5, g); box(0.08, 1.1, 0.08, 0x888888, -3.4, 0.85, -1.1, g); box(0.08, 1.1, 0.08, 0x888888, -2.6, 0.85, -1.1, g);
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2, 6), M(0xaaaaaa)); bar.rotation.z = Math.PI / 2; bar.position.set(-3, 1.4, -1.1); g.add(bar);
  for (const s of [-0.85, 0.85]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.1, 12), M(0x1a1a1a)); p.rotation.z = Math.PI / 2; p.position.set(-3 + s, 1.4, -1.1); p.castShadow = true; g.add(p); }
  // punching bag
  box(0.08, 0.08, 1.4, 0x555555, 2.8, 3.3, 0.6, g, false);
  const bag = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 1.1, 10), M(0xb23a48)); bag.position.set(2.8, 2.15, 1.2); bag.castShadow = true; g.add(bag);
  // dumbbell rack + mirror-ish board
  box(2.2, 0.8, 0.5, 0x333333, 0, 0.7, 3.2, g); for (let i = 0; i < 5; i++) box(0.3, 0.14, 0.14, 0x777777, -0.8 + i * 0.4, 1.15, 3.2, g, false);
  box(0.9, 0.9, 0.6, 0x6b4a2b, 4.3, 0.75, 2.8, g); // locker crate (Tony's weapons)
  G.gymBag = { obj: bag, x: x + 2.8, z: z + 1.2 };
  addCollider(x + 0, z + 3.2, 1.1, 0.3); addCollider(x - 3, z - 0.5, 0.25, 0.8); addCollider(x + 4.3, z + 2.8, 0.45, 0.3);
}
function corleoneClub(x, z) {
  const g = new THREE.Group(); g.position.set(x, 0, z); scene.add(g);
  const wall = M(0xf3efe6), trim = M(0x2b2b33);
  box(18, 6.5, 9, wall, 0, 3.25, 3, g); box(18.4, 0.4, 9.4, trim, 0, 6.6, 3, g);
  box(14, 0.3, 6, 0x9a7a55, 0, 0.15, -4.4, g); // deck
  for (let i = 0; i < 6; i++) box(1.6, 2, 0.1, new THREE.MeshBasicMaterial({ color: 0xffd27a }), -6.5 + i * 2.6, 2.2, -1.52, g, false); // lit windows
  const neon = new THREE.Mesh(new THREE.PlaneGeometry(10, 1.6), new THREE.MeshBasicMaterial({ transparent: true, map: tex((c, w, h) => { c.shadowColor = '#ff3df0'; c.shadowBlur = 18; c.fillStyle = '#ffb3f7'; c.font = 'bold italic 52px sans-serif'; c.textAlign = 'center'; c.fillText('CORLEONE  BEACH  CLUB', w / 2, 62); }, 512, 96) }));
  neon.position.set(0, 5.2, -1.56); neon.rotation.y = Math.PI; g.add(neon);
  for (const [tx, tz] of [[-6, -6.5], [6, -6.5], [-2, -6.5], [2, -6.5]]) { box(0.6, 0.75, 0.6, 0x5a3a24, tx, 0.65, tz, g); umbrella(x + tx, z + tz, '#1f1f2e', '#ffd27a', 2.4); }
  addCollider(x, z + 3, 9, 4.5);
  const glow = new THREE.PointLight(0xff9adf, 0, 30, 1.2); glow.position.set(0, 4.5, -6); g.add(glow); G.clubGlow = glow;
  return g;
}
function torch(x, z) { box(0.1, 1.8, 0.1, 0x6b4a2b, x, 0.9, z); return fire(x, 1.9, z, 0.35, false); }
function car(x, z) {
  const g = new THREE.Group(); g.position.set(x, 0, z); scene.add(g);
  const body = M(0xff6fa8);
  box(1.9, 0.55, 4.2, body, 0, 0.6, 0, g); box(1.8, 0.35, 1.6, body, 0, 1.0, 1.1, g); box(1.8, 0.3, 1.2, body, 0, 0.95, -1.4, g);
  const glass = box(1.7, 0.45, 0.06, new THREE.MeshLambertMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.6 }), 0, 1.3, 0.25, g); glass.rotation.x = -0.4;
  box(0.7, 0.15, 0.6, 0x6b2a2a, -0.42, 0.9, -0.2, g); box(0.7, 0.15, 0.6, 0x6b2a2a, 0.42, 0.9, -0.2, g);
  for (const [wx, wz] of [[-0.95, 1.4], [0.95, 1.4], [-0.95, -1.4], [0.95, -1.4]]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.25, 12), M(0x1c1c1c)); w.rotation.z = Math.PI / 2; w.position.set(wx, 0.36, wz); w.castShadow = true; g.add(w); }
  box(1.6, 0.12, 0.08, 0xfff4c0, 0, 0.65, 2.12, g, false);
  return g;
}
function townBackdrop() {
  const cols = [0xf7c6c7, 0xbde0c8, 0xfbe3a1, 0xb8d4f0, 0xf1b38a, 0xe0c3f0];
  for (let i = 0; i < 26; i++) {
    const x = -110 + i * 11 + rand(-2, 2), w = rand(6, 9), h = rand(4, 9), d = rand(6, 8);
    box(w, h, d, cols[i % cols.length], x, h / 2, 46 + d / 2, scene, false);
    const r = box(w + 0.6, 0.4, d + 0.6, 0xffffff, x, h + 0.2, 46 + d / 2, scene, false);
  }
  // boats on the horizon
  for (let i = 0; i < 4; i++) { const b = new THREE.Group(); box(3, 0.6, 1.1, 0xffffff, 0, 0, 0, b, false); box(0.08, 3, 0.08, 0xdddddd, 0, 1.5, 0, b, false); const s = new THREE.Mesh(new THREE.ConeGeometry(1, 2.6, 3), M(0xfff6e0)); s.position.set(0.5, 1.7, 0); b.add(s); b.position.set(-40 + i * 45, 0, -60 - i * 12); scene.add(b); G.updaters.push(dt => { b.position.y = Math.sin(G.time + i) * 0.15 - 0.1; b.rotation.z = Math.sin(G.time * 0.8 + i) * 0.04; }); }
}

export const POI = {
  bed: { x: -21.6, z: 11.75 }, shack: { x: -20, z: 10 }, sam: { x: 0, z: 3.5 }, gym: { x: 16, z: 9 }, gymTony: { x: 19.8, z: 10.6 }, bag: { x: 18.8, z: 10.2 },
  rico: { x: -34, z: -4.3 }, mike: { x: 12.5, z: 9 }, club: { x: 95, z: 8 }, clubFront: { x: 95, z: -6 }, car: { x: 30, z: 37.5 },
};
export function buildWorld() {
  ground();
  shack(POI.shack.x, POI.shack.z);
  samSpot(POI.sam.x, POI.sam.z);
  gym(POI.gym.x, POI.gym.z);
  corleoneClub(POI.club.x, POI.club.z);
  townBackdrop();
  G.carObj = car(POI.car.x, POI.car.z); G.carObj.rotation.y = -Math.PI / 2; addCollider(POI.car.x, POI.car.z, 2.1, 1);
  // palms
  const pts = [[-28, 14], [-14, 16], [-8, 6], [6, 15], [26, 14], [34, 4], [44, 16], [55, 8], [63, 17], [72, 5], [80, 16], [108, 15], [112, 2], [-40, 12], [-48, 18], [-58, 9], [-66, 16], [120, 12], [130, 18], [-24, 20], [8, 21], [38, 22], [70, 21], [100, 22]];
  pts.forEach(([x, z], i) => palm(x, z, rand(0.9, 1.25), i % 2 ? 1 : 2));
  // dressing
  lounger(-6, -1, 0xffb627, 0.2); lounger(-4.6, -1.2, 0x3fb8c8, -0.1); umbrella(-5.3, 0, '#ffb627', '#ffffff');
  lounger(40, 0, 0xff5d73, 0.1); umbrella(41, 1, '#ff5d73', '#ffffff');
  // fishing rod for Rico
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.025, 2.6, 5), M(0x3a2a1a)); rod.position.set(POI.rico.x + 0.4, 1.4, POI.rico.z - 0.9); rod.rotation.x = -0.9; scene.add(rod);
  box(0.5, 0.35, 0.35, 0x2c5aa0, POI.rico.x + 1, 0.18, POI.rico.z + 0.6);
  // volleyball net
  box(0.08, 2.4, 0.08, 0xdddddd, -40, 1.2, 2); box(0.08, 2.4, 0.08, 0xdddddd, -40, 1.2, 8); box(0.03, 0.8, 6, new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 }), -40, 2, 5, scene, false);
  return { torch };
}
