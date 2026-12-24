import React from 'react';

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

export function loadSocialIdList(storageKey: string): string[] {
  if (typeof window === 'undefined' || !storageKey) return [];
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export function saveSocialIdList(storageKey: string, ids: string[]): void {
  if (typeof window === 'undefined' || !storageKey) return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(ids));
  } catch {
    // ignore storage quota errors
  }
}

const SOCIAL_TOKEN_RE = /(@[a-zA-Z0-9_]{2,32}|#[a-zA-Z0-9_]{2,40}|https?:\/\/[^\s]+)/g;

export function renderSocialText(text: string): React.ReactNode {
  if (!text) return null;
  const parts = text.split(SOCIAL_TOKEN_RE);
  return parts.map((part, idx) => {
    if (!part) return null;
    if (part.startsWith('@') || part.startsWith('#')) {
      return (
        <span
          key={idx}
          className="text-[#ea580c] dark:text-[#fb923c] font-medium hover:underline cursor-pointer"
        >
          {part}
        </span>
      );
    }
    if (/^https?:\/\//i.test(part)) {
      return (
        <a
          key={idx}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="text-[#1d9bf0] hover:underline break-all"
        >
          {part.replace(/^https?:\/\/(www\.)?/i, '').slice(0, 46)}
          {part.replace(/^https?:\/\/(www\.)?/i, '').length > 46 ? '…' : ''}
        </a>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}
