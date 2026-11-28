// PROLOGUE — Key West, 1986
import * as THREE from 'three';
import { G, Char, say, wait, ui, camShot, camFollow, cam, setTOD, sitPose, brawlerAI, rand, SFX, shake, vibrate, scene, $, skipMode, box, M, hudHP } from './engine.js';
import { POI, marker, fire, makeBeer, flashAt, makeGun } from './world.js';
import { give, select, showHotbar, shoot, inv } from './items.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const near = (c, p, r) => Math.hypot(c.pos.x - p.x, c.pos.z - p.z) < r;
function until(fn) { return new Promise(r => { const u = () => { if (fn()) { G.updaters.splice(G.updaters.indexOf(u), 1); r(); } }; G.updaters.push(u); }); }
function propOnBone(c, bone, obj, pos = [0, 0, 0], rot = [0, 0, 0]) { const k = 1 / c.model.scale.x; obj.scale.setScalar(k); obj.position.set(pos[0] * k, pos[1] * k, pos[2] * k); obj.rotation.set(...rot); c.bones[bone].add(obj); return obj; }
async function cine(on) { ui.bars(on); showHotbar(!on); skipMode(on); G.cutscene = on; if (!on) { camFollow(); } }
function talkWhenNear(c, label = 'KONUŞ', r = 2.4) {
  return new Promise(res => {
    const u = () => {
      const ok = G.controls && near(G.player, c.pos, r);
      if (ok && !G.actCb) ui.act(label, () => { G.updaters.splice(G.updaters.indexOf(u), 1); res(); });
      else if (!ok && G.actLabelOwner === c) ui.act(null);
      if (ok) G.actLabelOwner = c;
    };
    G.updaters.push(u);
  });
}
// follower AI: trail behind the player in a loose wedge
function followAI(slot) {
  return (self, dt) => {
    const p = G.player; const back = p.root.rotation.y + Math.PI;
    const off = [[-1.3, 1.6], [1.3, 1.6], [0, 2.8]][slot];
    const x = p.pos.x + Math.sin(back) * off[1] + Math.cos(back) * off[0], z = p.pos.z + Math.cos(back) * off[1] - Math.sin(back) * off[0];
    const d = Math.hypot(x - self.pos.x, z - self.pos.z);
    if (d < 0.6) return null;
    return { x, z, spd: d > 4 || p.speed > 4 ? Math.max(self.runSpeed, p.speed * 1.05) : self.walkSpeed * 1.2 };
  };
}
function gunAI(self, dt) {
  const foes = G.chars.filter(c => !c.dead && (c.team === 'player' || c.team === 'ally'));
  if (!foes.length) return null;
  if (!self.target || self.target.dead || Math.random() < dt * 0.25) self.target = foes.sort((a, b) => self.dist(a) - self.dist(b))[0];
  const t = self.target, d = self.dist(t); self.attackCd -= dt;
  if (d > 7 && d < 14 || d <= 7 && self.attackCd < 0.6) {
    self.face(t.pos.x, t.pos.z, 1 - Math.exp(-8 * dt));
    if (self.attackCd <= 0) { self.attackCd = rand(1.6, 2.8); self.oneShot('Gun_Shoot', 0.5, 1.2); G.timers.push({ t: 0.15, r: () => !self.dead && shoot(self, t, self.acc || 0.3, self.dmg) }); }
    return null;
  }
  const a = Math.atan2(self.pos.x - t.pos.x, self.pos.z - t.pos.z);
  return { x: t.pos.x + Math.sin(a) * 9, z: t.pos.z + Math.cos(a) * 9, spd: self.walkSpeed * 1.5 };
}
function corleone(x, z, opts = {}) {
  const c = new Char('suit', { name: 'Corleone', team: 'enemy', hp: opts.hp || 60, dmg: opts.dmg || 9, tint: { Suit: opts.col || 0x23232b, Shirt: 0xe8e8e8 }, runSpeed: 4.4, scale: opts.scale });
  c.ai = opts.gun ? gunAI : brawlerAI; if (opts.gun) { c.weapon = 'gun'; c.acc = opts.acc || 0.3; propOnBone(c, 'WristR', makeGun(), [0, 0.08, 0.05], [Math.PI / 2, 0, 0]); }
  c.pos.set(x, 0, z); c.root.rotation.y = Math.PI; return c;
}

export async function runPrologue(make) {
  G.make = make;
  const P = G.player = new Char('casual2', { name: 'Sen', team: 'player', hp: 140, dmg: 16 });
  P.maxHp = 140;
  // --- cast ---
  const sam = new Char('beach', { name: 'Uncle Sam', team: 'npc', tint: { Hair: 0xd8d8d8, Eyebrows: 0xcccccc }, walkSpeed: 1.5, runSpeed: 4.8 });
  sam.pos.set(POI.sam.x, -0.42, POI.sam.z - 0.05); sam.root.rotation.y = Math.PI; sam.pose = sitPose; sam.ghost = true;
  const hat = new THREE.Group(); const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.02, 14), M(0xffffff)); hat.add(brim); const top = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.13, 0.24, 14), M(0xffffff)); top.position.y = 0.12; hat.add(top); const band = new THREE.Mesh(new THREE.CylinderGeometry(0.132, 0.132, 0.05, 14), M(0xc0392b)); band.position.y = 0.03; hat.add(band);
  propOnBone(sam, 'Head', hat, [0, 0.21, 0.01]);
  propOnBone(sam, 'WristL', makeBeer(), [0.02, 0.07, 0.04]);
  const tony = new Char('punk', { name: 'Tony', team: 'npc', tint: { Hair: 0x1a1a1a } });
  tony.pos.set(POI.gymTony.x, 0.3, POI.gymTony.z); tony.root.rotation.y = -2.2;
  const mike = new Char('worker', { name: 'Big Mike', team: 'npc', scale: 1.13, hp: 160, dmg: 18 });
  mike.pos.set(POI.mike.x, 0.3, POI.mike.z); mike.root.rotation.y = 1.4;
  const rico = new Char('hoodie', { name: 'Rico', team: 'npc' });
  rico.pos.set(POI.rico.x, 0, POI.rico.z); rico.root.rotation.y = Math.PI;
  const girl = new Char('girl', { name: 'Lola', team: 'npc' }); girl.pos.set(POI.gym.x - 2.5, 0.3, POI.gym.z + 2); girl.root.rotation.y = 2.6;
  const crew = [tony, mike, rico];
  // ambient life: Mike pumps the bag, Rico idles at the water
  let mikeBag = true; G.updaters.push(dt => { if (mikeBag && mike.locked <= 0 && !G.cutscene && Math.random() < dt * 0.9) { mike.face(POI.bag.x, POI.bag.z); mike.oneShot(Math.random() < .5 ? 'Punch_Left' : 'Punch_Right', 0.5, 1.2); G.timers.push({ t: 0.2, r: () => { bagHit(0.5); } }); } });
  const bag = G.gymBag; let bagV = 0, bagA = 0;
  function bagHit(f) { bagV += f; SFX.hit(); }
  G.updaters.push(dt => { bagV += -bagA * 18 * dt; bagV *= Math.exp(-2.5 * dt); bagA += bagV * dt * 6; bag.obj.rotation.x = bagA * 0.35; });

  const S = location.hash.slice(1);
  if (S) { give('bat'); give('gun'); for (const [i, c] of crew.entries()) { c.team = 'ally'; c.ai = followAI(i); c.pos.y = 0; } mikeBag = false; P.pos.set(sam.pos.x - 1, 0, sam.pos.z - 4); setTOD('morning'); ui.fade(0, 0.5); await cine(false); camFollow(true); }
  if (!S) {
  // ============ 1. WAKE UP ============
  setTOD('morning');
  P.pos.set(POI.bed.x, 0.62, POI.bed.z); P.root.rotation.y = 0; P.ghost = true;
  const getUp = P.play('Death', 0); getUp.time = getUp.getClip().duration; getUp.timeScale = 0; P.locked = 999; P.loco = null;
  await cine(true); showHotbar(false);
  camShot(V(POI.shack.x + 0.9, 1.9, POI.shack.z - 2.9), V(POI.bed.x, 0.6, POI.bed.z - 0.9));
  ui.fade(0, 2.2); SFX.waves(0.3);
  ui.loc('KEY WEST', 'FLORIDA · 1986', 3.2);
  await wait(2.4);
  getUp.timeScale = -0.9; SFX.whoosh();
  await wait(1.6);
  P.pos.set(POI.bed.x + 0.9, 0, POI.bed.z - 1.2); P.locked = 0; P.loco = null; P.ghost = false; P.root.rotation.y = Math.PI;
  camShot(V(POI.shack.x + 2.5, 2.2, POI.shack.z - 10), V(POI.shack.x, 1.2, POI.shack.z - 3), 1.6);
  await P.moveTo(POI.shack.x + 0.3, POI.shack.z - 6.5);
  await say('Uncle Sam', 'KID! Get your sleepy butt out here!', 'EVLAT! O uykucu kıçını kaldır da buraya gel!');
  await cine(false); camFollow(true);
  P.root.rotation.y = Math.PI;
  ui.objective("Uncle Sam'in yanına git");
  marker.on(sam);
  ui.hint('Sol taraf: yürü · Sağ tarafı sürükle: kamera', 4.5);
  G.timers.push({ t: 5, r: () => ui.hint('🏃 basılı tut: koş', 3) });

  // ============ 2. SAM ============
  await talkWhenNear(sam);
  marker.hide(); ui.objective(null);
  await cine(true);
  P.face(sam.pos.x, sam.pos.z); P.pos.set(sam.pos.x - 0.4, 0, sam.pos.z - 1.7);
  camShot(V(sam.pos.x + 2.4, 1.5, sam.pos.z - 2.3), V(sam.pos.x - 0.3, 1.0, sam.pos.z - 0.6), 1);
  await say('Uncle Sam', "Mornin', kid. Grab a beer... nah, forget it. No time.", 'Günaydın evlat. Bir bira al... boş ver. Vakit yok.');
  await say('Uncle Sam', "Those Corleone boys torched Eddie's bait shop last night. Third one this month.", "Corleone'nin adamları dün gece Eddie'nin yem dükkanını yaktı. Bu ay üçüncü.");
  camShot(V(sam.pos.x - 1.2, 1.4, sam.pos.z - 2.6), V(sam.pos.x, 1.1, sam.pos.z), 0.8);
  await say('Uncle Sam', "Listen son, you gotta gather the boys together. We gotta make our move with all we got.", 'Dinle evlat, çocukları topla. Elimizde ne varsa onunla hamlemizi yapacağız.');
  await say('Uncle Sam', "Tony and Big Mike are at the Muscle Shack. Rico's fishin' down the shore.", "Tony ile Big Mike gym'de. Rico aşağıda sahilde balık tutuyor.");
  await cine(false);

  // ============ 3. GATHER THE BOYS ============
  let gathered = 0; const objTxt = () => ui.objective(`Ekibi topla (${gathered}/3)`);
  objTxt();
  // --- Tony gives bat + gun (inventory tutorial)
  marker.on(tony); ui.hint("Gym'e git: Tony seni bekliyor", 3);
  await talkWhenNear(tony);
  marker.hide();
  await cine(true);
  P.face(tony.pos.x, tony.pos.z); tony.face(P.pos.x, P.pos.z);
  camShot(V(tony.pos.x - 2.2, 1.7, tony.pos.z - 2), V(tony.pos.x, 1.1, tony.pos.z), 1);
  await say('Tony', "Ayy, look who finally woke up! Sam told me. We're goin' to war, huh?", 'Vay, bak kim uyanmış! Sam söyledi. Savaşa gidiyoruz ha?');
  tony.oneShot('Interact', 1.2);
  await say('Tony', "Here. My lucky bat. And this little beauty — careful, it's loaded.", 'Al. Uğurlu sopam. Bir de bu güzellik — dikkat et, dolu.');
  give('bat'); give('gun');
  await cine(false);
  ui.objective('Envanter: alttaki slottan sopayı seç');
  ui.hint('Alttaki 1-7 slotlarına dokun. Boş slota dokunursan elin boşalır.', 5);
  await until(() => inv.sel >= 0 && inv.slots[inv.sel].id === 'bat');
  ui.hint('👊 ile sopayla vur. 🔫 seçince 🎯 basılı tut = hedef kilitle', 4.5);
  await wait(1.2);
  await until(() => inv.sel === -1 || inv.slots[inv.sel].id === 'gun');
  await wait(0.6);
  await say('Tony', "Atta boy. Put 'em away for now, you're scarin' Lola.", 'Aferin. Şimdilik kaldır onları, Lola\'yı korkutuyorsun.', { auto: 4 });
  gathered++; objTxt(); tony.team = 'ally'; tony.ai = followAI(0); tony.pos.y = 0;
  // --- Big Mike: punch the bag 3 times
  marker.on(mike);
  await talkWhenNear(mike);
  marker.hide(); mikeBag = false;
  await say('Big Mike', "Sam's callin' us in? About time. But first — show me them hands still work.", 'Sam bizi mi çağırıyor? Sonunda. Ama önce — bakalım o yumruklar hâlâ çalışıyor mu.');
  if (inv.sel !== -1) select(inv.sel); // empty hands
  ui.objective('Kum torbasına 3 kez vur (👊)'); marker.show(POI.bag.x, POI.bag.z);
  let hits = 0;
  await until(() => {
    if (P.cur && /Punch|Kick/.test(P.cur.getClip().name) && P.cur.time > 0.12 && !P._counted && near(P, POI.bag, 2)) { P._counted = true; hits++; bagHit(0.9); G.hitstop = 0.05; shake(0.06); vibrate(25); ui.objective(`Kum torbasına 3 kez vur (${hits}/3)`); }
    if (P.locked <= 0) P._counted = false;
    return hits >= 3;
  });
  marker.hide();
  await say('Big Mike', "HA! Still got it. Alright, I'm with you.", 'HA! Hâlâ sağlam. Tamam, seninleyim.', { auto: 3.5 });
  gathered++; objTxt(); mike.team = 'ally'; mike.ai = followAI(1); mike.pos.y = 0;
  // --- Rico at the shore
  marker.on(rico); ui.hint('Rico sahilin batı ucunda', 3);
  await talkWhenNear(rico);
  marker.hide();
  rico.face(P.pos.x, P.pos.z);
  await say('Rico', "Nothin's bitin' today anyway. If Sam says we go, we go.", 'Bugün zaten hiçbir şey vurmuyor. Sam gidiyoruz diyorsa gidiyoruz.');
  gathered++; objTxt(); rico.team = 'ally'; rico.ai = followAI(2);
  await wait(1);

  }
  if (S !== 'drive') {
  // ============ 4. BACK TO SAM — "WE HIT 'EM TONIGHT" ============
  ui.objective("Ekibi Uncle Sam'e götür"); marker.on(sam);
  await until(() => near(P, sam.pos, 3.2));
  marker.hide(); ui.objective(null);
  await cine(true);
  for (const c of crew) c.ai = null;
  P.pos.set(sam.pos.x - 0.5, 0, sam.pos.z - 2); P.face(sam.pos.x, sam.pos.z);
  tony.pos.set(sam.pos.x - 2, 0, sam.pos.z - 1.4); mike.pos.set(sam.pos.x + 1.6, 0, sam.pos.z - 2.2); rico.pos.set(sam.pos.x - 1.8, 0, sam.pos.z - 2.8);
  for (const c of crew) c.face(sam.pos.x, sam.pos.z);
  sam.pose = null; sam.ghost = false; sam.pos.y = 0; sam.pos.z -= 0.6; sam.oneShot('Interact', 1.1);
  camShot(V(sam.pos.x + 0.6, 1.6, sam.pos.z - 5.5), V(sam.pos.x, 1.2, sam.pos.z - 1), 1.2);
  await say('Uncle Sam', "Look at you. My boys. The only family I got left.", 'Şunlara bak. Benim çocuklarım. Elimde kalan tek aile.');
  camShot(V(sam.pos.x - 0.2, 1.65, sam.pos.z - 2.2), V(sam.pos.x, 1.5, sam.pos.z), 0.8);
  await say('Uncle Sam', "You ready, boys? Tonight we hit 'em where it hurts. Their own damn beach club.", "Hazır mısınız gençler? Bu gece canlarının yandığı yerden vuruyoruz. Kendi beach club'larından.");
  for (const c of crew) { c.oneShot('Wave', 1.8); }
  await say('Tony', "LET'S GO!!", 'HADİ BE!!', { auto: 1.8 });
  // ---- dusk -> night transition
  setTOD('sunset', 3); SFX.waves(0.2);
  camShot(V(sam.pos.x - 8, 6, sam.pos.z - 14), V(sam.pos.x + 6, 2, sam.pos.z + 4), 4);
  await wait(3.2);
  await ui.fade(1, 1);
  setTOD('night', 0.01); G.clubGlow.intensity = 14;
  $('loc').style.color = '#ffcf6e'; ui.loc('O GECE...', 'CORLEONE BEACH CLUB', 2.6);
  // place everyone on the walk towards the club
  const sx = 62; P.pos.set(sx, 0, -1.5); sam.pos.set(sx - 2, 0, -0.5); tony.pos.set(sx - 1.5, 0, -3); mike.pos.set(sx - 3, 0, -2.2); rico.pos.set(sx - 3.6, 0, -3.6);
  const tor = []; for (const [tx, tz] of [[84, -3.5], [106, -3.5], [89, -4.2], [101, -4.2]]) tor.push(G.world.torch(tx, tz));
  const guards = [corleone(90, -6), corleone(94, -7.5), corleone(98, -6.5), corleone(101, -7.8)];
  for (const g of guards) { g.ai = null; g.face(sx, 0); }
  await wait(1.2); ui.fade(0, 1.5);
  // walking tracking shot
  camShot(V(sx + 6, 1.4, -8), V(sx, 1.3, -2));
  camShot(V(sx + 16, 1.6, -9), V(sx + 12, 1.3, -2), 5.5);
  const walk = [P.moveTo(sx + 16, -2), sam.moveTo(sx + 14, -1), tony.moveTo(sx + 15, -3.4), mike.moveTo(sx + 13.5, -2.6), rico.moveTo(sx + 13, -4)];
  await wait(2.2);
  await say('Uncle Sam', "Nice and quiet... Kid, you take the front. We got your back.", 'Sessiz ve sakin... Evlat, öne sen geç. Arkandayız.');
  await Promise.all(walk);
  camShot(V(84, 2.2, -12), V(95, 1.2, -6), 1.5);
  guards[1].oneShot('Interact', 1);
  await say('Corleone', "Hey! Who the hell are— it's Sam's rats!", 'Hey! Siz de kimsi— bunlar Sam\'in fareleri!', { auto: 2.4 });

  // ============ 5. THE FIGHT ============
  await cine(false); camFollow(true);
  ui.hp(true); ui.objective("Corleone'lara saldır!"); ui.hint('👊 saldır · ⤵ yuvarlan · slottan silah seç', 4);
  if (inv.sel === -1) select(inv.slots.findIndex(s => s && s.id === 'bat'));
  for (const g of guards) g.ai = brawlerAI;
  for (const c of crew) { c.ai = brawlerAI; c.team = 'ally'; }
  sam.team = 'ally'; sam.ai = brawlerAI; sam.dmg = 14;
  const floor = () => { if (P.hp < 25) { P.hp = 25; hudHP(); } for (const c of [...crew, sam]) if (c.hp < 30) c.hp = 30; }; G.updaters.push(floor);
  await until(() => guards.every(g => g.dead));
  ui.objective('Daha fazlası geliyor!'); SFX.boom(); shake(0.2);
  const wave2 = [corleone(92, 0, { hp: 70 }), corleone(96, 0.5, { hp: 70 }), corleone(100, -0.5, { gun: true, acc: 0.3, dmg: 7 }), corleone(88, -1, { hp: 70 }), corleone(104, -2, { gun: true, acc: 0.25, dmg: 7 })];
  const t0 = G.time;
  await until(() => wave2.filter(g => g.dead).length >= 3 || G.time - t0 > 28);

  // ============ 6. AMBUSH — WE LOSE ============
  await cine(true); ui.objective(null);
  for (const c of G.chars) if (c.team !== 'npc') { c.ai = null; c.goal = null; }
  const boss = corleone(95, 3, { hp: 999, col: 0xf2f2f2, scale: 1.08 }); boss.ai = null; boss.name = 'Don Corleone';
  const gunners = [corleone(86, 4, { gun: true }), corleone(91, 6, { gun: true }), corleone(99, 6, { gun: true }), corleone(104, 4, { gun: true })];
  for (const g of gunners) g.ai = null;
  camShot(V(95, 2.4, -3), V(95, 2, 4));
  await boss.moveTo(95, 0); boss.face(P.pos.x, P.pos.z);
  await say('Don Corleone', "Sam. You old fool. You brought children to my beach?", 'Sam. Seni yaşlı aptal. Plajıma çocuk mu getirdin?');
  await say('Don Corleone', "Nobody touches the Corleone beach. Nobody.", "Corleone plajına kimse dokunamaz. Kimse.");
  G.slowmo = 0.45; SFX.waves(0.05);
  const living = crew.filter(c => !c.dead);
  const victims = [rico, mike, tony];
  for (const v of victims) {
    v.dead = false; v.hp = 1; v.locked = 0;
    camShot(V(v.pos.x + 2.5, 1.5, v.pos.z - 2.5), V(v.pos.x, 1.1, v.pos.z), 0.6);
    for (const g of gunners) { g.face(v.pos.x, v.pos.z); g.oneShot('Gun_Shoot', 0.5, 1.3); }
    await wait(0.25);
    for (let i = 0; i < 3; i++) { shoot(gunners[i], null, 0, 0); }
    v.die(true); vibrate(80); shake(0.12);
    if (v === tony) await say('Tony', "...kid... run...", '...evlat... kaç...', { auto: 2.2 });
    await wait(1.1);
  }
  fire(95, 6.8, 2, 1.6); fire(88, 0.3, -5, 1.0); fire(102, 0.3, -4.5, 1.1); SFX.boom(); shake(0.3);
  G.slowmo = 1;
  camShot(V(P.pos.x - 3, 1.8, P.pos.z - 3), V(P.pos.x, 1.3, P.pos.z), 0.5);
  sam.pos.set(P.pos.x - 1.2, 0, P.pos.z - 0.8); sam.face(P.pos.x, P.pos.z);
  await say('Uncle Sam', "KID! They're gone! We gotta go — NOW!", 'EVLAT! Gittiler! Gitmemiz lazım — HEMEN!');
  await cine(false);

  // ============ 7. ESCAPE TO THE CAR ============
  if (inv.sel !== -1) select(inv.sel);
  ui.objective("Sam'in arabasına kaç!"); marker.show(POI.car.x, POI.car.z - 2.6);
  ui.hint('🏃 basılı tut ve koş!', 3);
  fire(70, 0.3, 6, 0.9, false); fire(58, 0.3, 14, 0.8, false); fire(45, 0.3, 4, 0.7, false);
  for (const g of gunners) { g.ai = gunAI; g.acc = 0.18; g.dmg = 6; }
  boss.ai = null;
  sam.ai = null; sam.moveTo(POI.car.x + 1.5, POI.car.z - 2.8, true);
  await until(() => near(P, { x: POI.car.x, z: POI.car.z - 2.2 }, 3));
  marker.hide(); ui.objective(null); ui.hp(false);
  G.updaters.splice(G.updaters.indexOf(floor), 1);
  await ui.fade(1, 0.6);

  }
  // ============ 8. HIGHWAY AT DAWN ============
  for (const c of G.chars.slice()) if (c !== P && c !== sam) c.remove();
  await cine(true);
  setTOD('dawn', 0.01); SFX.waves(0.25);
  const car = G.carObj; car.position.set(-90, 0, 37.5); car.rotation.y = Math.PI / 2;
  const seat = (c, dx) => { c.ai = null; c.goal = null; c.dead = false; c.locked = 0; c.loco = null; c.play('Idle', 0); c.pose = sitPose; c.ghost = true; c.root.rotation.y = Math.PI / 2; c._seat = dx; };
  seat(sam, 0.42); seat(P, -0.42);
  let carX = -100;
  const drive = dt => { carX += dt * 9; car.position.x = carX; car.position.y = Math.sin(G.time * 9) * 0.02; for (const c of [sam, P]) c.pos.set(carX - 0.35, 0.02, 37.5 + c._seat); };
  G.updaters.push(drive);
  // camera offset relative to the car, smoothly blended between framings
  const off = { cur: V(-1.5, 1.7, 5.4), to: V(-1.5, 1.7, 5.4), look: V(1, 1.05, 0), lookTo: V(1, 1.05, 0) };
  const camU = dt => { off.cur.lerp(off.to, 1 - Math.exp(-1.2 * dt)); off.look.lerp(off.lookTo, 1 - Math.exp(-1.2 * dt)); camShot(V(carX + off.cur.x, off.cur.y, 37.5 + off.cur.z), V(carX + off.look.x, off.look.y, 37.5 + off.look.z)); };
  G.updaters.push(camU);
  await ui.fade(0, 2);
  await wait(2);
  await say('Uncle Sam', "...", '...', { auto: 2 });
  await say('Uncle Sam', "Tony. Rico. Mike... thirty years I built that beach. Gone in one night.", 'Tony. Rico. Mike... O sahili otuz yılda kurdum. Bir gecede gitti.');
  off.to.set(1.6, 1.35, 1.9); off.lookTo.set(-0.4, 1.15, 0);
  await say('Uncle Sam', "Tony would've wanted you to have these.", "Tony bunların sende olmasını isterdi.");
  give('glasses'); ui.hint("🕶️ Tony'nin Gözlüğü envanterine eklendi", 3);
  off.to.set(6, 1.5, 4.5); off.lookTo.set(-0.5, 1.1, -1);
  await say('Uncle Sam', "I got a little piece of beach down in Miami. Ain't much. Sand, water, an old shack.", "Miami'de küçük bir sahil parçam var. Pek bir şey değil. Kum, su, eski bir kulübe.");
  await say('Uncle Sam', "But we're gonna build somethin' there, kid. A hotel. Our own.", 'Ama orada bir şey kuracağız evlat. Bir otel. Bizim olan.');
  off.to.set(-3, 2.2, 6); off.lookTo.set(4, 1.2, -3);
  await say('Uncle Sam', "And one day... those Corleones gonna pay for tonight.", "Ve bir gün... o Corleone'lar bu gecenin hesabını verecek.");
  off.to.set(-12, 7, -12); off.lookTo.set(25, 0.5, -30);
  await wait(3);
  const t = $('title'); t.innerHTML = 'SAHİL<br>İMPARATORLUĞU<small>PROLOGUE TAMAMLANDI</small>'; t.style.opacity = 1;
  await wait(5);
  skipMode(false);
  const m = $('menu'); m.innerHTML = `<h2>MIAMI · YAKINDA</h2><p>Bölüm 1'de Miami'deki boş sahile varıyorsun. Kum, okyanus ve bir kulübe... ve Corleone'lar yine kapıda.</p><button id="again">Prologue'u tekrar oyna</button>`;
  t.style.opacity = 0; m.classList.add('on'); $('again').onclick = () => location.reload();
}
