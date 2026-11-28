// PROLOGUE — Key West, 1986
import * as THREE from 'three';
import { G, $, rand, pick, wait, until, after, vibrate } from './core.js';
import { setTOD, scene } from './gfx.js';
import { Char, say, ui, camShot, camFollow, sitPose, brawlerAI, SFX, shake, skipMode, hudHP, marker, attach } from './engine.js';
import { POI, makeBeer, makeBat, makeGun, lightTorches, buildHighway } from './world.js';
import { give, select, holster, showHotbar, shoot, inv, slotOf, GRIP } from './items.js';
import * as FX from './fx.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const near = (c, p, r) => Math.hypot(c.pos.x - p.x, c.pos.z - p.z) < r;
async function cine(on) { ui.bars(on); showHotbar(!on); skipMode(on); G.cutscene = on; if (!on) camFollow(); }
function talkWhenNear(c, label = 'TALK', r = 2.6) {
  return new Promise(res => {
    const u = () => {
      const ok = G.controls && near(G.player, c.pos, r);
      if (ok && !G.actCb) ui.act(label, () => { G.updaters.splice(G.updaters.indexOf(u), 1); G.actOwner = null; res(); });
      else if (!ok && G.actOwner === u) { ui.act(null); G.actOwner = null; }
      if (ok) G.actOwner = u;
    };
    G.updaters.push(u);
  });
}
// follower AI: trail behind the player in a loose wedge
function followAI(slot) {
  return self => {
    const p = G.player, back = p.root.rotation.y + Math.PI, off = [[-1.3, 1.7], [1.3, 1.7], [0, 2.9], [0.2, 4.0]][slot];
    const x = p.pos.x + Math.sin(back) * off[1] + Math.cos(back) * off[0], z = p.pos.z + Math.cos(back) * off[1] - Math.sin(back) * off[0];
    const d = Math.hypot(x - self.pos.x, z - self.pos.z); if (d < 0.6) return null;
    return { x, z, spd: d > 4 || p.speed > 4 ? Math.max(self.runSpeed, p.speed * 1.05) : self.walkSpeed * 1.2 };
  };
}
function gunAI(self, dt) {
  if (!self.target || self.target.dead || Math.random() < dt * 0.25) { let b = null, bd = 99; for (const c of G.chars) if (!c.dead && (c.team === 'player' || c.team === 'ally')) { const d = self.dist(c); if (d < bd) { bd = d; b = c; } } self.target = b; }
  const t = self.target; if (!t) return null; const d = self.dist(t); self.attackCd -= dt;
  if (d < 15 && (d > 6 || self.attackCd < 0.6)) {
    self.face(t.pos.x, t.pos.z, 1 - Math.exp(-8 * dt));
    if (self.attackCd <= 0) { self.attackCd = rand(1.6, 2.8); self.oneShot('Gun_Shoot', 0.5, 1.2); after(0.15, () => !self.dead && shoot(self, t, self.acc || 0.3, self.dmg)); }
    return null;
  }
  const a = Math.atan2(self.pos.x - t.pos.x, self.pos.z - t.pos.z);
  return { x: t.pos.x + Math.sin(a) * 9, z: t.pos.z + Math.cos(a) * 9, spd: self.walkSpeed * 1.6 };
}
function corleone(x, z, o = {}) {
  const c = new Char('suit', { name: 'Corleone', team: 'enemy', hp: o.hp || 60, dmg: o.dmg || 9, tint: { Suit: o.col || pick([0x1d1d24, 0x2a2430, 0x23283a]), Tie: 0xa81c30 }, runSpeed: 4.5, scale: o.scale });
  c.ai = o.gun ? gunAI : brawlerAI;
  if (o.gun) { c.weapon = 'gun'; c.acc = o.acc || 0.3; attach(c, 'WristR', makeGun(), GRIP.gun.pos, GRIP.gun.rot); }
  else if (o.bat) { c.weapon = 'melee'; attach(c, 'WristR', makeBat(), GRIP.melee.pos, GRIP.melee.rot); }
  c.pos.set(x, 0, z); c.root.rotation.y = Math.PI; return c;
}
function walker(type, x0, x1, z, tint) {
  const c = new Char(type, { team: 'npc', tint, walkSpeed: rand(1.3, 1.7) }); c.pos.set(rand(x0, x1), 0.14, z); let dir = Math.random() < 0.5 ? 1 : -1;
  c.ai = self => { if (self.pos.x > x1) dir = -1; if (self.pos.x < x0) dir = 1; return { x: self.pos.x + dir * 4, z, spd: self.walkSpeed }; }; return c;
}

export async function runPrologue() {
  const P = G.player = new Char('casual2', { name: 'You', team: 'player', hp: 140, dmg: 16 });
  // ---------- cast ----------
  const sam = new Char('beach', { name: 'Uncle Sam', team: 'npc', tint: { Hair: 0xe2e2e2, Eyebrows: 0xd0d0d0 }, walkSpeed: 1.5, runSpeed: 5.2, hp: 150, dmg: 14 });
  const sit = () => { sam.pos.set(POI.sam.x, -0.43, POI.sam.z - 0.1); sam.root.rotation.y = Math.PI; sam.pose = sitPose; sam.ghost = sam.fixedY = true; sam.play('Idle', 0); };
  sit();
  const hat = new THREE.Group(), wm = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.02, 16), wm), crown = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.135, 0.25, 16), wm), band = new THREE.Mesh(new THREE.CylinderGeometry(0.138, 0.138, 0.06, 16), new THREE.MeshLambertMaterial({ color: 0xc0392b }));
  crown.position.y = 0.125; band.position.y = 0.04; hat.add(brim, crown, band); hat.traverse(o => o.castShadow = true);
  attach(sam, 'Head', hat, [0, 0.2, 0.01]); attach(sam, 'WristL', makeBeer(), [0.02, 0.07, 0.04]);
  const tony = new Char('punk', { name: 'Tony', team: 'npc', hp: 110, dmg: 12 }); tony.pos.set(POI.tony.x, 0.3, POI.tony.z); tony.root.rotation.y = -2.3;
  const mike = new Char('worker', { name: 'Big Mike', team: 'npc', scale: 1.12, hp: 170, dmg: 18 }); mike.pos.set(POI.mike.x, 0.3, POI.mike.z); mike.root.rotation.y = Math.PI / 2;
  const rico = new Char('hoodie', { name: 'Rico', team: 'npc', hp: 110, dmg: 12 }); rico.pos.set(POI.rico.x, 0.4, POI.rico.z); rico.root.rotation.y = Math.PI;
  const lola = new Char('girl', { name: 'Lola', team: 'npc' }); lola.pos.set(POI.gym.x - 2.2, 0.3, POI.gym.z + 1.2); lola.root.rotation.y = 2.4;
  const extras = [walker('girl', -70, 90, 24.6, { White: 0xff8fb1 }), walker('hoodie', -90, 60, 23.6, { Purple: 0x2f9e6a }), walker('beach', -30, 110, 25.2, { Red_Dark: 0x2c6fd6 }), lola];
  const crew = [tony, mike, rico];
  // gym life: Mike works the bag
  const bag = G.gymBag; let bagV = 0, bagA = 0, mikeBag = true;
  const bagHit = f => { bagV += f; SFX.hit(); };
  G.updaters.push(dt => { bagV += -bagA * 20 * dt; bagV *= Math.exp(-2.2 * dt); bagA += bagV * dt * 6; bag.obj.rotation.x = bagA * 0.3; bag.obj.rotation.z = bagA * 0.12; });
  G.updaters.push(dt => { if (mikeBag && mike.locked <= 0 && !G.cutscene && Math.random() < dt * 0.9) { mike.face(POI.bag.x, POI.bag.z); mike.oneShot(Math.random() < .5 ? 'Punch_Left' : 'Punch_Right', 0.5, 1.2); after(0.2, () => bagHit(0.5)); } });

  const S = location.hash.slice(1);
  if (S) { give('bat'); give('gun'); crew.forEach((c, i) => { c.team = 'ally'; c.ai = followAI(i); }); mikeBag = false; P.pos.set(POI.sam.x + 1, 0, POI.sam.z - 6); P.root.rotation.y = 0; setTOD('morning'); ui.fade(0, 0.5); await cine(false); camFollow(true); if (S === 'gym') P.pos.set(POI.gym.x, 0, POI.gym.z - 6); }
  if (!S) {
    // ============ 1. WAKE UP ============
    setTOD('morning');
    P.fixedY = P.ghost = true; P.pos.set(POI.bed.x, 0.6, POI.bed.z + 0.74); P.root.rotation.set(0, 0, 0); P.locked = 999; { const a = P.play('Death', 0, 1); a.paused = true; a.time = a.getClip().duration; }
    await cine(true); showHotbar(false);
    camShot(V(POI.bed.x + 1.5, 2.25, POI.bed.z - 1.5), V(POI.bed.x, 0.75, POI.bed.z - 0.2));
    camShot(V(POI.bed.x + 2.3, 1.9, POI.bed.z - 2.0), V(POI.bed.x, 0.8, POI.bed.z - 0.1), 5);
    ui.fade(0, 2.2); SFX.waves(0.3);
    ui.loc('KEY WEST', 'FLORIDA · 1986', 3.2);
    await wait(3.2);
    say('Uncle Sam', 'KID! Get your sleepy butt out here!', { auto: 2.6 });
    await wait(1.8);
    await ui.fade(1, 0.3);
    P.cur.paused = false; P.root.rotation.set(0, Math.PI, 0); P.pos.set(POI.bed.x + 1.2, 0.25, POI.bed.z - 0.5); P.fixedY = P.ghost = false; P.locked = 0; P.loco = null; P.oneShot('Interact', 1.0, 0.9, 0);
    camShot(V(POI.shack.x + 0.6, 1.75, POI.shack.z - 5.6), V(POI.shack.x - 0.4, 1.35, POI.shack.z));
    ui.fade(0, 0.5); await wait(1.3);
    camShot(V(POI.shack.x + 3.2, 1.6, POI.shack.z - 9.5), V(POI.shack.x, 1.3, POI.shack.z - 3), 2.4);
    await P.moveTo(POI.shack.x, POI.shack.z - 2.6); await P.moveTo(POI.shack.x + 0.6, POI.shack.z - 6.6);
    P.root.rotation.y = Math.PI / 2; await cine(false); camFollow(true);
    ui.objective('Go see Uncle Sam'); marker.on(sam);
    ui.hint('Left stick: push a little to walk, all the way to run', 4.5);
    after(5, () => ui.hint('Drag the right side to look around · follow the yellow arrow', 4));

    // ============ 2. SAM ============
    await talkWhenNear(sam);
    marker.hide(); ui.objective(null);
    await cine(true);
    P.pos.set(sam.pos.x - 0.9, 0, sam.pos.z - 2.0); P.face(sam.pos.x, sam.pos.z);
    camShot(V(sam.pos.x + 2.5, 1.45, sam.pos.z - 2.7), V(sam.pos.x - 0.35, 1.0, sam.pos.z - 0.7), 1);
    await say('Uncle Sam', "Mornin', kid. Grab a beer... nah, forget it. No time.");
    await say('Uncle Sam', "Those Corleone boys torched Eddie's bait shop last night. Third one this month.");
    camShot(V(sam.pos.x - 1.3, 1.25, sam.pos.z - 2.3), V(sam.pos.x + 0.1, 1.0, sam.pos.z), 0.8);
    await say('Uncle Sam', "Listen son, you gotta gather the boys together. We gotta make our move with all we got.");
    await say('Uncle Sam', "Tony and Big Mike are at the Muscle Shack. Rico's fishin' off the old pier.");
    await cine(false);

    // ============ 3. GATHER THE BOYS ============
    let gathered = 0; const objTxt = () => ui.objective(`Gather the crew (${gathered}/3)`);
    objTxt(); marker.on(tony); ui.hint('Head to the Muscle Shack: Tony is waiting', 3);
    await talkWhenNear(tony);
    marker.hide(); await cine(true);
    P.face(tony.pos.x, tony.pos.z); tony.face(P.pos.x, P.pos.z);
    camShot(V(tony.pos.x - 2.4, 1.9, tony.pos.z - 2.2), V(tony.pos.x, 1.4, tony.pos.z), 1);
    await say('Tony', "Ayy, look who finally woke up! Sam told me. We're goin' to war, huh?");
    tony.oneShot('Interact', 1.2);
    await say('Tony', "Here. My lucky bat. And this little beauty — careful, it's loaded.");
    give('bat'); give('gun');
    await cine(false);
    ui.objective('Equip the bat from your hotbar'); ui.hint('Tap a slot below to equip. Tap it again (or an empty slot) to put it away.', 5.5);
    await until(() => inv.sel === slotOf('bat'));
    ui.objective('Now try the pistol'); ui.hint('🏏 swings the bat. Select the 🔫, then hold 🎯 to lock on to enemies.', 5);
    await until(() => inv.sel === slotOf('gun'));
    await wait(1.2);
    await say('Tony', "Atta boy. Put 'em away for now, you're scarin' Lola.", { auto: 3.5 });
    holster(); gathered++; objTxt(); tony.team = 'ally'; tony.ai = followAI(0);
    // --- Big Mike: punch the bag 3 times
    marker.on(mike);
    await talkWhenNear(mike);
    marker.hide(); mikeBag = false;
    await say('Big Mike', "Sam's callin' us in? About time. But first — show me them hands still work.");
    holster();
    ui.objective('Hit the punching bag 3 times (👊)'); marker.show(POI.bag.x, POI.bag.z);
    let hits = 0;
    await until(() => {
      if (P.cur && /Punch|Kick|Slash/.test(P.cur.getClip().name) && P.locked > 0 && P.cur.time > 0.1 && !P._counted && near(P, POI.bag, 2.1)) { P._counted = true; hits++; bagHit(1.0); FX.impact(POI.bag.x, P.pos.y + 1.3, POI.bag.z, 0.8); G.hitstop = 0.05; shake(0.06); vibrate(25); ui.objective(`Hit the punching bag (${hits}/3)`); }
      if (P.locked <= 0) P._counted = false;
      return hits >= 3;
    });
    marker.hide();
    await say('Big Mike', "HA! Still got it. Alright, I'm with you.", { auto: 3 });
    gathered++; objTxt(); mike.team = 'ally'; mike.ai = followAI(1);
    // --- Rico on the pier
    marker.on(rico); ui.hint('Rico is fishing at the end of the pier', 3.5);
    await talkWhenNear(rico);
    marker.hide(); rico.face(P.pos.x, P.pos.z);
    await say('Rico', "Nothin's bitin' today anyway. If Sam says we go, we go.");
    gathered++; objTxt(); rico.team = 'ally'; rico.ai = followAI(2);
    await wait(0.8);
  }
  if (S !== 'drive') {
    // ============ 4. BACK TO SAM — "WE HIT 'EM TONIGHT" ============
    ui.objective('Bring the crew to Uncle Sam'); marker.on(sam);
    await until(() => near(P, sam.pos, 3.4));
    marker.hide(); ui.objective(null);
    await cine(true); holster();
    for (const c of crew) { c.ai = null; c.goal = null; }
    const sx0 = POI.sam.x, sz0 = POI.sam.z;
    sam.pose = null; sam.ghost = sam.fixedY = false; sam.pos.set(sx0, 0, sz0 - 1.0); sam.root.rotation.y = Math.PI; sam.oneShot('Interact', 1.1);
    P.pos.set(sx0 - 0.4, 0, sz0 - 3.3); tony.pos.set(sx0 - 2, 0, sz0 - 2.9); mike.pos.set(sx0 + 1.5, 0, sz0 - 3.4); rico.pos.set(sx0 + 2.6, 0, sz0 - 2.4);
    for (const c of [P, ...crew]) { c.vel.set(0, 0, 0); c.face(sam.pos.x, sam.pos.z); }
    camShot(V(sx0 + 0.8, 1.6, sz0 - 7.2), V(sx0, 1.25, sz0 - 2), 1.2);
    await say('Uncle Sam', "Look at you. My boys. The only family I got left.");
    camShot(V(sx0 - 0.5, 1.6, sz0 - 2.9), V(sx0, 1.5, sz0 - 1), 0.8);
    await say('Uncle Sam', "You ready, boys? Tonight we hit 'em where it hurts. Their own damn beach club.");
    for (const c of crew) c.oneShot('Wave', 1.8);
    await say('Tony', "LET'S GO!!", { auto: 1.8 });
    // ---- dusk -> night
    setTOD('sunset', 3.5); SFX.waves(0.2);
    camShot(V(sx0 - 9, 5, sz0 + 9), V(sx0 + 4, 2, sz0 - 12), 4.5);
    await wait(3.8);
    await ui.fade(1, 1);
    setTOD('night', 0.01); G.clubGlow.intensity = 28; lightTorches();
    for (const e of extras) e.remove();
    $('loc').style.color = '#ffcf6e'; ui.loc('THAT NIGHT...', 'CORLEONE BEACH CLUB', 2.6);
    const F = POI.fight, wx = F.x - 34;
    P.pos.set(wx, 0, 1.5); sam.pos.set(wx - 2, 0, 2.6); tony.pos.set(wx - 1.6, 0, 0); mike.pos.set(wx - 3.2, 0, 1.2); rico.pos.set(wx - 3.8, 0, -0.4);
    for (const c of [P, sam, ...crew]) c.root.rotation.y = Math.PI / 2;
    const guards = [corleone(F.x - 6, 3.2), corleone(F.x - 2, 1.4, { bat: true }), corleone(F.x + 2.5, 3.4), corleone(F.x + 6, 1.8, { bat: true })];
    for (const g of guards) { g.ai = null; g.face(wx, 1); }
    await wait(1.2); ui.fade(0, 1.5);
    camShot(V(wx + 7, 1.3, -5.5), V(wx + 1, 1.3, 1));
    camShot(V(wx + 19, 1.5, -6), V(wx + 14, 1.3, 1), 6);
    const walk = [P.moveTo(wx + 17, 1.5), sam.moveTo(wx + 15, 2.6), tony.moveTo(wx + 15.5, 0), mike.moveTo(wx + 13.8, 1.2), rico.moveTo(wx + 13.2, -0.4)];
    await wait(2.4);
    await say('Uncle Sam', "Nice and quiet... Kid, you take the front. We got your back.");
    await Promise.all(walk);
    camShot(V(F.x - 12, 2.0, -5), V(F.x, 1.6, 5), 1.5);
    guards[1].oneShot('Interact', 1);
    await say('Corleone', "Hey! Who the hell are— it's Sam's rats!", { auto: 2.4 });

    // ============ 5. THE FIGHT ============
    await cine(false); camFollow(true);
    ui.hp(true); ui.objective('Take out the Corleones!'); ui.hint('Attack with the big button · swap weapons on the hotbar', 4.5);
    if (inv.sel === -1) select(slotOf('bat'));
    for (const g of guards) g.ai = brawlerAI;
    for (const c of [sam, ...crew]) { c.ai = brawlerAI; c.team = 'ally'; }
    const floor = () => { if (P.hp < 25) { P.hp = 25; hudHP(); } for (const c of [...crew, sam]) if (!c.dead && c.hp < 30) c.hp = 30; }; G.updaters.push(floor);
    await until(() => guards.every(g => g.dead));
    ui.objective('More of them are coming!'); SFX.boom(); shake(0.2);
    const wave2 = [corleone(F.x - 7, 9, { hp: 70, bat: true }), corleone(F.x - 2, 10, { hp: 70 }), corleone(F.x + 3, 9.5, { gun: true, acc: 0.3, dmg: 7 }), corleone(F.x + 8, 9, { hp: 70 }), corleone(F.x - 11, 8.5, { gun: true, acc: 0.25, dmg: 7 })];
    const t0 = G.time;
    await until(() => wave2.filter(g => g.dead).length >= 3 || G.time - t0 > 30);

    // ============ 6. AMBUSH — WE LOSE ============
    await cine(true); ui.objective(null); G.slowmo = 1;
    for (const c of G.chars) { c.ai = null; c.goal = null; c.aiming = false; }
    const boss = corleone(F.x, 13.5, { hp: 9999, col: 0xf2efe8, scale: 1.08 }); boss.ai = null; boss.name = 'Don Corleone'; boss.invuln = true;
    const gunners = [corleone(F.x - 9, 7.2, { gun: true }), corleone(F.x - 4, 7.6, { gun: true }), corleone(F.x + 4, 7.6, { gun: true }), corleone(F.x + 9, 7.2, { gun: true })];
    for (const g of gunners) { g.ai = null; g.invuln = true; g.face(P.pos.x, P.pos.z); }
    camShot(V(F.x - 1.5, 1.7, 5.2), V(F.x, 1.9, 11));
    await boss.moveTo(F.x, 9.2); boss.face(P.pos.x, P.pos.z);
    await say('Don Corleone', "Sam. You old fool. You brought children to my beach?");
    await say('Don Corleone', "Nobody touches the Corleone beach. Nobody.");
    G.slowmo = 0.4; SFX.waves(0.05);
    for (const v of [rico, mike, tony]) {
      if (v.dead) continue; v.locked = 0;
      camShot(V(v.pos.x + 2.2, 1.4, v.pos.z - 2.6), V(v.pos.x, 1.15, v.pos.z), 0.5);
      for (const g of gunners) { g.face(v.pos.x, v.pos.z); g.oneShot('Gun_Shoot', 0.5, 1.3); }
      await wait(0.22);
      for (let i = 0; i < 3; i++) shoot(gunners[i], null, 0, 0);
      const dx = v.pos.x - F.x, dz = v.pos.z - 8, l = Math.hypot(dx, dz) || 1;
      FX.blood(v.pos.x, v.pos.y + 1.3, v.pos.z, dx / l, dz / l, 30, 1.6); v.die({ slow: true, dx: dx / l, dz: dz / l, heavy: true }); vibrate(80); shake(0.14);
      if (v === tony) await say('Tony', "...kid... run...", { auto: 2.0 });
      await wait(1.0);
    }
    FX.fire(F.x, 10.2, POI.club.z - 2, 1.7); FX.fire(F.x - 8, 0.4, 10, 1.0); FX.fire(F.x + 8.5, 0.4, 9, 1.1); SFX.boom(); shake(0.3);
    G.slowmo = 1;
    sam.pos.set(P.pos.x - 1.3, 0, P.pos.z - 0.9); sam.face(P.pos.x, P.pos.z); sam.locked = 0;
    camShot(V(P.pos.x - 3.2, 1.7, P.pos.z - 3.2), V(P.pos.x - 0.5, 1.35, P.pos.z), 0.5);
    await say('Uncle Sam', "KID! They're gone! We gotta go — NOW!");
    await cine(false); camFollow(true);

    // ============ 7. ESCAPE TO THE CAR ============
    holster();
    ui.objective("Get to Sam's car!"); marker.show(POI.car.x, POI.car.z - 2.6); ui.hint('Push the stick all the way and RUN!', 3);
    FX.fire(F.x - 22, 0.3, 9, 0.9, false); FX.fire(F.x - 38, 0.3, 17, 0.8, false); FX.fire(F.x - 50, 0.3, 11, 0.7, false);
    for (const g of [...gunners, ...wave2.filter(w => !w.dead)]) { g.invuln = false; g.ai = g.weapon === 'gun' ? gunAI : brawlerAI; g.acc = 0.16; g.dmg = 6; }
    sam.ai = null; sam.moveTo(POI.car.x + 1.6, POI.car.z - 2.6, true);
    await until(() => near(P, { x: POI.car.x, z: POI.car.z - 2.2 }, 3.2));
    marker.hide(); ui.objective(null); ui.hp(false);
    G.updaters.splice(G.updaters.indexOf(floor), 1);
    await ui.fade(1, 0.6);
  }
  // ============ 8. HIGHWAY AT DAWN ============
  for (const c of G.chars.slice()) if (c !== P && c !== sam) c.remove();
  await cine(true); marker.hide(); holster();
  setTOD('dawn', 0.01); SFX.waves(0.25); G.clubGlow.intensity = 0; FX.clearBlood();
  const X0 = 700, hw = buildHighway(X0); G.clampPos = null;
  for (const c of [P, sam]) { c.ai = null; c.goal = null; c.dead = false; c.fixedY = c.ghost = true; c.root.visible = false; c.pos.set(X0, -5, 38); }
  const car = G.carObj; G.carCol.hw = 0; let carX = X0 + 50; car.rotation.y = Math.PI / 2;
  for (const sz of [-0.62, 0.62]) { const h = FX.glow(0, 0, 0, 0.55, 0xffe6a0); h.position.set(sz, 0.62, 2.15); car.add(h); }
  const off = { cur: V(4, 1.25, 6.5), to: V(4, 1.25, 6.5), look: V(0, 0.9, -2), lookTo: V(0, 0.9, -2) };
  G.updaters.push(dt => {
    carX += dt * 11; car.position.set(carX, 0.03 + Math.sin(G.time * 9) * 0.012, 35.9); hw.update(carX);
    off.cur.lerp(off.to, 1 - Math.exp(-1.1 * dt)); off.look.lerp(off.lookTo, 1 - Math.exp(-1.1 * dt));
    camShot(V(carX + off.cur.x, off.cur.y, 35.9 + off.cur.z), V(carX + off.look.x, off.look.y, 35.9 + off.look.z));
    if (Math.random() < dt * 6) FX.dust(carX - 2.2, 0.05, 35.9 + rand(-0.7, 0.7), 1, 0.5);
  });
  const shot = (p, l) => { off.to.set(...p); off.lookTo.set(...l); if (G.skip) { off.cur.set(...p); off.look.set(...l); } };
  await wait(0.3); await ui.fade(0, 2.2); await wait(1.8);
  await say('Uncle Sam', "...", { auto: 2 });
  await say('Uncle Sam', "Tony. Rico. Mike... thirty years I built that beach. Gone in one night.");
  shot([8, 0.75, 2.8], [0, 0.85, 0]);
  await say('Uncle Sam', "Tony would've wanted you to have these.");
  give('glasses'); ui.hint("🕶️ Tony's Shades added to inventory", 3);
  shot([-8.5, 2.6, 2.2], [6, 1.0, -3]);
  await say('Uncle Sam', "I got a little piece of beach down in Miami. Ain't much. Sand, water, an old shack.");
  await say('Uncle Sam', "But we're gonna build somethin' there, kid. A hotel. Our own.");
  shot([3, 1.0, 5.2], [0.5, 1.0, -4]);
  await say('Uncle Sam', "And one day... those Corleones gonna pay for tonight.");
  shot([-17, 8, 11], [26, 0, -22]);
  await wait(3.2);
  const t = $('title'); t.innerHTML = 'BEACH<br>EMPIRE<small>PROLOGUE COMPLETE</small>'; t.style.opacity = 1;
  await wait(5.5);
  skipMode(false);
  const m = $('menu'); m.innerHTML = `<h2>MIAMI · COMING SOON</h2><p>Chapter 1: an empty beach in Miami. Sand, ocean and an old shack... and the Corleones are never far behind.</p><button id="again">Replay Prologue</button>`;
  t.style.opacity = 0; m.classList.add('on'); $('again').onclick = () => location.reload();
}
