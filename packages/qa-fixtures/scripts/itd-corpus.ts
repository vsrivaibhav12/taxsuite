import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ITD_CORPUS } from '../src/itd-corpus/corpus.js';
import {
  diffAgainstUtility,
  engineRowsCsv,
  entrySheetMarkdown,
  parseCsv,
  reportMarkdown,
  resultsTemplateCsv,
  runEngine,
} from '../src/itd-corpus/run.js';

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const outDir = path.join(workspaceRoot, '.dev', 'itd-corpus');

function usage(): never {
  console.error(
    [
      'Usage:',
      '  pnpm itd:export             Writes the entry sheet, an empty results file and the engine figures.',
      '  pnpm itd:diff -- <csv>      Compares the engine with the figures recorded from the ITD utility.',
      '',
      'Output goes to .dev/itd-corpus/. The report is engineering evidence, not a golden tax result.',
    ].join('\n'),
  );
  process.exit(1);
}

async function main(): Promise<void> {
  const [command, file] = process.argv.slice(2).filter((argument) => argument !== '--');
  await mkdir(outDir, { recursive: true });
  if (command === 'export') {
    await writeFile(path.join(outDir, 'entry-sheet.md'), entrySheetMarkdown(), 'utf8');
    await writeFile(path.join(outDir, 'results-template.csv'), resultsTemplateCsv(), 'utf8');
    const rows = ITD_CORPUS.map(runEngine);
    await writeFile(path.join(outDir, 'engine-results.csv'), engineRowsCsv(rows), 'utf8');
    console.log(`Wrote ${ITD_CORPUS.length} cases to ${outDir}`);
    const noted = rows.filter((row) => row.notes.length > 0).length;
    if (noted > 0) console.log(`${noted} case(s) carry engine notes; see engine-results.csv.`);
    return;
  }
  if (command === 'diff') {
    if (!file) usage();
    const recorded = parseCsv(await readFile(path.resolve(file), 'utf8'));
    const { reports, summary } = diffAgainstUtility(recorded);
    await writeFile(path.join(outDir, 'diff-report.md'), reportMarkdown(reports, summary), 'utf8');
    await writeFile(
      path.join(outDir, 'diff-report.json'),
      `${JSON.stringify({ summary, reports }, null, 2)}\n`,
      'utf8',
    );
    console.log(
      `Match ${summary['MATCH']}, different ${summary['DIFFERENT']}, not yet recorded ${summary['INCOMPLETE']}. Report: ${path.join(outDir, 'diff-report.md')}`,
    );
    process.exitCode = (summary['DIFFERENT'] ?? 0) > 0 ? 1 : 0;
    return;
  }
  usage();
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
