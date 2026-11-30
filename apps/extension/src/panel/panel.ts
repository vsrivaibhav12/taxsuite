import { parseAcknowledgement, type ParsedAcknowledgement } from '../lib/acknowledgement.js';
import { TaxSuiteClient, TaxSuiteError, type ReturnPackage, type TaxCase } from '../lib/api.js';
import { classifyPortalFile, PORTAL_KINDS, type PortalKind } from '../lib/classify.js';
import { base64ToBytes, bytesToBase64 } from '../lib/encoding.js';

const CSRF_COOKIE = 'taxsuite_csrf';
const PORTAL_URLS = [
  'https://eportal.incometax.gov.in/*',
  'https://www.incometax.gov.in/*',
  'https://www.tdscpc.gov.in/*',
];

function el<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing element #${id}`);
  return found as T;
}

const statusBox = el<HTMLDivElement>('status');
function say(message: string, tone: 'ok' | 'bad' | 'info' = 'info'): void {
  statusBox.hidden = false;
  statusBox.textContent = message;
  statusBox.className = tone === 'info' ? '' : tone;
}

function explain(error: unknown): string {
  if (error instanceof TaxSuiteError) return error.message;
  return error instanceof Error ? error.message : 'Something went wrong.';
}

async function storedBaseUrl(): Promise<string | null> {
  const { baseUrl } = await chrome.storage.local.get('baseUrl');
  return typeof baseUrl === 'string' && baseUrl ? baseUrl : null;
}

async function client(): Promise<TaxSuiteClient> {
  const baseUrl = await storedBaseUrl();
  if (!baseUrl) throw new Error('Enter your TaxSuite address and press "Save and connect".');
  return new TaxSuiteClient({
    baseUrl,
    fetch: (input, init) => fetch(input, init),
    csrfToken: async () =>
      (await chrome.cookies.get({ url: baseUrl, name: CSRF_COOKIE }))?.value ?? null,
  });
}

function selectedCaseId(): string {
  const value = el<HTMLSelectElement>('case-select').value;
  if (!value) throw new Error('Choose a case first.');
  return value;
}

async function portalTabId(): Promise<number> {
  const tabs = await chrome.tabs.query({ url: PORTAL_URLS, lastFocusedWindow: true });
  const tab = tabs.find((item) => item.active) ?? tabs[0];
  if (tab?.id === undefined) {
    throw new Error('Open the income-tax portal in this Chrome window first.');
  }
  return tab.id;
}

async function askPage<T>(message: Record<string, string>): Promise<T> {
  return (await chrome.tabs.sendMessage(await portalTabId(), message)) as T;
}

function item(parent: HTMLElement): HTMLLIElement {
  const li = document.createElement('li');
  parent.append(li);
  return li;
}

function text(parent: HTMLElement, value: string, className?: string): void {
  const p = document.createElement('div');
  p.textContent = value;
  if (className) p.className = className;
  parent.append(p);
}

function kindSelect(guess: PortalKind | null, candidates: PortalKind[]): HTMLSelectElement {
  const select = document.createElement('select');
  const options = guess
    ? [guess, ...PORTAL_KINDS.filter((kind) => kind !== guess)]
    : [...PORTAL_KINDS];
  if (!guess) {
    const blank = document.createElement('option');
    blank.value = '';
    blank.textContent = 'Choose what this file is';
    select.append(blank);
  }
  for (const kind of options) {
    const option = document.createElement('option');
    option.value = kind;
    option.textContent = kind + (candidates.includes(kind) ? ' (possible)' : '');
    select.append(option);
  }
  return select;
}

/** A row for one file, with the kind the content suggests and a button that sends it. */
function fileRow(
  parent: HTMLElement,
  filename: string,
  size: number,
  bytes: () => Promise<Uint8Array>,
): void {
  const li = item(parent);
  text(li, `${filename} · ${(size / 1024).toFixed(1)} KB`);
  const row = document.createElement('div');
  row.className = 'row';
  li.append(row);
  let select = kindSelect(null, []);
  const send = document.createElement('button');
  send.type = 'button';
  send.textContent = 'Send to TaxSuite';
  row.append(select, send);
  // Suggest a kind from the file's content once it is read; the preparer can still change it.
  void bytes()
    .then((data) => {
      const guess = classifyPortalFile(data, filename);
      const next = kindSelect(guess.kind, guess.candidates);
      select.replaceWith(next);
      select = next;
    })
    .catch(() => undefined);
  send.addEventListener('click', () => {
    void (async () => {
      const chosen = select.value as PortalKind | '';
      if (!chosen) return say('Choose what this file is first.', 'bad');
      send.disabled = true;
      try {
        const run = await (
          await client()
        ).sendCapture(selectedCaseId(), chosen, filename, await bytes());
        const artifact = run.artifacts[0];
        say(
          `Sent. TaxSuite status: ${artifact?.ingestionStatus ?? run.state}. Review the proposed values in the case before using them.`,
          'ok',
        );
      } catch (error) {
        say(explain(error), 'bad');
      } finally {
        send.disabled = false;
      }
    })();
  });
}

async function showCaptures(): Promise<void> {
  const list = el<HTMLUListElement>('captures');
  list.replaceChildren();
  try {
    const files = await askPage<Array<{ id: string; filename: string; size: number }>>({
      type: 'list-captures',
    });
    if (!files.length)
      return text(item(list), 'No portal downloads seen yet on this page.', 'note');
    for (const file of files) {
      fileRow(list, file.filename, file.size, async () => {
        const reply = await askPage<{ base64: string } | null>({
          type: 'get-capture',
          id: file.id,
        });
        if (!reply) throw new Error('That file is no longer available. Download it again.');
        return base64ToBytes(reply.base64);
      });
    }
  } catch {
    text(item(list), 'Open the income-tax portal in this window to see its downloads.', 'note');
  }
}

async function showCases(): Promise<void> {
  const select = el<HTMLSelectElement>('case-select');
  select.replaceChildren();
  try {
    const cases: TaxCase[] = await (await client()).listCases();
    for (const taxCase of cases) {
      const option = document.createElement('option');
      option.value = taxCase.id;
      option.textContent = `${taxCase.caseReference ?? taxCase.id.slice(0, 8)} · ${taxCase.periodCode} · ${taxCase.status}`;
      select.append(option);
    }
    say(cases.length ? 'Connected.' : 'Connected, but no cases are assigned to you.', 'ok');
  } catch (error) {
    say(explain(error), 'bad');
  }
}

async function showPackages(): Promise<void> {
  const list = el<HTMLUListElement>('packages');
  list.replaceChildren();
  try {
    const packages = await (await client()).listFilingPackages(selectedCaseId());
    const offered = packages.filter((pkg) => pkg.approvalStatus === 'APPROVED' && pkg.exportable);
    if (!offered.length) {
      return text(item(list), 'No approved, exportable package for this case yet.', 'note');
    }
    for (const pkg of offered) {
      const li = item(list);
      text(
        li,
        `${pkg.formCode} · version ${pkg.packageVersion}${pkg.current ? '' : ' (superseded)'}`,
      );
      const attach = document.createElement('button');
      attach.type = 'button';
      attach.textContent = 'Attach to the portal upload field';
      attach.disabled = !pkg.current;
      attach.addEventListener('click', () => void attachPackage(pkg, attach));
      li.append(attach);
    }
  } catch (error) {
    say(explain(error), 'bad');
  }
}

async function attachPackage(pkg: ReturnPackage, button: HTMLButtonElement): Promise<void> {
  button.disabled = true;
  try {
    const file = await (await client()).downloadApprovedPackage(pkg);
    const result = await askPage<{ ok: boolean; message: string }>({
      type: 'attach-file',
      filename: file.filename,
      base64: bytesToBase64(file.bytes),
    });
    say(result.message, result.ok ? 'ok' : 'bad');
  } catch (error) {
    say(explain(error), 'bad');
  } finally {
    button.disabled = false;
  }
}

async function readAcknowledgement(): Promise<void> {
  const box = el<HTMLDivElement>('ack');
  box.replaceChildren();
  try {
    const { text: pageText } = await askPage<{ text: string }>({ type: 'read-page-text' });
    const parsed: ParsedAcknowledgement | null = parseAcknowledgement(pageText);
    if (!parsed) {
      return say(
        'No acknowledgement number was found on this page. Open the portal confirmation page.',
        'bad',
      );
    }
    const packages = (await (await client()).listFilingPackages(selectedCaseId())).filter(
      (pkg) => pkg.current,
    );
    text(box, `Acknowledgement number: ${parsed.acknowledgementNumber}`);
    text(box, `Filing date: ${parsed.filedOn ?? 'not found on the page'}`);
    const select = document.createElement('select');
    for (const pkg of packages) {
      const option = document.createElement('option');
      option.value = pkg.id;
      option.textContent = `${pkg.formCode} · version ${pkg.packageVersion} · ${pkg.approvalStatus}`;
      select.append(option);
    }
    const confirm = document.createElement('button');
    confirm.type = 'button';
    confirm.textContent = 'These are correct: record the filing';
    confirm.disabled = packages.length === 0;
    confirm.addEventListener('click', () => {
      confirm.disabled = true;
      void (async () => {
        try {
          await (await client()).recordManualFiling(select.value, parsed);
          say(
            'Filing recorded in TaxSuite. E-verification is still yours to do on the portal.',
            'ok',
          );
        } catch (error) {
          confirm.disabled = false;
          say(explain(error), 'bad');
        }
      })();
    });
    const row = document.createElement('div');
    row.className = 'row';
    row.append(select, confirm);
    box.append(row);
  } catch (error) {
    say(explain(error), 'bad');
  }
}

el('save-url').addEventListener('click', () => {
  void (async () => {
    try {
      const entered = el<HTMLInputElement>('base-url').value.trim();
      const origin = new URL(entered).origin;
      const granted = await chrome.permissions.request({ origins: [`${origin}/*`] });
      if (!granted) return say('Chrome needs your permission to talk to that address.', 'bad');
      await chrome.storage.local.set({ baseUrl: origin });
      await showCases();
      await showPackages();
    } catch (error) {
      say(explain(error), 'bad');
    }
  })();
});
el('refresh-cases').addEventListener('click', () => void showCases());
el('reload-packages').addEventListener('click', () => void showPackages());
el('read-ack').addEventListener('click', () => void readAcknowledgement());
el('case-select').addEventListener('change', () => void showPackages());
el<HTMLInputElement>('choose-file').addEventListener('change', (event) => {
  const input = event.target as HTMLInputElement;
  const list = el<HTMLUListElement>('chosen');
  list.replaceChildren();
  for (const file of input.files ?? []) {
    fileRow(list, file.name, file.size, async () => new Uint8Array(await file.arrayBuffer()));
  }
});
chrome.runtime.onMessage.addListener((message: { type?: string }) => {
  if (message.type === 'capture-added') void showCaptures();
  return false;
});

void (async () => {
  const baseUrl = await storedBaseUrl();
  if (baseUrl) {
    el<HTMLInputElement>('base-url').value = baseUrl;
    await showCases();
    await showPackages();
  }
  await showCaptures();
})();
