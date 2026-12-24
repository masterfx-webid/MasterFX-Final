export function buildSocialHandle(name?: string | null): string {
  const clean = String(name || 'trader')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '');
  return clean || 'trader';
}

export function formatXShortTime(timestampMs: number, isEn = false): string {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 60) return isEn ? 'now' : 'baru';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}${isEn ? 'h' : 'j'}`;
  const d = new Date(timestampMs);
  try {
    const sameYear = d.getFullYear() === new Date().getFullYear();
    return new Intl.DateTimeFormat(isEn ? 'en-US' : 'id-ID', {
      day: 'numeric',
      month: 'short',
      ...(sameYear ? {} : { year: 'numeric' }),
    }).format(d);
  } catch {
    return '';
  }
}
