/* global console, process */
// Extracts the per-serial catalogue from an official "Validation Rules" PDF.
//
// Usage: node scripts/extract-validation-catalogue.mjs <pdf> <formCode> <outJson>
//
// The PDF is a three-column table (serial, rule text, publishing document). Text
// runs are assigned to the serial marker nearest to them on the same page, so the
// extracted wording is engineering-derived and approximate: the owner verifies it
// against the printed page, which every entry records. This script reads one local
// file and writes one JSON file; it makes no network calls.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const [pdfPath, formCode, outPath] = process.argv.slice(2);
if (!pdfPath || !formCode || !outPath) {
  console.error('Usage: node extract-validation-catalogue.mjs <pdf> <formCode> <outJson>');
  process.exit(1);
}

const bytes = readFileSync(pdfPath);
const doc = await getDocument({ data: new Uint8Array(bytes), useSystemFonts: true }).promise;

function joinRuns(runs) {
  // Group runs into visual lines by y, then read each line left to right.
  const lines = [];
  for (const run of [...runs].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const line = lines.find((candidate) => Math.abs(candidate.y - run.y) < 2);
    if (line) line.runs.push(run);
    else lines.push({ y: run.y, runs: [run] });
  }
  return lines
    .sort((a, b) => b.y - a.y)
    .map((line) =>
      line.runs
        .sort((a, b) => a.x - b.x)
        .map((run) => run.str)
        .join(' '),
    )
    .join(' ')
    .replace(/Table \d+ ?: ?/g, '')
    .replace(/\s+\d{1,3}\.$/, '')
    .replace(/\s+-\s+/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

const entries = [];
let section = null;

const lastSerial = {};

for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
  const page = await doc.getPage(pageNumber);
  const content = await page.getTextContent();
  const runs = content.items
    .filter((item) => item.str.trim())
    .map((item) => ({ x: item.transform[4], y: item.transform[5], str: item.str.trim() }));

  // The contents and list-of-tables pages repeat the section headings but hold no rules.
  if (/List of Tables|Contents/.test(runs.map((run) => run.str).join(' ')) && pageNumber <= 4)
    continue;

  // Section headings ("1.1 Category A", "2.2 Category B", ...). The contents page lists
  // them too but carries no table markers, so it is skipped below.
  const SECTION_BY_DIGIT = { 1: 'A', 2: 'B', 3: 'D' };
  const headingRuns = runs
    .filter(
      (run) =>
        /^\d\.[123]$/.test(run.str) &&
        run.x < 90 &&
        runs.some((other) => Math.abs(other.y - run.y) < 2 && other.str === 'Category'),
    )
    .map((run) => ({ y: run.y, code: SECTION_BY_DIGIT[run.str.split('.')[1]] }))
    .sort((a, b) => b.y - a.y);

  // Continuation pages carry no table header, so rows can start higher up the page.
  const headerRun = runs.find(
    (run) => run.y > 690 && run.x < 300 && /^(Sl\.? ?[Nn]o\.?|Publishing Document)$/.test(run.str),
  );
  const topLimit = headerRun ? headerRun.y + 6 : 792;
  const numeric = runs.filter(
    (run) => run.x < 110 && run.y > 40 && run.y < topLimit && /^\d{1,3}\.?$/.test(run.str),
  );
  const pageStartSection = section;
  const pageEndSection =
    headingRuns.length > 0 ? headingRuns[headingRuns.length - 1].code : section;
  if (numeric.length === 0) {
    section = pageEndSection;
    continue;
  }
  const sectionAt = (y) => {
    const above = headingRuns.filter((heading) => heading.y >= y);
    return above.length > 0 ? above[above.length - 1].code : pageStartSection;
  };

  // The serial column is the left-most numeric column on the page.
  const xCounts = new Map();
  for (const run of numeric)
    xCounts.set(Math.round(run.x), (xCounts.get(Math.round(run.x)) ?? 0) + 1);
  const markerX = [...xCounts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
  const markers = numeric
    .filter((run) => Math.abs(run.x - markerX) < 25)
    .map((run) => ({ serial: Number(run.str.replace('.', '')), y: run.y }))
    .sort((a, b) => b.y - a.y)
    .map((marker) => ({ ...marker, section: sectionAt(marker.y) }))
    .filter((marker) => {
      // Stray numbers in the left column are ignored: serials run 1, 2, 3 ... in order.
      if (!marker.section || marker.serial !== (lastSerial[marker.section] ?? 0) + 1) return false;
      lastSerial[marker.section] = marker.serial;
      return true;
    });
  if (markers.length === 0) {
    section = pageEndSection;
    continue;
  }

  const assigned = new Map(markers.map((marker) => [marker, []]));
  const bodyRuns = runs.filter(
    (run) =>
      run.x >= markerX + 10 &&
      run.y <= topLimit &&
      run.y >= 40 &&
      !/^(Page|Sl\.? ?[Nn]o\.?|Publishing Document|Scenarios)$/.test(run.str) &&
      !/^Table \d/.test(run.str) &&
      !/Category [ABD]( Rules?|:)/.test(run.str) &&
      !headingRuns.some((heading) => Math.abs(heading.y - run.y) < 2),
  );
  for (const code of new Set(markers.map((marker) => marker.section))) {
    const sectionMarkers = markers.filter((marker) => marker.section === code);
    const sectionRuns = bodyRuns.filter((run) => sectionAt(run.y) === code);
    // Rows are separated by a slightly larger vertical gap than the lines inside a row, and a
    // serial sits inside its own row (centred or top-aligned). Between two neighbouring serials
    // the row boundary is the largest gap between consecutive text lines.
    const lineYs = [...new Set(sectionRuns.map((run) => Math.round(run.y)))].sort((a, b) => b - a);
    const boundaries = []; // y below which text belongs to the next serial
    for (let k = 0; k < sectionMarkers.length - 1; k += 1) {
      const upper = sectionMarkers[k].y;
      const lower = sectionMarkers[k + 1].y;
      const between = lineYs.filter((y) => y <= upper + 1 && y >= lower - 1);
      let boundary = (upper + lower) / 2;
      let widest = -1;
      for (let i = 0; i < between.length - 1; i += 1) {
        const gap = between[i] - between[i + 1];
        if (gap > widest) {
          widest = gap;
          boundary = (between[i] + between[i + 1]) / 2;
        }
      }
      boundaries.push(boundary);
    }
    const rowOfLine = new Map();
    for (const y of lineYs) {
      let index = 0;
      while (index < boundaries.length && y < boundaries[index]) index += 1;
      rowOfLine.set(y, sectionMarkers[index]);
    }
    for (const run of sectionRuns) {
      let target = rowOfLine.get(Math.round(run.y));
      if (!target) {
        target = sectionMarkers[0];
        for (const marker of sectionMarkers) {
          if (Math.abs(marker.y - run.y) < Math.abs(target.y - run.y)) target = marker;
        }
      }
      assigned.get(target).push(run);
    }
  }
  for (const marker of markers) {
    entries.push({
      category: marker.section,
      serial: marker.serial,
      page: pageNumber,
      text: joinRuns(assigned.get(marker))
        .replace(/^Table \d+ ?:? ?/, '')
        .replace(/\s+\d{1,3}\.$/, '')
        .trim(),
    });
  }
  section = pageEndSection;
}

// Sanity: serials are contiguous within each category.
const problems = [];
for (const category of ['A', 'B', 'D']) {
  const serials = entries
    .filter((entry) => entry.category === category)
    .map((entry) => entry.serial);
  serials.forEach((serial, index) => {
    if (serial !== index + 1)
      problems.push(`Category ${category}: expected serial ${index + 1}, found ${serial}`);
  });
}
if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(2);
}

const output = {
  formCode,
  sourceSha256: createHash('sha256').update(bytes).digest('hex'),
  sourcePages: doc.numPages,
  extraction:
    'Engineering-derived from the PDF text layer; wording is approximate and owner-unverified. Verify against the printed page.',
  counts: Object.fromEntries(
    ['A', 'B', 'D'].map((category) => [
      category,
      entries.filter((e) => e.category === category).length,
    ]),
  ),
  entries,
};
writeFileSync(outPath, `${JSON.stringify(output, null, 2)}\n`);
console.log(`${formCode}: ${JSON.stringify(output.counts)} -> ${outPath}`);
