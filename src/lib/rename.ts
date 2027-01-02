import type { NamingStyle } from '../types.ts';

export const DEFAULT_PREFIX = 'efayda';
export const SAMPLE_FILENAME = 'Getawu Desie Reta.pdf';
export const MAX_TELEGRAM_FILE_BYTES = 20 * 1024 * 1024; // 20 MB Telegram Bot API download limit

export interface StyleOption {
  id: NamingStyle;
  label: string;
  amharicLabel: string;
  description: string;
}

export const NAMING_STYLE_OPTIONS: StyleOption[] = [
  {
    id: 'space',
    label: 'Space Separated',
    amharicLabel: 'በክፍተት የተለየ',
    description: 'Keeps original casing with a space after prefix.',
  },
  {
    id: 'snake',
    label: 'Snake Case',
    amharicLabel: 'በታችኛው መስመር',
    description: 'Lowercase words joined with underscores (default).',
  },
  {
    id: 'prefix_space',
    label: 'Prefix + Original',
    amharicLabel: 'ቅድመ ቅጥያ + ዋናው ስም',
    description: 'Adds underscore after prefix and keeps original name.',
  },
];

function stripControlAndUnsafeChars(input: string): string {
  // Remove path separators, OS-reserved chars, control chars, and invisible zero-width/bidi chars
  return input
    .normalize('NFC')
    .replace(/[\x00-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .replace(/[\/\\:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizePrefix(rawPrefix?: string): string {
  const cleaned = stripControlAndUnsafeChars(rawPrefix || DEFAULT_PREFIX)
    .replace(/\.+$/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 32);
  return cleaned || DEFAULT_PREFIX;
}

export function stripPdfExtension(filename: string): string {
  const withoutExt = filename
    .trim()
    .replace(/(?:\.(?:pdf_?|bin|dat|tmp|raw|file|download|octet)[\s.]*)+$/i, '')
    .trim();
  // Remove embedded/trailing URLs, t.me links, @bot handles, downloader tags (uv, bit, bin), and long numeric IDs
  const stripped = withoutExt
    .replace(/(?:[\s_-]+(?:from|by|via))?[\s_-]*(?:https?:\/\/\S+|t\.me\/[a-z0-9_]+)/gi, ' ')
    .replace(
      /(?:[\s_-]+(?:from|by|via)[\s_-]+)?[\s_-]*\(@[a-z0-9_]{3,}\)|(?:[\s_-]+(?:from|by|via)[\s_-]+)?[\s_-]*@[a-z0-9_]{3,}/gi,
      (match, offset, full) => {
        // Keep handle if it is literally the entire filename (e.g. "@National_idpdfbot.pdf")
        if (offset === 0 && match.length === full.length) return match;
        return ' ';
      }
    )
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(?:[\s_-]+(?:uv|bit|bin|\d{6,}))+$/i, '')
    .replace(/^[\s._-]+|[\s._-]+$/g, '')
    .trim();
  return stripped || withoutExt;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripExistingPrefix(baseName: string, prefix: string): string {
  const pattern = new RegExp(`^(?:${escapeRegex(prefix)}[\\s_-]+)+`, 'i');
  return baseName.replace(pattern, '').trim();
}

function truncateUtf8(input: string, maxBytes: number): string {
  const encoder = new TextEncoder();
  if (encoder.encode(input).byteLength <= maxBytes) return input;
  let bytes = 0;
  let result = '';
  for (const char of input) {
    const charBytes = encoder.encode(char).byteLength;
    if (bytes + charBytes > maxBytes) break;
    bytes += charBytes;
    result += char;
  }
  return result;
}

export function formatRenamedFilename(
  originalName: string,
  style: NamingStyle = 'snake',
  customCaption?: string,
  rawPrefix: string = DEFAULT_PREFIX
): string {
  const prefix = sanitizePrefix(rawPrefix);
  const candidate = customCaption && customCaption.trim().length > 0 ? customCaption.trim() : originalName;
  const normalizedCandidate = candidate
    .normalize('NFC')
    .replace(/[\x00-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .trim();
  let base = stripControlAndUnsafeChars(stripPdfExtension(normalizedCandidate));

  // Prevent accidentally renaming "efayda_name.pdf" into "efayda_efayda_name.pdf"
  const stripped = stripExistingPrefix(base, prefix);
  if (stripped.length > 0) {
    base = stripped;
  }

  // Fallback name if input was empty or only symbols
  if (!base || /^\.+$/.test(base)) {
    base = 'document';
  }

  // Remove trailing/leading dots and prevent hidden dotfiles
  base = base.replace(/^\.+/, '').replace(/\.+$/, '').trim() || 'document';

  let formattedBase: string;
  if (style === 'space') {
    const cleanPrefix = prefix.replace(/_+$/, '');
    formattedBase = `${cleanPrefix} ${base.replace(/\s+/g, ' ').trim()}`;
  } else if (style === 'prefix_space') {
    const cleanPrefix = prefix.replace(/_+$/, '');
    formattedBase = `${cleanPrefix}_${base.replace(/\s+/g, ' ').trim()}`;
  } else {
    // snake: lowercase words separated by single underscores
    const snakePrefix = prefix.toLowerCase().replace(/[\s-]+/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '');
    const snakeBase = base
      .toLowerCase()
      .replace(/[\s-]+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '');
    formattedBase = snakeBase ? `${snakePrefix}_${snakeBase}` : snakePrefix;
  }

  // Truncate safely by UTF-8 byte length (<= 180 bytes before .pdf) so Ethiopic/Unicode names never break OS or Telegram limits
  const safeBase = truncateUtf8(formattedBase, 180).replace(/[\s._-]+$/, '') || prefix;
  return `${safeBase}.pdf`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}

export function shouldUseCaptionAsName(
  caption?: string,
  isForwarded = false
): boolean {
  if (!caption) return false;
  if (isForwarded) return false;

  const trimmed = stripControlAndUnsafeChars(caption);
  if (!trimmed || trimmed.length > 80) return false;

  // Reject multiline captions (typical for bot-generated messages)
  if (/[\r\n]/.test(caption.trim())) return false;

  // Reject bot handles, links, or status emojis
  if (/@|https?:\/\/|t\.me\//i.test(trimmed)) return false;
  if (/[✅✔❌⚠📄📊📥📤🎉🚀🔥👤]/u.test(trimmed)) return false;

  // Reject common bot-generated English/Amharic caption phrases
  if (
    /your\s+pdf\s+is\s+ready|pdf\s+is\s+ready|sent\s+successfully|converted\s+by|renamed\s+by|powered\s+by|generated\s+by|downloaded\s+(?:by|from)|የእርስዎ|ዝግጁ\s*ነው/i.test(
      trimmed
    )
  ) {
    return false;
  }

  return true;
}

export function isValidPdfFileName(filename: string, mimeType?: string): boolean {
  const lowerName = filename.toLowerCase().trim();
  const lowerMime = (mimeType || '').toLowerCase().trim();
  return /\.pdf[\s.]*$/i.test(lowerName) || lowerMime.includes('pdf');
}

export function isBinLikeFileName(filename: string): boolean {
  const lowerName = filename.toLowerCase().trim();
  return /\.(?:bin|dat|tmp|raw|file|download|octet|pdf_)[\s.]*$/i.test(lowerName) || !/\.[a-z0-9]{2,8}$/i.test(lowerName);
}

export function isBlockedNonPdfFileName(filename: string, mimeType?: string): boolean {
  const lowerName = filename.toLowerCase().trim();
  const lowerMime = (mimeType || '').toLowerCase().trim();
  if (lowerMime.startsWith('video/') || lowerMime.startsWith('audio/')) return true;
  if (
    /\.(?:mp4|mov|mkv|avi|webm|mp3|wav|ogg|m4a|flac|apk|exe|msi|bat|cmd|sh|zip|rar|7z|tar|gz)$/i.test(
      lowerName
    )
  ) {
    return true;
  }
  return false;
}

export function formatRenamedWithExtension(
  originalName: string,
  style: NamingStyle = 'snake',
  customCaption?: string,
  rawPrefix: string = DEFAULT_PREFIX,
  extension = '.pdf'
): string {
  const pdfName = formatRenamedFilename(originalName, style, customCaption, rawPrefix);
  const safeExt = extension.startsWith('.') ? extension.toLowerCase() : `.${extension.toLowerCase()}`;
  return pdfName.replace(/\.pdf$/i, safeExt);
}

export function shouldInspectBytesForPdf(filename: string, mimeType?: string): boolean {
  return !isValidPdfFileName(filename, mimeType);
}

export function hasPdfMagicBytes(buffer: ArrayBuffer | Uint8Array): boolean {
  const view = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const scanLength = Math.min(view.byteLength, 65536);
  if (scanLength < 4) return false;
  // Look for "%PDF" (0x25 0x50 0x44 0x46) anywhere in the first 64 KB (allows BOM/leading wrapper bytes)
  for (let i = 0; i <= scanLength - 4; i++) {
    if (
      view[i] === 0x25 &&
      view[i + 1] === 0x50 &&
      view[i + 2] === 0x44 &&
      view[i + 3] === 0x46
    ) {
      return true;
    }
  }
  return false;
}

export function isJpegBytes(buffer: ArrayBuffer | Uint8Array): boolean {
  const view = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  return view.byteLength >= 3 && view[0] === 0xff && view[1] === 0xd8 && view[2] === 0xff;
}

export function isPngBytes(buffer: ArrayBuffer | Uint8Array): boolean {
  const view = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  return (
    view.byteLength >= 8 &&
    view[0] === 0x89 &&
    view[1] === 0x50 &&
    view[2] === 0x4e &&
    view[3] === 0x47 &&
    view[4] === 0x0d &&
    view[5] === 0x0a &&
    view[6] === 0x1a &&
    view[7] === 0x0a
  );
}

/**
 * Wraps raw JPEG bytes inside a minimal, valid single-page PDF 1.4 document
 * without re-encoding. Returns null if JPEG dimensions cannot be parsed.
 */
export function wrapJpegInPdf(buffer: ArrayBuffer | Uint8Array): Uint8Array | null {
  const jpeg = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (!isJpegBytes(jpeg)) return null;

  // Parse SOF0/SOF1/SOF2 marker for exact pixel dimensions and color components
  let offset = 2;
  let width = 0;
  let height = 0;
  let components = 3;

  while (offset + 9 < jpeg.byteLength) {
    if (jpeg[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    while (offset < jpeg.byteLength && jpeg[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= jpeg.byteLength) break;
    const marker = jpeg[offset];
    offset += 1;

    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }
    if (offset + 2 > jpeg.byteLength) break;
    const segmentLength = (jpeg[offset] << 8) | jpeg[offset + 1];
    if (segmentLength < 2 || offset + segmentLength > jpeg.byteLength) break;

    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (segmentLength >= 8) {
        height = (jpeg[offset + 3] << 8) | jpeg[offset + 4];
        width = (jpeg[offset + 5] << 8) | jpeg[offset + 6];
        components = jpeg[offset + 7] || 3;
      }
      break;
    }
    offset += segmentLength;
  }

  if (width <= 0 || height <= 0) return null;

  const colorSpace = components === 1 ? '/DeviceGray' : components === 4 ? '/DeviceCMYK' : '/DeviceRGB';
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let cursor = 0;

  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    cursor += bytes.byteLength;
  };
  const pushStr = (text: string) => pushBytes(enc.encode(text));

  pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

  offsets.push(cursor);
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  offsets.push(cursor);
  pushStr('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

  offsets.push(cursor);
  pushStr(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /Resources << /XObject << /Im0 4 0 R >> >> /MediaBox [0 0 ${width} ${height}] /Contents 5 0 R >>\nendobj\n`
  );

  offsets.push(cursor);
  pushStr(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace ${colorSpace} /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.byteLength} >>\nstream\n`
  );
  pushBytes(jpeg);
  pushStr('\nendstream\nendobj\n');

  const contentStream = `q\n${width} 0 0 ${height} 0 0 cm\n/Im0 Do\nQ\n`;
  offsets.push(cursor);
  pushStr(
    `5 0 obj\n<< /Length ${enc.encode(contentStream).byteLength} >>\nstream\n${contentStream}endstream\nendobj\n`
  );

  const xrefOffset = cursor;
  pushStr(`xref\n0 ${offsets.length}\n`);
  pushStr('0000000000 65535 f \n');
  for (let i = 1; i < offsets.length; i++) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  const out = new Uint8Array(cursor);
  let pos = 0;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.byteLength;
  }
  return out;
}
