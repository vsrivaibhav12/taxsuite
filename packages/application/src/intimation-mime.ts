import { htmlToText } from './intimation-parse';

/**
 * Minimal, pure RFC 5322 / MIME reader for a forwarded notice (.eml). It handles
 * folded headers, multipart nesting, base64 and quoted-printable bodies and the
 * common charsets. It never fetches anything and never executes content.
 */
export interface MimeAttachment {
  filename: string | null;
  contentType: string;
  content: Buffer;
}

export interface ParsedEmail {
  subject: string | null;
  from: string | null;
  date: string | null;
  /** Plain text of the readable bodies (text/plain preferred, text/html stripped otherwise). */
  bodyText: string;
  attachments: MimeAttachment[];
}

const MAX_DEPTH = 8;
const MAX_PARTS = 64;

interface Entity {
  headers: Map<string, string>;
  body: string;
}

function splitEntity(raw: string): Entity {
  const normalised = raw.replace(/\r\n/g, '\n');
  const divider = normalised.indexOf('\n\n');
  const headerBlock = divider < 0 ? normalised : normalised.slice(0, divider);
  const body = divider < 0 ? '' : normalised.slice(divider + 2);
  const headers = new Map<string, string>();
  let current: string | null = null;
  for (const line of headerBlock.split('\n')) {
    if (/^[ \t]/.test(line) && current) {
      headers.set(current, `${headers.get(current) ?? ''} ${line.trim()}`);
      continue;
    }
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    current = line.slice(0, colon).trim().toLowerCase();
    if (!headers.has(current)) headers.set(current, line.slice(colon + 1).trim());
    else current = null;
  }
  return { headers, body };
}

function headerParam(value: string | undefined, name: string): string | null {
  if (!value) return null;
  const match = new RegExp(`${name}\\*?\\s*=\\s*(?:"([^"]*)"|([^;\\s]+))`, 'i').exec(value);
  return match ? ((match[1] ?? match[2]) as string) : null;
}

function decodeBytes(bytes: Buffer, charset: string | null): string {
  const label = (charset ?? 'utf-8').toLowerCase();
  try {
    return new TextDecoder(label === 'us-ascii' ? 'utf-8' : label).decode(bytes);
  } catch {
    return bytes.toString('utf8');
  }
}

function decodeTransfer(body: string, encoding: string | undefined): Buffer {
  const mode = (encoding ?? '7bit').trim().toLowerCase();
  if (mode === 'base64') return Buffer.from(body.replace(/\s+/g, ''), 'base64');
  if (mode === 'quoted-printable') {
    const joined = body.replace(/=\n/g, '');
    const bytes: number[] = [];
    for (let i = 0; i < joined.length; i += 1) {
      const hex = joined.slice(i + 1, i + 3);
      if (joined[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(hex)) {
        bytes.push(parseInt(hex, 16));
        i += 2;
      } else {
        bytes.push(...Buffer.from(joined[i] as string, 'utf8'));
      }
    }
    return Buffer.from(bytes);
  }
  return Buffer.from(body, 'utf8');
}

/** RFC 2047 encoded words in a header value. */
export function decodeEncodedWords(value: string): string {
  return value.replace(
    /=\?([^?]+)\?([bBqQ])\?([^?]*)\?=/g,
    (_whole, charset: string, enc: string, text: string) => {
      const bytes =
        enc.toLowerCase() === 'b'
          ? Buffer.from(text, 'base64')
          : decodeTransfer(text.replace(/_/g, ' '), 'quoted-printable');
      return decodeBytes(bytes, charset);
    },
  );
}

export function parseEml(source: string | Buffer): ParsedEmail {
  const raw = typeof source === 'string' ? source : source.toString('latin1');
  const root = splitEntity(raw);
  const texts: string[] = [];
  const htmls: string[] = [];
  const attachments: MimeAttachment[] = [];
  let parts = 0;

  const walk = (entity: Entity, depth: number): void => {
    parts += 1;
    if (depth > MAX_DEPTH || parts > MAX_PARTS) return;
    const contentType = (entity.headers.get('content-type') ?? 'text/plain').toLowerCase();
    const type = contentType.split(';')[0]?.trim() ?? 'text/plain';
    if (type.startsWith('multipart/')) {
      const boundary = headerParam(entity.headers.get('content-type'), 'boundary');
      if (!boundary) return;
      const segments = entity.body.split(`--${boundary}`);
      for (const segment of segments.slice(1)) {
        if (segment.startsWith('--')) break;
        walk(splitEntity(segment.replace(/^\n/, '')), depth + 1);
      }
      return;
    }
    const disposition = entity.headers.get('content-disposition');
    const filename =
      headerParam(disposition, 'filename') ??
      headerParam(entity.headers.get('content-type'), 'name');
    const bytes = decodeTransfer(entity.body, entity.headers.get('content-transfer-encoding'));
    const isAttachment =
      /^\s*attachment/i.test(disposition ?? '') || (filename !== null && !type.startsWith('text/'));
    if (isAttachment || (filename !== null && type !== 'text/plain' && type !== 'text/html')) {
      attachments.push({
        filename: filename ? decodeEncodedWords(filename) : null,
        contentType: type,
        content: bytes,
      });
      return;
    }
    if (type === 'text/plain')
      texts.push(decodeBytes(bytes, headerParam(entity.headers.get('content-type'), 'charset')));
    else if (type === 'text/html')
      htmls.push(decodeBytes(bytes, headerParam(entity.headers.get('content-type'), 'charset')));
    else if (filename !== null) {
      attachments.push({
        filename: decodeEncodedWords(filename),
        contentType: type,
        content: bytes,
      });
    }
  };
  walk(root, 0);

  const headerValue = (name: string): string | null => {
    const value = root.headers.get(name);
    return value ? decodeEncodedWords(value) : null;
  };
  return {
    subject: headerValue('subject'),
    from: headerValue('from'),
    date: headerValue('date'),
    bodyText: texts.length > 0 ? texts.join('\n\n') : htmls.map(htmlToText).join('\n\n'),
    attachments,
  };
}
