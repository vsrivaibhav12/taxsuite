#!/usr/bin/env node
/**
 * Guards the derived status counts in the status documents against the
 * authoritative docs/backlog.csv.
 *
 *   pnpm check:backlog
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOCUMENTS = ['docs/PROJECT_STATUS.md', 'docs/BACKLOG_RECONCILIATION.md'];
const STATUSES = ['Done', 'In Progress', 'Not Started', 'Blocked'];

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      row.push(cell);
      cell = '';
    } else if (char === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (char !== '\r') {
      cell += char;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((entry) => entry.some((value) => value.trim() !== ''));
}

const [header, ...tickets] = parseCsv(readFileSync(path.join(root, 'docs/backlog.csv'), 'utf8'));
const statusIndex = header.findIndex((name) => name.trim() === 'Status');
if (statusIndex === -1) {
  console.error('backlog check: docs/backlog.csv has no Status column');
  process.exit(1);
}

const counts = Object.fromEntries(STATUSES.map((status) => [status, 0]));
for (const ticket of tickets) {
  const status = (ticket[statusIndex] ?? '').trim();
  if (!(status in counts)) {
    console.error(`backlog check: unknown status "${status}" on ${ticket[0]}`);
    process.exit(1);
  }
  counts[status] += 1;
}

const phrase = STATUSES.map((status) => `${status} ${counts[status]}`).join(', ');
const problems = [];
for (const document of DOCUMENTS) {
  const content = readFileSync(path.join(root, document), 'utf8');
  if (!content.includes(`${tickets.length} tickets`)) {
    problems.push(`${document} does not state "${tickets.length} tickets"`);
  }
  if (!content.includes(phrase)) {
    problems.push(`${document} does not state "${phrase}"`);
  }
}

if (problems.length > 0) {
  for (const problem of problems) console.error(`backlog check: ${problem}`);
  process.exit(1);
}

console.log(`backlog check: ${tickets.length} tickets — ${phrase}`);
