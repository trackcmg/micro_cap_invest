(() => {
  'use strict';

  const root = document.querySelector('[data-research]');
  if (!root) return;

  const balances = root.dataset.research === 'balances';
  const filename = balances ? 'research-balances.json' : 'research-radar.json';
  const remote = `https://raw.githubusercontent.com/trackcmg/micro_cap_invest/research-data/${filename}`;
  const pageSize = 25;
  const capKey = 'mer-company-caps';
  const savedKey = 'mer-saved-companies';
  const publicFilters = balances ? [
    ['search', 'q', ''], ['preset', 'screen', 'positive'], ['exchange', 'exchange', ''],
    ['maxAssets', 'max-assets', ''], ['sort', 'sort', 'assets']
  ] : [
    ['search', 'q', ''], ['preset', 'form', 'initial'], ['days', 'days', '30']
  ];
  const controls = root.querySelector('[data-research-controls]');
  const filters = Object.fromEntries([...root.querySelectorAll('[data-filter]')].map(element => [element.dataset.filter, element]));
  const status = root.querySelector('[data-result-status]');
  const tableRegion = root.querySelector('[data-table-wrap]');
  const tableHead = root.querySelector('thead');
  const tableBody = root.querySelector('tbody');
  const pagination = root.querySelector('[data-pagination]');
  const pageNumber = root.querySelector('[data-page]');
  const actions = Object.fromEntries([...root.querySelectorAll('[data-action]')].map(element => [element.dataset.action, element]));
  const shareFeedback = root.querySelector('[data-share-feedback]');
  const shareStatus = root.querySelector('[data-share-status]');
  const shareLink = root.querySelector('[data-share-link]');
  const caps = readStorage(capKey, {});
  const saved = new Set(readStorage(savedKey, []));
  let snapshot;
  let exchangeList = [];
  let tickerMap = new Map();
  let matches = [];
  let thesisIndex = {};
  let page = 1;

  const text = (en, es) => window.CMG.lang() === 'es' ? es : en;
  const locale = () => text('en-US', 'es-ES');
  const number = (value, digits = 1) => new Intl.NumberFormat(locale(), { maximumFractionDigits: digits }).format(value);
  const day = value => new Intl.DateTimeFormat(locale(), { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value.slice(0, 10) + 'T12:00:00Z'));
  const money = value => {
    if (value == null) return '—';
    if (value > 0 && value < 10_000) return `<${number(0.01, 2)}`;
    if (value < 0 && value > -10_000) return `>${number(-0.01, 2)}`;
    return number(value / 1e6, Math.abs(value) < 1e6 ? 2 : 1);
  };
  const ratio = value => value == null ? '—' : `${number(value, 2)}×`;
  const normalize = value => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  const filingLink = row => `https://www.sec.gov/Archives/edgar/data/${row.archiveCik || row.cik}/${row.accn.replaceAll('-', '')}/${row.accn}-index.htm`;
  const ncav = row => row.currentAssets - row.liabilities;
  const cap = row => caps[row.cik] ?? null;
  const pncav = row => ncav(row) > 0 && cap(row) !== null ? cap(row) / ncav(row) : null;
  const currentRatio = row => row.currentLiabilities > 0 ? row.currentAssets / row.currentLiabilities : null;

  function readStorage(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
  }

  function writeStorage(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Still usable for this visit. */ }
  }

  function selectOptions(control, entries, fallback) {
    const old = control.value;
    control.replaceChildren(...entries.map(([value, name]) => new Option(name, value)));
    control.value = entries.some(([value]) => value === old) ? old : fallback;
  }

  function localizeControls() {
    selectOptions(filters.preset, balances ? [
      ['all', text('All balance sheets', 'Todos los balances')],
      ['positive', text('Positive NCAV', 'NCAV positivo')],
      ['cash', text('Cash > total liabilities', 'Caja > pasivo total')],
      ['liquid', text('Current ratio ≥ 2×', 'Liquidez corriente ≥ 2×')],
      ['netnet', text('Net-net (P/NCAV < 1×)', 'Net-net (P/NCAV < 1×)')],
      ['graham', text('Graham (P/NCAV ≤ ⅔)', 'Graham (P/NCAV ≤ ⅔)')]
    ] : [
      ['initial', text('Initial 13D and Form 10', '13D iniciales y Form 10')],
      ['all', text('All filings', 'Todos los documentos')],
      ['13d', text('Initial 13D', '13D iniciales')],
      ['amendments', text('13D amendments', 'Enmiendas 13D')],
      ['form10', text('Form 10 and amendments', 'Form 10 y enmiendas')]
    ], balances ? 'positive' : 'initial');

    if (balances) {
      selectOptions(filters.exchange, [['', text('All exchanges', 'Todos los mercados')], ...exchangeList.map(name => [name, name])], '');
      selectOptions(filters.sort, [
        ['assets', text('Smallest assets first', 'Menor activo primero')],
        ['ncav', text('Highest NCAV', 'Mayor NCAV')],
        ['cash', text('Most cash', 'Mayor caja')],
        ['ratio', text('Highest current ratio', 'Mayor liquidez corriente')],
        ['pncav', text('Lowest P/NCAV', 'Menor P/NCAV')],
        ['recent', text('Latest balance sheet', 'Balance más reciente')]
      ], 'assets');
    } else {
      selectOptions(filters.days, [7, 14, 30, 60].map(days => [String(days), text(`${days} days`, `${days} días`)]), '30');
    }
    tableRegion.setAttribute('aria-label', balances ? text('Screener results', 'Resultados del screener') : text('Recent EDGAR filings', 'Documentos recientes de EDGAR'));
    const headers = balances ? [
      ['', false], [text('Company', 'Empresa'), false], [text('Assets ($M)', 'Activo (M$)'), true],
      [text('Cash ($M)', 'Caja (M$)'), true], [text('NCAV ($M)', 'NCAV (M$)'), true],
      [text('Current ratio', 'Liquidez corriente'), true], ['P/NCAV', true],
      [text('Balance date', 'Fecha de balance'), false], [text('Filing', 'Documento'), false]
    ] : [
      ['', false], [text('Issuer', 'Emisor'), false], [text('Form', 'Formulario'), false],
      [text('Reporting party', 'Declarante'), false], [text('Filed', 'Presentación'), false], [text('Filing', 'Documento'), false]
    ];
    const row = tableHead.insertRow();
    for (const [label, numeric] of headers) {
      const th = document.createElement('th');
      th.scope = 'col';
      th.textContent = label;
      if (!label) th.setAttribute('aria-label', text('Watchlist', 'Seguimiento'));
      if (numeric) th.className = 'research-numeric';
      row.append(th);
    }
    tableHead.replaceChildren(row);
  }

  function applyPublicFilters() {
    const query = new URLSearchParams(location.search);
    for (const [field, parameter, defaultValue] of publicFilters) {
      const input = filters[field];
      const value = query.get(parameter);
      if (value === null) continue;
      if (input.options && ![...input.options].some(option => option.value === value)) continue;
      input.value = value;
      if (!input.validity.valid) input.value = defaultValue;
    }
    openMarketCapInput();
  }

  function openMarketCapInput() {
    if (balances && ['netnet', 'graham'].includes(filters.preset.value) && !snapshot.rows.some(row => cap(row) > 0)) {
      root.querySelector('.research-import').open = true;
    }
  }

  async function copyPublicFilters() {
    const url = new URL(location.pathname, location.origin);
    url.searchParams.set('lang', window.CMG.lang());
    for (const [field, parameter, defaultValue] of publicFilters) {
      const input = filters[field];
      const value = input.value.trim();
      if (input.validity.valid && value !== defaultValue) url.searchParams.set(parameter, value);
    }
    shareFeedback.hidden = false;
    shareLink.hidden = true;
    try {
      await navigator.clipboard.writeText(url.href);
      shareStatus.textContent = text('Filter link copied. Saved companies and market caps stay in this browser.', 'Enlace copiado. Las empresas guardadas y las capitalizaciones se quedan en este navegador.');
    } catch {
      shareStatus.textContent = text('Copy the selected link to share these filters.', 'Copia el enlace seleccionado para compartir estos filtros.');
      shareLink.hidden = false;
      shareLink.value = url.href;
      shareLink.focus();
      shareLink.select();
    }
  }

  function balanceMatches(row) {
    if (filters.exchange.value && filters.exchange.value !== row.exchange) return false;
    if (filters.maxAssets.value !== '' && filters.maxAssets.validity.valid && row.assets > filters.maxAssets.valueAsNumber * 1e6) return false;
    switch (filters.preset.value) {
      case 'positive': return ncav(row) > 0;
      case 'cash': return row.cash != null && row.cash > row.liabilities;
      case 'liquid': return currentRatio(row) >= 2;
      case 'netnet': return pncav(row) != null && pncav(row) < 1;
      case 'graham': return pncav(row) != null && pncav(row) <= 2 / 3;
      default: return true;
    }
  }

  function radarMatches(row, firstDay) {
    if (row.filed < firstDay) return false;
    switch (filters.preset.value) {
      case 'initial': return !row.form.endsWith('/A');
      case '13d': return row.form === 'SCHEDULE 13D';
      case 'amendments': return row.form === 'SCHEDULE 13D/A';
      case 'form10': return row.form.startsWith('10-');
      default: return true;
    }
  }

  function balanceOrder(a, b) {
    const descending = (left, right) => (right ?? -Infinity) - (left ?? -Infinity);
    switch (filters.sort.value) {
      case 'ncav': return ncav(b) - ncav(a);
      case 'cash': return descending(a.cash, b.cash);
      case 'ratio': return descending(currentRatio(a), currentRatio(b));
      case 'pncav': return (pncav(a) ?? Infinity) - (pncav(b) ?? Infinity);
      case 'recent': return b.end.localeCompare(a.end);
      default: return a.assets - b.assets;
    }
  }

  function render() {
    if (!snapshot) return;
    const terms = normalize(filters.search.value.trim()).split(/\s+/).filter(Boolean);
    const firstDay = balances ? null : new Date(Date.parse(snapshot.through) - (Number(filters.days.value) - 1) * 86_400_000).toISOString().slice(0, 10);
    matches = snapshot.rows.filter(row => {
      if (filters.saved.checked && !saved.has(row.cik)) return false;
      if (terms.length) {
        const search = normalize([row.name, ...row.tickers, ...(row.filers || [])].join(' '));
        if (!terms.every(term => search.includes(term))) return false;
      }
      return balances ? balanceMatches(row) : radarMatches(row, firstDay);
    });
    if (balances) matches.sort((a, b) => balanceOrder(a, b) || a.cik - b.cik);
    const pages = Math.max(1, Math.ceil(matches.length / pageSize));
    page = Math.min(page, pages);
    const sourceDate = day(balances ? snapshot.updatedAt : snapshot.through);
    const source = balances ? text(`Snapshot ${sourceDate}`, `Datos del ${sourceDate}`) : text(`Filings through ${sourceDate}`, `Documentos hasta el ${sourceDate}`);
    const filtered = text(`${number(matches.length, 0)} of ${number(snapshot.rows.length, 0)} results`, `${number(matches.length, 0)} de ${number(snapshot.rows.length, 0)} resultados`);
    const needsCaps = balances && ['netnet', 'graham'].includes(filters.preset.value) && !snapshot.rows.some(row => cap(row) > 0);
    const skipped = !balances && snapshot.skipped ? text(`${snapshot.skipped} filings unavailable.`, `${snapshot.skipped} documentos no disponibles.`) : '';
    const empty = needsCaps ? text('Add market caps to apply this screen.', 'Añade capitalizaciones para aplicar este filtro.') : text('No results match the filters.', 'Ningún resultado coincide con los filtros.');
    status.textContent = [source, filtered, skipped, !matches.length ? empty : ''].filter(Boolean).join(' · ');
    tableRegion.hidden = !matches.length;
    pagination.hidden = pages === 1;
    actions.export.disabled = !matches.length;
    if (balances) actions.template.disabled = !matches.length && !needsCaps;
    actions.previous.disabled = page === 1;
    actions.next.disabled = page >= pages;
    pageNumber.textContent = text(`Page ${page} of ${pages}`, `Página ${page} de ${pages}`);
    tableBody.replaceChildren(...matches.slice((page - 1) * pageSize, page * pageSize).map(renderRow));
  }

  function renderRow(entry) {
    const row = document.createElement('tr');
    const cell = (value, className = '') => {
      const element = row.insertCell();
      element.className = className;
      element.textContent = value;
      return element;
    };
    const watch = document.createElement('button');
    watch.className = 'research-star';
    watch.type = 'button';
    watch.dataset.company = entry.cik;
    watch.textContent = saved.has(entry.cik) ? '★' : '☆';
    watch.setAttribute('aria-pressed', String(saved.has(entry.cik)));
    watch.setAttribute('aria-label', text(`Save ${entry.name}`, `Guardar ${entry.name}`));
    cell('').append(watch);

    const company = cell('', 'research-company');
    const name = document.createElement('strong');
    name.textContent = entry.tickers.join(' · ') || entry.name;
    company.append(name);
    if (entry.tickers.length) {
      const details = document.createElement('small');
      details.textContent = [entry.name, entry.exchange].filter(Boolean).join(' · ');
      company.append(details);
      const related = entry.tickers.flatMap(ticker => thesisIndex[window.CMG.normalizeTicker(ticker)] || []);
      const thesis = related.find(item => item.lang === window.CMG.lang()) || related[0];
      if (thesis) {
        const research = document.createElement('a');
        research.className = 'research-thesis';
        research.href = thesis.url;
        research.textContent = text('Read the thesis →', 'Leer la tesis →');
        research.setAttribute('aria-label', text(`Read the thesis on ${entry.name}`, `Leer la tesis de ${entry.name}`));
        company.append(research);
      }
    }

    if (balances) {
      cell(money(entry.assets), 'research-numeric');
      cell(money(entry.cash), 'research-numeric');
      cell(money(ncav(entry)), ncav(entry) > 0 ? 'research-numeric research-positive' : 'research-numeric');
      cell(ratio(currentRatio(entry)), 'research-numeric');
      cell(ratio(pncav(entry)), 'research-numeric');
      cell(day(entry.end));
    } else {
      cell(entry.form.replace('SCHEDULE ', ''));
      cell(entry.filers.join(' · ') || '—');
      cell(day(entry.filed));
    }

    const link = document.createElement('a');
    link.className = 'research-source';
    link.href = filingLink(entry);
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = 'SEC ↗';
    link.setAttribute('aria-label', text(`SEC filing for ${entry.name}`, `Documento SEC de ${entry.name}`));
    cell('').append(link);
    return row;
  }

  function csvField(value) {
    if (value == null) return '';
    const safe = typeof value === 'string' && /^\s*[=+\-@\t\r]/.test(value) ? `'${value}` : String(value);
    return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
  }

  function download(name, records) {
    const csv = records.map(fields => fields.map(csvField).join(',')).join('\r\n') + '\r\n';
    const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = name;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportRows() {
    if (balances) {
      download('microequity-deep-value.csv', [
        ['ticker', 'company', 'exchange', 'assets_usd', 'cash_usd', 'current_assets_usd', 'liabilities_usd', 'ncav_usd', 'current_ratio', 'market_cap_usd', 'price_to_ncav', 'balance_date', 'filing'],
        ...matches.map(row => [row.tickers[0], row.name, row.exchange, row.assets, row.cash, row.currentAssets, row.liabilities,
          ncav(row), currentRatio(row), cap(row), pncav(row), row.end, filingLink(row)])
      ]);
    } else {
      download('microequity-edgar-radar.csv', [
        ['ticker', 'issuer', 'form', 'reporting_party', 'filed', 'filing'],
        ...matches.map(row => [row.tickers[0], row.name, row.form, row.filers.join('; '), row.filed, filingLink(row)])
      ]);
    }
  }

  function importCaps() {
    let applied = 0;
    let ignored = 0;
    for (const raw of root.querySelector('[data-caps]').value.trim().split(/\r?\n/)) {
      if (!raw.trim() || /^\s*\uFEFF?ticker\s*,/i.test(raw)) continue;
      const fields = raw.split(',').map(value => value.trim().replace(/^"|"$/g, ''));
      const cik = tickerMap.get(fields[0].toUpperCase());
      const value = Number(fields[1]);
      if (fields.length !== 2 || !cik || !/^\d+(?:\.\d+)?$/.test(fields[1]) || !Number.isFinite(value) || value <= 0) {
        ignored++;
        continue;
      }
      caps[cik] = value;
      applied++;
    }
    writeStorage(capKey, caps);
    root.querySelector('[data-import-status]').textContent = text(`${applied} applied · ${ignored} invalid or unknown`, `${applied} aplicadas · ${ignored} no válidas o desconocidas`);
    page = 1;
    render();
  }

  function show(payload) {
    if (snapshot && payload.updatedAt <= snapshot.updatedAt) return;
    const initial = !snapshot;
    snapshot = payload;
    if (balances) {
      exchangeList = [...new Set(snapshot.rows.map(row => row.exchange))].sort();
      tickerMap = new Map(snapshot.rows.flatMap(row => row.tickers.map(ticker => [ticker.toUpperCase(), row.cik])));
    }
    localizeControls();
    if (initial) applyPublicFilters();
    controls.hidden = false;
    render();
  }

  async function load(url) {
    const response = await fetch(url, { signal: AbortSignal.timeout(7000) });
    if (!response.ok) throw new Error('Data unavailable');
    const data = await response.json();
    if (data.schema !== 1 || !Array.isArray(data.rows) || !data.rows.length || !Number.isFinite(Date.parse(data.updatedAt))) throw new Error('Invalid data');
    show(data);
  }

  const reset = () => {
    for (const [field, , defaultValue] of publicFilters) filters[field].value = defaultValue;
    filters.saved.checked = false;
    shareFeedback.hidden = true;
    page = 1;
    render();
  };

  for (const input of Object.values(filters)) {
    input.addEventListener(input.matches('input:not([type="checkbox"])') ? 'input' : 'change', () => {
      page = 1;
      shareFeedback.hidden = true;
      if (input === filters.preset) openMarketCapInput();
      render();
    });
  }

  tableBody.addEventListener('click', event => {
    const button = event.target.closest('[data-company]');
    if (!button) return;
    const cik = Number(button.dataset.company);
    if (saved.has(cik)) saved.delete(cik);
    else saved.add(cik);
    writeStorage(savedKey, [...saved]);
    render();
    (tableBody.querySelector(`[data-company="${cik}"]`) || filters.saved).focus({ preventScroll: true });
  });

  actions.export.addEventListener('click', exportRows);
  actions.share.addEventListener('click', copyPublicFilters);
  actions.reset.addEventListener('click', reset);
  actions.previous.addEventListener('click', () => { page--; render(); });
  actions.next.addEventListener('click', () => { page++; render(); });
  if (balances) {
    actions.caps.addEventListener('click', importCaps);
    actions['clear-caps'].addEventListener('click', () => {
      for (const cik of Object.keys(caps)) delete caps[cik];
      root.querySelector('[data-caps]').value = '';
      writeStorage(capKey, caps);
      root.querySelector('[data-import-status]').textContent = text('Market caps cleared.', 'Capitalizaciones borradas.');
      render();
    });
    actions.template.addEventListener('click', () => {
      const list = matches.length ? matches : snapshot.rows.filter(row => ncav(row) > 0);
      download('microequity-market-caps-template.csv', [['ticker', 'market_cap_usd'], ...list.map(row => [row.tickers[0], cap(row)])]);
    });
  }

  const unavailable = () => { status.textContent = text('SEC data is temporarily unavailable.', 'Los datos de la SEC no están disponibles en este momento.'); };
  let failed = false;
  document.addEventListener('cmg:lang', () => {
    shareFeedback.hidden = true;
    if (snapshot) { localizeControls(); render(); }
    else if (failed) unavailable();
  });

  Promise.allSettled([load(root.dataset.local), load(remote)]).then(() => {
    if (!snapshot) { failed = true; unavailable(); }
  });
  window.CMG.getThesesIndex().then(index => {
    const usMarkets = /^(nasdaq|nyse( american| arca)?|otc)$/i;
    const theses = index.theses.filter(thesis => usMarkets.test(thesis.market));
    thesisIndex = window.CMG.buildThesisMap({ theses }).exact;
    render();
  });
})();
