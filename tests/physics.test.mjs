import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { Aircraft, KT, FT } from '../app/src/physics.js';
import { World, AIRPORTS, runwayPoint, runwayLocal } from '../app/src/world.js';

let world;
before(() => { world = new World().buildSync(); });
const HZ = 72;
function fly(setup, easy, seconds, control = () => {}, prep = () => {}) {
  const a = new Aircraft(world); a.easy = easy; prep(a); a.reset(setup);
  const log = [];
  for (let i = 0; i < seconds * HZ; i++) { control(a, i / HZ); a.update(1 / HZ); log.push(...a.events.splice(0)); if (a.crashed) break; }
  a.log = log; return a;
}
const main = AIRPORTS[0], hill = AIRPORTS[1];
const start = (ap, dir = 1) => ({ ...runwayPoint(ap, -dir * (ap.length / 2 - 60), 0), heading: ap.heading + (dir < 0 ? 180 : 0), ground: true });
const air = (o = {}) => ({ x: 0, z: 2600, y: 700, heading: 90, speed: 58, throttle: 0.6, ...o });

test('sits still on the runway at idle', () => {
  const a = fly(start(main), true, 20);
  assert.equal(a.crashed, null); assert.equal(a.wheelsDown, 3);
  assert.ok(a.tas < 1.5, `rolled at ${a.tas} m/s`);
});
for (const easy of [true, false]) test(`takes off from the main runway (easy=${easy})`, () => {
  const a = fly(start(main), easy, 40, (a, t) => { a.input.throttle = 1; a.input.pitch = a.ias * KT > 58 && a.pitch < 0.14 ? 0.5 : 0; if (!easy) a.input.roll = -a.bank * 1.5; });
  assert.equal(a.crashed, null); assert.ok(a.agl > 60, `agl ${a.agl}`);
  assert.ok(a.log.some((e) => e.type === 'airborne'));
});
for (const dir of [1, -1]) test(`takes off from the mountain strip, direction ${dir}`, () => {
  const a = fly(start(hill, dir), true, 60, (a) => { a.input.throttle = 1; a.input.pitch = a.ias * KT > 58 ? 0.6 : 0; });
  assert.equal(a.crashed, null); assert.ok(a.agl > 60, `agl ${a.agl}`);
});
test('easy mode holds height and heading hands-off', () => {
  const a = fly(air(), true, 60);
  assert.ok(Math.abs(a.pos.y - 700) < 15, `alt ${a.pos.y}`); assert.ok(Math.abs(a.heading - 90) < 2);
});
test('easy mode never stalls: idle power, stick fully back, full roll', () => {
  const a = fly(air({ throttle: 0, y: 1200 }), true, 40, (a) => { a.input.pitch = 1; a.input.roll = 1; });
  assert.equal(a.crashed, null); assert.ok(a.stall < 0.4 && Math.abs(a.bank) < 1.25, `stall ${a.stall} bank ${a.bank}`);
});
test('level top speed and clean stall speed are plausible', () => {
  const fast = fly(air({ throttle: 1 }), true, 90);
  assert.ok(fast.ias * KT > 130 && fast.ias * KT < 175, `vmax ${fast.ias * KT}`);
  let vs = 0;
  fly(air({ throttle: 0, y: 1500 }), false, 40, (a) => { if (!vs && a.stall > 0.35) vs = a.ias * KT; a.input.pitch = a.vs > -1 && !vs ? 0.15 : vs ? 0 : Math.min(1, 0.3 + (55 - a.ias) * 0.03); a.input.roll = -a.bank; });
  assert.ok(vs > 40 && vs < 66, `stall ${vs}`);
});
test('realistic mode: roll rate and recovery from a deep stall', () => {
  let peak = 0;
  fly(air(), false, 2, (a, t) => { a.input.roll = 1; peak = Math.max(peak, -a.omega.z * 57.3); });
  assert.ok(peak > 70 && peak < 200, `roll rate ${peak}`);
  const a = fly(air({ y: 2200, throttle: 0 }), false, 32, (a, t) => { a.input.pitch = t < 10 ? 1 : 0; a.input.roll = t > 13 ? -a.bank * 1.2 : 0; });
  assert.ok(a.stall < 0.1 && a.ias > 30, `stall ${a.stall} ias ${a.ias} crashed ${a.crashed} y ${a.pos.y}`);
});
test('realistic mode can fly a loop', () => {
  let top = false, back = false;
  fly(air({ speed: 80, throttle: 1, y: 900 }), false, 16, (a, t) => { a.input.pitch = 0.85; if (Math.abs(a.bank) > 2.6 && Math.abs(a.pitch) < 0.4) top = true; if (top && Math.abs(a.bank) < 0.6) back = true; });
  assert.ok(top && back);
});
test('a stabilised approach ends in a good landing on the runway', () => {
  for (const wind of [0, 5]) {
    const p = runwayPoint(main, -main.length / 2 - 2200, 0);
    const a = fly({ x: p.x, z: p.z, y: main.elev + 135, heading: 90, speed: 34, throttle: 0.3, flaps: 1 }, true, 130, (a) => {
      const q = runwayLocal(main, a.pos.x, a.pos.z), toGo = -main.length / 2 + 150 - q.along;
      const want = main.elev + 1 + Math.max(0, toGo) * 0.055;
      a.input.pitch = a.agl > 5 ? Math.max(-1, Math.min(1, -0.11 + (want - a.pos.y) * 0.02)) : -0.03;
      a.input.throttle = a.agl < 4 ? 0 : Math.max(0, Math.min(1, 0.32 + (35 - a.ias) * 0.1));
      a.input.roll = a.onGround ? 0 : Math.max(-0.4, Math.min(0.4, -q.across * 0.012 - (a.vel.x * -main.dz + a.vel.z * main.dx) * 0.06));
      a.input.yaw = a.onGround ? Math.max(-1, Math.min(1, -q.across * 0.05 - (a.heading - 90) * 0.06)) : 0;
      a.input.brake = a.onGround ? 0.7 : 0;
    }, (a) => { a.wind.set(0, 0, wind); });
    const t = a.log.find((e) => e.type === 'touchdown');
    assert.equal(a.crashed, null, `wind ${wind}: ${a.crashed}`);
    assert.ok(t && t.runway && t.sink < 2.5, `wind ${wind}: ${JSON.stringify(t && { sink: t.sink, across: t.runway?.across })}`);
    assert.ok(a.ias < 6, 'stopped');
  }
});
test('hitting terrain, water and buildings ends the flight', () => {
  const dive = (o) => fly(air(o), true, 60, (a) => { a.input.pitch = -1; }).crashed;
  assert.equal(dive({ x: 0, z: 2600, y: 300 }), 'ground');
  assert.equal(dive({ x: 7900, z: 7000, y: 200 }), 'water');
  const t = world.towers.reduce((m, q) => (q.h > m.h ? q : m));
  assert.equal(fly({ x: t.x - 400, z: t.z, y: t.y + t.h - 12, heading: 90, speed: 55, throttle: 0.6 }, true, 20).crashed, 'building');
});
test('stays finite in strong turbulence', () => {
  const a = fly(air({ y: 900 }), true, 60, () => {}, (a) => { a.turbulence = 2.2; a.wind.set(8, 0, 5); });
  assert.equal(a.crashed, null); assert.ok(Math.abs(a.pos.y - 900) < 120 && Math.abs(a.bank) < 0.8, `alt ${a.pos.y} bank ${a.bank}`);
});
test('ring course is flyable: clear of terrain and buildings, gentle climbs', () => {
  const r = world.rings;
  for (let i = 0; i < r.length; i++) {
    if (!i) continue;
    const a = r[i - 1], b = r[i], d = Math.hypot(b.x - a.x, b.z - a.z);
    assert.ok((b.y - a.y) / d < 0.12, `climb to ring ${i}: ${(b.y - a.y) / d}`);
    for (let k = 0; k <= 40; k++) { const t = k / 40, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t, y = a.y + (b.y - a.y) * t; assert.ok(y - world.groundAt(x, z) > 35, `leg ${i} clearance ${y - world.groundAt(x, z)}`); assert.ok(!world.hitsBuilding(x, y - 15, z), `building on leg ${i}`); }
  }
});
