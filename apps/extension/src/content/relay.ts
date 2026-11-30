// Runs in the extension's isolated content-script world on the portal page. It keeps the files the
// page generated, answers the side panel, and fills the portal's upload field when asked. It never
// presses a portal button, submits a form or simulates a keystroke; the preparer does all of that.
(() => {
  const SOURCE = 'taxsuite-hook';
  const MAX_FILES = 8;
  const MAX_BYTES = 26 * 1024 * 1024;

  interface Captured {
    id: string;
    filename: string;
    bytes: Uint8Array;
    at: string;
  }
  const captured: Captured[] = [];
  // A blob link can be announced twice (the click call and the click event); keep it once.
  const seenUrls = new Set<string>();

  const toBase64 = (bytes: Uint8Array): string => {
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    }
    return btoa(binary);
  };
  const fromBase64 = (value: string): Uint8Array => {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  };

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const data = event.data as { source?: string; type?: string; url?: string; filename?: string };
    if (data?.source !== SOURCE || data.type !== 'download' || !data.url?.startsWith('blob:')) {
      return;
    }
    if (seenUrls.has(data.url)) return;
    seenUrls.add(data.url);
    void fetch(data.url)
      .then((response) => response.arrayBuffer())
      .then((buffer) => {
        if (buffer.byteLength === 0 || buffer.byteLength > MAX_BYTES) return;
        captured.unshift({
          id: crypto.randomUUID(),
          filename: data.filename || 'portal-download',
          bytes: new Uint8Array(buffer),
          at: new Date().toISOString(),
        });
        captured.length = Math.min(captured.length, MAX_FILES);
        void chrome.runtime.sendMessage({ type: 'capture-added' }).catch(() => undefined);
      })
      .catch(() => undefined);
  });

  const attach = (filename: string, base64: string): { ok: boolean; message: string } => {
    const inputs = [...document.querySelectorAll<HTMLInputElement>('input[type="file"]')].filter(
      (input) => !input.disabled,
    );
    const target =
      inputs.find((input) => /json/i.test(input.accept)) ??
      inputs.find((input) => input.accept === '') ??
      inputs[0];
    if (!target) {
      return {
        ok: false,
        message:
          'No upload field is on this page. Open the portal page that asks for the JSON file.',
      };
    }
    const transfer = new DataTransfer();
    transfer.items.add(
      new File([fromBase64(base64) as BlobPart], filename, { type: 'application/json' }),
    );
    target.files = transfer.files;
    target.dispatchEvent(new Event('input', { bubbles: true }));
    target.dispatchEvent(new Event('change', { bubbles: true }));
    return {
      ok: true,
      message:
        `Attached ${filename}. Check it on the portal, then use the portal's own buttons to ` +
        'validate and submit. TaxSuite does not press them.',
    };
  };

  chrome.runtime.onMessage.addListener(
    (message: { type?: string } & Record<string, string>, _sender, reply) => {
      switch (message.type) {
        case 'list-captures':
          reply(
            captured.map((item) => ({
              id: item.id,
              filename: item.filename,
              size: item.bytes.length,
              at: item.at,
            })),
          );
          return false;
        case 'get-capture': {
          const item = captured.find((entry) => entry.id === message.id);
          reply(item ? { filename: item.filename, base64: toBase64(item.bytes) } : null);
          return false;
        }
        case 'attach-file':
          reply(attach(message.filename ?? 'return.json', message.base64 ?? ''));
          return false;
        case 'read-page-text':
          reply({ text: document.body.innerText.slice(0, 60_000) });
          return false;
        default:
          return false;
      }
    },
  );
})();
