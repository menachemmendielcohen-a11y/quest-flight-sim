// Missions, guidance messages, ring race and landing scores.
import { AIRPORTS, runwayPoint, runwayLocal, clamp } from './world.js';
import { KT, FT } from './physics.js';

const [MAIN, HILL] = AIRPORTS;
export const WINDS = { calm: [0, 0, 0, 0], breeze: [-3.4, 0, 1.6, 0.55], strong: [-6.2, 0, 4.6, 1.5] };
const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const km = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1)} ק״מ` : `${Math.round(m / 10) * 10} מ׳`);
const load = () => { try { return JSON.parse(localStorage.getItem('flight-best')) || {}; } catch { return {}; } };

export class Game {
  constructor(world, ac, { say, sound, buzz, rings, gates }) {
    Object.assign(this, { world, ac, say, sound, buzz, rings, gates }); this.mode = null; this.best = load(); this.target = null; this.info = '';
  }
  bestLabels() { const b = this.best; return { rings: b.rings ? fmtTime(b.rings) : '', landing: b.landing ? `${b.landing} נק׳` : '' }; }
  #record(k, v, better) { if (this.best[k] === undefined || better(v, this.best[k])) { this.best[k] = v; try { localStorage.setItem('flight-best', JSON.stringify(this.best)); } catch { /* private mode */ } return true; } return false; }

  start(mode) {
    this.mode = mode; this.time = 0; this.step = 0; this.ring = 0; this.penalty = 0; this.over = 0; this.pending = null; this.crashT = 0; this.farT = 0; this.done = false; this.wasAirborne = false;
    const ac = this.ac, W = this.world; this.rings.show(mode === 'rings' ? 0 : -1); this.gates.visible = mode === 'landing';
    if (mode === 'rings') {
      const r = W.rings[0]; ac.reset({ x: r.x - r.nx * 1100, y: r.y + 5, z: r.z - r.nz * 1100, heading: (Math.atan2(r.nx, -r.nz) * 180) / Math.PI, speed: 58, throttle: 0.75 });
      this.say('טוס דרך הטבעת הכתומה', 5, 'info', 'השעון מתחיל בטבעת הראשונה');
    } else if (mode === 'landing') {
      const toGo = 3300, p = runwayPoint(MAIN, -MAIN.length / 2 + 170 - toGo, 0); ac.reset({ x: p.x, y: MAIN.elev + toGo * 0.0577 + 4, z: p.z, heading: MAIN.heading, speed: 37, throttle: 0.30, flaps: 0.5 });
      this.say('טוס דרך המסגרות אל המסלול', 6, 'info', 'מהירות גישה: 65 עד 75 קשר');
    } else {
      const a = mode === 'hill' ? HILL : MAIN, p = runwayPoint(a, -a.length / 2 + 40, 0); ac.reset({ x: p.x, z: p.z, heading: a.heading, ground: true });
      if (mode === 'hill') this.say('יעד: שדה המפרץ, במזרח', 7, 'info', 'גז מלא, ומשוך בעדינות ב-60 קשר');
    }
  }

  events(list) {
    const ac = this.ac;
    for (const e of list) {
      if (e.type === 'crash') {
        const why = { water: 'נחתת במים', building: 'פגעת בבניין', hard: 'נגיעה חזקה מדי בקרקע', ground: 'פגעת בקרקע' }[e.reason];
        this.say(why, 3.2, 'bad', 'מתחילים שוב עוד רגע'); this.sound('crash'); this.buzz(1, 350); this.crashT = 3.2;
      } else if (e.type === 'touchdown') {
        this.sound('touch', clamp(e.sink / 3, 0, 1)); this.buzz(0.35 + e.sink * 0.2, 130);
        if (this.pending) this.pending.sink = Math.max(this.pending.sink, e.sink);
        else if (this.wasAirborne) this.pending = { sink: e.sink, across: e.runway?.across ?? null, along: e.runway?.along, ap: e.runway?.airport, bank: Math.abs(e.bank) * 57.3, dirAlong: this.#dir(e.runway?.airport), up: 0 };
      } else if (e.type === 'airborne') this.wasAirborne = true;
      else if (e.type === 'far' && this.time > this.farT) { this.farT = this.time + 12; this.say('זה סוף המפה', 4, 'info', 'פנה חזרה לכיוון האי'); }
    }
    if (!ac.onGround && ac.airTime > 3) this.wasAirborne = true;
  }
  #dir(a) { return a ? Math.sign(this.ac.vel.x * a.dx + this.ac.vel.z * a.dz) || 1 : 1; }

  // returns 'restart' when the mission should begin again
  update(dt, prev) {
    const ac = this.ac; this.time += dt;
    if (this.crashT > 0) { this.crashT -= dt; return this.crashT <= 0 ? 'restart' : null; }
    if (ac.crashed) return null;
    this.#landing(dt);
    if (this.mode === 'rings') this.#ringRace(dt, prev); else if (this.mode === 'landing') this.#approach(); else if (this.mode === 'free') this.#lesson(); else this.#trip();
    if (!ac.onGround && ac.agl > 8 && ac.alpha > 0.24 && ac.ias > 12 && !ac.easy) this.say('הזדקרות! שחרר את הסטיק קדימה', 0.6, 'bad');
    return null;
  }

  #toField(a) {
    const d = Math.hypot(a.x - this.ac.pos.x, a.z - this.ac.pos.z); this.target = a; return d;
  }
  #trip() { const d = this.#toField(MAIN); this.info = `${MAIN.name} · ${km(d)}`; if (this.step === 0 && this.ac.agl > 60) { this.step = 1; this.say('עקוב אחרי הקו הכתום במפה', 5, 'info', 'הוא מצביע על שדה המפרץ'); } }

  #lesson() {
    const ac = this.ac, vr = this.vr, kt = ac.ias * KT, ft = ac.agl * FT, L = [
      [() => ac.input.throttle > 0.9, 'דחף גז עד הסוף', vr ? 'סטיק שמאלי קדימה, או אחוז בידית והזז את היד' : 'החזק W'],
      [() => kt > 58, 'יפה. שמור על מרכז המסלול', vr ? 'סטיק שמאלי לצדדים מסובב את הגלגל הקדמי' : 'A ו-D מסובבים את הגלגל הקדמי'],
      [() => !ac.onGround && ft > 40, 'עכשיו משוך בעדינות', vr ? 'החזק את הלחצן הצדדי הימני והטה את היד לאחור' : 'חץ למטה מושך את הסטיק'],
      [() => ft > 700, 'אתה באוויר! המשך לטפס', 'משוך קלות עד 700 רגל'],
      [() => Math.abs(ac.bank) > 0.35, vr ? 'הטה את היד ימינה או שמאלה כדי לפנות' : 'חץ ימינה או שמאלה כדי לפנות', 'במצב קל, שחרור הסטיק מיישר את המטוס'],
    ];
    if (this.step < L.length) {
      const [ok, text, sub] = L[this.step];
      if (ok()) { this.step++; this.sound('ring'); if (this.step === L.length) this.say('מצוין, האי שלך', 6, 'good', vr ? 'Y פותח תפריט · X מחליף מבט · A ו-B למדפים' : 'M תפריט · C החלפת מבט · F ו-V מדפים'); }
      else this.say(text, 1, 'info', sub);
    }
    const near = AIRPORTS.reduce((m, a) => (Math.hypot(a.x - ac.pos.x, a.z - ac.pos.z) < Math.hypot(m.x - ac.pos.x, m.z - ac.pos.z) ? a : m)); this.info = `${near.name} · ${km(this.#toField(near))}`;
  }

  #approach() {
    const ac = this.ac, q = runwayLocal(MAIN, ac.pos.x, ac.pos.z), toGo = -MAIN.length / 2 + 170 - q.along, d = this.#toField(MAIN), kt = ac.ias * KT;
    this.info = toGo > 0 ? `למסלול · ${km(toGo)}` : `${MAIN.name} · ${km(d)}`;
    if (ac.onGround || this.done) return;
    if (this.step === 0 && toGo < 2600) { this.step = 1; this.say('ארבע נורות משמאל למסלול', 6, 'info', '2 לבנות ו-2 אדומות: גובה מושלם. 4 אדומות: נמוך מדי'); }
    if (this.step === 1 && toGo < 1300) { this.step = 2; this.say(`${this.vr ? 'A' : 'F'} מוריד מדפים, לנחיתה איטית יותר`, 5); }
    if (toGo > 250 && this.step > 0) { if (kt > 88) this.say('מהיר מדי, הורד גז', 1.2); else if (kt < 56) this.say('איטי מדי, הוסף גז', 1.2, 'bad'); }
    if (this.step === 2 && ac.agl < 9 && q.along > -MAIN.length / 2 - 60) { this.step = 3; this.say('גז לאפס, ומשוך בעדינות', 4, 'info', this.vr ? 'אחרי הנגיעה: הדק לבלימה' : 'אחרי הנגיעה: רווח לבלימה'); }
    if (q.along > MAIN.length / 2 + 500 && ac.agl > 40) { this.say('עברת את המסלול, מתחילים שוב', 3); this.start('landing'); }
  }

  #landing(dt) {
    const ac = this.ac, p = this.pending; if (!p) return;
    if (!ac.onGround) { p.up += dt; if (p.up > 4 && ac.agl > 12) this.pending = null; return; } p.up = 0;
    if (ac.tas > 11) return;
    this.pending = null; this.wasAirborne = false; this.done = true;
    if (!p.ap) { this.say('נחתת בשטח, והמטוס שלם', 5, 'good', `קצב שקיעה ${Math.round(p.sink * FT * 60)} רגל בדקה`); return; }
    const aim = p.dirAlong * p.along + p.ap.length / 2 - 230, score = Math.round(clamp(100 - Math.max(0, p.sink - 0.7) * 20 - Math.max(0, Math.abs(p.across) - 1) * 2.4 - Math.max(0, Math.abs(aim) - 110) * 0.05 - Math.max(0, p.bank - 3) * 2, 5, 100));
    const name = score >= 90 ? 'נחיתת פרפר!' : score >= 75 ? 'נחיתה יפה' : score >= 55 ? 'נחיתה סבירה' : 'נחיתה קשוחה', rec = this.#record('landing', score, (a, b) => a > b);
    this.say(`${name} ${score} נקודות${rec ? ' · שיא חדש' : ''}`, 9, score >= 55 ? 'good' : 'info', `שקיעה ${Math.round(p.sink * FT * 60)} רגל/דק׳ · סטייה מהמרכז ${Math.abs(p.across).toFixed(1)} מ׳ · ${this.vr ? 'Y' : 'M'} לתפריט`); this.sound('good');
  }

  #ringRace(dt, prev) {
    const list = this.world.rings, n = list.length, ac = this.ac; if (this.ring > 0 && this.ring < n) this.clock = (this.clock || 0) + dt;
    if (this.ring >= n) { this.info = `סיימת · ${fmtTime(this.clock + this.penalty)}`; this.target = MAIN; return; }
    const r = list[this.ring], side = (p) => (p.x - r.x) * r.nx + (p.z - r.z) * r.nz, a = side(prev), b = side(ac.pos), d = Math.hypot(r.x - ac.pos.x, r.z - ac.pos.z);
    this.target = r; this.info = `טבעת ${this.ring + 1}/${n} · ${this.ring ? fmtTime(this.clock + this.penalty) : km(d)}`;
    if (a < 0 && b >= 0) {
      const t = a / (a - b), off = Math.hypot(prev.x + (ac.pos.x - prev.x) * t - r.x, prev.y + (ac.pos.y - prev.y) * t - r.y, prev.z + (ac.pos.z - prev.z) * t - r.z); if (off > 900) return;
      if (this.ring === 0) this.clock = 0;
      if (off < 26) { this.sound('ring'); this.buzz(0.5, 90); } else { this.penalty += 5; this.sound('miss'); this.say('פספסת, 5 שניות קנס', 2, 'bad'); }
      this.ring++; this.rings.show(this.ring < n ? this.ring : -1);
      if (this.ring === n) { const total = this.clock + this.penalty, rec = this.#record('rings', Math.round(total * 10) / 10, (x, y) => x < y); this.say(`סיום! ${fmtTime(total)}${rec ? ' · שיא חדש' : ''}`, 9, 'good', 'אפשר להמשיך לשדה המפרץ לנחיתה'); this.sound('good'); }
    }
  }
}
