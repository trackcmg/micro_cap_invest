import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const directory = resolve(process.argv[2] || 'api');
const startYear = 2010;
const endYear = new Date().getUTCFullYear();
const base = 'https://api.worldbank.org/v2/country';
const file = resolve(directory, 'atlas-market-data.json');

async function get(path, parameters) {
  const query = new URLSearchParams({ format: 'json', per_page: '20000', ...parameters });
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(`${base}${path}?${query}`, { signal: AbortSignal.timeout(20_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const [metadata, entries] = await response.json();
      if (Number(metadata.pages) !== 1 || !Array.isArray(entries)) throw new Error('Invalid response');
      return { metadata, entries };
    } catch (error) {
      if (attempt === 2) throw new Error(`World Bank request failed: ${path || 'country directory'}`, { cause: error });
      await sleep(1000 * (attempt + 1));
    }
  }
}

const period = { date: `${startYear}:${endYear}` };
const [countries, ratios, counts] = await Promise.all([
  get('', { per_page: '400' }),
  get('/all/indicator/CM.MKT.LCAP.GD.ZS', period),
  get('/all/indicator/CM.MKT.LDOM.NO', period)
]);
if ([ratios, counts].some(series => String(series.metadata.sourceid) !== '2')) throw new Error('Expected WDI market indicators');

const economies = new Map(countries.entries.filter(entry => entry.region.id !== 'NA').map(entry => [
  entry.id, { id: entry.id, iso2: entry.iso2Code, name: entry.name, years: new Map() }
]));

for (const [column, observations] of [ratios, counts].entries()) {
  for (const { countryiso3code, date, value } of observations.entries) {
    const economy = economies.get(countryiso3code);
    if (!economy || !Number.isFinite(value) || value < 0) continue;
    const entry = economy.years.get(date) ?? [Number(date), null, null];
    entry[column + 1] = column ? Math.round(value) : Math.round(value * 100) / 100;
    economy.years.set(date, entry);
  }
}

const rows = [...economies.values()].filter(economy => economy.years.size).map(economy => ({
  ...economy, years: [...economy.years.values()].sort((a, b) => a[0] - b[0])
})).sort((a, b) => a.id.localeCompare(b.id));
const coverage = {};
for (const row of rows) {
  for (const [year, value] of row.years) if (value !== null) coverage[year] = (coverage[year] || 0) + 1;
}
const recentYears = Object.keys(coverage).map(Number).filter(year => year >= endYear - 5);
const maxRecent = Math.max(...recentYears.map(year => coverage[year]));
const defaultYear = Math.max(...recentYears.filter(year => coverage[year] >= maxRecent * 0.7));
if (rows.length < 60 || !Number.isFinite(defaultYear) || coverage[defaultYear] < 45) {
  throw new Error('Insufficient World Bank market coverage');
}

const sourceDates = [ratios.metadata.lastupdated, counts.metadata.lastupdated];
if (!sourceDates.every(value => /^\d{4}-\d{2}-\d{2}$/.test(value))) throw new Error('World Bank release date unavailable');
const sourceDate = sourceDates.sort()[1];
let previous;
try { previous = JSON.parse(await readFile(file, 'utf8')); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
if (previous && sourceDate < previous.sourceDate) throw new Error('World Bank response predates the last saved release');
const payload = { schema: 1, sourceDate, defaultYear, coverage, rows };
if (JSON.stringify(previous) !== JSON.stringify(payload)) {
  await mkdir(directory, { recursive: true });
  await writeFile(`${file}.tmp`, JSON.stringify(payload) + '\n');
  await rename(`${file}.tmp`, file);
}
console.log(`World Bank WDI ${sourceDate}: ${coverage[defaultYear]} markets with a ratio for ${defaultYear}; ${rows.length} with historical data`);
