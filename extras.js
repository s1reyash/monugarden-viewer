// rev10 extras: animated water (fountain + reflecting pool + bird bath), CC0/CC-BY ambient audio (positional fountain),
// subtle wildlife (butterflies near the flower beds, an occasional white dove). Everything is procedural or tiny; no extra models.
import * as THREE from 'three';
const TAU = Math.PI * 2, rnd = (a, b) => a + Math.random() * (b - a);
const B = (x, y, z = 0) => new THREE.Vector3(x, z, -y);          // Blender -> three
export const FOUNTAIN = { x: 0, y: -19.5 };
// ---------- textures (canvas, generated at load) ----------
function waterNormalTex(s = 256) {   // tileable sum-of-sines height field -> normal map
  const c = document.createElement('canvas'); c.width = c.height = s; const x = c.getContext('2d'); const img = x.createImageData(s, s);
  const W = []; for (let i = 0; i < 9; i++) W.push([Math.round(rnd(1, 7)) * (Math.random() < .5 ? -1 : 1), Math.round(rnd(1, 7)), rnd(0, TAU), rnd(.4, 1) / (i + 1.5)]);
  const h = (u, v) => W.reduce((a, [kx, ky, ph, am]) => a + am * Math.sin(TAU * (kx * u + ky * v) + ph), 0);
  for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) {
    const u = i / s, v = j / s, e = 1 / s, dx = (h(u + e, v) - h(u - e, v)) * 2.2, dy = (h(u, v + e) - h(u, v - e)) * 2.2;
    const n = new THREE.Vector3(-dx, -dy, 1).normalize(), k = 4 * (j * s + i);
    img.data[k] = (n.x * .5 + .5) * 255; img.data[k + 1] = (n.y * .5 + .5) * 255; img.data[k + 2] = (n.z * .5 + .5) * 255; img.data[k + 3] = 255;
  }
  x.putImageData(img, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
function streakTex() {   // vertical streaks for falling water sheets (alpha + colour)
  const c = document.createElement('canvas'); c.width = 128; c.height = 256; const x = c.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 90; i++) { const px = Math.random() * 128, w = rnd(.6, 2.6), a = rnd(.25, .9);
    const g = x.createLinearGradient(0, 0, 0, 256); const o = Math.random();
    g.addColorStop(0, `rgba(255,255,255,${a})`); g.addColorStop(o, `rgba(255,255,255,${a * .3})`); g.addColorStop(1, `rgba(255,255,255,${a})`);
    x.fillStyle = g; x.fillRect(px, 0, w, 256); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
function dotTex() { const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d');
  const g = x.createRadialGradient(16, 16, 0, 16, 16, 16); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.5, 'rgba(255,255,255,.5)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 32, 32); return new THREE.CanvasTexture(c); }
function wingTex(hue) { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  x.fillStyle = `hsl(${hue},85%,55%)`; x.beginPath(); x.ellipse(32, 26, 30, 22, 0, 0, TAU); x.fill(); x.beginPath(); x.ellipse(26, 50, 18, 13, .4, 0, TAU); x.fill();
  x.fillStyle = 'rgba(20,14,10,.85)'; x.lineWidth = 4; x.strokeStyle = 'rgba(20,14,10,.9)'; x.beginPath(); x.ellipse(32, 26, 28, 20, 0, 0, TAU); x.stroke();
  for (let i = 0; i < 5; i++) { x.fillStyle = 'rgba(255,255,255,.85)'; x.beginPath(); x.arc(rnd(40, 58), rnd(10, 36), 2.5, 0, TAU); x.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
const cylUV = (mesh, cx, cz) => {   // world-space cylindrical UV around the fountain axis
  const g = mesh.geometry, p = g.attributes.position; mesh.updateWorldMatrix(true, false); const v = new THREE.Vector3(), uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld); uv[2 * i] = (Math.atan2(v.z - cz, v.x - cx) / TAU + .5) * 6; uv[2 * i + 1] = v.y * .9; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
};
const planarUV = (mesh, s) => { const g = mesh.geometry, p = g.attributes.position; mesh.updateWorldMatrix(true, false); const v = new THREE.Vector3(), uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld); uv[2 * i] = v.x / s; uv[2 * i + 1] = v.z / s; } g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); };

export function setupExtras({ scene, camera, root, Q }) {
  const upd = [];
  // ---------- water ----------
  const nrm = waterNormalTex(), nrm2 = nrm.clone(); nrm2.needsUpdate = true;
  const still = new THREE.MeshPhysicalMaterial({ color: 0x0b2227, roughness: .05, metalness: 0, envMapIntensity: 1.5, normalMap: nrm, normalScale: new THREE.Vector2(.25, .25),
    clearcoat: 1, clearcoatRoughness: .02, clearcoatNormalMap: nrm2, clearcoatNormalScale: new THREE.Vector2(.35, .35), transparent: true, opacity: .93 });
  const streak = streakTex();
  const fall = new THREE.MeshStandardMaterial({ color: 0xeaf6fa, map: streak, alphaMap: streak, transparent: true, opacity: .7, roughness: .1, metalness: 0,
    depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.3 });
  const fx = FOUNTAIN.x, fz = -FOUNTAIN.y;
  root.traverse((o) => {
    if (!o.isMesh) return; const n = o.name + '|' + (o.parent?.name || '');
    if (/fountain_water|pool_water|BB05_water/.test(n)) { planarUV(o, 1.6); o.material = still; o.castShadow = false; o.receiveShadow = true; o.userData.noTileClip = true; }
    else if (/fountain_fall|fountain_jet/.test(n)) { cylUV(o, fx, fz); o.material = fall; o.castShadow = false; o.renderOrder = 2; o.userData.noTileClip = true; o.userData.liveSheet = true; }
  });
  upd.push((dt, t) => { nrm.offset.set(t * .021, t * .013); nrm2.offset.set(-t * .017, t * .024); streak.offset.y = (streak.offset.y + dt * 1.1) % 1; });
  // droplet particles off both bowl rims + the top jet
  {
    const N = 700, pos = new Float32Array(N * 3), P = [];
    for (let i = 0; i < N; i++) { const k = i % 10; P.push(k < 6 ? { r0: .86, y0: 1.36, y1: .42, a: rnd(0, TAU), t: rnd(0, 1), v: rnd(.15, .35) }
      : k < 9 ? { r0: .46, y0: 1.93, y1: 1.34, a: rnd(0, TAU), t: rnd(0, 1), v: rnd(.1, .25) } : { jet: true, a: rnd(0, TAU), t: rnd(0, 1), v: rnd(.05, .22) }); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({ size: .035, map: dotTex(), transparent: true, opacity: .75, depthWrite: false, color: 0xf2fbff });
    const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; scene.add(pts);
    const G = 9.81;
    upd.push((dt) => {
      for (let i = 0; i < N; i++) { const p = P[i]; let x, y, r;
        if (p.jet) { const T = .55; p.t = (p.t + dt / T) % 1; const s = p.t * T; y = 2.42 + 2.6 * s - .5 * G * s * s; r = p.v * s * 4; if (y < 1.93) { p.t = 0; y = 2.42; r = 0; } }
        else { const H = p.y0 - p.y1, T = Math.sqrt(2 * H / G); p.t = (p.t + dt / T) % 1; const s = p.t * T; y = p.y0 - .5 * G * s * s; r = p.r0 + p.v * s; }
        pos[3 * i] = fx + Math.cos(p.a) * r; pos[3 * i + 1] = y; pos[3 * i + 2] = fz + Math.sin(p.a) * r; }
      geo.attributes.position.needsUpdate = true;
    });
  }
  // ---------- ambient audio: starts on the first click/tap/key (browser autoplay rules), mute toggle ----------
  const btn = document.getElementById('btnSound'); let audio = null, muted = localStorage.getItem('showroomMuted') === '1';
  const label = () => { if (!btn) return; btn.textContent = !audio ? '🔈 Sound (click to start)' : muted ? '🔇 Sound off' : '🔊 Sound on'; btn.setAttribute('aria-pressed', String(!!audio && !muted)); };
  function startAudio() {
    if (audio || Q.has('manual') || Q.has('nosound')) return;
    const L = new THREE.AudioListener(); camera.add(L); audio = { L };
    const al = new THREE.AudioLoader();
    const g = (url, cb) => al.load(url, cb, undefined, () => {});
    const birds = new THREE.Audio(L), breeze = new THREE.Audio(L), water = new THREE.PositionalAudio(L);
    g('assets/audio/birds_loop.mp3', (b) => { birds.setBuffer(b); birds.setLoop(true); birds.setVolume(.32); birds.play(); });
    g('assets/audio/breeze_loop.mp3', (b) => { breeze.setBuffer(b); breeze.setLoop(true); breeze.setVolume(.16); breeze.play(); });
    const holder = new THREE.Object3D(); holder.position.set(fx, 1.2, fz); scene.add(holder); holder.add(water);
    water.setRefDistance(2.2); water.setRolloffFactor(1.7); water.setDistanceModel('inverse'); water.setMaxDistance(80);
    g('assets/audio/fountain_loop.mp3', (b) => { water.setBuffer(b); water.setLoop(true); water.setVolume(1.0); water.play(); });
    L.setMasterVolume(muted ? 0 : 1); if (L.context.state === 'suspended') L.context.resume(); label();
  }
  addEventListener('pointerdown', startAudio, { capture: true }); addEventListener('keydown', startAudio, { capture: true });
  if (btn) btn.addEventListener('click', (e) => { e.stopPropagation(); if (!audio) { muted = false; startAudio(); }
    else { muted = !muted; audio.L.setMasterVolume(muted ? 0 : 1); if (!muted) audio.L.context.resume(); }
    localStorage.setItem('showroomMuted', muted ? '1' : '0'); label(); });
  label();
  // ---------- butterflies (6, each visible ~20 s then away 25-70 s) ----------
  const BEDS = [[-6.55, -40], [6.55, -40], [-8.45, -34], [8.45, -28], [-7.15, -20.3], [7.15, -20.3], [8.5, 12.5], [-8.5, 12.5], [8.5, -4.5], [-8.5, -4.5]];
  const bodyM = new THREE.MeshBasicMaterial({ color: 0x1a1410 });
  const flies = [];
  for (let i = 0; i < 6; i++) {
    const g = new THREE.Group(), wm = new THREE.MeshBasicMaterial({ map: wingTex([30, 45, 200, 0, 50, 280][i]), transparent: true, alphaTest: .4, side: THREE.DoubleSide });
    const wg = new THREE.PlaneGeometry(.055, .06).translate(.0275, 0, 0).rotateX(-Math.PI / 2);
    const wl = new THREE.Mesh(wg, wm), wr = new THREE.Mesh(wg, wm); wr.scale.x = -1; g.add(wl, wr);
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(.004, .004, .045, 5).rotateX(Math.PI / 2), bodyM));
    g.visible = false; scene.add(g);
    flies.push({ g, wl, wr, bed: BEDS[i % BEDS.length], on: false, timer: rnd(3, 25) + i * 4, ph: rnd(0, TAU), f: rnd(.25, .45), last: new THREE.Vector3() });
  }
  upd.push((dt, t) => { for (const b of flies) {
    b.timer -= dt; if (b.timer <= 0) { b.on = !b.on; b.timer = b.on ? rnd(14, 26) : rnd(25, 70); if (b.on) b.bed = BEDS[Math.floor(Math.random() * BEDS.length)]; b.g.visible = b.on; }
    if (!b.on) continue; const s = t * b.f + b.ph;
    const p = B(b.bed[0] + 1.6 * Math.sin(s * 1.3) + .6 * Math.sin(s * 3.1), b.bed[1] + 1.1 * Math.cos(s * .9) + .5 * Math.sin(s * 2.3), .45 + .35 * Math.sin(s * 1.7) ** 2 + .1 * Math.sin(t * 7));
    const v = p.clone().sub(b.last); b.last.copy(p); b.g.position.copy(p); if (v.lengthSq() > 1e-8) b.g.lookAt(p.clone().add(v));
    const fl = .25 + 1.05 * Math.abs(Math.sin(t * 17 + b.ph)); b.wl.rotation.z = fl; b.wr.rotation.z = -fl; } });
  // ---------- dove: crosses the garden every ~40-90 s; ~half the time lands on a wall cap, pier or the fountain rim ----------
  {
    const white = new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: .8 }), beak = new THREE.MeshStandardMaterial({ color: 0xd09a80 });
    const d = new THREE.Group(); const body = new THREE.Mesh(new THREE.SphereGeometry(.11, 10, 7).scale(.85, .8, 1.6), white); d.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(.06, 8, 6), white); head.position.set(0, .07, -.17); d.add(head);
    const bk = new THREE.Mesh(new THREE.ConeGeometry(.012, .04, 5).rotateX(-Math.PI / 2), beak); bk.position.set(0, .065, -.235); d.add(bk);
    const tail = new THREE.Mesh(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-.07, 0, .3), new THREE.Vector3(.07, 0, .3), new THREE.Vector3(0, .01, .12)]), new THREE.MeshStandardMaterial({ color: 0xf0f0ec, side: THREE.DoubleSide })); d.add(tail);
    const wingG = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, -.08), new THREE.Vector3(.36, 0, .02), new THREE.Vector3(.30, 0, .12), new THREE.Vector3(0, 0, .09)]);
    wingG.setIndex([0, 1, 2, 0, 2, 3]); wingG.computeVertexNormals();
    const wmat = new THREE.MeshStandardMaterial({ color: 0xf6f6f2, side: THREE.DoubleSide, roughness: .85 });
    const wl = new THREE.Mesh(wingG, wmat), wr = new THREE.Mesh(wingG, wmat); wr.scale.x = -1; wl.position.y = wr.position.y = .04; d.add(wl, wr);
    d.traverse((o) => { o.castShadow = true; }); d.visible = false; scene.add(d);
    const PERCH = [[17, -30, 2.42, 0], [-17, -24, 2.42, 0], [17, 6, 2.42, 0], [-17, 16, 2.42, 0], [2, -46, 2.92, 0], [-2, -46, 2.92, 0], [2, -14, 2.92, 0], [-2, -14, 2.92, 0], ['rim', 0, 0, 0]];
    let st = { phase: 'wait', t: rnd(10, 22) }, curve = null;
    const far = () => { const a = rnd(0, TAU); return B(Math.cos(a) * 70, -12 + Math.sin(a) * 70, rnd(9, 16)); };
    const perchPos = () => { const p = PERCH[Math.floor(Math.random() * PERCH.length)];
      if (p[0] === 'rim') { const a = rnd(0, TAU); return B(FOUNTAIN.x + Math.cos(a) * 2.06, FOUNTAIN.y + Math.sin(a) * 2.06, .52); } return B(p[0] + (p[0] === 17 || p[0] === -17 ? 0 : rnd(-.1, .1)), p[1] + (Math.abs(p[0]) === 17 ? rnd(-4, 4) : 0), p[2]); };
    const fly = (a, b, landing) => { const m = a.clone().lerp(b, .5); m.y = Math.max(a.y, b.y) + rnd(2, 5); const m2 = b.clone().lerp(m, .35); if (landing) m2.y = b.y + 1.2;
      curve = new THREE.CubicBezierCurve3(a, m, m2, b); return curve.getLength() / (landing ? 7 : 9); };
    const prev = new THREE.Vector3();
    upd.push((dt, t) => {
      st.t -= dt;
      if (st.phase === 'wait') { if (st.t <= 0) { const a = far(); const land = Math.random() < .55; const b = land ? perchPos() : far();
        st = { phase: land ? 'in' : 'across', dur: fly(a, b, land), u: 0, t: 0 }; d.visible = true; prev.copy(a); } return; }
      if (st.phase === 'perch') { wl.rotation.z = .1; wr.rotation.z = -.1; head.position.y = .07 + .01 * Math.sin(t * 5); body.rotation.x = 0;
        if (st.t <= 0) { const a = d.position.clone(); st = { phase: 'out', dur: fly(a, far(), false), u: 0, t: 0 }; prev.copy(a); } return; }
      st.u = Math.min(1, st.u + dt / st.dur); const p = curve.getPointAt(st.u); d.position.copy(p);
      const v = p.clone().sub(prev); prev.copy(p); if (v.lengthSq() > 1e-8) { const look = p.clone().add(v.setY(v.y * .3)); d.lookAt(look); d.rotateY(Math.PI); }
      const glide = st.phase === 'in' && st.u > .82; const fl = glide ? .15 : .9 * Math.sin(t * 38);
      wl.rotation.z = fl; wr.rotation.z = -fl;
      if (st.u >= 1) { if (st.phase === 'in') { st = { phase: 'perch', t: rnd(6, 14) }; d.rotation.x = 0; d.rotation.z = 0; }
        else { st = { phase: 'wait', t: rnd(40, 90) }; d.visible = false; } }
    });
  }
  let T = 0;
  return { update(dt) { T += dt; for (const f of upd) f(dt, T); } };
}
