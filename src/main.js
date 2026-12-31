import * as THREE from '../vendor/three.module.js';
import { World, clamp } from './world.js';
import { Aircraft } from './physics.js';
import { U, setTime, makeNoiseTexture, makeSky, Clouds } from './atmosphere.js';
import { Terrain } from './terrain.js';
import { Scenery } from './scenery.js';
import { PlaneModel, EYE } from './aircraft.js';
import { Menu, Message, Veil } from './ui.js';
import { Input } from './input.js';
import { Audio } from './audio.js';
import { Game, WINDS } from './game.js';

const $ = (id) => document.getElementById(id);
const qs = new URLSearchParams(location.search);
const settings = { time: 'day', wind: 'calm', control: 'easy', comfort: 'on', sound: 'on' };
try { Object.assign(settings, JSON.parse(localStorage.getItem('flight-settings')) || {}); } catch { /* first visit */ }

const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.82;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.xr.enabled = true; renderer.xr.setReferenceSpaceType('local'); renderer.xr.setFoveation(0.7);

const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(72, 1, 0.08, 110000);
const progress = (v, text) => { $('bar').style.width = `${Math.round(v * 100)}%`; if (text) $('status').textContent = text; };
const pause = () => new Promise((r) => setTimeout(r));

async function boot() {
  progress(0.02, 'בונה את האי…');
  const world = new World(); let last = performance.now();
  for (const p of world.build()) if (performance.now() - last > 30) { progress(p * 0.7); await pause(); last = performance.now(); }
  progress(0.74, 'צובע שדות והרים…'); await pause();
  makeNoiseTexture(); const terrain = new Terrain(renderer, world, +(qs.get('bake') || 4096));
  progress(0.84, 'מרכיב את המטוס…'); await pause();
  const model = new PlaneModel(world);
  progress(0.9, 'נוטע עצים ומדליק אורות…'); await pause();
  const scenery = new Scenery(world, model.parkedGeometry), clouds = new Clouds(), sky = makeSky();
  scene.add(terrain.group, scenery.group, clouds.mesh, sky, model.root, model.shadow);

  // ----- light on the aircraft; the shadow box follows it, so sun moves through the cockpit -----
  const sun = new THREE.DirectionalLight(0xffffff, Math.PI), hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, Math.PI);
  sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -4.6, right: 4.6, top: 4.6, bottom: -4.6, near: 1, far: 24 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.012;
  const lamp = new THREE.PointLight(0xffb070, 0, 1.6, 1.6); lamp.position.set(0, 0.86, 0.2); model.root.add(lamp);
  scene.add(sun, sun.target, hemi);

  // ----- seat -> rig -> head. The seat sits at the pilot's eye point; the rig cancels where the player really is -----
  const seat = new THREE.Group(), rig = new THREE.Group(), chase = new THREE.Group(); seat.position.copy(EYE); model.root.add(seat); seat.add(rig); rig.add(camera); scene.add(chase);
  const menu = new Menu(settings), message = new Message(), veil = new Veil(); seat.add(menu.mesh, message.mesh); camera.add(veil.mesh);
  const input = new Input(renderer.domElement), audio = new Audio(), ac = new Aircraft(world);
  const game = new Game(world, ac, { say: (...a) => message.say(...a), sound: (...a) => audio.play(...a), buzz: (...a) => input.buzz(...a), rings: scenery.rings, gates: scenery.gates });

  // gloves and menu pointers live in tracking space
  const hands = {}; const rayGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]);
  for (const s of ['left', 'right']) {
    const free = new THREE.Group(), line = new THREE.Line(rayGeo, new THREE.LineBasicMaterial({ color: 0xffc79f, transparent: true, opacity: 0.8, depthTest: false })); line.renderOrder = 101; line.frustumCulled = line.visible = false;
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.006, 16), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true })); dot.renderOrder = 102; dot.visible = false;
    rig.add(free, line); seat.add(dot); hands[s] = { free, line, dot }; free.add(model.gloves[s]); model.gloves[s].visible = false;
  }

  let session = null, external = false, playing = false, needCentre = 0, quality = 0, slow = 0, frames = 0, flightT = 0;
  const applySettings = () => {
    const t = setTime(settings.time), n = t.night; sun.color.copy(U.uSun.value); hemi.color.copy(U.uSkyAmb.value); hemi.groundColor.copy(U.uGndAmb.value);
    model.setNight(n); lamp.intensity = n > 0.5 ? 0.16 : 0; const w = WINDS[settings.wind]; ac.wind.set(w[0], w[1], w[2]); ac.turbulence = w[3]; ac.easy = settings.control === 'easy'; audio.on = settings.sound === 'on';
    try { localStorage.setItem('flight-settings', JSON.stringify(settings)); } catch { /* private mode */ }
  };
  const setView = (ext) => { external = ext; (ext ? chase : model.root).add(seat); seat.position.copy(ext ? new THREE.Vector3() : EYE); seat.quaternion.identity(); model.setExternal(ext); chase.userData.fresh = true; };
  const recentre = () => { needCentre = 2; input.look.yaw = input.look.pitch = 0; };
  const start = (mode) => { game.vr = !!session; game.start(mode); playing = true; menu.running = true; menu.show(false); setView(false); recentre(); };
  const showMenu = (on) => { menu.inXR = !!session; menu.best = game.bestLabels(); menu.show(on); if (on) message.clear(); };

  // ----- attract mode behind the title page -----
  const attract = () => { playing = false; menu.running = false; menu.show(false); message.clear(); message.mesh.visible = false; scenery.rings.show(-1); scenery.gates.visible = false; ac.easy = true; ac.reset({ x: 3300, y: 420, z: 2700, heading: 28, speed: 56, throttle: 0.6 }); setView(true); $('home').hidden = false; resize(); };

  async function enterVR() {
    audio.start();
    try {
      const s = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'layers'] });
      try { if (s.supportedFrameRates?.includes?.(72) || [...(s.supportedFrameRates ?? [])].includes(72)) await s.updateTargetFrameRate(72); } catch { /* keep default rate */ }
      session = s; $('home').hidden = true;
      s.addEventListener('end', () => { session = null; rig.position.set(0, 0, 0); rig.quaternion.identity(); attract(); resize(); });
      s.addEventListener('visibilitychange', () => { if (s.visibilityState !== 'visible' && playing && !menu.open) showMenu(true); });
      await renderer.xr.setSession(s);
      renderer.xr.getReferenceSpace()?.addEventListener?.('reset', () => { needCentre = 3; });
      setView(false); ac.reset({ ...startPose(), ground: true }); playing = false; menu.running = false; needCentre = 6; showMenu(true);
    } catch (e) { $('note').textContent = `לא הצלחתי להיכנס ל-VR (${e.name}). ודא שהמשקפיים פעילים ונסה שוב.`; console.warn(e); }
  }
  const startPose = () => { const a = world.runwayStart ??= { x: 1500 - 660, z: 3300, heading: 90 }; return a; };
  $('vr').onclick = enterVR;
  $('desk').onclick = () => { audio.start(); $('home').hidden = true; resize(); start('free'); };
  $('desk').disabled = false;
  if (navigator.xr) navigator.xr.isSessionSupported('immersive-vr').then((ok) => { $('vr').disabled = !ok; if (!ok) $('note').textContent = 'כדי לטוס ב-VR, פתח את הדף הזה בדפדפן של ה-Quest.'; }).catch(() => {});
  else $('note').textContent = isSecureContext ? 'כדי לטוס ב-VR, פתח את הדף הזה בדפדפן של ה-Quest.' : 'הכתובת הזו לא מאובטחת, ולכן הדפדפן חוסם VR. פתח כתובת שמתחילה ב-https.';

  const act = (id) => {
    audio.play('click'); const [k, a, v] = id.split(':');
    if (k === 'go') start(a);
    else if (k === 'set') { settings[a] = v; applySettings(); menu.draw(); }
    else if (k === 'resume') showMenu(false);
    else if (k === 'restart') start(game.mode);
    else if (k === 'exit') session ? session.end() : attract();
  };

  // ----- menu pointing -----
  const ray = new THREE.Raycaster(), o = new THREE.Vector3(), d = new THREE.Vector3(), q = new THREE.Quaternion();
  let active = 'right';
  function point() {
    let hover = null;
    const cast = () => { const h = ray.intersectObject(menu.mesh)[0]; return h || null; };
    if (session) for (const s of ['left', 'right']) {
      const h = input.hands[s], v = hands[s]; v.line.visible = menu.open && h.present; v.dot.visible = false; if (!v.line.visible) continue;
      v.line.position.copy(h.rayPos); v.line.quaternion.copy(h.rayQuat); v.line.updateMatrixWorld(true); o.setFromMatrixPosition(v.line.matrixWorld); v.line.matrixWorld.decompose(o, q, d); d.set(0, 0, -1).applyQuaternion(q); ray.set(o, d);
      const hit = cast(); v.line.scale.z = hit ? hit.distance : 0.6; h.hit = hit ? menu.at(hit.uv) : null;
      if (hit) { v.dot.visible = true; v.dot.position.copy(seat.worldToLocal(hit.point.clone())); v.dot.position.z += 0.002; }
      if (h.trigger > 0.05 || (h.hit && !input.hands[active].hit)) active = s;
    }
    if (session) hover = input.hands[active].hit ?? null;
    else if (menu.open) { ray.setFromCamera(input.pointer, camera); hover = menu.at(cast()?.uv); renderer.domElement.style.cursor = hover ? 'pointer' : ''; }
    if (menu.open && menu.setHover(hover) && hover) { audio.play('hover'); if (session) input.buzz(0.15, 20, active); }
    return hover;
  }

  const prev = new THREE.Vector3(), eye = new THREE.Vector3(), e1 = new THREE.Euler(0, 0, 0, 'YXZ'), v1 = new THREE.Vector3(), q1 = new THREE.Quaternion();
  let lastT = 0, chaseYaw = 0;
  function frame(time, xrFrame) {
    const raw = Math.min(0.25, Math.max(0.0005, (time - lastT) / 1000)); lastT = time; const dt = Math.min(raw, 0.06);
    const refSpace = session ? renderer.xr.getReferenceSpace() : null;
    if (session && xrFrame) watchSpeed(raw);
    input.update(dt, ac.input, { frame: xrFrame, refSpace, session, rigQuat: rig.quaternion, menuOpen: menu.open || !playing });

    // put the player's head at the pilot's eye point, facing forward
    if (session && xrFrame && refSpace && needCentre > 0) { const p = xrFrame.getViewerPose(refSpace); if (p && --needCentre === 0) { const { position: a, orientation: b } = p.transform; q1.set(b.x, b.y, b.z, b.w); v1.set(0, 0, -1).applyQuaternion(q1); if (Math.hypot(v1.x, v1.z) < 0.3) v1.set(0, 1, 0).applyQuaternion(q1); rig.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(v1.x, -v1.z)); rig.position.set(a.x, a.y, a.z).applyQuaternion(rig.quaternion).negate(); } }

    const hover = point();
    for (const a of input.take()) {
      if (a === 'menu') { if (playing) showMenu(!menu.open); }
      else if (a === 'click') { if (menu.open && hover) act(hover); }
      else if (a.startsWith('select:')) { const s = a.slice(7); active = s; if (menu.open && input.hands[s].hit) act(input.hands[s].hit); }
      else if (a === 'recenter') recentre();
      else if (menu.open || !playing) continue;
      else if (a === 'camera') { setView(!external); recentre(); }
      else if (a === 'restart') start(game.mode);
      else if (a === 'flapsDown') { ac.input.flaps = Math.min(1, ac.input.flaps + 0.5); message.say(`מדפים ${ac.input.flaps === 1 ? 'מלא' : 'חצי'}`, 1.4); }
      else if (a === 'flapsUp') { ac.input.flaps = Math.max(0, ac.input.flaps - 0.5); message.say(ac.input.flaps ? 'מדפים חצי' : 'מדפים למעלה', 1.4); }
    }

    const running = !menu.open && (playing || !session);
    if (running) {
      flightT += dt; prev.copy(ac.pos); if (!playing) autopilot();
      ac.update(dt);
      if (playing) { game.events(ac.events.splice(0)); if (game.update(dt, prev) === 'restart') start(game.mode); feel(); } else ac.events.length = 0;
      U.uTime.value += dt;
    }
    model.root.position.lerpVectors(ac.prevPos, ac.pos, ac.blend ?? 1); model.root.quaternion.slerpQuaternions(ac.prevQuat, ac.quat, ac.blend ?? 1);
    model.update(ac, running ? dt : 0, world, U.uNight.value);
    model.instruments.update(ac, dt, playing ? game.target : null, playing ? game.info : '');

    if (external) {
      // follow behind, turning only left and right so the horizon stays level
      const yaw = (-ac.heading * Math.PI) / 180; let dy = yaw - chaseYaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      if (playing) { chaseYaw = chase.userData.fresh ? yaw : chaseYaw + dy * Math.min(1, dt * 2.2); } else chaseYaw = yaw + 2.45 + Math.sin(flightT * 0.07) * 0.5;
      chase.userData.fresh = false; const D = playing ? 11 : innerWidth < innerHeight ? 13 : 9.5, H = playing ? 3.0 : 1.5;
      chase.rotation.y = chaseYaw; chase.position.set(Math.sin(chaseYaw) * D, H, Math.cos(chaseYaw) * D).add(model.root.position); chase.position.y = Math.max(chase.position.y, world.groundAt(chase.position.x, chase.position.z) + 1.6);
    }
    if (!session) { e1.set(input.look.pitch + (external ? (playing ? -0.14 : -0.02) : -0.10), input.look.yaw, 0); camera.quaternion.setFromEuler(e1); camera.position.set(0, 0, 0); }

    // gloves
    for (const s of ['left', 'right']) {
      const h = input.hands[s], g = model.gloves[s], v = hands[s]; g.visible = !!session && h.present && !external && !menu.open; if (!g.visible) continue;
      const anchor = s === 'right' ? model.stick : model.throttle;
      if (h.grip && playing) { if (g.parent !== anchor) { anchor.add(g); g.position.set(0, s === 'right' ? 0.42 : 0.175, 0); g.rotation.set(Math.PI / 2, 0, 0); g.userData.cuff.rotation.set(0.35, 0, s === 'right' ? -0.25 : 0.2); } }
      else { if (g.parent !== v.free) { v.free.add(g); g.position.set(0, 0, 0); g.rotation.set(0.5, 0, 0); g.userData.cuff.rotation.set(0.5, 0, 0); } v.free.position.copy(h.pos); v.free.quaternion.copy(h.quat); }
    }

    const rate = Math.hypot(ac.omega.x, ac.omega.y, ac.omega.z);
    veil.update(dt, playing && ac.crashed ? 0.82 : needCentre > 0 && session ? 1 : 0, session && settings.comfort === 'on' && playing && !menu.open && !ac.onGround ? clamp((rate - 0.22) / 0.9, 0, 0.8) : 0);
    message.update(menu.open ? 9 : dt);
    scene.updateMatrixWorld(); eye.setFromMatrixPosition(camera.matrixWorld);
    sun.target.position.copy(model.root.position); sun.position.copy(U.uSunDir.value).multiplyScalar(12).add(model.root.position);
    const vh = session ? renderer.xr.getBaseLayer?.()?.framebufferHeight || renderer.xr.getBaseLayer?.()?.textureHeight : 0; U.uViewH.value = vh || renderer.domElement.height;
    terrain.update(eye); scenery.update(flightT, running ? dt : 0, eye, ac.wind); clouds.update(eye, dt);
    audio.update(ac, running && playing, external);
    renderer.render(scene, camera);
  }

  // gentle circling over the coast behind the title page
  function autopilot() { ac.input.roll = clamp((Math.hypot(ac.pos.x - 2600, ac.pos.z - 1500) - 2000) * 0.0008, -0.1, 0.35) + 0.12; ac.input.pitch = clamp((430 - ac.pos.y) * 0.01, -0.4, 0.4); ac.input.throttle = 0.6; if (ac.crashed) attract(); }

  function feel() {
    if (!session || ac.crashed) return;
    if (ac.stall > 0.12 || (ac.alpha > 0.22 && ac.airTime > 0.5)) input.buzz(0.25 + ac.stall * 0.5, 45, 'right');
    else if (ac.onGround && ac.wheelSpeed > 3) input.buzz(clamp(ac.wheelSpeed / 130, 0.03, 0.2), 30);
    else if (Math.abs(ac.g - 1) > 1.6) input.buzz(0.12, 40, 'right');
  }

  // if the headset cannot hold its frame rate, shorten draw distances step by step
  function watchSpeed(raw) {
    const target = 1 / (session.frameRate || 72); frames++; if (raw > target * 1.45) slow++;
    if (frames < 220) return; const bad = slow / frames; frames = slow = 0;
    if (bad > 0.12 && quality < 3) setQuality(quality + 1);
  }
  function setQuality(l) { quality = l; U.uTreeDist.value = [2600, 1900, 1300, 800][l]; terrain.lodScale = [1, 0.8, 0.6, 0.45][l]; renderer.xr.setFoveation([0.7, 1, 1, 1][l]); clouds.mesh.geometry.instanceCount = Math.floor(clouds.n * [1, 1, 0.7, 0.45][l]); }

  function resize() { if (session) return; renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.fov = camera.aspect < 0.8 ? 88 : 72;
    // on the title page, centre the view on the part the text panel leaves free
    const home = !$('home').hidden, w = innerWidth, h = innerHeight, narrow = w <= 820;
    if (home) camera.setViewOffset(w, h, narrow ? 0 : $('home').firstElementChild.offsetWidth / 2, narrow ? h * 0.33 : 0, w, h); else camera.clearViewOffset();
    camera.updateProjectionMatrix(); }
  addEventListener('resize', resize); resize();
  applySettings(); attract();
  progress(0.97, 'חימום מנועים…'); await pause();
  renderer.setAnimationLoop(frame);
  progress(1); document.body.classList.add('ready');
  // handles for automated checks
  window.sim = { ac, game, input, world, renderer, scene, camera, model, settings, menu, message, terrain, scenery, clouds, rig, seat, start, act, applySettings, setView, setQuality, showMenu, get quality() { return quality; }, get session() { return session; } };
}
boot().catch((e) => { console.error(e); $('status').textContent = 'משהו השתבש בטעינה: ' + e.message; });
