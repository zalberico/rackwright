/* Rackwright 3D scene. Units: metres; catalog dimensions are mm. */
(function (root) {
  const T = root.THREE, MM = 0.001, U = 44.45 * MM;
  const ACC = 0xff4f00;

  function init(canvas, { onHover, onPick }) {
    if (T.ColorManagement) T.ColorManagement.legacyMode = false;
    const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.outputEncoding = T.sRGBEncoding;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.92;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;

    const scene = new T.Scene();
    if (T.RoomEnvironment) {
      const pm = new T.PMREMGenerator(renderer);
      scene.environment = pm.fromScene(new T.RoomEnvironment(), 0.04).texture;
    }
    scene.add(new T.HemisphereLight(0xffffff, 0x8a8f99, scene.environment ? 0.35 : 1.0));
    const sun = new T.DirectionalLight(0xffffff, 1.6);
    sun.position.set(1.6, 3.2, 2.2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.radius = 6;
    Object.assign(sun.shadow.camera, { left: -2.5, right: 2.5, top: 2.5, bottom: -2.5, near: 0.5, far: 8 });
    scene.add(sun);
    const ground = new T.Mesh(new T.PlaneGeometry(12, 12), new T.ShadowMaterial({ opacity: 0.22 }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

    const camera = new T.PerspectiveCamera(32, 1, 0.02, 60);
    const controls = new T.OrbitControls(camera, canvas);
    controls.enableDamping = true; controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.495; controls.minDistance = 0.4; controls.maxDistance = 12;

    let world = new T.Group(); scene.add(world);
    let pickables = [], devByKey = {}, frame = { h: 0.4, w: 0.6, d: 0.5 }, explode = false, last = null, view = 'iso';
    let hoverObj = null, selKey = null;

    function size() {
      const r = canvas.getBoundingClientRect();
      renderer.setSize(r.width, r.height, false);
      camera.aspect = r.width / Math.max(1, r.height); camera.updateProjectionMatrix();
    }
    new ResizeObserver(size).observe(canvas);

    // ---------- materials ----------
    const M = {
      alu: new T.MeshStandardMaterial({ color: 0xd9dbde, metalness: 0.85, roughness: 0.32 }),
      gph: new T.MeshStandardMaterial({ color: 0x2b2d31, metalness: 0.6, roughness: 0.45 }),
      white: new T.MeshStandardMaterial({ color: 0xf2f2f0, metalness: 0.05, roughness: 0.55 }),
      silver: new T.MeshStandardMaterial({ color: 0xc9ccd1, metalness: 0.7, roughness: 0.35 }),
      dark: new T.MeshStandardMaterial({ color: 0x1a1b1e, metalness: 0.3, roughness: 0.6 }),
      gold: new T.MeshStandardMaterial({ color: 0xb79a6b, metalness: 0.9, roughness: 0.38 }),
      lens: new T.MeshStandardMaterial({ color: 0x0b0c0e, metalness: 0.2, roughness: 0.15 }),
      acc: new T.MeshStandardMaterial({ color: ACC, emissive: ACC, emissiveIntensity: 0.35, roughness: 0.4 })
    };
    const cableMat = {
      data: new T.MeshStandardMaterial({ color: 0x3a3d44, roughness: 0.7 }),
      poe: new T.MeshStandardMaterial({ color: ACC, roughness: 0.55 }),
      up: new T.MeshStandardMaterial({ color: 0x111111, roughness: 0.4, metalness: 0.4 })
    };
    const texCache = new Map();

    function rbox(w, h, d, r, mat) {
      const g = T.RoundedBoxGeometry ? new T.RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2)) : new T.BoxGeometry(w, h, d);
      const m = new T.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true; return m;
    }
    function box(w, h, d, mat) { const m = new T.Mesh(new T.BoxGeometry(w, h, d), mat); m.castShadow = true; m.receiveShadow = true; return m; }

    // ---------- front-panel textures ----------
    function frontTex(it, wmm, hmm) {
      const id = it.id + ':' + wmm + 'x' + hmm;
      if (texCache.has(id)) return texCache.get(id);
      const s = 3, c = document.createElement('canvas');
      c.width = Math.round(wmm * s); c.height = Math.round(hmm * s);
      const g = c.getContext('2d'), W = c.width, H = c.height;
      const look = it.look, p = it.ports || {};
      const bg = { spark: '#b39867', studio: '#d6d8db', sw: '#e9eaea', agg: '#e9eaea', nas: '#ececeb', ups: '#ececeb', pdu: '#2a2c30', tower: '#efefee', modem: '#f3f3f2', gw: '#e9eaea', gwsm: '#f2f2f1', swsm: '#f2f2f1', nasdesk: '#f0f0ef' }[look] || '#eeeeee';
      g.fillStyle = bg; g.fillRect(0, 0, W, H);
      const port = (x, y, w, h, kind) => {
        g.fillStyle = '#16171a'; g.fillRect(x, y, w, h);
        g.fillStyle = '#2d3036'; g.fillRect(x + w * .18, y + h * .15, w * .64, h * .5);
        if (kind === 'poe') { g.fillStyle = '#ff4f00'; g.fillRect(x, y - 3 * s, w, 1.2 * s); }
        else if (kind === 'eth') { g.fillStyle = '#4da3ff'; g.fillRect(x, y - 3 * s, w, 1.2 * s); }
      };
      const sfp = (x, y, w, h) => { g.fillStyle = '#0f1012'; g.fillRect(x, y, w, h); g.strokeStyle = '#8b8f96'; g.lineWidth = s * .6; g.strokeRect(x, y, w, h); };
      if (look === 'spark') {
        g.fillStyle = '#9f845a';
        for (let y = 4 * s; y < H; y += 5 * s) for (let x = (y / s % 10) ? 4 * s : 6.5 * s; x < W; x += 5 * s) { g.beginPath(); g.arc(x, y, 1.5 * s, 0, 7); g.fill(); }
      } else if (look === 'studio') {
        g.fillStyle = '#26282c';
        const y = H * .58; [[.08, 5], [.13, 5]].forEach(([f]) => g.fillRect(W * f, y, 4 * s, 8 * s));
        g.fillRect(W * .2, y + 2 * s, 18 * s, 2 * s);
        g.fillStyle = '#eaf6ea'; g.fillRect(W * .9, y + 3 * s, 2 * s, 2 * s);
      } else if (['nas', 'nasdesk'].includes(look)) {
        const n = it.bays || 4, vertical = look === 'nasdesk';
        for (let i = 0; i < n; i++) {
          g.fillStyle = '#d5d7da';
          if (vertical) { const bw = W * .8 / n; g.fillRect(W * .1 + i * bw + s, H * .2, bw - 2 * s, H * .7); g.fillStyle = '#9aa0a8'; g.fillRect(W * .1 + i * bw + bw * .35, H * .25, bw * .3, 2 * s); }
          else { const bw = W * .72 / n; g.fillRect(W * .2 + i * bw + s, H * .12, bw - 2 * s, H * .76); g.fillStyle = '#4da3ff'; g.fillRect(W * .2 + i * bw + 4 * s, H * .2, 2 * s, 2 * s); }
        }
        g.fillStyle = '#1c1d20'; if (!vertical) g.fillRect(W * .04, H * .3, W * .1, H * .4);
      } else if (look === 'ups' || look === 'tower') {
        g.fillStyle = '#1c1d20'; g.fillRect(W * .04, H * .25, W * .12, H * .45);
        g.fillStyle = '#56d18b'; g.fillRect(W * .06, H * .35, W * .05, H * .08);
        g.fillStyle = '#d0d2d5'; for (let x = W * .25; x < W * .96; x += 4 * s) g.fillRect(x, H * .15, 1.6 * s, H * .7);
      } else if (look === 'pdu') {
        g.fillStyle = '#d9dadc'; g.fillRect(W * .03, H * .25, W * .08, H * .5);
        for (let i = 0; i < 8; i++) { const x = W * .16 + i * W * .1; g.fillStyle = '#0e0f11'; g.fillRect(x, H * .2, W * .06, H * .6); g.fillStyle = i % 3 ? '#56d18b' : '#2a2c30'; g.fillRect(x + W * .065, H * .3, s * 1.6, s * 1.6); }
      } else if (look === 'patch') {
        for (let i = 0; i < 24; i++) { const x = W * .07 + i * W * .036, r = i % 2; g.fillStyle = '#17181b'; g.fillRect(x, H * (.22 + r * .0), W * .026, H * .5); }
      } else if (look === 'modem') {
        g.fillStyle = '#4da3ff'; g.fillRect(W * .5 - 4 * s, H * .45, 8 * s, 1.5 * s);
      } else {
        // network gear: gateway / switch fronts
        const rj = [];
        for (const k of ['p10', 'p25', 'p1']) for (let i = 0; i < (p[k] || 0); i++) rj.push(k);
        const nsfp = (p.sfp || 0) + (p.s28 || 0);
        const poeN = it.poe ? it.poe.ports : 0;
        const eth = /Pro (Max|XG|HD)|Mission/.test(it.name);
        let x0 = W * (look === 'gw' ? .30 : .10);
        if (look === 'gw' || look === 'gwsm') {
          g.fillStyle = '#121316'; g.fillRect(W * .04, H * .2, W * (look === 'gw' ? .16 : .22), H * .6);
          g.fillStyle = '#4da3ff'; g.fillRect(W * .06, H * .42, W * .05, H * .12);
          if (look === 'gwsm') x0 = W * .32;
        }
        const rows = rj.length > 12 ? 2 : 1, per = Math.ceil(rj.length / rows);
        const pw = Math.min(14 * s, (W * .62 - x0 * .2) / Math.max(per + nsfp * 1.2, 8)), ph = Math.min(11 * s, H * (rows === 2 ? .32 : .5));
        rj.forEach((k, i) => {
          const r = rows === 2 ? i % 2 : 0, col = rows === 2 ? Math.floor(i / 2) : i;
          const y = rows === 2 ? H * (.16 + r * .42) : H * .32;
          port(x0 + col * (pw + s * 1.4), y + (eth ? 2 * s : 0), pw, ph, i < poeN ? 'poe' : eth ? 'eth' : '');
        });
        const sx = x0 + per * (pw + s * 1.4) + 6 * s;
        for (let i = 0; i < nsfp; i++) sfp(sx + i * (pw * 1.1 + 2 * s), H * .3, pw * 1.1, H * .34);
        if (look === 'agg') for (let i = 0; i < Math.min(nsfp, 32); i++) sfp(W * .08 + i * (W * .84 / Math.max(nsfp, 8)), H * .3, W * .84 / Math.max(nsfp, 8) - 2 * s, H * .34);
      }
      const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.anisotropy = 8;
      texCache.set(id, t); return t;
    }

    function devMesh(it, wmm, hmm, dmm, rounded) {
      const w = wmm * MM, h = hmm * MM, d = dmm * MM;
      const grp = new T.Group();
      const body = it.look === 'spark' ? M.gold : it.look === 'studio' ? M.silver : it.look === 'pdu' ? M.gph : M.white;
      const core = rounded ? rbox(w, h, d, it.look === 'studio' ? 0.018 : 0.004, body) : box(w, h, d, body);
      grp.add(core);
      const face = new T.Mesh(new T.PlaneGeometry(w * (rounded ? .97 : 1), h * (rounded ? .9 : 1)), new T.MeshStandardMaterial({ map: frontTex(it, wmm, hmm), roughness: it.look === 'spark' ? .45 : .6, metalness: it.look === 'spark' ? .6 : .1 }));
      face.position.z = d / 2 + 0.0006; grp.add(face);
      grp.userData.front = { w, h, d };
      return grp;
    }

    // ---------- endpoints ----------
    function endMesh(it) {
      const g = new T.Group(), L = it.look;
      if (L === 'ap' || L === 'express') {
        const s = L === 'express' ? .12 : .2;
        const m = rbox(s, .035, s, .02, M.white); m.position.y = .0175; g.add(m);
        const ring = new T.Mesh(new T.TorusGeometry(s * .14, .002, 8, 40), M.acc); ring.rotation.x = Math.PI / 2; ring.position.y = .036; g.add(ring);
      } else if (L === 'apwall') {
        const m = rbox(.1, .16, .035, .01, M.white); m.position.y = .08; g.add(m);
      } else if (L === 'apmesh') {
        const m = rbox(.07, .2, .04, .01, M.white); m.position.y = .1; g.add(m);
      } else if (L === 'bullet') {
        const b = new T.Mesh(new T.CylinderGeometry(.035, .035, .16, 24), M.white); b.rotation.x = Math.PI / 2; b.position.set(0, .09, 0); b.castShadow = true; g.add(b);
        const l = new T.Mesh(new T.CircleGeometry(.025, 24), M.lens); l.position.set(0, .09, .0801); g.add(l);
        const st = box(.02, .06, .02, M.white); st.position.set(0, .03, -.03); g.add(st);
      } else if (L === 'turret' || L === 'dome' || L === 'ptz') {
        const base = new T.Mesh(new T.CylinderGeometry(.06, .065, .025, 32), M.white); base.position.y = .0125; base.castShadow = true; g.add(base);
        const ball = new T.Mesh(new T.SphereGeometry(L === 'ptz' ? .06 : .045, 32, 16, 0, Math.PI * 2, 0, L === 'dome' ? Math.PI / 2 : Math.PI), L === 'dome' ? new T.MeshStandardMaterial({ color: 0x222428, roughness: .1, metalness: .3, transparent: true, opacity: .85 }) : M.white);
        ball.position.y = .025 + (L === 'dome' ? 0 : .04); if (L === 'dome') ball.rotation.x = 0; ball.castShadow = true; g.add(ball);
        const l = new T.Mesh(new T.CircleGeometry(.016, 20), M.lens); l.position.set(0, .07, L === 'ptz' ? .06 : .045); if (L !== 'dome') g.add(l);
      } else if (L === 'instant') {
        const m = rbox(.05, .07, .04, .012, M.white); m.position.y = .035; g.add(m);
        const l = new T.Mesh(new T.CircleGeometry(.012, 20), M.lens); l.position.set(0, .045, .0205); g.add(l);
      } else if (L === 'doorbell' || L === 'reader') {
        const m = rbox(.045, .13, .025, .01, L === 'reader' ? M.dark : M.white); m.position.y = .065; g.add(m);
        const l = new T.Mesh(new T.CircleGeometry(.01, 20), L === 'reader' ? M.acc : M.lens); l.position.set(0, .095, .0131); g.add(l);
      } else if (L === 'sensor') {
        const m = rbox(.03, .07, .02, .006, M.white); m.position.y = .035; g.add(m);
      } else if (L === 'phone') {
        const m = rbox(.18, .03, .14, .01, M.dark); m.position.y = .02; m.rotation.x = -.35; g.add(m);
        const scr = new T.Mesh(new T.PlaneGeometry(.12, .08), new T.MeshStandardMaterial({ color: 0x2a3b55, emissive: 0x1c2c44, roughness: .2 })); scr.position.set(0, .041, .005); scr.rotation.x = -Math.PI / 2 - .35 + Math.PI / 2 - Math.PI / 2; g.add(scr);
      } else if (L === 'u5g') {
        const m = rbox(.09, .14, .03, .01, M.white); m.position.y = .07; g.add(m);
      } else {
        const m = rbox(.11, .03, .09, .006, M.white); m.position.y = .015; g.add(m);
      }
      return g;
    }

    // ---------- rack ----------
    function rackMesh(rack) {
      const g = new T.Group();
      const W = rack.w * MM, D = rack.d * MM, Hin = rack.u * U, floor = rack.style === 'floor';
      const wall = rack.style === 'wall'; if (wall) rack = Object.assign({}, rack);
      const base = floor ? .09 : .02, top = base + Hin, mat = floor || wall ? M.gph : M.alu, post = .018;
      const H = top + (floor ? .04 : .016);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const p = box(post, H - base * (floor ? 0 : 1), post, mat); p.position.set(sx * (W / 2 - post / 2), (H + (floor ? 0 : base)) / 2, sz * (D / 2 - post / 2)); g.add(p);
      }
      const plate = (y, t) => { const p = box(W, t, D, mat); p.position.y = y; g.add(p); };
      plate(base - .006, .012); plate(top + .006, .012);
      if (rack.id === 'mini12') { const seam = box(W + .004, .006, D + .004, mat); seam.position.y = base + 6 * U + .003; g.add(seam); }
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const rail = box(.016, Hin, .003, mat); rail.position.set(sx * .2275, base + Hin / 2, sz * (D / 2 - .03)); g.add(rail);
      }
      // U markings on the front-left rail
      for (let u = 0; u < rack.u; u++) {
        const tick = box(.006, .0012, .0012, M.dark); tick.position.set(-.2275, base + u * U, D / 2 - .028); g.add(tick);
      }
      if (floor) {
        for (const sx of [-1, 1]) { const sp = new T.Mesh(new T.BoxGeometry(.004, H - .1, D - .04), new T.MeshStandardMaterial({ color: 0x1d1f22, transparent: true, opacity: .25, metalness: .5, roughness: .4 })); sp.position.set(sx * (W / 2 - .002), H / 2 + .03, 0); g.add(sp); }
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const c = new T.Mesh(new T.CylinderGeometry(.025, .025, .03, 20), M.dark); c.rotation.z = Math.PI / 2; c.position.set(sx * (W / 2 - .06), .025, sz * (D / 2 - .06)); g.add(c); }
      } else if (!wall) {
        for (const sx of [-1, 1]) { const h = new T.Mesh(new T.TorusGeometry(.04, .007, 10, 30, Math.PI), mat); h.position.set(sx * (W / 2 - .03), top + .012, 0); h.rotation.y = Math.PI / 2; h.castShadow = true; g.add(h); }
      }
      return { g, base, frontZ: D / 2 - .03, W, D, H };
    }

    // ---------- build ----------
    function render(plan) {
      last = plan;
      scene.remove(world); world.traverse(o => { if (o.geometry) o.geometry.dispose(); });
      world = new T.Group(); scene.add(world);
      pickables = []; devByKey = {};
      if (plan.empty) { frame = { h: .35, w: .6, d: .5 }; setView(view, true); return; }
      if (explode) { renderParts(plan); return; }
      const R = rackMesh(plan.rack); world.add(R.g);
      let extra = 0;
      const n = plan.slots.length;
      plan.slots.forEach((s, i) => {
        const yTop = R.base + s.top * U, pull = 0;
        const yBot = yTop - s.u * U;
        if (s.kind === 'shelf') {
          const sh = box(.44, .004, Math.min(R.D - .08, .4), M.silver); sh.position.set(0, yBot + .002, R.frontZ - .2 + pull); world.add(sh);
          const lip = box(.47, .012, .003, M.silver); lip.position.set(0, yBot + .006, R.frontZ + .002 + pull); world.add(lip);
          for (const d of s.items) {
            const [w, h, dd] = d.it.dim;
            const m = devMesh(d.it, w, h, dd, true);
            m.position.set(d.x * MM, yBot + .004 + h * MM / 2, R.frontZ - .012 - dd * MM / 2 + pull);
            tag(m, d); world.add(m);
          }
        } else {
          const d = s.items[0], [w, , dd] = d.it.dim, h = s.u * U - .001;
          const m = devMesh(d.it, w, h / MM, dd, false);
          m.position.set(0, yBot + h / 2 + .0005, R.frontZ + .004 - dd * MM / 2 + pull);
          tag(m, d); world.add(m);
          for (const sx of [-1, 1]) { const ear = box(.02, h, .003, M.white); ear.position.set(sx * .231, yBot + h / 2, R.frontZ + .0025 + pull); world.add(ear); }
        }
      });
      // beside the rack (UPS Tower)
      plan.floor.forEach((d, i) => {
        const [w, h, dd] = d.it.dim;
        const m = devMesh(d.it, w, h, dd, true);
        m.position.set(-R.W / 2 - .12 - i * .14, h * MM / 2, R.frontZ - dd * MM / 2); tag(m, d); world.add(m);
      });
      // endpoints in rows to the right, cables to their ports
      const ends = plan.ends, cols = Math.max(2, Math.min(4, Math.ceil(Math.sqrt(ends.length))));
      ends.forEach((d, i) => {
        const m = endMesh(d.it);
        const c = i % cols, r = Math.floor(i / cols);
        m.position.set(R.W / 2 + .16 + c * .22, 0, R.frontZ + .2 - r * .22 - (c % 2) * .05);
        m.rotation.y = -0.35;
        tag(m, d); world.add(m);
      });
      // cables: routed like a tidy rack. Out of the port, along the row to a side channel,
      // down the channel in a bundle, then across to the device. Endpoint runs leave at the bottom right.
      let laneL = 0, laneR = 0, laneF = 0;
      const V = (x, y, z) => new T.Vector3(x, y, z);
      const chX = Math.min(.236, R.W / 2 - .03);
      for (const l of plan.links) {
        const a = portPos(l.a);
        if (!a) continue;
        let pts;
        if (l.uplink) {
          const b = portPos(l.b); if (!b) continue;
          const i = laneR++, zc = R.frontZ + .016 + (i % 4) * .004, xc = chX - (i % 3) * .004;
          pts = [a, V(a.x, a.y, zc), V(xc, a.y, zc), V(xc, b.y, zc), V(b.x, b.y, zc), b];
        } else {
          const tgt = devByKey[l.key]; if (!tgt) continue;
          const p = tgt.getWorldPosition(new T.Vector3());
          if (tgt.userData.d.it.mount === 'end') {
            const i = laneR++, k = laneF++;
            const zc = R.frontZ + .016 + (i % 5) * .004, xc = chX - (i % 4) * .004;
            const fy = .005 + (k % 3) * .0045, fz = R.frontZ + .07 + (k % 8) * .0045, yIn = R.base + .012;
            const ex = R.W / 2 + .03 + (k % 8) * .0045;
            pts = [a, V(a.x, a.y, zc), V(xc, a.y, zc), V(xc, yIn, zc), V(xc, yIn, fz), V(ex, yIn, fz), V(ex + .02, fy, fz), V(p.x - .11, fy, fz), V(p.x - .11, fy, p.z), V(p.x - .03, fy, p.z), V(p.x, .015, p.z)];
          } else {
            const f = tgt.userData.front, side = -1;
            const i = laneL++, zc = R.frontZ + .016 + (i % 5) * .004, xc = side * (chX - (i % 4) * .004);
            const b = V(p.x + side * f.w * .34, p.y - f.h * .22, p.z + f.d / 2 + .002);
            if (tgt.userData.d.it.mount === 'floor') { const fy = .006 + (i % 3) * .004; pts = [a, V(a.x, a.y, zc), V(xc, a.y, zc), V(xc, R.base + .012, zc), V(-R.W / 2 - .03, fy, zc), V(b.x, fy, zc), V(b.x, b.y, b.z)]; }
            else pts = [a, V(a.x, a.y, zc), V(xc, a.y, zc), V(xc, b.y, zc), V(b.x, b.y, zc), b];
          }
        }
        const path = roundedPath(pts, .014);
        const tube = new T.Mesh(new T.TubeGeometry(path, pts.length * 18, l.uplink ? .0026 : .0019, 6, false), l.uplink ? cableMat.up : l.poe ? cableMat.poe : cableMat.data);
        tube.castShadow = true; world.add(tube);
      }
      const eW = ends.length ? .16 + cols * .22 : 0;
      frame = { h: R.H + extra, w: R.W + eW + (plan.floor.length ? .3 : 0), d: R.D, cx: eW * .42 - (plan.floor.length ? .15 : 0) };
      setView(view, true);
      applySel();
    }

    // ---------- exploded: every product on its own, labelled, no rack ----------
    const ORDER = ['internet', 'gateway', 'switch', 'rackacc', 'storage', 'power', 'compute', 'wifi', 'camera', 'alarm', 'access', 'talkav'];
    function label(text) {
      const c = document.createElement('canvas'), g = c.getContext('2d');
      c.width = 640; c.height = 112;
      g.font = '600 44px Geist, Inter, system-ui, sans-serif';
      const w = Math.min(620, g.measureText(text).width + 40);
      g.fillStyle = 'rgba(255,255,255,.92)'; g.strokeStyle = 'rgba(0,0,0,.12)'; g.lineWidth = 2;
      const x0 = (640 - w) / 2; g.beginPath(); g.roundRect ? g.roundRect(x0, 18, w, 76, 18) : g.rect(x0, 18, w, 76); g.fill(); g.stroke();
      g.fillStyle = '#111214'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 320, 57, 600);
      const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.anisotropy = 8;
      const sp = new T.Sprite(new T.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
      sp.scale.set(.46, .08, 1); sp.renderOrder = 10; return sp;
    }
    function renderParts(plan) {
      const seen = new Map();
      const all = [...plan.slots.flatMap(s => s.items), ...plan.floor, ...plan.ends];
      for (const d of all) { const k = d.it.id; if (!seen.has(k)) seen.set(k, { d, n: 0 }); seen.get(k).n++; }
      const list = [...seen.values()].sort((a, b) => (ORDER.indexOf(a.d.it.cat) - ORDER.indexOf(b.d.it.cat)) || b.d.it.price - a.d.it.price);
      const maxRow = Math.max(1.2, Math.sqrt(list.length) * .42);
      let x = 0, z = 0, rowD = 0, rows = [[]], maxX = 0;
      const cells = list.map(e => {
        const it = e.d.it, end = it.mount === 'end';
        const w = end ? .22 : Math.max(it.dim[0] * MM, .2), dd = end ? .2 : it.dim[2] * MM;
        if (x > 0 && x + w > maxRow) { x = 0; z += rowD + .16; rowD = 0; }
        const c = { e, x: x + w / 2, z: z + dd / 2, w, dd };
        x += w + .1; rowD = Math.max(rowD, dd); maxX = Math.max(maxX, x - .1);
        return c;
      });
      const depth = z + rowD;
      for (const c of cells) {
        const it = c.e.d.it, end = it.mount === 'end';
        let m;
        if (end) m = endMesh(it);
        else {
          const h = it.u ? it.u * U - .001 : it.dim[1] * MM;
          m = devMesh(it, it.dim[0], h / MM, it.dim[2], it.mount !== 'rack');
          m.position.y = h / 2;
        }
        m.position.x = c.x - maxX / 2; m.position.z = c.z - depth / 2;
        tag(m, c.e.d); world.add(m);
        const sp = label((c.e.n > 1 ? c.e.n + '× ' : '') + it.name);
        sp.position.set(m.position.x, .012, m.position.z + c.dd / 2 + .05); world.add(sp);
      }
      frame = { h: .3, w: maxX, d: depth, cx: 0, parts: true, r: Math.hypot(maxX + .3, depth + .3) / 2 };
      setView(view, true);
      applySel();
    }

    function roundedPath(raw, r) {
      const pts = raw.filter((p, i) => i === 0 || p.distanceTo(raw[i - 1]) > 1e-5);
      const path = new T.CurvePath();
      if (pts.length < 2) { path.add(new T.LineCurve3(raw[0], raw[0].clone().add(new T.Vector3(0, 0, .001)))); return path; }
      let prev = pts[0];
      for (let i = 1; i < pts.length - 1; i++) {
        const p = pts[i], n = pts[i + 1];
        const d1 = p.clone().sub(prev), d2 = n.clone().sub(p);
        const rr = Math.min(r, d1.length() / 2, d2.length() / 2);
        const a = p.clone().sub(d1.normalize().multiplyScalar(rr)), b = p.clone().add(d2.normalize().multiplyScalar(rr));
        if (prev.distanceTo(a) > 1e-5) path.add(new T.LineCurve3(prev, a));
        if (rr > 1e-5) path.add(new T.QuadraticBezierCurve3(a, p, b));
        prev = rr > 1e-5 ? b : p;
      }
      path.add(new T.LineCurve3(prev, pts[pts.length - 1]));
      return path;
    }

    function tag(m, d) {
      m.userData.d = d; devByKey[d.key] = m;
      m.traverse(o => { if (o.isMesh) { o.userData.d = d; pickables.push(o); } });
    }
    function portPos(port) {
      const m = devByKey[port.dev]; if (!m) return null;
      const f = m.userData.front, p = m.getWorldPosition(new T.Vector3());
      const t = (port.idx + .5) / port.of;
      return new T.Vector3(p.x - f.w * .42 + t * f.w * .84, p.y - f.h * .1, p.z + f.d / 2 + .002);
    }

    // ---------- camera ----------
    let tween = null;
    function setView(v, instant) {
      view = v;
      const H = Math.max(frame.h, .3), W = Math.max(frame.w, .5), cx = frame.cx || 0;
      const fit = Math.max(H / (2 * Math.tan(camera.fov * Math.PI / 360)), W / (2 * Math.tan(camera.fov * Math.PI / 360) * camera.aspect)) * (H > W ? 1.32 : 1.05);
      const tgt = new T.Vector3(cx, frame.parts ? 0 : H * .42, 0);
      if (frame.parts) {
        const half = Math.min(camera.fov / 2, Math.atan(Math.tan(camera.fov * Math.PI / 360) * camera.aspect) * 180 / Math.PI) * Math.PI / 180;
        const dist = frame.r / Math.sin(half) * .92;
        const dir = v === 'front' ? new T.Vector3(0, .35, 1) : v === 'top' ? new T.Vector3(0, 1, .08) : new T.Vector3(.12, .72, .72);
        const pos = tgt.clone().add(dir.normalize().multiplyScalar(dist));
        if (instant || matchMedia('(prefers-reduced-motion: reduce)').matches) { camera.position.copy(pos); controls.target.copy(tgt); tween = null; }
        else tween = { p0: camera.position.clone(), t0: controls.target.clone(), p1: pos, t1: tgt, k: 0 };
        return;
      }
      const pos = v === 'front' ? new T.Vector3(cx, H * .5, fit + frame.d / 2)
        : v === 'top' ? new T.Vector3(cx, H + fit * .9, frame.d * .9)
          : new T.Vector3(cx + fit * .5, H * .45 + fit * .38, fit * .82);
      if (instant || matchMedia('(prefers-reduced-motion: reduce)').matches) { camera.position.copy(pos); controls.target.copy(tgt); tween = null; }
      else tween = { p0: camera.position.clone(), t0: controls.target.clone(), p1: pos, t1: tgt, k: 0 };
      sun.position.set(cx + 1.6, H + 2.6, 2.2); sun.target.position.set(cx, 0, 0); sun.target.updateMatrixWorld();
    }

    // ---------- picking ----------
    const ray = new T.Raycaster(), ptr = new T.Vector2();
    function hit(e) {
      const r = canvas.getBoundingClientRect();
      ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ptr, camera);
      const h = ray.intersectObjects(pickables, false)[0];
      return h ? h.object.userData.d : null;
    }
    canvas.addEventListener('pointermove', e => { const d = hit(e); onHover(d, e); hoverObj = d; canvas.style.cursor = d ? 'pointer' : 'grab'; });
    canvas.addEventListener('pointerleave', () => onHover(null));
    let down = null;
    canvas.addEventListener('pointerdown', e => down = [e.clientX, e.clientY]);
    canvas.addEventListener('pointerup', e => { if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) { const d = hit(e); onPick(d); } down = null; });

    function applySel() {
      for (const [k, m] of Object.entries(devByKey)) {
        const on = selKey && k.split('#')[0] === selKey;
        m.traverse(o => { if (o.isMesh && o.material && o.material.emissive !== undefined && o.material !== M.acc) { if (on) { if (!o.userData.orig) { o.userData.orig = o.material; o.material = o.material.clone(); } o.material.emissive = new T.Color(ACC); o.material.emissiveIntensity = .22; } else if (o.userData.orig) { o.material = o.userData.orig; delete o.userData.orig; } } });
      }
    }

    (function loop() {
      requestAnimationFrame(loop);
      if (tween) {
        tween.k = Math.min(1, tween.k + .06); const e = 1 - Math.pow(1 - tween.k, 3);
        camera.position.lerpVectors(tween.p0, tween.p1, e); controls.target.lerpVectors(tween.t0, tween.t1, e);
        if (tween.k >= 1) tween = null;
      }
      controls.update(); renderer.render(scene, camera);
    })();
    size();

    return {
      render,
      setView: v => setView(v),
      setExplode: b => { explode = b; if (last) render(last); },
      select: id => { selKey = id; applySel(); },
      project: obj3dKey => null
    };
  }
  root.RWScene = { init };
})(this);
