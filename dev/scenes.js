// Dev helper (in the /xr page, flat mode): pose the aircraft for a screenshot, then freeze.
window.scene_ = async (o) => {
  const s = sim, w = (ms) => new Promise((r) => setTimeout(r, ms)); if (!document.getElementById('home').hidden) document.getElementById('desk').click();
  if (o.time) { s.settings.time = o.time; s.applySettings(); } s.start(o.mode || 'free'); if (o.pose) s.ac.reset(o.pose); if (o.view) s.setView(true);
  s.input.look.yaw = o.yaw || 0; s.input.look.pitch = o.pitch || 0; await w(o.wait || 900); s.input.look.yaw = o.yaw || 0; s.input.look.pitch = o.pitch || 0; await w(150);
  return { calls: s.renderer.info.render.calls, tris: s.renderer.info.render.triangles, agl: Math.round(s.ac.agl), crashed: s.ac.crashed };
};
