import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * R11 and R14: the extension may read portal pages and fill the upload field, but the preparer
 * presses every portal button. This test fails if extension code could do it for them.
 */
const FORBIDDEN: Array<[label: string, pattern: RegExp]> = [
  ['calling click()', /\.click\s*\(/],
  ['requestSubmit()', /requestSubmit\s*\(/],
  ['form submit()', /\.submit\s*\(/],
  ['synthetic mouse or pointer events', /new\s+(Mouse|Pointer|Touch)Event\b/],
  ['synthetic keyboard events', /new\s+(Keyboard|Input)Event\b/],
  ['the Enter key', /['"]Enter['"]/],
  [
    'dispatching a click or submit',
    /dispatchEvent\s*\(\s*new\s+Event\s*\(\s*['"](click|submit)['"]/,
  ],
  ['sending portal credentials', /\b(password|otp|aadhaar)\b/i],
];

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return path.endsWith('.ts') && !path.endsWith('.test.ts') ? [path] : [];
  });
}

describe('the extension never acts on the portal for the preparer', () => {
  const root = fileURLToPath(new URL('.', import.meta.url));
  const files = sources(root);

  it('finds the extension source', () => {
    expect(files.length).toBeGreaterThan(5);
  });

  for (const [label, pattern] of FORBIDDEN) {
    it(`contains no ${label}`, () => {
      const hits = files.filter((file) => pattern.test(readFileSync(file, 'utf8')));
      expect(hits).toEqual([]);
    });
  }

  it('may fill the upload field but never submits it: only input and change events are sent', () => {
    const relay = readFileSync(join(root, 'content', 'relay.ts'), 'utf8');
    const dispatched = [...relay.matchAll(/new Event\('([^']+)'/g)].map((match) => match[1]);
    expect(dispatched.sort()).toEqual(['change', 'input']);
  });
});
