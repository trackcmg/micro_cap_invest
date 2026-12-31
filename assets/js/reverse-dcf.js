(() => {
  'use strict';

  const root = document.querySelector('[data-reverse-dcf]');
  if (!root) return;

  const get = name => root.querySelector(`[data-${name}]`);
  const form = get('dcf-inputs');
  const canvas = get('dcf-curve');
  const inputs = [...form.querySelectorAll('input[type="number"]')];
  const example = Object.fromEntries(inputs.map(input => [input.name, Number(input.defaultValue)]));
  const exampleLink = get('dcf-link');
  const shareStatus = get('dcf-status');
  const text = (en, es) => window.CMG.lang() === 'es' ? es : en;
  const locale = () => text('en-US', 'es-ES');
  const percent = value => new Intl.NumberFormat(locale(), { style: 'percent', maximumFractionDigits: 2 }).format(value);
  const number = value => new Intl.NumberFormat(locale(), { maximumFractionDigits: 2, notation: Math.abs(value) >= 1e6 ? 'scientific' : 'standard' }).format(value);
  let current;

  function valueOfFirm(fcf, growth, years, discount, terminal) {
    const step = (1 + growth) / (1 + discount);
    let discounted = fcf;
    let explicit = 0;
    for (let year = 1; year <= years; year++) {
      discounted *= step;
      explicit += discounted;
    }
    const tail = discounted * (1 + terminal) / (discount - terminal);
    return { full: explicit + tail, tail };
  }

  function solve({ ev, fcf, years, discount, terminal }) {
    let low = -1;
    let high = 0.25;
    const valueFor = growth => valueOfFirm(fcf, growth, years, discount, terminal).full;
    while (valueFor(high) < ev) high = 1 + high * 2;
    for (let attempt = 0; attempt < 75; attempt++) {
      const mid = low + (high - low) / 2;
      if (valueFor(mid) < ev) low = mid;
      else high = mid;
    }
    return low + (high - low) / 2;
  }

  function readAssumptions() {
    const raw = Object.fromEntries(inputs.map(input => [input.name, input.valueAsNumber]));
    const ev = raw.cap + raw.debt;
    const discount = raw.discount / 100;
    const terminal = raw.terminal / 100;
    if (inputs.some(input => !input.validity.valid)) {
      return { error: text('Check that the inputs are complete, FCFF and market cap are positive, and the forecast is 1–30 whole years.', 'Completa los campos, introduce FCFF y capitalización positivos y usa entre 1 y 30 años enteros.') };
    }
    if (discount <= terminal) {
      return { error: text('The discount rate must exceed terminal growth.', 'La tasa de descuento debe superar el crecimiento terminal.') };
    }
    if (ev <= 0) {
      return { error: text('Market capitalization plus net debt must give a positive enterprise value for this model.', 'La capitalización más la deuda neta debe dar un valor de empresa positivo para este modelo.') };
    }
    return { ev, fcf: raw.fcf, years: raw.years, discount, terminal, raw };
  }

  function renderChart() {
    if (!current) return;
    const { fcf, growth, years } = current;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pixelWidth = Math.round(width * dpr);
    const pixelHeight = Math.round(height * dpr);
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const colors = getComputedStyle(root);
    const color = key => colors.getPropertyValue(key).trim();
    const series = Array.from({ length: years + 1 }, (_, year) => fcf * (1 + growth) ** year);
    const max = Math.max(...series);
    ctx.font = '11px ' + color('--sans');
    const left = Math.max(34, ctx.measureText(number(max)).width + 8);
    const right = width - 7;
    const top = 9;
    const bottom = height - 23;
    const x = time => left + (right - left) * time / years;
    const y = value => bottom - (bottom - top) * value / max;

    ctx.lineWidth = 1;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color('--ink-2');
    ctx.strokeStyle = color('--hair-2');
    for (const tick of [0, max / 2, max]) {
      const yy = y(tick);
      ctx.beginPath();
      ctx.moveTo(left, yy);
      ctx.lineTo(right, yy);
      ctx.stroke();
      ctx.fillText(number(tick), left - 6, yy);
    }
    ctx.textAlign = 'left';
    ctx.fillText(text('Now', 'Hoy'), left, height - 8);
    ctx.textAlign = 'right';
    ctx.fillText(text(`Year ${years}`, `Año ${years}`), right, height - 8);

    ctx.beginPath();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = color('--ink-2');
    ctx.moveTo(left, y(fcf));
    ctx.lineTo(right, y(fcf));
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.beginPath();
    ctx.moveTo(left, y(fcf));
    for (const [year, value] of series.entries()) ctx.lineTo(x(year), y(value));
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = color('--accent');
    ctx.stroke();
    ctx.fillStyle = color('--accent');
    for (const year of [0, years]) {
      ctx.beginPath();
      ctx.arc(x(year), y(series[year]), 3.25, 0, Math.PI * 2);
      ctx.fill();
    }

    canvas.setAttribute('aria-label', text(
      `Implied free cash flow goes from ${number(fcf)} million now to ${number(series.at(-1))} million in year ${years}.`,
      `El flujo de caja libre implícito pasa de ${number(fcf)} millones hoy a ${number(series.at(-1))} millones en el año ${years}.`
    ));
  }

  function renderSensitivity(model) {
    const steps = [-2, -1, 0, 1, 2];
    const discounts = steps.map(delta => model.discount + delta / 100);
    const terminals = steps.map(delta => model.terminal + delta / 200);
    const grid = discounts.map(discount => terminals.map(terminal => discount <= 0 || discount <= terminal || terminal <= -1 ? null : solve({ ...model, discount, terminal })));
    const values = grid.flat().filter(value => value !== null);
    const min = Math.min(...values);
    const spread = Math.max(...values) - min;
    const th = (label, scope) => Object.assign(document.createElement('th'), { textContent: label, scope });
    const head = root.querySelector('.dcf-matrix thead');
    const header = document.createElement('tr');
    header.append(th(text('WACC / terminal', 'WACC / terminal'), 'col'), ...terminals.map(value => th(percent(value), 'col')));
    head.replaceChildren(header);

    const body = root.querySelector('.dcf-matrix tbody');
    body.replaceChildren(...grid.map((row, i) => {
      const tr = document.createElement('tr');
      tr.append(th(percent(discounts[i]), 'row'));
      for (const [j, value] of row.entries()) {
        const cell = tr.insertCell();
        if (value === null) {
          cell.textContent = '—';
          cell.setAttribute('aria-label', text('Discount rate must be positive and above terminal growth', 'El WACC debe ser positivo y superior al crecimiento terminal'));
          cell.dataset.invalid = '';
          continue;
        }
        cell.textContent = percent(value);
        cell.style.setProperty('--heat', `${spread ? 4 + 19 * (value - min) / spread : 8}%`);
        if (i === 2 && j === 2) cell.dataset.base = '';
      }
      return tr;
    }));
  }

  function render() {
    const assumptions = readAssumptions();
    const output = get('implied-growth');
    const caption = get('implied-caption');
    get('dcf-error').hidden = !assumptions.error;
    get('dcf-error').textContent = assumptions.error || '';
    get('dcf-detail').hidden = Boolean(assumptions.error);
    get('dcf-sensitivity').hidden = Boolean(assumptions.error);
    get('dcf-share').disabled = Boolean(assumptions.error);

    if (assumptions.error) {
      current = null;
      output.textContent = '—';
      caption.textContent = '';
      return;
    }

    const growth = solve(assumptions);
    const { ev, fcf, years, discount, terminal, raw } = assumptions;
    current = { ...assumptions, growth };
    const isExample = inputs.every(input => raw[input.name] === example[input.name]);
    output.textContent = percent(growth);
    caption.textContent = text(`Annual growth for ${years} ${years === 1 ? 'year' : 'years'}${isExample ? ' · Example' : ''}`, `Crecimiento anual durante ${years} ${years === 1 ? 'año' : 'años'}${isExample ? ' · Ejemplo' : ''}`);
    get('dcf-ev').textContent = `${number(ev)} M`;
    get('dcf-final').textContent = `${number(fcf * (1 + growth) ** years)} M`;
    get('dcf-terminal-share').textContent = percent(valueOfFirm(fcf, growth, years, discount, terminal).tail / ev);
    renderChart();
    renderSensitivity(current);
  }

  const params = new URLSearchParams(location.search);
  for (const input of inputs) {
    const stored = params.get(input.name);
    if (stored) input.value = stored;
  }
  form.addEventListener('submit', event => event.preventDefault());
  form.addEventListener('input', () => { exampleLink.hidden = true; shareStatus.textContent = ''; render(); });
  get('dcf-example').addEventListener('click', () => {
    for (const input of inputs) input.value = example[input.name];
    exampleLink.hidden = true;
    shareStatus.textContent = '';
    render();
  });
  get('dcf-share').addEventListener('click', async () => {
    if (!current) return;
    const url = new URL(location.pathname, location.origin);
    url.searchParams.set('lang', window.CMG.lang());
    for (const input of inputs) url.searchParams.set(input.name, input.valueAsNumber);
    try {
      await navigator.clipboard.writeText(url.href);
      shareStatus.textContent = text('Scenario link copied.', 'Enlace al escenario copiado.');
    } catch {
      exampleLink.hidden = false;
      exampleLink.value = url.href;
      exampleLink.focus();
      exampleLink.select();
      shareStatus.textContent = text('Copy the selected link.', 'Copia el enlace seleccionado.');
    }
  });
  document.addEventListener('cmg:lang', render);
  new MutationObserver(renderChart).observe(document.documentElement, { attributeFilter: ['data-theme'] });
  new ResizeObserver(renderChart).observe(canvas);
  render();
})();
