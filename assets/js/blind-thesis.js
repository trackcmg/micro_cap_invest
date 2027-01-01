(() => {
  'use strict';

  const root = document.querySelector('[data-blind-thesis]');
  if (!root) return;

  const cases = JSON.parse(document.getElementById('bt-data').textContent);
  const tabs = root.querySelector('[data-cases]');
  const board = root.querySelector('[data-board]');
  const progress = root.querySelector('[data-progress]');
  const status = root.querySelector('[data-announcement]');
  const storageKey = 'microequity.blind-thesis.v1';
  const picks = ['buy', 'watch', 'pass'];
  const copy = {
    en: {
      complete: (done, total) => `${done} of ${total} solved`, solved: 'Solved',
      sealed: 'Identity sealed', asOf: 'Case date', market: 'Market', cap: 'Market cap then',
      evidence: 'Choose your evidence', left: n => n ? `Open ${n} more ${n === 1 ? 'clue' : 'clues'} to make your call.` : 'Evidence locked. Pick the clue that mattered most.',
      opened: 'Opened', openClue: title => `Open clue: ${title}`, unavailable: title => `${title}, sealed`,
      balance: 'Balance sheet', earnings: 'Earnings', customers: 'Customers', capital: 'Capital allocation', risk: 'Risks',
      decisive: 'Which clue tipped the balance?', verdict: 'What’s your call?', buy: 'I’d buy', watch: 'I’d watch', pass: 'I’d pass',
      reveal: 'Lock in and reveal', limit: n => `${n} of 2 clues opened`, revealed: 'Identity revealed',
      then: 'The original thesis', later: 'What happened next', read: 'Read the full thesis →',
      results: 'Later results ↗', baseline: 'Original filing ↗', allEvidence: 'Read all five clues',
      share: 'Challenge someone', shareHelp: 'Let someone else play the same case. The link keeps the company name hidden.',
      sharedCase: 'Someone sent you their call. You’ll see it after you make yours.',
      compare: (mine, theirs) => `Your call: ${mine}. Their call: ${theirs}.`,
      same: 'You made the same call.', different: 'You made different calls.',
      yourCall: 'Your call', keyClue: 'Key clue',
      x: 'Share on X ↗', copy: 'Copy challenge link', save: 'Save result card', copied: 'Challenge link copied.',
      copyFail: 'Copy the selected link to share this case.', saveFail: 'The result card could not be saved.',
      next: 'Play next case →', replay: 'Replay this case', cardCta: 'Think you’d make the same call?',
      shareText: (id, verdict, clue) => `My Blind Thesis call for case ${id}: ${verdict}. My key clue: ${clue}.\n\nWould you make the same call?`
    },
    es: {
      complete: (done, total) => `${done} de ${total} resueltos`, solved: 'Resuelto',
      sealed: 'Identidad reservada', asOf: 'Fecha del caso', market: 'Mercado', cap: 'Capitalización entonces',
      evidence: 'Elige tus pistas', left: n => n ? `Abre ${n === 1 ? 'una pista más' : 'dos pistas'} para decidir.` : 'Ya tienes tus dos pistas. Elige cuál ha pesado más.',
      opened: 'Abierta', openClue: title => `Abrir pista: ${title}`, unavailable: title => `${title}, sin abrir`,
      balance: 'Balance', earnings: 'Resultados', customers: 'Clientes', capital: 'Asignación de capital', risk: 'Riesgos',
      decisive: '¿Qué pista ha pesado más?', verdict: '¿Qué harías?', buy: 'Compraría', watch: 'La seguiría', pass: 'Pasaría',
      reveal: 'Confirmar y descubrir', limit: n => `${n} de 2 pistas abiertas`, revealed: 'Identidad revelada',
      then: 'La tesis original', later: 'Qué pasó después', read: 'Leer la tesis completa →',
      results: 'Resultados posteriores ↗', baseline: 'Informe original ↗', allEvidence: 'Leer las cinco pistas',
      share: 'Reta a alguien', shareHelp: 'Comparte el caso para que otra persona lo juegue. El enlace mantiene oculto el nombre de la empresa.',
      sharedCase: 'Alguien te ha enviado su decisión. Podrás verla después de tomar la tuya.',
      compare: (mine, theirs) => `Tú: ${mine}. La otra persona: ${theirs}.`,
      same: 'Habéis tomado la misma decisión.', different: 'Habéis tomado decisiones distintas.',
      yourCall: 'Tu decisión', keyClue: 'Pista clave',
      x: 'Compartir en X ↗', copy: 'Copiar enlace del reto', save: 'Guardar tarjeta', copied: 'Enlace del reto copiado.',
      copyFail: 'Copia el enlace seleccionado para compartir el caso.', saveFail: 'No se pudo guardar la tarjeta.',
      next: 'Jugar el siguiente caso →', replay: 'Volver a jugar este caso', cardCta: '¿Tú tomarías la misma decisión?',
      shareText: (id, verdict, clue) => `Mi decisión en el caso ${id} de Blind Thesis: ${verdict}. Mi pista clave: ${clue}.\n\n¿Tú qué harías?`
    }
  };

  const language = () => document.documentElement.lang === 'es' ? 'es' : 'en';
  const local = pair => pair[language()];
  const words = () => copy[language()];
  const safe = value => String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
  const caseURL = (id, pick) => {
    const url = new URL(location.pathname, location.href);
    url.searchParams.set('case', id);
    url.searchParams.set('lang', language());
    if (picks.includes(pick)) url.searchParams.set('pick', pick);
    return url;
  };

  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(storageKey)) || {}; } catch (_) { /* Play without persistence. */ }

  function readProgress(file) {
    const draft = saved[file.id];
    const validKeys = file.clues.map(clue => clue.key);
    const opened = Array.isArray(draft?.opened)
      ? [...new Set(draft.opened)].filter(key => validKeys.includes(key)).slice(0, 2)
      : [];
    const eligible = opened.length === 2;
    const evidence = eligible && opened.includes(draft?.evidence) ? draft.evidence : '';
    const pick = eligible && picks.includes(draft?.pick) ? draft.pick : '';
    return { opened, evidence, pick, locked: Boolean(draft?.locked && evidence && pick) };
  }

  let state = Object.fromEntries(cases.map(file => [file.id, readProgress(file)]));
  let current;
  let opponent;

  function readLocation() {
    const query = new URLSearchParams(location.search);
    const requested = cases.find(file => file.id === query.get('case'));
    current = requested || cases[0];
    opponent = requested && picks.includes(query.get('pick')) ? query.get('pick') : '';
  }

  function writeProgress() {
    try { localStorage.setItem(storageKey, JSON.stringify(state)); } catch (_) { /* Private or full storage. */ }
  }

  function chart(data) {
    if (!data) return '';
    const max = Math.max(...data.rows.map(row => row.value));
    const number = new Intl.NumberFormat(language(), { maximumFractionDigits: 2 });
    const rows = data.rows.map(row => `<li><span>${safe(local(row.name))}</span>
      <span class="bt-bar" aria-hidden="true"><i style="--portion:${row.value / max * 100}%"></i></span>
      <span>${number.format(row.value)}</span></li>`).join('');
    return `<figure class="bt-chart"><figcaption>${safe(local(data.label))}</figcaption><ul>${rows}</ul></figure>`;
  }

  function clueCard(clue, { archive = false, animate = false } = {}) {
    const heading = archive ? 'h4' : 'h3';
    return `<div class="bt-open${animate ? ' bt-fresh' : ''}">
      <div class="bt-card-head"><${heading} tabindex="-1" data-opened-heading="${clue.key}">${words()[clue.key]}</${heading}>
      ${archive ? '' : `<span class="bt-open-mark" aria-hidden="true">✓ ${words().opened}</span>`}</div>
      <p>${safe(local(clue.text))}</p>${chart(clue.chart)}</div>`;
  }

  function choice(name, value, checked) {
    return `<label class="bt-choice"><input type="radio" name="${name}" value="${value}"${checked ? ' checked' : ''}>
      <span>${words()[value]}</span></label>`;
  }

  function renderPlay(play, openedNow) {
    const t = words();
    const ready = play.opened.length === 2;
    const languageTag = language() === 'es' ? 'es-ES' : 'en-GB';
    const date = new Intl.DateTimeFormat(languageTag, { dateStyle: 'medium' }).format(new Date(`${current.date}T12:00:00`));
    const shown = play.opened.map(key => {
      const clue = current.clues.find(item => item.key === key);
      return clueCard(clue, { animate: openedNow === key });
    });
    const sealed = current.clues.filter(clue => !play.opened.includes(clue.key)).map(clue => {
      const name = ready ? t.unavailable(t[clue.key]) : t.openClue(t[clue.key]);
      return `<button type="button" class="bt-clue" data-clue="${clue.key}" aria-label="${safe(name)}"${ready ? ' disabled' : ''}>
        <span>${t[clue.key]}</span><span class="bt-clue-icon" aria-hidden="true">${ready ? '·' : '+'}</span></button>`;
    });
    const dots = Array.from({ length: 2 }, (_, index) => `<span class="bt-dot${index < play.opened.length ? ' is-filled' : ''}" aria-hidden="true"></span>`).join('');
    const motives = ready ? `<fieldset><legend>${t.decisive}</legend><div class="bt-options">${play.opened.map(key => choice('evidence', key, key === play.evidence)).join('')}</div></fieldset>` : '';

    board.innerHTML = `<div class="bt-grid">
      <section class="bt-panel bt-file" aria-labelledby="bt-case-name">
        <p class="bt-kicker">${current.id} <span aria-hidden="true">/</span> ${t.sealed}</p>
        <h2 class="bt-scroll-target" id="bt-case-name" tabindex="-1">${safe(local(current.title))}</h2>
        <p class="bt-brief">${safe(local(current.brief))}</p>
        <dl class="bt-facts"><div><dt>${t.asOf}</dt><dd><time datetime="${current.date}">${date}</time></dd></div>
        <div><dt>${t.market}</dt><dd>${safe(current.market)}</dd></div>
        <div><dt>${t.cap}</dt><dd>${safe(local(current.cap))}</dd></div></dl>
        ${opponent ? `<p class="bt-peer">${t.sharedCase}</p>` : ''}
      </section>
      <section class="bt-panel" aria-labelledby="bt-evidence-title">
        <div class="bt-panel-head"><h2 id="bt-evidence-title">${t.evidence}</h2>
        <span class="bt-counter">${dots}${t.limit(play.opened.length)}</span></div>
        <p class="bt-help">${t.left(2 - play.opened.length)}</p>
        <div class="bt-clues${ready ? ' is-locked' : ''}">${[...shown, ...sealed].join('')}</div>
        <form class="bt-decision" data-decision>
          ${motives}
          <fieldset${ready ? '' : ' disabled'}><legend>${t.verdict}</legend><div class="bt-options">
            ${picks.map(pick => choice('pick', pick, play.pick === pick)).join('')}
          </div></fieldset>
          <button type="submit" class="bt-button is-primary"${ready && play.evidence && play.pick ? '' : ' disabled'}>${t.reveal} <span aria-hidden="true">→</span></button>
        </form>
      </section>
    </div>`;
  }

  function nextCase() {
    const index = cases.indexOf(current);
    const others = [...cases.slice(index + 1), ...cases.slice(0, index)];
    return others.find(file => !state[file.id].locked);
  }

  function renderReveal(play, animate) {
    const t = words();
    const story = current.reveal;
    const next = nextCase();
    const challenge = caseURL(current.id, play.pick);
    const share = new URL('https://x.com/intent/tweet');
    share.searchParams.set('text', t.shareText(current.id, t[play.pick], t[play.evidence]));
    share.searchParams.set('url', challenge.href);
    const thesis = `${root.dataset.base}${local(story.thesis).replace(/^\//, '')}`;

    board.innerHTML = `<div class="bt-grid bt-result-grid${animate ? ' bt-fresh' : ''}">
      <article class="bt-panel bt-result" aria-labelledby="bt-case-name">
        <p class="bt-kicker">${current.id} / ${t.revealed} · ${safe(story.ticker)}</p>
        <h2 class="bt-scroll-target" id="bt-case-name" tabindex="-1">${safe(story.name)}</h2>
        <p class="bt-takeaway">${safe(local(story.takeaway))}</p>
        <div class="bt-result-section"><h3>${t.then}</h3><p>${safe(local(story.reasoning))}</p></div>
        <div class="bt-result-section"><h3>${t.later}</h3><p>${safe(local(story.outcome))}</p>${chart(story.chart)}</div>
        <div class="bt-actions">
          <a class="bt-button is-primary" href="${safe(thesis)}">${t.read}</a>
          ${next ? `<a class="bt-button" data-file="${next.id}" href="${safe(caseURL(next.id).href)}">${t.next}</a>` : ''}
        </div>
        <div class="bt-sources"><a class="bt-link" href="${safe(story.baseline)}" target="_blank" rel="noopener">${t.baseline}</a>
        <a class="bt-link" href="${safe(story.source)}" target="_blank" rel="noopener">${t.results}</a></div>
        <details class="bt-details"><summary>${t.allEvidence}</summary>${current.clues.map(clue => clueCard(clue, { archive: true })).join('')}</details>
      </article>
      <aside class="bt-panel bt-share" aria-labelledby="bt-share-title">
        <h3 id="bt-share-title">${t.share}</h3><p>${t.shareHelp}</p>
        <div class="bt-share-card">
          <p class="bt-kicker">${current.id} / ${safe(local(current.title))}</p>
          <p>${t.yourCall}</p><strong>${t[play.pick]}</strong><p>${t.keyClue} · ${t[play.evidence]}</p>
        </div>
        <div class="bt-share-actions">
          <a class="bt-button is-primary" href="${safe(share.href)}" target="_blank" rel="noopener">${t.x}</a>
          <button class="bt-button" type="button" data-action="copy">${t.copy}</button>
          <button class="bt-button" type="button" data-action="save">${t.save}</button>
        </div>
        <input class="bt-copy-fallback" aria-label="${safe(t.copy)}" value="${safe(challenge.href)}" hidden readonly>
        ${opponent ? `<p class="bt-comparison">${t.compare(t[play.pick], t[opponent])} ${play.pick === opponent ? t.same : t.different}</p>` : ''}
        <button class="bt-button bt-replay" type="button" data-action="replay">${t.replay}</button>
      </aside>
    </div>`;
  }

  function render({ focus = false, openedNow = '', animate = false } = {}) {
    const t = words();
    progress.textContent = t.complete(cases.filter(file => state[file.id].locked).length, cases.length);
    tabs.innerHTML = cases.map(file => `<a class="bt-tab" data-file="${file.id}" href="${safe(caseURL(file.id, file === current ? opponent : '').href)}"${file === current ? ' aria-current="page"' : ''}>
      <span class="bt-case-num">${file.id}</span><span class="bt-tab-name">${safe(local(file.title))}</span>
      ${state[file.id].locked ? `<span class="bt-check"><span aria-hidden="true">✓</span><span class="bt-sr">${t.solved}</span></span>` : ''}</a>`).join('');
    const play = state[current.id];
    if (play.locked) renderReveal(play, animate);
    else renderPlay(play, openedNow);
    if (openedNow) board.querySelector(`[data-opened-heading="${openedNow}"]`)?.focus();
    else if (focus) board.querySelector('#bt-case-name').focus();
  }

  function announce(message) { status.textContent = message; }

  async function copyChallenge() {
    const play = state[current.id];
    const field = board.querySelector('.bt-copy-fallback');
    try {
      await navigator.clipboard.writeText(caseURL(current.id, play.pick).href);
      announce(words().copied);
      const button = field.parentElement.querySelector('[data-action="copy"]');
      if (button.isConnected) button.textContent = words().copied;
    } catch (_) {
      field.hidden = false;
      field.focus();
      field.select();
      announce(words().copyFail);
    }
  }

  function resultCard() {
    const t = words();
    const play = state[current.id];
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 630;
    const ctx = canvas.getContext('2d');
    if (!ctx) { announce(t.saveFail); return; }

    ctx.fillStyle = '#141f18';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#1e3327';
    for (let x = 736; x <= 1199; x += 22) ctx.fillRect(x, 0, 1, 630);
    for (let y = 16; y <= 629; y += 22) ctx.fillRect(736, y, 464, 1);
    ctx.fillStyle = '#263d2e';
    ctx.fillRect(764, 95, 348, 425);
    ctx.strokeStyle = '#719e80';
    ctx.strokeRect(784, 115, 308, 385);
    ctx.fillStyle = '#b9edc9';
    ctx.font = 'bold 22px monospace';
    ctx.fillText('MICROEQUITYRESEARCH', 64, 69);
    ctx.fillText(t.sealed.toLocaleUpperCase(), 812, 157, 250);
    ctx.font = '500 186px Georgia';
    ctx.fillText(current.id, 809, 350, 258);
    ctx.fillStyle = '#0b140e';
    ctx.fillRect(811, 402, 255, 18);
    ctx.fillRect(811, 433, 190, 18);
    ctx.fillStyle = '#f5f0e2';
    ctx.font = '500 106px Georgia';
    ctx.fillText('Blind Thesis.', 60, 209, 680);
    ctx.font = 'bold 23px monospace';
    ctx.fillStyle = '#e8c27d';
    ctx.fillText(local(current.title).toLocaleUpperCase(), 64, 264, 650);
    ctx.fillStyle = '#b9edc9';
    ctx.font = 'bold 21px monospace';
    ctx.fillText(t.yourCall.toLocaleUpperCase(), 64, 332);
    ctx.fillStyle = '#f5f0e2';
    ctx.font = '500 78px Georgia';
    ctx.fillText(t[play.pick], 61, 407, 650);
    ctx.font = '28px sans-serif';
    ctx.fillText(`${t.keyClue} · ${t[play.evidence]}`, 65, 458, 650);
    ctx.font = '22px sans-serif';
    ctx.fillStyle = '#b9edc9';
    ctx.fillText(t.cardCta, 65, 537);
    ctx.font = '20px monospace';
    ctx.fillStyle = '#f5f0e2';
    ctx.fillText(`${location.host}${location.pathname}?case=${current.id}`, 65, 573, 670);

    const filename = `blind-thesis-${current.id}-${language()}.png`;
    canvas.toBlob(blob => {
      if (!blob) { announce(t.saveFail); return; }
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, 'image/png');
  }

  root.addEventListener('click', event => {
    const link = event.target.closest('a[data-file]');
    if (link && !event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      if (link.dataset.file !== current.id) {
        history.pushState(null, '', link.href);
        readLocation();
      }
      render({ focus: true });
      return;
    }

    const play = state[current.id];
    const clue = event.target.closest('[data-clue]')?.dataset.clue;
    if (clue && !play.locked && play.opened.length < 2 && !play.opened.includes(clue)) {
      play.opened.push(clue);
      writeProgress();
      render({ openedNow: clue });
      announce(words().limit(play.opened.length));
    }

    const action = event.target.closest('[data-action]')?.dataset.action;
    if (!play.locked) return;
    if (action === 'copy') copyChallenge();
    if (action === 'save') resultCard();
    if (action === 'replay') {
      state[current.id] = { opened: [], evidence: '', pick: '', locked: false };
      writeProgress();
      render({ focus: true });
    }
  });

  board.addEventListener('change', event => {
    const input = event.target;
    const play = state[current.id];
    if (!input.matches('input[type="radio"]') || play.locked || play.opened.length !== 2) return;
    if (input.name === 'evidence' && play.opened.includes(input.value)) play.evidence = input.value;
    if (input.name === 'pick' && picks.includes(input.value)) play.pick = input.value;
    board.querySelector('button[type="submit"]').disabled = !(play.evidence && play.pick);
    writeProgress();
  });

  board.addEventListener('submit', event => {
    if (!event.target.matches('[data-decision]')) return;
    event.preventDefault();
    const play = state[current.id];
    if (play.locked || play.opened.length !== 2 || !play.opened.includes(play.evidence) || !picks.includes(play.pick)) return;
    play.locked = true;
    writeProgress();
    render({ focus: true, animate: true });
    announce(words().revealed);
  });

  window.addEventListener('popstate', () => { readLocation(); render({ focus: true }); });
  document.addEventListener('cmg:lang', () => {
    const url = new URL(location.href);
    url.searchParams.set('lang', language());
    history.replaceState(null, '', url.href);
    render();
  });

  readLocation();
  render();
  root.querySelector('.bt-game').hidden = false;
  root.querySelector('[data-start]').hidden = false;
})();
