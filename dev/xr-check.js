// Runs inside the /xr page: drives the emulated headset like a player would and reports what happened.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), out = {}, s = sim, dev = xrDevice, R = dev.controllers.right, L = dev.controllers.left, V = s.camera.position.constructor;
  const until = async (f, ms = 8000) => { const t = performance.now(); while (!f() && performance.now() - t < ms) await wait(30); return !!f(); };
  if (!s.session) { document.getElementById('vr').click(); await until(() => s.session && s.rig.position.lengthSq() > 0); await wait(800); }
  const head = () => s.seat.worldToLocal(s.camera.getWorldPosition(new V())).toArray().map((v) => +v.toFixed(3)); out.headAtEyePoint = head();
  // aim the right controller at the centre of a menu item
  const Q = s.camera.quaternion.constructor, M = s.camera.matrix.constructor;
  const aim = (id, c = R) => { const it = s.menu.items.find((q) => q.id === id), u = (it.x + it.w / 2) / s.menu.W - 0.5, v = 0.5 - (it.y + it.h / 2) / s.menu.H, g = s.menu.mesh.geometry.parameters, target = s.menu.mesh.localToWorld(new V(u * g.width, v * g.height, 0)); s.rig.worldToLocal(target); const from = new V(0.2, -0.35, -0.2).applyQuaternion(s.rig.quaternion.clone().invert()).add(s.rig.worldToLocal(s.seat.getWorldPosition(new V()))), q = new Q().setFromRotationMatrix(new M().lookAt(from, target, new V(0, 1, 0))); setRay(c, from, q); };
  // the target ray is offset from the emulated device pose, so solve for the pose that puts the ray where we want it
  const setRay = (c, p, q) => { c.position.set(p.x, p.y + 1.6 - 1.6 + base.y, p.z); c.quaternion.set(q.x, q.y, q.z, q.w); };
  const base = { y: 0 }; { const f = s.input.hands.right; c0: { R.position.set(0, 1, 0); R.quaternion.set(0, 0, 0, 1); await wait(150); base.y = 1 - f.rayPos.y; base.dx = f.rayPos.x; base.dz = f.rayPos.z; } }
  const press = async (c, id, ms = 140) => { c.updateButtonValue(id, 1); await wait(ms); c.updateButtonValue(id, 0); await wait(ms); };
  aim('set:wind:breeze'); await wait(250); out.hover = s.menu.hover; await press(R, 'trigger'); out.wind = s.settings.wind; aim('set:wind:calm'); await wait(200); await press(R, 'trigger');
  aim('go:free'); await wait(250); await press(R, 'trigger'); await wait(500); out.started = s.game.mode + ' menu=' + s.menu.open + ' ground=' + s.ac.onGround; out.headAfterStart = head();
  // throttle: thumbstick, then by hand
  L.updateAxes('thumbstick', 0, -1); await until(() => s.ac.input.throttle > 0.5); L.updateAxes('thumbstick', 0, 0); await wait(100); out.throttleStick = +s.ac.input.throttle.toFixed(2);
  const fwd = new V(0, 0, -1).applyQuaternion(s.rig.quaternion.clone().invert()); L.position.set(-0.3, 1.1, 0); await wait(80); L.updateButtonValue('squeeze', 1); await wait(150); L.position.set(-0.3 + fwd.x * 0.2, 1.1, fwd.z * 0.2); await wait(200); out.throttleHand = +s.ac.input.throttle.toFixed(2); out.leftGloveOnLever = s.model.gloves.left.parent === s.model.throttle;
  // take off with the virtual stick: grip, then tilt the wrist back about the cockpit's right axis
  const right = new V(1, 0, 0).applyQuaternion(s.rig.quaternion.clone().invert()), q0 = new Q(), set = (pit, rol) => { const a = new Q().setFromAxisAngle(right, pit), b = new Q().setFromAxisAngle(fwd, rol); const q = b.multiply(a).multiply(q0); R.quaternion.set(q.x, q.y, q.z, q.w); };
  R.position.set(0.1, 1.0, -0.1); set(0, 0); await wait(100); R.updateButtonValue('squeeze', 1); await wait(150); out.neutral = [s.ac.input.pitch, s.ac.input.roll].map((v) => +v.toFixed(2)); out.rightGloveOnStick = s.model.gloves.right.parent === s.model.stick;
  await until(() => s.ac.ias > 31, 30000); set(0.25, 0); await wait(250); out.pull = +s.ac.input.pitch.toFixed(2); await until(() => s.ac.agl > 60, 25000); out.agl = +s.ac.agl.toFixed(0); out.crash = s.ac.crashed;
  set(0.05, 0.3); await wait(1500); out.rollRight = +s.ac.input.roll.toFixed(2); out.bankDeg = +(s.ac.bank * 57.3).toFixed(0); out.stickTilt = [s.model.stick.rotation.x, s.model.stick.rotation.z].map((v) => +v.toFixed(2)); R.updateButtonValue('squeeze', 0); set(0, 0); await wait(2500); out.bankReleased = +(s.ac.bank * 57.3).toFixed(0);
  await press(R, 'a-button'); out.flaps = s.ac.input.flaps; await press(R, 'b-button'); await press(L, 'y-button'); out.menuOnY = s.menu.open; await press(L, 'y-button'); await press(L, 'x-button'); await wait(300); out.externalHead = head(); out.external = s.seat.parent !== s.model.root; await press(L, 'x-button'); await wait(300);
  out.calls = s.renderer.info.render.calls; out.tris = s.renderer.info.render.triangles; out.msg = s.message.key; return out;
})()
