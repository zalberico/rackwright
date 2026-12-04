{
  const $ = s => document.querySelector(s);
  const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const usd = n => '$' + Math.round(n).toLocaleString('en-US');
  const CATS = [['all', 'All'], ['gateway', 'Gateways'], ['switch', 'Switches'], ['storage', 'Storage & NVR'], ['power', 'Power'], ['internet', 'Internet'], ['compute', 'Compute'], ['wifi', 'WiFi'], ['camera', 'Cameras & Protect'], ['alarm', 'Alarm & sensors'], ['access', 'Door access'], ['talkav', 'Talk & AV'], ['rackacc', 'Rack panels']];
  let cat, sc, exploded = false, blurb = null, counts = {}, rackChoice = "auto", cables = "premium", filter = "all", undoStack = [], lastPlan = null;

  const save = () => { try { localStorage.setItem('rackwright', JSON.stringify({ counts, rackChoice, cables })); } catch (e) { } };
  const encode = () => 'b-' + Object.entries(counts).filter(([, n]) => n > 0).map(([id, n]) => id + '-' + n).join('-') + (rackChoice !== 'auto' ? '-rack-' + rackChoice : '') + (cables !== 'premium' ? '-cab-' + cables : '');
  function decode(h) {
    if (!h.startsWith('b-')) return null;
    const parts = h.slice(2).split('-'), c = {}; let r = 'auto', cb = 'premium';
    for (let i = 0; i + 1 < parts.length; i += 2) {
      if (parts[i] === 'rack') r = parts[i + 1];
      else if (parts[i] === 'cab') cb = parts[i + 1];
      else if (cat.items.some(it => it.id === parts[i])) c[parts[i]] = Math.min(99, Math.max(0, parseInt(parts[i + 1], 10) || 0));
    }
    return { counts: c, rackChoice: r, cables: cb };
  }

  function showBlurb() { const b = $('#blurb'); b.hidden = !blurb; if (blurb) b.innerHTML = `<b>${esc(blurb.name)}</b> ${esc(blurb.blurb)}`; }
  function change(fn) {
    blurb = null; showBlurb();
    undoStack.push(JSON.stringify({ counts, rackChoice, cables }));
    if (undoStack.length > 60) undoStack.shift();
    fn(); update();
  }
  function setCount(id, n) { change(() => { if (n > 0) counts[id] = n; else delete counts[id]; }); }

  function update() {
    lastPlan = RW.plan(cat, counts, rackChoice, { cables });
    sc && sc.render(lastPlan);
    drawList(); drawSheet(lastPlan);
    $("#undo").disabled = !undoStack.length;
    $('#empty').hidden = !lastPlan.empty;
    const r = lastPlan.rack;
    const nProd = Object.values(counts).filter(n => n > 0).length, nUnits = Object.values(counts).reduce((a, b) => a + b, 0);
    $('#rkName').innerHTML = lastPlan.empty ? '' : exploded ? `Every part, out of the rack<span>${nProd} products, ${nUnits} units</span>` : `${esc(r.name)}<span>${lastPlan.needU} of ${r.u}U used${lastPlan.auto ? ', sized automatically' : ''}</span>`;
    const h = Object.keys(counts).length ? encode() : '';
    try { window.history.replaceState(null, '', h ? '#' + h : location.pathname + location.search); } catch (e) { }
    save();
  }

  function drawChips() {
    $('#chips').innerHTML = CATS.map(([k, n]) => `<button class="chip" data-c="${k}" aria-pressed="${k === filter}">${n}</button>`).join('');
  }
  function drawList() {
    const q = $('#q').value.trim().toLowerCase();
    const items = cat.items.filter(it => (filter === 'all' || it.cat === filter) && (!q || (it.name + ' ' + it.sku + ' ' + it.spec).toLowerCase().includes(q)));
    const groups = CATS.slice(1).map(([k, n]) => [n, items.filter(i => i.cat === k).sort((a, b) => a.price - b.price || a.name.localeCompare(b.name))]).filter(g => g[1].length);
    $('#list').innerHTML = groups.map(([n, list]) => `<div class="grp">${esc(n)}</div>` + list.map(it => {
      const c = counts[it.id] || 0;
      return `<div class="it${c ? ' on' : ''}" id="it-${it.id}"><h3>${esc(it.name)}${it.third ? '<span class="tag">non-UniFi</span>' : ''}${it.status === 'soldout' ? '<span class="tag">Sold out</span>' : it.status === 'soon' ? '<span class="tag">Coming soon</span>' : ''}</h3>
        <div class="step">${c ? `<button data-d="${it.id}" aria-label="Remove one ${esc(it.name)}">−</button><span class="num">${c}</span>` : ''}<button class="add" data-a="${it.id}" aria-label="Add ${esc(it.name)}">+</button></div>
        <p>${esc(it.spec)} · <span class="pr num">${usd(it.price)}</span>${it.mount === 'end' ? ' · outside the rack' : ''}${it.v ? '' : ' · <span title="Specs are an estimate pending verification">≈ specs</span>'}</p></div>`;
    }).join('')).join('') || '<p style="color:var(--mute)">Nothing matches that search.</p>';
  }

  function drawSheet(p) {
    if (p.empty) {
      $('#kpis').innerHTML = ''; $('#checks').innerHTML = '<li>Start with a gateway and a switch, or load an example build from the menu above.</li>';
      $('#bom').innerHTML = ''; $('#total').textContent = usd(0); return;
    }
    const k = p.kpi;
    const meter = (a, b) => `<div class="meter"><i style="width:${b ? Math.min(100, a / b * 100) : 0}%" class="${a > b ? 'over' : ''}"></i></div>`;
    $('#kpis').innerHTML = [
      [`${k.usedU} / ${p.rack.u}U`, 'Rack space', meter(k.usedU, p.rack.u)],
      [`${k.ports[0]} / ${k.ports[1]}`, `Ports used · ${k.g10} are 10G+`, meter(k.ports[0], k.ports[1])],
      [`${k.poe[0]} / ${k.poe[1]} W`, 'PoE budget', meter(k.poe[0], k.poe[1])],
      [k.runtime ? `${k.runtime} min` : '—', k.runtime ? `UPS runtime at ${k.batLoad} W` : 'No UPS runtime', ''],
      [`${k.draw} W`, 'Peak draw, everything', ''],
      [String(k.fans), k.fans ? 'Devices with fans' : 'Silent: no fans', '']
    ].map(([b, s, m]) => `<div class="kpi"><b class="num">${esc(b)}</b><span>${esc(s)}</span>${m}</div>`).join('');
    $('#checks').innerHTML = p.checks.map(c => `<li class="${c.lvl}">${esc(c.t)}</li>`).join('');
    $('#bom').innerHTML = p.bom.map(b => `<tr><td>${esc(b.name)}${b.auto ? '<span class="auto">Added for this layout</span>' : ''}${b.third ? '<span class="auto">Sold by Apple or NVIDIA, not Ubiquiti</span>' : ''}${b.est ? '<span class="auto">Price estimated</span>' : ''}</td><td class="r num">${b.q}</td><td class="r num">${usd(b.q * b.price)}</td></tr>`).join('');
    $('#total').textContent = usd(p.total);
  }

  // ---- events ----
  $('#list').addEventListener('click', e => {
    const a = e.target.closest('[data-a]'), d = e.target.closest('[data-d]');
    if (a) setCount(a.dataset.a, (counts[a.dataset.a] || 0) + 1);
    if (d) setCount(d.dataset.d, (counts[d.dataset.d] || 0) - 1);
  });
  $('#chips').addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (!b) return; filter = b.dataset.c; drawChips(); drawList(); });
  $('#q').addEventListener('input', drawList);
  $('#undo').addEventListener('click', () => { const s = undoStack.pop(); if (!s) return; ({ counts, rackChoice, cables = 'premium' } = JSON.parse(s)); $('#rackSel').value = rackChoice; $('#cabSel').value = cables; update(); });
  $('#clear').addEventListener('click', () => change(() => { counts = {}; rackChoice = 'auto'; $('#rackSel').value = 'auto'; }));
  $('#preset').addEventListener('change', e => {
    const p = cat.presets.find(x => x.id === e.target.value); if (!p) return;
    change(() => { counts = { ...p.items }; rackChoice = 'auto'; $('#rackSel').value = 'auto'; });
    blurb = p; showBlurb();
    $('#foot').textContent = p.blurb + ' ' + footText();
    e.target.value = '';
  });
  $('#cabSel').addEventListener('change', e => change(() => { cables = e.target.value; }));
  $('#rackSel').addEventListener('change', e => change(() => { rackChoice = e.target.value; }));
  $('#share').addEventListener('click', async () => {
    const url = location.href.split('#')[0] + (Object.keys(counts).length ? '#' + encode() : '');
    const b = $('#share');
    try { await navigator.clipboard.writeText(url); b.textContent = 'Link copied'; }
    catch (e) { b.textContent = 'Copy from address bar'; }
    setTimeout(() => b.textContent = 'Copy link', 1800);
  });
  document.querySelectorAll('.views [data-v]').forEach(b => b.addEventListener('click', () => sc && sc.setView(b.dataset.v)));
  $('#explode').addEventListener('click', e => { exploded = e.currentTarget.getAttribute('aria-pressed') !== 'true'; e.currentTarget.setAttribute('aria-pressed', exploded); e.currentTarget.textContent = exploded ? 'Rack' : 'Explode'; sc && sc.setExplode(exploded); update(); });
  addEventListener('hashchange', () => { const s = decode(location.hash.slice(1)); if (s && encode() !== location.hash.slice(1)) { counts = s.counts; rackChoice = s.rackChoice; cables = s.cables || 'premium'; $('#cabSel').value = cables; $('#rackSel').value = rackChoice; update(); } });

  const footText = () => `Prices are US list prices checked ${cat.pricesChecked}. Specs marked as estimates are being verified. Not affiliated with Ubiquiti, Apple or NVIDIA.`;

  function onHover(d, e) {
    const tip = $('#tip');
    if (!d) { tip.style.display = 'none'; return; }
    const r = $('.view').getBoundingClientRect();
    tip.innerHTML = `${esc(d.it.name)}<small>${esc(d.it.spec)} · ${usd(d.it.price)}</small>`;
    tip.style.left = (e.clientX - r.left) + 'px'; tip.style.top = (e.clientY - r.top) + 'px'; tip.style.display = 'block';
  }
  function onPick(d) {
    sc.select(d ? d.it.id : null);
    document.querySelectorAll('.it.hl').forEach(x => x.classList.remove('hl'));
    if (!d) return;
    if (filter !== 'all' && filter !== d.it.cat) { filter = d.it.cat; drawChips(); drawList(); }
    const el = document.getElementById('it-' + d.it.id);
    if (el) { el.classList.add('hl'); el.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }
  }

  // ---- start ----
  fetch('catalog.json').then(r => r.json()).then(c => {
    cat = c;
    $('#preset').insertAdjacentHTML('beforeend', cat.presets.map(p => `<option value="${esc(p.id)}">${esc(p.name)} · ${usd(RW.plan(cat, p.items, 'auto').total)}</option>`).join(''));
    $('#rackSel').insertAdjacentHTML('beforeend', cat.racks.map(r => `<option value="${esc(r.id)}">${esc(r.name)}${r.status === 'soldout' ? ' (sold out)' : ''}</option>`).join(''));
    $('#catNote').textContent = `${cat.items.length} products. ` + footText();
    $('#foot').textContent = footText();
    drawChips();
    let s = decode(location.hash.slice(1));
    if (!s) { try { s = JSON.parse(localStorage.getItem('rackwright')); } catch (e) { } }
    if (s && s.counts && Object.keys(s.counts).length) { counts = s.counts; rackChoice = s.rackChoice || 'auto'; cables = s.cables || 'premium'; }
    else counts = { ...(cat.presets.find(p => p.id === 'quiet') || cat.presets[0]).items };
    $('#cabSel').insertAdjacentHTML('beforeend', Object.entries(cat.cables).filter(([k]) => k !== 'dac').map(([k, v]) => `<option value="${esc(k)}">Cables: ${esc(v.label)}</option>`).join('') + '<option value="none">Cables: none</option>');
    $('#rackSel').value = rackChoice; $('#cabSel').value = cables;
    try {
      if (!window.THREE || !THREE.OrbitControls) throw new Error('three.js did not load');
      sc = RWScene.init($('#gl'), { onHover, onPick });
      $('#load').remove();
    } catch (err) { $('#load').textContent = 'The 3D view could not start here. Everything else still works.'; }
    update();
  }).catch(() => { $('#load').textContent = 'Could not load the catalog.'; });
}
