/* Rackwright layout engine: pure functions, no DOM. Works in the browser and in Node tests. */
(function (root) {
  const U = 44.45, SHELF_W = 440;
  const SPEED = { p1: 1, p25: 2.5, p10: 10, sfp: 10, s28: 25 };
  const RANK = { internet: 0, gateway: 1, agg: 2, switch: 3, rackacc: 3.5, storage: 5, access: 5, compute: 6, pdu: 8, rps: 8.5, ups: 9 };

  function rankOf(it) {
    if (it.cat === 'switch' && it.look === 'agg') return RANK.agg;
    if (it.cat === 'power') return it.look === 'ups' ? RANK.ups : it.id === 'rps' ? RANK.rps : RANK.pdu;
    return RANK[it.cat] ?? 5;
  }
  function zoneOf(it) {
    if (['internet', 'gateway', 'switch'].includes(it.cat)) return 'net';
    if (it.cat === 'storage') return 'store';
    return 'comp';
  }
  const ZONE_RANK = { net: 1.5, store: 5.5, comp: 6 };
  const shelfU = h => Math.max(1, Math.ceil((h + 6) / U));

  function expand(cat, counts) {
    const byId = Object.fromEntries(cat.items.map(i => [i.id, i]));
    const out = [];
    for (const [id, n] of Object.entries(counts)) {
      const it = byId[id];
      if (!it || !(n > 0)) continue;
      for (let k = 0; k < n; k++) out.push({ key: id + '#' + k, it, n: k });
    }
    return out;
  }

  function packShelves(desk) {
    const zones = {};
    for (const d of desk) (zones[zoneOf(d.it)] ||= []).push(d);
    let shelves = [];
    for (const [z, list] of Object.entries(zones)) {
      list.sort((a, b) => b.it.dim[0] - a.it.dim[0]);
      const zs = [];
      for (const d of list) {
        const w = d.it.dim[0];
        let s = zs.find(s => s.used + w + (s.items.length ? 10 : 0) <= SHELF_W);
        if (!s) { s = { zone: z, items: [], used: 0 }; zs.push(s); }
        s.used += w + (s.items.length ? 10 : 0);
        s.items.push(d);
      }
      shelves.push(...zs);
    }
    shelves.forEach(s => s.u = shelfU(Math.max(...s.items.map(d => d.it.dim[1]))));
    // merge small shelves into others with spare width and clearance (e.g. a modem beside a Spark)
    shelves.sort((a, b) => a.u - b.u || a.used - b.used);
    for (let i = 0; i < shelves.length; i++) {
      const s = shelves[i];
      const h = Math.max(...s.items.map(d => d.it.dim[1]));
      const t = shelves.find(t => t !== s && !t.gone && t.u >= s.u && t.u * U - 6 >= h && t.used + 10 + s.used <= SHELF_W);
      if (t) { t.items.push(...s.items); t.used += 10 + s.used; s.gone = true; }
    }
    shelves = shelves.filter(s => !s.gone);
    shelves.forEach(s => {
      s.rank = Math.min(...s.items.map(d => ZONE_RANK[zoneOf(d.it)]));
      s.items.sort((a, b) => rankOf(a.it) - rankOf(b.it));
      let x = -s.used / 2;
      for (const d of s.items) { d.x = x + d.it.dim[0] / 2; x += d.it.dim[0] + 10; }
    });
    return shelves;
  }

  function buildPorts(netDevs) {
    const ports = [];
    for (const d of netDevs) {
      const p = d.it.ports || {};
      const list = [];
      for (const k of ['p10', 'p25', 'p1']) for (let i = 0; i < (p[k] || 0); i++) list.push({ dev: d.key, speed: SPEED[k], media: 'rj' });
      let poeLeft = d.it.poe ? d.it.poe.ports : 0;
      for (const port of list) port.poe = poeLeft-- > 0;
      for (const k of ['s28', 'sfp']) for (let i = 0; i < (p[k] || 0); i++) list.push({ dev: d.key, speed: SPEED[k], media: 'sfp', poe: false });
      list.forEach((port, i) => { port.idx = i; port.of = list.length; });
      ports.push(...list);
    }
    return ports;
  }

  function allocate(ports, consumers, budget) {
    const res = [];
    for (const c of consumers) {
      const ok = ports.filter(p => !p.used && (!c.poe || (p.poe && budget[p.dev].left >= c.poe)) && c.media.includes(p.media));
      if (!ok.length) { res.push({ c, port: null }); continue; }
      ok.sort((a, b) => {
        const fa = a.speed >= c.need, fb = b.speed >= c.need;
        if (fa !== fb) return fa ? -1 : 1;
        if (fa) { const ma = a.media === c.media[0] ? 0 : 1, mb = b.media === c.media[0] ? 0 : 1; return (a.speed - b.speed) || (c.rjOnly ? ma - mb : 0) || (a.poe - b.poe) || (ma - mb); }
        return b.speed - a.speed;
      });
      const p = ok[0];
      p.used = c.key;
      if (c.poe) budget[p.dev].left -= c.poe;
      res.push({ c, port: p, slow: p.speed < c.need, module: c.rjOnly && p.media === 'sfp' });
    }
    return res;
  }

  function fitsSeam(slots) {
    let top = 12, bot = 0;
    for (const s of slots.filter(s => s.rank < 8)) { if (top > 6 && top - s.u < 6) top = 6; top -= s.u; }
    for (const s of slots.filter(s => s.rank >= 8)) { if (bot < 6 && bot + s.u > 6) bot = 6; bot += s.u; }
    return top >= bot;
  }

  function plan(cat, counts, rackChoice, opts = {}) {
    const all = expand(cat, counts);
    const rackDevs = all.filter(d => d.it.mount === 'rack');
    const desk = all.filter(d => d.it.mount === 'desk');
    const floor = all.filter(d => d.it.mount === 'floor');
    const ends = all.filter(d => d.it.mount === 'end');

    const shelves = packShelves(desk);
    const slots = [
      ...rackDevs.map(d => ({ kind: 'dev', u: d.it.u, rank: rankOf(d.it), items: [Object.assign(d, { x: 0 })] })),
      ...shelves.map(s => ({ kind: 'shelf', u: s.u, rank: s.rank, items: s.items }))
    ].sort((a, b) => a.rank - b.rank);
    const needU = slots.reduce((s, x) => s + x.u, 0);
    const maxD = Math.max(0, ...rackDevs.map(d => d.it.dim[2]), ...desk.map(d => d.it.dim[2]));

    const racks = cat.racks;
    let rack = racks.find(r => r.id === rackChoice);
    const auto = !rack;
    if (!rack) rack = racks.find(r => r.status !== 'soldout' && r.u >= needU && r.usableD >= maxD && !(r.id === 'mini12' && !fitsSeam(slots))) || racks[racks.length - 1];
    // network and compute fill from the top; power (PDU, UPS) sits at the bottom, heaviest lowest
    // stacked mini racks have a seam at 6U that nothing can straddle
    const seam = rack.id === 'mini12' ? 6 : null;
    const fit = (t, u) => (seam && t > seam && t - u < seam) ? seam : t;
    let top = rack.u;
    for (const s of slots.filter(s => s.rank < 8)) { top = fit(top, s.u); s.top = top; top -= s.u; }
    let bot = 0;
    for (const s of slots.filter(s => s.rank >= 8).reverse()) { if (seam && bot < seam && bot + s.u > seam) bot = seam; bot += s.u; s.top = bot; }
    const overflow = top < bot;
    if (overflow) { let t = rack.u; for (const s of slots) { s.top = t; t -= s.u; } }

    // ---- network ----
    const checks = [];
    const gws = all.filter(d => d.it.cat === 'gateway');
    const sws = all.filter(d => d.it.cat === 'switch').sort((a, b) => ((b.it.ports.sfp || 0) + (b.it.ports.s28 || 0)) - ((a.it.ports.sfp || 0) + (a.it.ports.s28 || 0)));
    const netDevs = [...gws, ...sws];
    const ports = buildPorts(netDevs);
    const budget = Object.fromEntries(netDevs.map(d => [d.key, { total: d.it.poe ? d.it.poe.budget : 0, left: d.it.poe ? d.it.poe.budget : 0, name: d.it.name }]));

    // uplinks: each switch takes one port on itself and one upstream
    const links = [];
    sws.forEach((s, i) => {
      const own = ports.filter(p => p.dev === s.key && !p.used).sort((a, b) => (b.media === 'sfp') - (a.media === 'sfp') || b.speed - a.speed)[0];
      const upDevs = i === 0 ? gws.map(g => g.key) : [gws[0]?.key, sws[0].key].filter(Boolean);
      const up = ports.filter(p => upDevs.includes(p.dev) && !p.used).sort((a, b) => (b.media === 'sfp') - (a.media === 'sfp') || b.speed - a.speed)[0];
      if (own && up) { own.used = up.used = 'uplink'; links.push({ a: up, b: own, speed: Math.min(own.speed, up.speed), uplink: true }); }
      else if (!gws.length && i === 0) { /* switch is the top of the network */ }
      else checks.push({ lvl: 'bad', t: `${s.it.name} has no free port upstream to connect to.` });
    });

    const consumers = [];
    for (const d of all) {
      const it = d.it;
      if (!it.need || it.need === 'wifi' || it.need === 'radio') continue;
      consumers.push({ key: d.key, d, need: +it.need, poe: it.poeDraw || 0, media: it.cat === 'compute' || it.mount === 'end' ? ['rj', 'sfp'] : ['sfp', 'rj'], rjOnly: it.cat === 'compute' || it.mount === 'end' });
    }
    consumers.sort((a, b) => (b.poe > 0) - (a.poe > 0) || b.need - a.need || b.poe - a.poe);
    const endsCons = consumers.filter(c => c.poe > 0);
    const rest = consumers.filter(c => !(c.poe > 0));
    const res = allocate(ports, [...endsCons.filter(c => c.need >= 10), ...rest.filter(c => c.need >= 10), ...endsCons.filter(c => c.need < 10), ...rest.filter(c => c.need < 10)], budget);
    for (const r of res) if (r.port) links.push({ a: r.port, key: r.c.key, speed: Math.min(r.port.speed, r.c.need), poe: r.c.poe });

    // ---- checks ----
    if (!all.length) return { empty: true, rack, auto, slots: [], ends: [], floor: [], links: [], checks: [], kpi: null, bom: [], total: 0, needU: 0 };
    if (!gws.length) checks.push({ lvl: 'warn', t: 'No gateway yet. Every UniFi network needs one to route and run the apps.' });
    if (gws.length > 1) checks.push({ lvl: 'warn', t: 'More than one gateway. Unless you are building a failover pair, one is enough.' });
    if (needU > rack.u) checks.push({ lvl: 'bad', t: `Needs ${needU}U but the ${rack.name} has ${rack.u}U.` });
    else if (overflow) checks.push({ lvl: 'bad', t: `Fits by count but not around the seam between the two stacked racks. Try the 42U rack.` });
    if (maxD > rack.usableD) checks.push({ lvl: 'bad', t: `Something is ${Math.round(maxD)} mm deep; this rack takes about ${rack.usableD} mm.` });
    const unplaced = res.filter(r => !r.port);
    const poeShort = unplaced.filter(r => r.c.poe > 0), portShort = unplaced.filter(r => !(r.c.poe > 0));
    if (poeShort.length) checks.push({ lvl: 'bad', t: `${poeShort.length} PoE device${poeShort.length > 1 ? 's have' : ' has'} no PoE port or power budget left: ${names(poeShort)}.` });
    if (portShort.length) checks.push({ lvl: 'bad', t: `Out of switch ports for ${names(portShort)}.` });
    const slow = res.filter(r => r.port && r.slow);
    if (slow.length) checks.push({ lvl: 'warn', t: `Running below full speed: ${names(slow)}. Add a faster switch to fix it.` });
    const mod = res.filter(r => r.module);
    if (mod.length) checks.push({ lvl: 'warn', t: `${names(mod)} lands on an SFP+ port and needs a 10GBASE-T module, which runs hot.` });
    const nSpark = counts.spark || 0;
    if (nSpark === 2) checks.push({ lvl: 'ok', t: 'Two Sparks: link them directly with one QSFP cable for the fast 200G connection.' });
    if (nSpark > 2) checks.push({ lvl: 'warn', t: `${nSpark} Sparks: past two, the fast QSFP link needs a dedicated high-speed switch, which UniFi doesn't sell. They still work over 10G.` });
    const nStudio = (counts.studiomax || 0) + (counts.studioultra || 0) + (counts.studio512 || 0);
    if (nStudio > 1) checks.push({ lvl: 'ok', t: 'For clustering Mac Studios, link them with Thunderbolt 5 cables as well as Ethernet.' });
    const compute = all.filter(d => d.it.cat === 'compute');
    if (compute.length && !counts.pdupro) checks.push({ lvl: 'warn', t: 'Compute draws more than a rack UPS can carry. A PDU Pro gives it metered wall power.' });
    if (all.some(d => d.it.need === 'radio') && !counts.slgw && !counts.slg2ha) checks.push({ lvl: 'warn', t: 'SuperLink sensors need a SuperLink gateway to talk to.' });
    const sold = [...new Set(all.filter(d => d.it.status === 'soldout').map(d => d.it.name))];
    if (sold.length) checks.push({ lvl: 'warn', t: `Sold out right now: ${sold.join(', ')}.` });
    if (rack.status === 'soldout') checks.push({ lvl: 'warn', t: `The ${rack.name} is sold out right now.` });
    const fans = all.filter(d => d.it.fan && d.it.mount !== 'end').length;
    const uplinkSlow = links.filter(l => l.uplink && links.some(m => !m.uplink && m.a.dev === l.b.dev && m.speed > l.speed));
    if (uplinkSlow.length) checks.push({ lvl: 'warn', t: `A switch uplink is slower than the devices behind it (${uplinkSlow[0].speed}G), so it will be the bottleneck.` });

    // power and UPS
    const poeUsed = Object.values(budget).reduce((s, b) => s + (b.total - b.left), 0);
    const draw = all.reduce((s, d) => s + (d.it.mount === 'end' ? 0 : (d.it.power || 0)), 0) + poeUsed;
    const onBattery = all.filter(d => ['gateway', 'switch', 'internet'].includes(d.it.cat) && d.it.mount !== 'end' || ['unvr', 'unvrpro'].includes(d.it.id));
    const batLoad = onBattery.reduce((s, d) => s + (d.it.power || 0), 0) + poeUsed;
    const circuits = Math.ceil(draw / 1440);
    if (circuits > 1) checks.push({ lvl: 'warn', t: `Peak draw is about ${Math.round(draw / 100) / 10} kW. A US 15 A circuit carries 1,440 W continuously, so plan for ${circuits} separate circuits.` });
    let runtime = null;
    const ups = all.find(d => d.it.wh);
    if (ups) {
      runtime = batLoad ? Math.round(ups.it.wh * 0.85 / batLoad * 60) : null;
      if (onBattery.length > 4) checks.push({ lvl: 'warn', t: `UPS 2U has 4 battery outlets; ${onBattery.length} network devices want one.` });
    } else if (onBattery.length) checks.push({ lvl: 'warn', t: 'No UPS: a power blip will take the network down.' });

    const totPorts = ports.length, usedPorts = ports.filter(p => p.used).length;
    const totPoe = Object.values(budget).reduce((s, b) => s + b.total, 0);
    const g10 = ports.filter(p => p.speed >= 10).length;
    if (!checks.some(c => c.lvl !== 'ok')) checks.unshift({ lvl: 'ok', t: 'Everything fits, every device has a port, and PoE is within budget.' });

    // ---- bill of materials ----
    const bom = [];
    if (rack.parts) rack.parts.forEach(([n, q, p]) => bom.push({ name: n, q, price: p, auto: true }));
    else bom.push({ name: rack.name, q: 1, price: rack.price, auto: true });
    if (shelves.length) bom.push({ name: cat.accessories.shelf.name, q: shelves.length, price: cat.accessories.shelf.price, auto: true });
    for (const [id, n] of Object.entries(counts)) {
      const it = cat.items.find(i => i.id === id); if (!it || !(n > 0)) continue;
      bom.push({ name: it.name, id, q: n, price: it.price, third: it.third });
      const kit = it.kit && cat.accessories.kits[id];
      if (kit) bom.push({ name: kit[0], q: n, price: kit[1], auto: true });
    }
    // ---- cables: one per connection, sized by distance ----
    const cab = cat.cables && cat.cables[opts.cables || 'premium'];
    const cables = {};
    let dacs = 0, runs = 0;
    if (cab) {
      const where = {};
      for (const s of slots) for (const d of s.items) where[d.key] = { u: s.top - s.u / 2, x: d.x || 0 };
      for (const d of floor) where[d.key] = { u: 0, x: -400, out: true };
      const pick = mm => { const m = mm / 1000; const L = cab.lengths.find(l => l[0] >= m) || cab.lengths[cab.lengths.length - 1]; return L; };
      const addCable = mm => { const L = pick(mm); const k = L[0]; cables[k] = cables[k] || { len: L[0], price: L[1], q: 0, real: !!L[2] }; cables[k].q++; };
      for (const l of links) {
        if (l.uplink) {
          if (l.a.media === 'sfp' && l.b.media === 'sfp') { dacs++; continue; }
          const a = where[l.a.dev], b = where[l.b.dev];
          addCable(a && b ? Math.abs(a.u - b.u) * U + 250 : 500); continue;
        }
        const tgt = all.find(d => d.key === l.key);
        if (!tgt) continue;
        if (tgt.it.mount === 'end') { runs++; if (counts.patch24) addCable(150); continue; }
        const a = where[l.a.dev], b = where[l.key];
        addCable(b && b.out ? 1500 : a && b ? Math.abs(a.u - b.u) * U + Math.abs(a.x - b.x) + 250 : 500);
      }
      if (all.some(d => d.it.cat === 'internet' && d.it.mount !== 'end') && gws.length) {
        const m = all.find(d => d.it.cat === 'internet' && d.it.mount !== 'end');
        const a = where[gws[0].key], b = where[m.key];
        addCable(a && b ? Math.abs(a.u - b.u) * U + 250 : 500);
      }
      for (const c of Object.values(cables).sort((a, b) => a.len - b.len))
        bom.push({ name: `${cab.name}, ${c.len} m`, q: c.q, price: c.price, auto: true, cable: true, est: !c.real });
      if (dacs) bom.push({ name: cat.cables.dac.name, q: dacs, price: cat.cables.dac.price, auto: true, cable: true, est: true });
      if (runs) checks.push({ lvl: 'ok', t: `${runs} endpoint${runs > 1 ? 's need' : ' needs'} a cable run through the walls, which isn't priced here.${counts.patch24 ? ' Each gets a short patch cable from the patch panel to the switch.' : ' A keystone patch panel keeps those runs tidy.'}` });
    }
    const total = bom.reduce((s, b) => s + b.q * b.price, 0);

    return {
      rack, auto, needU, slots, ends, floor, links, checks, bom, total,
      kpi: { usedU: needU, ports: [usedPorts, totPorts], g10, poe: [poeUsed, totPoe], draw, runtime, batLoad, fans }
    };
    function names(list) {
      const c = {};
      for (const r of list) c[r.c.d.it.name] = (c[r.c.d.it.name] || 0) + 1;
      return Object.entries(c).map(([n, k]) => k > 1 ? `${k}× ${n}` : n).join(', ');
    }
  }

  const api = { plan, U, SHELF_W };
  if (typeof module !== 'undefined') module.exports = api; else root.RW = api;
})(this);
