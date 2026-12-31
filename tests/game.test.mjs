import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { Aircraft } from '../app/src/physics.js';
import { World, AIRPORTS, runwayLocal } from '../app/src/world.js';
import { Game, WINDS } from '../app/src/game.js';

let world;
before(() => { world = new World().buildSync(); });
const cl = (v, a = -1, b = 1) => Math.max(a, Math.min(b, v));
function rig(wind = 'calm') {
  const said = [], sounds = [], ac = new Aircraft(world); ac.easy = true; const w = WINDS[wind]; ac.wind.set(w[0], w[1], w[2]); ac.turbulence = w[3];
  const game = new Game(world, ac, { say: (t, s, tone, sub = '') => { if (said.at(-1)?.t !== t) said.push({ t, tone, sub }); }, sound: (n) => sounds.push(n), buzz() {}, rings: { show() {} }, gates: {} });
  const run = (secs, pilot, stop) => { for (let i = 0; i < secs * 72; i++) { const prev = ac.pos.clone(); pilot(ac, i / 72); ac.update(1 / 72); game.events(ac.events.splice(0)); if (game.update(1 / 72, prev) === 'restart') return 'restart'; if (stop?.()) return 'stop'; } return 'timeout'; };
  return { ac, game, said, sounds, run };
}
const steer = (ac, x, z) => { let d = Math.atan2(x - ac.pos.x, -(z - ac.pos.z)) - (ac.heading * Math.PI) / 180; d = Math.atan2(Math.sin(d), Math.cos(d)); return cl(d * 2.2); };

test('an ordinary pilot can complete all 14 rings in easy mode', () => {
  const { ac, game, sounds, run } = rig(); game.start('rings');
  const r = run(600, (a) => { const t = world.rings[Math.min(game.ring, 13)], d = Math.hypot(t.x - a.pos.x, t.z - a.pos.z); a.input.throttle = 1; a.input.roll = steer(a, t.x, t.z); a.input.pitch = cl(Math.atan2(t.y - a.pos.y, Math.max(120, d)) / 0.42); }, () => game.ring === 14);
  assert.equal(ac.crashed, null); assert.equal(r, 'stop', `reached ring ${game.ring}`);
  assert.ok(sounds.filter((s) => s === 'ring').length >= 12, `clean passes: ${sounds.filter((s) => s === 'ring').length}`); assert.ok(game.best.rings > 100 && game.best.rings < 500, `time ${game.best.rings}`);
  console.log('   ring time', game.best.rings, 'penalty', game.penalty);
});
for (const wind of ['calm', 'breeze', 'strong']) test(`landing challenge gives a score (${wind} wind)`, () => {
  const { ac, game, said, run } = rig(wind), A = AIRPORTS[0]; game.start('landing');
  run(200, (a, t) => {
    const q = runwayLocal(A, a.pos.x, a.pos.z), toGo = -A.length / 2 + 170 - q.along, want = A.elev + 1 + Math.max(0, toGo) * 0.0577, drift = -a.vel.x * A.dz + a.vel.z * A.dx;
    if (t > 8) a.input.flaps = 1; a.input.pitch = a.agl > 5 ? cl(-0.115 + (want - a.pos.y) * 0.02) : -0.03; a.input.throttle = a.agl < 4 ? 0 : cl(0.3 + (35 - a.ias) * 0.1, 0, 1);
    a.input.roll = a.onGround ? 0 : cl(-q.across * 0.012 - drift * 0.06, -0.4, 0.4); a.input.yaw = a.onGround ? cl(-q.across * 0.05 - drift * 0.05 - (((a.heading - 90 + 540) % 360) - 180) * 0.05) : 0; a.input.brake = a.onGround ? 0.7 : 0;
  }, () => game.done);
  assert.equal(ac.crashed, null, `${ac.crashed}`); const last = said.at(-1); assert.match(last.t, /נקודות/); console.log('   ', wind, last.t, '|', last.sub);
  const score = +last.t.match(/\d+/)[0]; assert.ok(score > (wind === 'strong' ? 20 : 60), `score ${score}`);
});
test('the takeoff lesson advances through every step', () => {
  const { ac, game, said, run } = rig(); game.start('free');
  run(120, (a, t) => { a.input.throttle = 1; a.input.pitch = a.ias > 31 ? 0.4 : 0; a.input.roll = a.agl > 230 ? 0.5 : 0; }, () => game.step === 5);
  assert.equal(game.step, 5); assert.equal(ac.crashed, null); assert.equal(said.at(-1).tone, 'good');
});
test('a crash announces the reason and restarts', () => {
  const { game, said, run } = rig(); game.start('rings');
  assert.equal(run(90, (a) => { a.input.pitch = -1; }), 'restart'); assert.ok(said.some((s) => s.tone === 'bad'));
});
test('mountain strip to the bay: guided and reachable', () => {
  const { ac, game, run } = rig(); game.start('hill');
  run(160, (a) => { a.input.throttle = 1; a.input.pitch = a.ias > 31 ? cl((420 - a.pos.y) * 0.01) : 0; a.input.roll = a.agl > 60 ? steer(a, AIRPORTS[0].x, AIRPORTS[0].z) : 0; }, () => Math.hypot(ac.pos.x - AIRPORTS[0].x, ac.pos.z - AIRPORTS[0].z) < 600);
  assert.equal(ac.crashed, null); assert.ok(Math.hypot(ac.pos.x - AIRPORTS[0].x, ac.pos.z - AIRPORTS[0].z) < 600); assert.equal(game.target.id, 'main');
});
