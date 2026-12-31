import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const sec = 'https://www.sec.gov';
const userAgent = process.env.SEC_USER_AGENT || 'MicroEquityResearch https://microequityresearch.com/about/';
const output = resolve(process.argv[2] || 'api');
const today = new Date();
const date = value => value.toISOString().slice(0, 10);
const daysAgo = days => date(new Date(today.getTime() - days * 86_400_000));
const quarter = value => value.getUTCFullYear() * 4 + Math.floor(value.getUTCMonth() / 3);
const quarterParts = number => [Math.floor(number / 4), number % 4 + 1];
const accession = /^\d{10}-\d{2}-\d{6}$/;
let lastStart = 0;

async function request(url, unavailableStatuses = []) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const now = Date.now();
    lastStart = Math.max(now, lastStart + 180);
    await sleep(lastStart - now);
    let response;
    try {
      response = await fetch(url, {
        headers: { 'User-Agent': userAgent },
        signal: AbortSignal.timeout(25_000)
      });
    } catch (error) {
      if (attempt === 2) throw new Error(`Could not download ${url}`, { cause: error });
      await sleep(1000 * (attempt + 1));
      continue;
    }
    if (response.ok) return response;
    await response.body?.cancel();
    if (unavailableStatuses.includes(response.status)) return null;
    if (attempt < 2 && (response.status === 429 || response.status >= 500)) {
      await sleep(2500 * (attempt + 1));
      continue;
    }
    throw new Error(`HTTP ${response.status} for ${url}`);
  }
}

async function readPrevious(name) {
  try {
    const previous = JSON.parse(await readFile(resolve(output, name), 'utf8'));
    if (previous.schema === 1 && Array.isArray(previous.rows)) return previous;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return { rows: [] };
}

async function writeSnapshot(name, snapshot) {
  const file = resolve(output, name);
  await writeFile(`${file}.tmp`, JSON.stringify({ schema: 1, updatedAt: today.toISOString(), ...snapshot }) + '\n');
  await rename(`${file}.tmp`, file);
  console.log(`${name}: ${snapshot.rows.length} rows`);
}

async function directory() {
  const response = await request(`${sec}/files/company_tickers_exchange.json`);
  const { data } = await response.json();
  const byCik = new Map();
  for (const [cik, name, ticker, exchange] of data) {
    if (!ticker || !exchange) continue;
    const entry = byCik.get(cik) || { name, exchange, tickers: [] };
    if (!entry.tickers.includes(ticker)) entry.tickers.push(ticker);
    byCik.set(cik, entry);
  }
  if (byCik.size < 1000) throw new Error('SEC ticker directory incomplete');
  return byCik;
}

const balanceTags = {
  currentAssets: 'AssetsCurrent',
  liabilities: 'Liabilities',
  assets: 'Assets',
  cash: 'CashAndCashEquivalentsAtCarryingValue',
  currentLiabilities: 'LiabilitiesCurrent'
};
const factKey = fact => `${fact.cik}/${fact.end}/${fact.accn}`;

async function frame(tag, period) {
  const url = `https://data.sec.gov/api/xbrl/frames/us-gaap/${tag}/USD/${period}.json`;
  const response = await request(url);
  const payload = await response.json();
  if (!Array.isArray(payload.data) || payload.ccp !== period || payload.uom !== 'USD') {
    throw new Error(`Unexpected SEC frame: ${url}`);
  }
  return payload.data;
}

async function balances(companies) {
  const latest = new Map();
  const cutoff = daysAgo(365);
  const latestQuarter = quarter(today) - 1;

  for (let number = latestQuarter; number > latestQuarter - 4; number--) {
    const [year, part] = quarterParts(number);
    const period = `CY${year}Q${part}I`;
    const facts = await Promise.all(Object.entries(balanceTags).map(async ([name, tag]) => [name, await frame(tag, period)]));
    const { currentAssets, ...others } = Object.fromEntries(facts);
    const values = Object.fromEntries(Object.entries(others).map(([field, entries]) => [
      field, new Map(entries.filter(item => Number.isFinite(item.val) && item.val >= 0).map(item => [factKey(item), item.val]))
    ]));

    for (const fact of currentAssets) {
      const { cik, end, accn, val } = fact;
      const company = companies.get(cik);
      if (!company || end < cutoff || end > date(today) || !accession.test(accn) || !Number.isFinite(val) || val < 0) continue;
      const linked = Object.fromEntries(Object.entries(values).map(([field, map]) => [field, map.get(factKey(fact)) ?? null]));
      const previous = latest.get(cik);
      if (previous && (previous.end > end || (previous.end === end && (previous.liabilities !== null || linked.liabilities === null)))) continue;
      latest.set(cik, { cik, ...company, end, accn, currentAssets: val, ...linked });
    }
  }

  const rows = [...latest.values()]
    .filter(row => row.liabilities !== null && row.assets !== null && row.assets >= row.currentAssets)
    .sort((a, b) => a.cik - b.cik);
  if (rows.length < 500) throw new Error(`Only ${rows.length} companies had complete balance sheets`);
  await writeSnapshot('research-balances.json', { rows });
}

function parseIndex(content, cutoff) {
  if (!content.includes('CIK|Company Name|Form Type|Date Filed|Filename')) throw new Error('Unexpected SEC master index');
  const groups = new Map();
  let through = '';
  const entry = /^(\d+)\|(.+)\|([^|]+)\|(\d{4}-\d{2}-\d{2})\|edgar\/data\/(\d+)\/(\d{10}-\d{2}-\d{6})\.txt$/;
  for (const line of content.split(/\r?\n/)) {
    const match = entry.exec(line);
    if (!match) continue;
    const [, cik, name, rawForm, filed, archiveCik, accn] = match;
    if (filed > through) through = filed;
    if (filed < cutoff || filed > date(today)) continue;
    const form = rawForm.replace(/^SC 13D/, 'SCHEDULE 13D');
    if (!/^(SCHEDULE 13D|10-12[BG])(\/A)?$/.test(form)) continue;
    const rows = groups.get(accn) || [];
    rows.push({ cik: Number(cik), name, form, filed, archiveCik: Number(archiveCik), accn });
    groups.set(accn, rows);
  }
  return { groups, through };
}

function parseOwnershipHeader(html) {
  const header = html.match(/<SEC-HEADER>[\s\S]*?<\/SEC-HEADER>/)?.[0] || '';
  const subject = header.match(/<SUBJECT-COMPANY>([\s\S]*?)<\/SUBJECT-COMPANY>/)?.[1];
  const cik = Number(subject?.match(/<CIK>(\d+)/)?.[1]);
  const name = subject?.match(/<CONFORMED-NAME>([^\r\n<]+)/)?.[1].trim();
  if (!cik || !name) return null;
  const filers = [...header.matchAll(/<FILED-BY>[\s\S]*?<CONFORMED-NAME>([^\r\n<]+)/g)].map(match => match[1].trim());
  return { cik, name, filers: [...new Set(filers)] };
}

async function resolveFiling(candidates, previous, companies) {
  const first = candidates[0];
  let issuer;
  // The index can list both the reporting person and the subject. Read the
  // original submission header for the issuer even when only one row is indexed.
  if (first.form.startsWith('SCHEDULE')) {
    issuer = previous.get(first.accn);
    if (!issuer) {
      for (const candidate of candidates) {
        const path = `${candidate.archiveCik}/${candidate.accn.replaceAll('-', '')}/${candidate.accn}`;
        const response = await request(`${sec}/Archives/edgar/data/${path}-index-headers.html`, [404]);
        if (!response) continue;
        issuer = parseOwnershipHeader(await response.text());
        if (!issuer) throw new Error(`Missing ownership subject in ${candidate.accn}`);
        issuer.archiveCik = candidate.archiveCik;
        break;
      }
    }
    if (!issuer) return null;
  } else {
    issuer = { cik: first.cik, name: first.name, filers: [], archiveCik: first.archiveCik };
  }
  const { cik, name, filers, archiveCik } = issuer;
  return { cik, name, filers, archiveCik, form: first.form, filed: first.filed, accn: first.accn, tickers: companies.get(cik)?.tickers || [] };
}

async function radar(companies) {
  const filename = 'research-radar.json';
  const previous = await readPrevious(filename);
  const cutoff = daysAgo(59);
  const existing = new Map(previous.rows.map(row => [row.accn, row]));
  const groups = new Map();
  let through = '';

  for (let number = quarter(new Date(cutoff)); number <= quarter(today); number++) {
    const [year, part] = quarterParts(number);
    const earlyQuarter = number === quarter(today) && today.getUTCMonth() % 3 === 0 && today.getUTCDate() <= 7;
    // EDGAR can return 403 for a quarter that has no index yet.
    const response = await request(`${sec}/Archives/edgar/full-index/${year}/QTR${part}/master.idx`, earlyQuarter ? [403, 404] : []);
    if (!response) {
      console.log(`SEC master index for ${year} Q${part} is not available yet`);
      continue;
    }
    const index = parseIndex(new TextDecoder('windows-1252').decode(await response.arrayBuffer()), cutoff);
    for (const [accn, candidates] of index.groups) groups.set(accn, candidates);
    if (index.through > through) through = index.through;
  }

  if (!through || through < daysAgo(10) || through < (previous.through || '') || groups.size < 20) {
    throw new Error(`SEC filing index appears incomplete (through ${through || 'unknown'})`);
  }

  const pending = groups.values();
  const rows = [];
  const errors = [];
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (const candidates of pending) {
      try {
        const row = await resolveFiling(candidates, existing, companies);
        if (row) rows.push(row);
        else errors.push(`${candidates[0].accn}: header unavailable`);
      } catch (error) {
        errors.push(error.message);
      }
    }
  }));
  for (const error of errors.slice(0, 8)) console.warn(error);
  if (errors.length > groups.size * 0.05) throw new Error(`Could not resolve ${errors.length} of ${groups.size} filings`);
  rows.sort((a, b) => b.filed.localeCompare(a.filed) || a.name.localeCompare(b.name) || a.accn.localeCompare(b.accn));
  await writeSnapshot(filename, { through, cutoff, skipped: errors.length, rows });
}

await mkdir(output, { recursive: true });
const companies = await directory();
const jobs = { balances, radar };
const selected = process.argv[3] ? [process.argv[3]] : Object.keys(jobs);
for (const name of selected) if (!jobs[name]) throw new Error(`Unknown dataset: ${name}`);
const outcomes = await Promise.allSettled(selected.map(name => jobs[name](companies)));
for (const result of outcomes) {
  if (result.status === 'rejected') {
    console.error(result.reason);
    process.exitCode = 1;
  }
}
