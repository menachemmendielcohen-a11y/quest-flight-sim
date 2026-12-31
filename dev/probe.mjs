import { Aircraft, KT, FT } from '../app/src/physics.js';
import { runwayPoint, AIRPORTS } from '../app/src/world.js';
const flat = { groundAt: () => 0, heightAt: () => 1, isWater: () => false, normalAt: (x, z, o) => { o[0] = 0; o[1] = 1; o[2] = 0; return o; }, runwayAt: () => ({ along: 0, across: 0 }), hitsBuilding: () => false };
const d = (r) => (r * 57.2958).toFixed(1);
const line = (a, t) => `${t.toFixed(0).padStart(3)}s ias ${(a.ias * KT).toFixed(0)}kt alt ${(a.pos.y * FT).toFixed(0)}ft vs ${(a.vs * FT * 60).toFixed(0)}fpm pitch ${d(a.pitch)} bank ${d(a.bank)} alpha ${d(a.alpha)} beta ${d(a.beta)} g ${a.g.toFixed(2)} hdg ${a.heading.toFixed(0)} e ${a.ctl.e.toFixed(2)} a ${a.ctl.a.toFixed(2)} stall ${a.stall.toFixed(2)} rpm ${a.rpm.toFixed(0)} ${a.onGround ? 'GND' : ''} ${a.crashed || ''}`;
export function run(title, setup, easy, T, ctrl, every = 5) {
  const a = new Aircraft(flat); a.easy = easy; a.reset(setup); console.log('\n== ' + title);
  for (let i = 0, n = T * 72; i <= n; i++) { const t = i / 72; ctrl(a, t); a.update(1 / 72); if (i % (72 * every) === 0) console.log(line(a, t)); for (const e of a.events.splice(0)) console.log('   *', e.type, e.reason || '', e.sink?.toFixed(2) ?? '', `t=${t.toFixed(1)} ias=${(a.ias * KT).toFixed(0)}kt dist=${(-a.pos.z).toFixed(0)}`); }
  return a;
}
const air = (o) => ({ x: 0, y: 600, z: 0, heading: 0, speed: 58, throttle: 0.6, ...o });
run('realistic hands off, 60% power', air(), false, 60, (a) => {}, 12);
run('approach attitude', air({ speed: 37, throttle: 0.36, flaps: 0.5 }), true, 20, (a) => { a.input.pitch = -0.11; }, 10);
