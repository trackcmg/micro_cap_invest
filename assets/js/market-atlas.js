(() => {
  'use strict';

  const root = document.querySelector('[data-atlas]');
  if (!root) return;

  const get = name => root.querySelector(`[data-${name}]`);
  const text = (en, es) => window.CMG.lang() === 'es' ? es : en;
  const locale = () => text('en-US', 'es-ES');
  const percent = value => value == null ? '—' : new Intl.NumberFormat(locale(), { style: 'percent', maximumFractionDigits: 1 }).format(value / 100);
  const integer = value => value == null ? '—' : new Intl.NumberFormat(locale()).format(value);
  const normalize = value => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  const remote = 'https://raw.githubusercontent.com/trackcmg/micro_cap_invest/research-data/atlas-market-data.json';
  const canvas = get('world-map');
  const mapContext = canvas.getContext('2d');
  const tooltip = get('atlas-tooltip');
  const spark = get('atlas-spark');
  const marketSelect = get('atlas-country');
  const yearSelect = get('atlas-year');
  const search = get('atlas-search');
  const sortBy = get('atlas-order');
  const pin = get('atlas-pin');
  const state = { year: 0, country: 'ESP', layer: 'ratio', compared: [], expanded: false };
  const palette = ['--atlas-1', '--atlas-2', '--atlas-3', '--atlas-4', '--atlas-5'];
  const bounds = [25, 50, 100, 200];
  let geometry;
  let directory;
  let snapshot;
  let paths;
  let dots;
  let grid;
  let hover = '';
  let records = new Map();
  let countries = new Map();
  let visibleRanking = [];
  let translations;

  function element(tag, value) {
    const node = document.createElement(tag);
    if (value != null) node.textContent = value;
    return node;
  }

  function marketName(id) {
    const item = countries.get(id);
    if (!item) return id;
    return item.iso2 ? translations.of(item.iso2) || item.name : item.name;
  }

  const observation = id => records.get(id)?.byYear.get(state.year) || [];
  const sources = id => directory.sources[id] || [];

  function chartContext(canvasElement, width, height) {
    const rect = canvasElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rasterWidth = Math.round(rect.width * dpr);
    const rasterHeight = Math.round(rect.height * dpr);
    if (canvasElement.width !== rasterWidth) canvasElement.width = rasterWidth;
    if (canvasElement.height !== rasterHeight) canvasElement.height = rasterHeight;
    const context = canvasElement.getContext('2d');
    context.setTransform(rasterWidth / width, 0, 0, rasterHeight / height, 0, 0);
    context.clearRect(0, 0, width, height);
    return context;
  }

  function colorName(id) {
    if (state.layer === 'sources') return sources(id).length ? '--atlas-4' : '--atlas-no-data';
    const value = observation(id)[1];
    if (value == null) return '--atlas-no-data';
    return palette[bounds.filter(limit => value >= limit).length];
  }

  function drawMap() {
    if (!geometry) return;
    const ctx = chartContext(canvas, geometry.width, geometry.height);
    if (!ctx) return;
    const style = getComputedStyle(root);
    const color = name => style.getPropertyValue(name).trim();
    const unit = geometry.width / canvas.clientWidth;

    ctx.strokeStyle = color('--atlas-grid');
    ctx.lineWidth = 0.6 * unit;
    ctx.stroke(grid);
    for (const { id, path } of paths) {
      ctx.fillStyle = color(colorName(id));
      ctx.strokeStyle = color('--atlas-border');
      ctx.lineWidth = 0.45 * unit;
      ctx.fill(path, 'evenodd');
      ctx.stroke(path);
    }

    for (const { id, x, y } of dots) {
      if (!sources(id).length && observation(id)[1] == null) continue;
      ctx.beginPath();
      ctx.arc(x, y, 3.2 * unit, 0, 2 * Math.PI);
      ctx.fillStyle = color(colorName(id));
      ctx.strokeStyle = color('--atlas-border');
      ctx.lineWidth = unit;
      ctx.fill();
      ctx.stroke();
    }

    for (const [id, width] of [[hover, 1.4], [state.country, 1.9]]) {
      if (!id) continue;
      ctx.strokeStyle = color(id === state.country ? '--atlas-selection' : '--ink');
      ctx.lineWidth = width * unit;
      const path = paths.find(item => item.id === id)?.path;
      const dot = dots.find(item => item.id === id);
      if (path) ctx.stroke(path);
      if (dot) {
        ctx.beginPath();
        ctx.arc(dot.x, dot.y, 5.4 * unit, 0, 2 * Math.PI);
        ctx.stroke();
      }
    }
  }

  function drawHistory() {
    const rows = records.get(state.country)?.years.filter(row => row[1] !== null) || [];
    get('atlas-history').hidden = rows.length < 2;
    if (rows.length < 2) return;

    const width = spark.clientWidth;
    const height = spark.clientHeight;
    const ctx = chartContext(spark, width, height);
    if (!ctx) return;
    const first = rows[0][0];
    const last = rows.at(-1)[0];
    const max = Math.max(1, ...rows.map(row => row[1]));
    const x = year => 4 + (width - 8) * (year - first) / (last - first);
    const y = value => height - 5 - (height - 10) * value / max;
    const style = getComputedStyle(root);
    const dark = style.getPropertyValue('--atlas-4');
    const highlight = style.getPropertyValue('--atlas-selection');

    ctx.beginPath();
    ctx.moveTo(4, height - 5);
    ctx.lineTo(width - 4, height - 5);
    ctx.strokeStyle = style.getPropertyValue('--hair-2');
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.beginPath();
    let previousYear;
    for (const [year, value] of rows) {
      if (year === previousYear + 1) ctx.lineTo(x(year), y(value));
      else ctx.moveTo(x(year), y(value));
      previousYear = year;
    }
    ctx.strokeStyle = dark;
    ctx.lineWidth = 1.75;
    ctx.stroke();

    for (const [year, value] of rows) {
      ctx.beginPath();
      ctx.arc(x(year), y(value), year === state.year ? 3.1 : 1.65, 0, 2 * Math.PI);
      ctx.fillStyle = year === state.year ? highlight : dark;
      ctx.fill();
    }

    get('atlas-history-label').textContent = text('Market cap / GDP over time', 'Capitalización / PIB en el tiempo');
    get('atlas-history-years').replaceChildren(element('span', first), element('span', last));
    spark.setAttribute('aria-label', text(
      `Market cap to GDP in ${marketName(state.country)}. ${first}: ${percent(rows[0][1])}. ${last}: ${percent(rows.at(-1)[1])}.`,
      `Capitalización sobre PIB en ${marketName(state.country)}. ${first}: ${percent(rows[0][1])}. ${last}: ${percent(rows.at(-1)[1])}.`
    ));
  }

  function renderLinks(target, heading, items) {
    target.replaceChildren();
    if (!items.length) return;
    const list = element('ul');
    for (const { label, note, url } of items) {
      const item = element('li');
      const link = element('a', label);
      link.href = url;
      if (url.startsWith('https://')) {
        link.textContent += ' ↗';
        link.target = '_blank';
        link.rel = 'noopener';
      }
      item.append(link);
      if (note) item.append(element('small', note));
      list.append(item);
    }
    target.append(element('h3', heading), list);
  }

  function renderProfile() {
    const id = state.country;
    const [, ratio, count] = observation(id);
    get('country-title').textContent = marketName(id);
    get('country-ratio').textContent = percent(ratio);
    get('country-count').textContent = integer(count);
    const pinned = state.compared.includes(id);
    pin.textContent = pinned ? text('Remove', 'Quitar') : text('Compare +', 'Comparar +');
    pin.setAttribute('aria-pressed', String(pinned));
    const noData = get('atlas-no-data');
    noData.hidden = ratio != null && count != null;
    if (!noData.hidden) noData.textContent = text(`Some data is unavailable for ${state.year}.`, `Faltan datos para ${state.year}.`);

    renderLinks(get('atlas-resources'), text('Filing sources', 'Fuentes oficiales'), sources(id).map(([label, en, es, url]) => ({ label, note: text(en, es), url })));
    const theses = new Map();
    for (const thesis of directory.theses.filter(entry => entry.country === id)) {
      if (!theses.has(thesis.ticker) || thesis.lang === window.CMG.lang()) theses.set(thesis.ticker, thesis);
    }
    renderLinks(get('atlas-theses'), text('Published research', 'Tesis publicadas'), [...theses.values()].map(thesis => ({ label: thesis.ticker, note: thesis.title, url: thesis.url })));
    drawHistory();
  }

  function renderLegend() {
    const stats = state.layer === 'ratio';
    const intervals = [
      ['< 25%', palette[0]], ['25–<50%', palette[1]], ['50–<100%', palette[2]],
      ['100–<200%', palette[3]], ['≥ 200%', palette[4]], [text('No data', 'Sin dato'), '--atlas-no-data']
    ];
    const labels = stats ? intervals : [
      [text('Sources available', 'Con fuentes'), '--atlas-4'], [text('No directory entry', 'Sin ficha'), '--atlas-no-data']
    ];
    get('atlas-legend').replaceChildren(...labels.map(([label, swatch]) => {
      const key = element('span');
      key.className = 'atlas-legend-item';
      const sample = element('i');
      sample.style.setProperty('--swatch', `var(${swatch})`);
      sample.setAttribute('aria-hidden', 'true');
      key.append(sample, label);
      return key;
    }));
    const total = stats ? snapshot.coverage[state.year] : Object.keys(directory.sources).length;
    get('atlas-coverage').textContent = stats ? text(`${total} markets · ${state.year}`, `${total} mercados · ${state.year}`) : text(`${total} market guides`, `${total} guías de mercado`);
  }

  function renderComparison() {
    const container = get('atlas-comparison');
    container.hidden = !state.compared.length;
    if (container.hidden) return;
    get('compare-year').textContent = text(`Market cap / GDP · ${state.year}`, `Capitalización / PIB · ${state.year}`);
    const max = Math.max(1, ...state.compared.map(id => observation(id)[1] || 0));
    get('compare-list').replaceChildren(...state.compared.map(id => {
      const value = observation(id)[1];
      const row = element('div');
      row.className = 'atlas-compare-row';
      const track = element('div');
      track.className = 'atlas-compare-track';
      track.setAttribute('aria-hidden', 'true');
      const bar = element('i');
      bar.style.setProperty('--bar-size', `${(value || 0) / max * 100}%`);
      track.append(bar);
      const remove = element('button', '×');
      remove.type = 'button';
      remove.className = 'btn btn-ghost btn-sm';
      remove.dataset.remove = id;
      remove.setAttribute('aria-label', text(`Remove ${marketName(id)}`, `Quitar ${marketName(id)}`));
      row.append(element('span', marketName(id)), track, element('strong', percent(value)), remove);
      return row;
    }));
  }

  function renderRanking() {
    const term = normalize(search.value.trim());
    const order = sortBy.value;
    visibleRanking = [...countries.keys()].filter(id => {
      if (term) return normalize(`${marketName(id)} ${id} ${countries.get(id).name}`).includes(term);
      const [, ratio, count] = observation(id);
      return ratio != null || count != null;
    }).sort((a, b) => {
      const position = order === 'count' ? 2 : 1;
      const difference = (observation(b)[position] ?? -1) - (observation(a)[position] ?? -1);
      return (order === 'name' ? 0 : difference) || marketName(a).localeCompare(marketName(b), locale());
    });

    const limit = state.expanded || term ? visibleRanking.length : 8;
    get('atlas-ranks').replaceChildren(...visibleRanking.slice(0, limit).map(id => {
      const [, ratio, count] = observation(id);
      const row = element('tr');
      row.toggleAttribute('data-selected', id === state.country);
      const label = element('td');
      const go = element('button', marketName(id));
      go.type = 'button';
      go.dataset.select = id;
      label.append(go);
      row.append(label, element('td', percent(ratio)), element('td', integer(count)));
      return row;
    }));
    const count = visibleRanking.length;
    get('ranking-summary').textContent = text(`${count} markets · ${state.year}`, `${count} mercados · ${state.year}`);
    const more = get('atlas-more');
    more.hidden = count <= 8 || Boolean(term);
    more.textContent = state.expanded ? text('Show fewer markets', 'Mostrar menos mercados') : text('Show all markets', 'Mostrar todos los mercados');
    const empty = get('ranking-empty');
    empty.hidden = Boolean(count);
    empty.textContent = text('No markets match this search.', 'Ningún mercado coincide con la búsqueda.');
    get('atlas-export').disabled = !count;
  }

  function render() {
    if (!snapshot) return;
    for (const button of root.querySelectorAll('[data-layer]')) button.setAttribute('aria-pressed', String(button.dataset.layer === state.layer));
    yearSelect.value = state.year;
    marketSelect.value = state.country;
    renderLegend();
    renderProfile();
    renderComparison();
    renderRanking();
    drawMap();
  }

  function localize() {
    translations = new Intl.DisplayNames([locale()], { type: 'region' });
    const originalOrder = sortBy.value || 'ratio';
    sortBy.replaceChildren(
      new Option(text('Market cap / GDP', 'Capitalización / PIB'), 'ratio'),
      new Option(text('Domestic listings', 'Cotizadas nacionales'), 'count'),
      new Option(text('Market name', 'Nombre del mercado'), 'name')
    );
    sortBy.value = originalOrder;
    marketSelect.replaceChildren(...[...countries.keys()].sort((a, b) => marketName(a).localeCompare(marketName(b), locale())).map(id => new Option(marketName(id), id)));
    get('map-section').setAttribute('aria-label', text('World equity markets', 'Mercados bursátiles del mundo'));
    get('layer-group').setAttribute('aria-label', text('Map layer', 'Capa del mapa'));
    get('atlas-release').textContent = text(`WDI release: ${snapshot.sourceDate}.`, `Edición de WDI: ${snapshot.sourceDate}.`);
  }

  function updateUrl() {
    const url = new URL(location.href);
    url.searchParams.set('market', state.country);
    url.searchParams.set('year', state.year);
    if (state.layer === 'ratio') url.searchParams.delete('layer');
    else url.searchParams.set('layer', state.layer);
    if (state.compared.length) url.searchParams.set('compare', state.compared.join(','));
    else url.searchParams.delete('compare');
    history.replaceState(null, '', url);
  }

  function choose(id) {
    if (!countries.has(id)) return;
    state.country = id;
    get('pin-status').textContent = '';
    updateUrl();
    render();
  }

  function toggleCompare(id) {
    if (state.compared.includes(id)) state.compared = state.compared.filter(item => item !== id);
    else if (state.compared.length < 3) state.compared.push(id);
    else {
      get('pin-status').textContent = text('Compare up to three markets. Remove one to add another.', 'Puedes comparar hasta tres mercados. Quita uno para añadir otro.');
      return;
    }
    get('pin-status').textContent = state.compared.includes(id) ? text(`${marketName(id)} added to comparison.`, `${marketName(id)} añadido a la comparativa.`) : text(`${marketName(id)} removed.`, `${marketName(id)} se ha quitado.`);
    updateUrl();
    renderProfile();
    renderComparison();
  }

  function mapHit(event) {
    const rect = canvas.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width * geometry.width;
    const y = (event.clientY - rect.top) / rect.height * geometry.height;
    const radius = (event.pointerType === 'touch' ? 9 : 6) * geometry.width / rect.width;
    const dot = dots.find(item => (sources(item.id).length || observation(item.id)[1] != null) && Math.hypot(x - item.x, y - item.y) <= radius);
    if (dot) return dot.id;
    mapContext.save();
    mapContext.resetTransform();
    const path = paths.find(item => mapContext.isPointInPath(item.path, x, y, 'evenodd'));
    mapContext.restore();
    return path?.id || '';
  }

  function csvExport() {
    const quote = value => value == null ? '' : `"${String(value).replaceAll('"', '""')}"`;
    const rows = visibleRanking.map(id => {
      const [, ratio, count] = observation(id);
      return [id, marketName(id), state.year, ratio, count].map(quote).join(',');
    });
    const content = ['\uFEFFiso3,market,year,market_cap_pct_gdp,listed_domestic_companies', ...rows].join('\r\n') + '\r\n';
    const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8;' }));
    const anchor = element('a');
    anchor.href = url;
    anchor.download = `microequity-market-atlas-${state.year}.csv`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function loadSnapshot(payload, initial = false) {
    if (payload.schema !== 1 || !payload.rows?.length || !payload.coverage?.[payload.defaultYear]) throw new Error('Invalid World Bank snapshot');
    if (!initial && payload.sourceDate <= snapshot.sourceDate) return;
    snapshot = payload;
    records = new Map(payload.rows.map(row => [row.id, { ...row, byYear: new Map(row.years.map(observation => [observation[0], observation])) }]));
    for (const row of records.values()) countries.set(row.id, { iso2: row.iso2, name: row.name });
    const query = new URLSearchParams(location.search);
    const desiredYear = initial ? Number(query.get('year')) : state.year;
    state.year = payload.coverage[desiredYear] ? desiredYear : payload.defaultYear;
    yearSelect.replaceChildren(...Object.keys(payload.coverage).reverse().map(year => new Option(year, year)));
    if (initial) {
      const desiredCountry = query.get('market');
      if (countries.has(desiredCountry)) state.country = desiredCountry;
      if (query.get('layer') === 'sources') state.layer = 'sources';
      state.compared = [...new Set((query.get('compare') || '').split(','))].filter(id => countries.has(id)).slice(0, 3);
    }
    localize();
    get('atlas-status').hidden = true;
    get('atlas-content').hidden = false;
    render();
  }

  async function json(url) {
    const response = await fetch(url, { signal: AbortSignal.timeout(7000) });
    if (!response.ok) throw new Error(`Atlas source unavailable (${response.status})`);
    return response.json();
  }

  canvas.addEventListener('pointermove', event => {
    if (!snapshot || event.pointerType === 'touch') return;
    const id = mapHit(event);
    if (hover !== id) { hover = id; drawMap(); }
    canvas.toggleAttribute('data-interactive', Boolean(id));
    tooltip.hidden = !id;
    if (!id) return;
    const value = state.layer === 'ratio' ? percent(observation(id)[1]) : (sources(id).length ? text('Sources available', 'Con fuentes') : text('No directory entry', 'Sin ficha'));
    tooltip.textContent = `${marketName(id)} · ${value}`;
    const rect = canvas.getBoundingClientRect();
    tooltip.style.left = `${Math.max(4, Math.min(event.clientX - rect.left + 12, rect.width - tooltip.offsetWidth - 4))}px`;
    tooltip.style.top = `${Math.max(4, event.clientY - rect.top - tooltip.offsetHeight - 8)}px`;
  });
  canvas.addEventListener('pointerleave', () => { hover = ''; tooltip.hidden = true; drawMap(); });
  canvas.addEventListener('click', event => { if (snapshot) choose(mapHit(event)); });

  marketSelect.addEventListener('change', () => choose(marketSelect.value));
  yearSelect.addEventListener('change', () => { state.year = Number(yearSelect.value); updateUrl(); render(); });
  for (const button of root.querySelectorAll('[data-layer]')) button.addEventListener('click', () => { state.layer = button.dataset.layer; updateUrl(); render(); });
  pin.addEventListener('click', () => toggleCompare(state.country));
  get('compare-list').addEventListener('click', event => {
    const id = event.target.closest('[data-remove]')?.dataset.remove;
    if (id) { toggleCompare(id); (get('compare-list').querySelector('button') || pin).focus({ preventScroll: true }); }
  });
  get('atlas-ranks').addEventListener('click', event => {
    const id = event.target.closest('[data-select]')?.dataset.select;
    if (!id) return;
    choose(id);
    get('atlas-profile').scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    marketSelect.focus({ preventScroll: true });
  });
  search.addEventListener('input', renderRanking);
  sortBy.addEventListener('change', renderRanking);
  get('atlas-more').addEventListener('click', () => { state.expanded = !state.expanded; renderRanking(); });
  get('atlas-export').addEventListener('click', csvExport);
  document.addEventListener('cmg:lang', () => { if (snapshot) { localize(); render(); } });
  new MutationObserver(() => { if (snapshot) { drawMap(); drawHistory(); } }).observe(document.documentElement, { attributeFilter: ['data-theme'] });
  const resize = new ResizeObserver(() => { if (snapshot) { drawMap(); drawHistory(); } });
  resize.observe(canvas);
  resize.observe(spark);

  const optionalRemote = json(remote).catch(() => null);
  Promise.all([json(root.dataset.geometry), json(root.dataset.directory), json(root.dataset.marketData).catch(() => optionalRemote)]).then(([map, guides, data]) => {
    geometry = map;
    directory = guides;
    canvas.style.setProperty('--map-ratio', `${geometry.width} / ${geometry.height}`);
    paths = geometry.countries.map(([id, iso2, name, svg]) => {
      countries.set(id, { iso2, name });
      return { id, path: new Path2D(svg) };
    });
    dots = geometry.dots.map(([id, x, y]) => ({ id, x, y }));
    grid = new Path2D(geometry.grid);
    for (const id of Object.keys(directory.sources)) if (!countries.has(id)) countries.set(id, { name: id });
    loadSnapshot(data, true);
    optionalRemote.then(payload => { if (payload) loadSnapshot(payload); }).catch(() => {});
  }).catch(() => { get('atlas-status').textContent = text('The atlas is temporarily unavailable.', 'El atlas no está disponible en este momento.'); });
})();
