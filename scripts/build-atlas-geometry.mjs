import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Run with the resolved d3-geo entry point from a temporary npm installation.
const { geoArea, geoEqualEarth, geoGraticule, geoPath } = await import(pathToFileURL(resolve(process.argv[2])).href);
const source = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_110m_admin_0_countries.geojson';
const response = await fetch(source, { signal: AbortSignal.timeout(25_000) });
if (!response.ok) throw new Error(`Natural Earth HTTP ${response.status}`);
const data = await response.json();
const features = data.features.filter(feature => feature.properties.ADM0_A3 !== 'ATA');

for (const feature of features) {
  if (geoArea(feature) <= Math.PI * 2) continue;
  // d3-geo and GeoJSON use opposite polygon winding conventions.
  const polygons = feature.geometry.type === 'Polygon' ? [feature.geometry.coordinates] : feature.geometry.coordinates;
  for (const polygon of polygons) for (const ring of polygon) ring.reverse();
}

const width = 1120;
const margin = 10;
const map = { type: 'FeatureCollection', features };
const projection = geoEqualEarth().fitWidth(width - margin * 2, map);
const [left, top] = projection.translate();
const path = geoPath(projection).digits(1);
const height = Math.ceil(path.bounds(map)[1][1]) + margin * 2;
projection.translate([left + margin, top + margin]);
const rounded = point => point.map(axis => Math.round(axis * 10) / 10);
const islands = {
  HKG: [114.17, 22.33], SGP: [103.82, 1.35], BHR: [50.55, 26.07], MLT: [14.43, 35.88],
  MUS: [57.55, -20.24], CPV: [-23.61, 15.12], BRB: [-59.55, 13.19],
  BMU: [-64.75, 32.29], CYM: [-81.38, 19.29], SYC: [55.45, -4.62]
};
const countries = features.map(feature => {
  const fields = feature.properties;
  const id = /^[A-Z]{3}$/.test(fields.ISO_A3_EH) ? fields.ISO_A3_EH : fields.ADM0_A3;
  const iso2 = /^[A-Z]{2}$/.test(fields.ISO_A2_EH) ? fields.ISO_A2_EH : null;
  return [id, iso2, fields.NAME_EN || fields.NAME, path(feature)];
});

const graticule = geoGraticule().step([30, 30]).extent([[-180, -60], [180, 85]]);
const dots = Object.entries(islands).filter(([id]) => !countries.some(country => country[0] === id)).map(([id, point]) => [id, ...rounded(projection(point))]);
await writeFile(resolve(process.argv[3] || 'api/atlas-geometry.json'), JSON.stringify({ width, height, grid: path(graticule()), dots, countries }) + '\n');
console.log(`Generated ${countries.length} Natural Earth paths in Equal Earth projection`);
