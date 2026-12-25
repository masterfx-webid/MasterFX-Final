const TECHNICAL_ERROR_PATTERNS: RegExp[] = [
  /require\s+stack\s*:/i,
  /cannot\s+find\s+module/i,
  /module_not_found/i,
  /err_module_not_found/i,
  /cannot\s+read\s+propert(?:y|ies)\s+of/i,
  /is\s+not\s+a\s+function/i,
  /is\s+not\s+defined/i,
  /unexpected\s+token/i,
  /unexpected\s+end\s+of\s+json/i,
  /(?:type|reference|syntax|range|uri|eval)error\s*:/i,
  /\bat\s+[^\n()]{1,120}\s*\([^)]*:\d+:\d+\)/i,
  /\bat\s+[^\n()]{1,120}:\d+:\d+/i,
  /(?:\/opt\/|\/usr\/|\/var\/|\/home\/|\/app\/|\/tmp\/|node_modules\/|[a-z]:\\)/i,
  /\b[\w-]+\.(?:cjs|mjs|jsx?|tsx?)(?::\d+(?::\d+)?)?\b/i,
  /\b(?:econnrefused|econnreset|etimedout|enotfound|ehostunreach|enetunreach|eaddrinuse|eacces|epipe|eperm|enoent|enospc)\b/i,
  /\b(?:sqlite(?:_error|_corrupt|_busy|_constraint)?|sqlstate|syntax\s+error\s+at\s+or\s+near|foreign\s+key\s+constraint|unique\s+constraint)\b/i,
  /<!doctype\s+html|<html[\s>]|<\/body>|<\/script>/i,
  /\b(?:stack\s*trace|traceback|uncaught\s+exception|unhandled\s+rejection|segmentation\s+fault)\b/i,
  /^\s*\{[\s\S]*\}\s*$/,
  /^\s*\[[\s\S]*\]\s*$/,
];

const FALLBACK_DEFAULT = 'Terjadi gangguan sementara pada sistem. Silakan coba beberapa saat lagi.';

function mapKnownTechnicalError(raw: string): string | null {
  const lower = raw.toLowerCase();

  if (
    lower.includes('cannot find module') ||
    lower.includes('module_not_found') ||
    lower.includes('require stack')
  ) {
    return 'Komponen sistem VPS perlu diperbarui agar dapat berjalan normal. Silakan buka Kelola Server lalu perbarui/hubungkan ulang VPS via SSH.';
  }

  if (
    lower.includes('econnrefused') ||
    lower.includes('connection refused')
  ) {
    return 'Koneksi ke server ditolak sementara. Pastikan layanan server aktif dan port yang digunakan sudah terbuka.';
  }

  if (
    lower.includes('etimedout') ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('aborted') ||
    lower.includes('abort_err')
  ) {
    return 'Waktu koneksi ke server habis. Periksa koneksi jaringan Anda lalu coba kembali.';
  }

  if (
    lower.includes('enotfound') ||
    lower.includes('ehostunreach') ||
    lower.includes('enetunreach') ||
    lower.includes('fetch failed') ||
    lower.includes('network error') ||
    lower.includes('failed to fetch')
  ) {
    return 'Server tidak dapat dijangkau saat ini. Periksa alamat server dan koneksi internet.';
  }

  if (lower.includes('econnreset') || lower.includes('socket hang up') || lower.includes('epipe')) {
    return 'Koneksi ke server terputus di tengah proses. Silakan coba ulangi.';
  }

  if (lower.includes('eaddrinuse')) {
    return 'Port layanan di server sedang digunakan oleh proses lain. Silakan pilih port berbeda atau restart layanan.';
  }

  if (lower.includes('enospc') || lower.includes('no space left')) {
    return 'Ruang penyimpanan server VPS penuh. Kosongkan sebagian file di server lalu coba lagi.';
  }

  if (lower.includes('eacces') || lower.includes('eperm') || lower.includes('permission denied')) {
    return 'Akses pada server ditolak. Periksa kembali hak akses atau kredensial server Anda.';
  }

  if (
    lower.includes('unexpected token') ||
    lower.includes('unexpected end of json') ||
    lower.includes('<!doctype') ||
    lower.includes('<html')
  ) {
    return 'Respons dari server tidak sesuai format. Silakan muat ulang atau coba beberapa saat lagi.';
  }

  if (
    lower.includes('sqlite') ||
    lower.includes('sqlstate') ||
    lower.includes('constraint') ||
    lower.includes('database is locked')
  ) {
    return 'Penyimpanan data server sedang sibuk atau mengalami gangguan. Silakan coba beberapa saat lagi.';
  }

  if (
    lower.includes('cannot read propert') ||
    lower.includes('is not a function') ||
    lower.includes('is not defined') ||
    lower.includes('referenceerror') ||
    lower.includes('typeerror') ||
    lower.includes('syntaxerror') ||
    lower.includes('rangeerror')
  ) {
    return 'Terjadi kendala internal saat memproses permintaan. Silakan coba lagi atau perbarui worker VPS.';
  }

  return null;
}

/**
 * Strips raw stack traces, module paths, JS/Node runtime errors, SQL/HTML payloads,
 * and technical codes so end users only ever see clean, plain-language messages.
 */
export function sanitizeUserErrorMessage(
  rawInput: unknown,
  fallback: string = FALLBACK_DEFAULT
): string {
  const raw =
    typeof rawInput === 'string'
      ? rawInput
      : rawInput instanceof Error
        ? rawInput.message
        : '';

  const normalized = raw.replace(/\r\n/g, '\n').trim();
  if (!normalized) return fallback;

  const mapped = mapKnownTechnicalError(normalized);
  if (mapped) return mapped;

  // Strip multiline stack traces or technical tails after newlines
  const firstLine = normalized.split('\n')[0].trim();
  const looksTechnical =
    TECHNICAL_ERROR_PATTERNS.some((re) => re.test(normalized)) ||
    /[{};<>]/.test(firstLine) && firstLine.length > 40;

  if (looksTechnical) {
    return fallback;
  }

  // Clean trailing technical suffixes like "(code: 500)" or file paths if embedded
  const cleaned = firstLine
    .replace(/\s*\(\s*code\s*[:=]\s*[^)]+\)/gi, '')
    .replace(/\s*\[err_[a-z0-9_]+\]/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (!cleaned) return fallback;
  return cleaned.length > 260 ? `${cleaned.slice(0, 257)}...` : cleaned;
}

export function sanitizeOptionalErrorMessage(
  rawInput: unknown,
  fallback: string = FALLBACK_DEFAULT
): string | null {
  if (rawInput === null || rawInput === undefined) return null;
  const raw = typeof rawInput === 'string' ? rawInput.trim() : '';
  if (!raw) return null;
  return sanitizeUserErrorMessage(raw, fallback);
}
