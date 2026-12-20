import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Search,
  Star,
  X,
  XCircle,
} from 'lucide-react';
import { BTN_ACTIVE_FINTECH, BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';

export type PenBaseDrawType = 'free' | 'box' | 'line' | 'arrow' | 'horizontal' | 'fib';

export type DrawingCategoryId =
  | 'trend'
  | 'gann_fib'
  | 'patterns'
  | 'projection'
  | 'geometric'
  | 'annotation';

export type DrawingTabId = 'favorites' | DrawingCategoryId;

export interface DrawingToolItem {
  id: string;
  label: string;
  category: DrawingCategoryId;
  baseType: PenBaseDrawType;
}

export interface PenFibLevel {
  ratio: number;
  enabled: boolean;
  color?: string;
}

export interface PenFibConfig {
  levels: PenFibLevel[];
  lineStyle: 'SOLID' | 'DASHED' | 'DOTTED';
  lineWidth?: number;
  showPrices?: boolean;
  trendLineEnabled?: boolean;
  trendLineColor?: string;
  trendLineStyle?: 'SOLID' | 'DASHED' | 'DOTTED';
  trendLineWidth?: number;
  useOneColor?: boolean;
  oneColor?: string;
  showBackground?: boolean;
  backgroundOpacity?: number;
  reverse?: boolean;
  showLevels?: boolean;
  levelsFormat?: 'value' | 'percent';
  labelsHAlign?: 'left' | 'center' | 'right';
  labelsVAlign?: 'top' | 'middle' | 'bottom';
  showText?: boolean;
  textHAlign?: 'left' | 'center' | 'right';
  textVAlign?: 'top' | 'middle' | 'bottom';
  fontSize?: number;
  logScale?: boolean;
}

export const FAVORITE_TOOLS_STORAGE_KEY = 'masterfx_drawing_favorite_tools_v1';
export const SHOW_FAVORITES_ON_CHART_STORAGE_KEY = 'masterfx_show_favorite_tools_on_chart_v1';
export const FAVORITE_BAR_ORIENTATION_STORAGE_KEY = 'masterfx_favorite_drawing_bar_orient_v1';
export const DRAWING_FAVORITES_SYNC_EVENT = 'masterfx:drawing-favorites-changed';

export type FavoriteToolbarOrientation = 'horizontal' | 'vertical';

function dispatchFavoritesSyncEvent(): void {
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(DRAWING_FAVORITES_SYNC_EVENT));
    }
  } catch {}
}

export function loadFavoriteToolIds(): string[] {
  try {
    const raw = localStorage.getItem(FAVORITE_TOOLS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function saveFavoriteToolIds(ids: string[]): void {
  try {
    localStorage.setItem(FAVORITE_TOOLS_STORAGE_KEY, JSON.stringify(ids));
  } catch {}
  dispatchFavoritesSyncEvent();
}

export function loadShowFavoritesOnChart(): boolean {
  try {
    return localStorage.getItem(SHOW_FAVORITES_ON_CHART_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveShowFavoritesOnChart(show: boolean): void {
  try {
    localStorage.setItem(SHOW_FAVORITES_ON_CHART_STORAGE_KEY, show ? '1' : '0');
  } catch {}
  dispatchFavoritesSyncEvent();
}

export function loadFavoriteBarOrientation(): FavoriteToolbarOrientation {
  try {
    return localStorage.getItem(FAVORITE_BAR_ORIENTATION_STORAGE_KEY) === 'vertical'
      ? 'vertical'
      : 'horizontal';
  } catch {
    return 'horizontal';
  }
}

export function saveFavoriteBarOrientation(orientation: FavoriteToolbarOrientation): void {
  try {
    localStorage.setItem(FAVORITE_BAR_ORIENTATION_STORAGE_KEY, orientation);
  } catch {}
  dispatchFavoritesSyncEvent();
}

export const DRAWING_CATEGORIES: Array<{ id: DrawingTabId; label: string }> = [
  { id: 'favorites', label: 'Favorit' },
  { id: 'trend', label: 'Peralatan Tren' },
  { id: 'gann_fib', label: 'Gann dan Fibonacci' },
  { id: 'patterns', label: 'Motif' },
  { id: 'projection', label: 'Proyeksi dan pengukuran' },
  { id: 'geometric', label: 'Bentuk-bentuk geometris' },
  { id: 'annotation', label: 'Anotasi' },
];

export const DRAWING_TOOLS_LIST: DrawingToolItem[] = [
  // 1. Peralatan Tren
  { id: 'trendline', label: 'Garis Tren', category: 'trend', baseType: 'line' },
  { id: 'ray', label: 'Sinar', category: 'trend', baseType: 'line' },
  { id: 'info_line', label: 'Garis info', category: 'trend', baseType: 'line' },
  { id: 'extended_line', label: 'Garis Perpanjangan', category: 'trend', baseType: 'line' },
  { id: 'trend_angle', label: 'Sudut Tren', category: 'trend', baseType: 'line' },
  { id: 'horizontal', label: 'Garis Horizontal', category: 'trend', baseType: 'horizontal' },
  { id: 'horizontal_ray', label: 'Sinar Horizontal', category: 'trend', baseType: 'horizontal' },
  { id: 'vertical', label: 'Garis Vertikal', category: 'trend', baseType: 'horizontal' },
  { id: 'cross_line', label: 'Garis Persilangan', category: 'trend', baseType: 'horizontal' },
  { id: 'parallel_channel', label: 'Kanal paralel', category: 'trend', baseType: 'line' },
  { id: 'regression_trend', label: 'Tren regresi', category: 'trend', baseType: 'line' },
  { id: 'flat_top_bottom', label: 'Puncak/Dasar Datar', category: 'trend', baseType: 'line' },
  { id: 'disjoint_channel', label: 'Kanal disjoin', category: 'trend', baseType: 'line' },
  { id: 'pitchfork', label: 'Pitchfork', category: 'trend', baseType: 'line' },
  { id: 'schiff_pitchfork', label: 'Pitchfork Schiff', category: 'trend', baseType: 'line' },
  { id: 'modified_schiff_pitchfork', label: 'Pitchfork Schiff Termodifikasi', category: 'trend', baseType: 'line' },
  { id: 'inside_pitchfork', label: 'Pitchfork Dalam', category: 'trend', baseType: 'line' },

  // 2. Gann dan Fibonacci
  { id: 'fib_retracement', label: 'Fib Retracement', category: 'gann_fib', baseType: 'fib' },
  { id: 'fib_extension', label: 'Fib ekstensi berbasis tren', category: 'gann_fib', baseType: 'fib' },
  { id: 'fib_channel', label: 'Fib Kanal', category: 'gann_fib', baseType: 'fib' },
  { id: 'fib_timezone', label: 'Fib Zona Waktu', category: 'gann_fib', baseType: 'fib' },
  { id: 'fib_speed_fan', label: 'Fib Kipas Resisten Kecepatan', category: 'gann_fib', baseType: 'fib' },
  { id: 'fib_trend_time', label: 'Fib waktu berbasis tren', category: 'gann_fib', baseType: 'fib' },
  { id: 'fib_circles', label: 'Fib Lingkaran', category: 'gann_fib', baseType: 'fib' },
  { id: 'fib_spiral', label: 'Fib Spiral', category: 'gann_fib', baseType: 'fib' },
  { id: 'fib_arcs', label: 'Fib Busur Resisten Kecepatan', category: 'gann_fib', baseType: 'fib' },
  { id: 'fib_wedge', label: 'Fib Baji', category: 'gann_fib', baseType: 'fib' },
  { id: 'pitchfan', label: 'Pitchfan', category: 'gann_fib', baseType: 'fib' },
  { id: 'gann_box', label: 'Kotak Gann', category: 'gann_fib', baseType: 'box' },
  { id: 'gann_square_fixed', label: 'Kotak Gann Paten', category: 'gann_fib', baseType: 'box' },
  { id: 'gann_square', label: 'Persegi Gann', category: 'gann_fib', baseType: 'box' },
  { id: 'gann_fan', label: 'Kipas Gann', category: 'gann_fib', baseType: 'line' },

  // 3. Motif
  { id: 'xabcd', label: 'Motif XABCD', category: 'patterns', baseType: 'line' },
  { id: 'cypher', label: 'Motif Cypher', category: 'patterns', baseType: 'line' },
  { id: 'head_shoulders', label: 'Head dan Shoulder', category: 'patterns', baseType: 'line' },
  { id: 'abcd', label: 'Motif ABCD', category: 'patterns', baseType: 'line' },
  { id: 'triangle_pattern', label: 'Motif segitiga', category: 'patterns', baseType: 'line' },
  { id: 'three_drives', label: 'Three drives pattern', category: 'patterns', baseType: 'line' },
  { id: 'elliott_impulse', label: 'Gelombang Impulse Elliott (12345)', category: 'patterns', baseType: 'line' },
  { id: 'elliott_correction', label: 'Gelombang koreksi Elliott (ABC)', category: 'patterns', baseType: 'line' },
  { id: 'elliott_triangle', label: 'Gelombang Segitiga Elliott (ABCDE)', category: 'patterns', baseType: 'line' },
  { id: 'elliott_double_combo', label: 'Gelombang Kombo Dobel Elliott (WXY)', category: 'patterns', baseType: 'line' },
  { id: 'elliott_triple_combo', label: 'Gelombang Kombo Tripel Elliott (WXYXZ)', category: 'patterns', baseType: 'line' },
  { id: 'cyclic_lines', label: 'Garis Siklus', category: 'patterns', baseType: 'line' },
  { id: 'time_cycles', label: 'Siklus waktu', category: 'patterns', baseType: 'line' },
  { id: 'sine_line', label: 'Garis sinus', category: 'patterns', baseType: 'line' },

  // 4. Proyeksi dan pengukuran
  { id: 'long_position', label: 'Posisi Pembelian', category: 'projection', baseType: 'box' },
  { id: 'short_position', label: 'Posisi penjualan', category: 'projection', baseType: 'box' },
  { id: 'forecast', label: 'Prediksi posisi', category: 'projection', baseType: 'line' },
  { id: 'bars_pattern', label: 'Motif bar', category: 'projection', baseType: 'box' },
  { id: 'ghost_feed', label: 'Ghost Feed', category: 'projection', baseType: 'line' },
  { id: 'projection', label: 'Sektor', category: 'projection', baseType: 'box' },
  { id: 'anchored_vwap', label: 'VWAP Terjangkar', category: 'projection', baseType: 'line' },
  { id: 'fixed_range_vp', label: 'Profil Volume Rentang Tetap', category: 'projection', baseType: 'box' },
  { id: 'anchored_vp', label: 'Profil Volume Terjangkar', category: 'projection', baseType: 'box' },
  { id: 'price_range', label: 'Rentang harga', category: 'projection', baseType: 'box' },
  { id: 'date_range', label: 'Rentang tanggal', category: 'projection', baseType: 'box' },
  { id: 'date_price_range', label: 'Rentang tanggal dan harga', category: 'projection', baseType: 'box' },

  // 5. Bentuk-bentuk geometris
  { id: 'brush', label: 'Kuas', category: 'geometric', baseType: 'free' },
  { id: 'highlighter', label: 'Penanda', category: 'geometric', baseType: 'free' },
  { id: 'arrow_marker', label: 'Penanda Panah', category: 'geometric', baseType: 'arrow' },
  { id: 'arrow', label: 'Panah', category: 'geometric', baseType: 'arrow' },
  { id: 'arrow_up', label: 'Tanda panah ke atas', category: 'geometric', baseType: 'horizontal' },
  { id: 'arrow_down', label: 'Tanda panah ke bawah', category: 'geometric', baseType: 'horizontal' },
  { id: 'rectangle', label: 'Persegi', category: 'geometric', baseType: 'box' },
  { id: 'rotated_rectangle', label: 'Persegi Terputar', category: 'geometric', baseType: 'box' },
  { id: 'path', label: 'Jalur', category: 'geometric', baseType: 'free' },
  { id: 'circle', label: 'Lingkaran', category: 'geometric', baseType: 'box' },
  { id: 'ellipse', label: 'Elips', category: 'geometric', baseType: 'box' },
  { id: 'polyline', label: 'Polyline', category: 'geometric', baseType: 'free' },
  { id: 'triangle', label: 'Segitiga', category: 'geometric', baseType: 'box' },
  { id: 'arc', label: 'Busur', category: 'geometric', baseType: 'line' },
  { id: 'curve', label: 'Kurva', category: 'geometric', baseType: 'line' },
  { id: 'double_curve', label: 'Kurva Ganda', category: 'geometric', baseType: 'line' },

  // 6. Anotasi
  { id: 'text', label: 'Teks', category: 'annotation', baseType: 'horizontal' },
  { id: 'anchored_text', label: 'Teks Terjangkar', category: 'annotation', baseType: 'horizontal' },
  { id: 'note', label: 'Catatan', category: 'annotation', baseType: 'horizontal' },
  { id: 'price_note', label: 'Catatan Harga', category: 'annotation', baseType: 'horizontal' },
  { id: 'pin', label: 'Pin', category: 'annotation', baseType: 'horizontal' },
  { id: 'table', label: 'Tabel', category: 'annotation', baseType: 'horizontal' },
  { id: 'callout', label: 'Label', category: 'annotation', baseType: 'horizontal' },
  { id: 'comment', label: 'Komentar', category: 'annotation', baseType: 'horizontal' },
  { id: 'price_label', label: 'Label Harga', category: 'annotation', baseType: 'horizontal' },
  { id: 'signpost', label: 'Signpost', category: 'annotation', baseType: 'horizontal' },
  { id: 'flag', label: 'Tanda Bendera', category: 'annotation', baseType: 'horizontal' },
  { id: 'image_stamp', label: 'Gambar', category: 'annotation', baseType: 'horizontal' },
];

export function getDrawingToolLabel(toolId?: string, fallbackType?: string): string {
  if (toolId) {
    const found = DRAWING_TOOLS_LIST.find((t) => t.id === toolId);
    if (found) return found.label;
  }
  switch (fallbackType) {
    case 'horizontal':
      return 'Garis Horizontal';
    case 'line':
      return 'Garis Tren';
    case 'arrow':
      return 'Panah';
    case 'box':
      return 'Persegi';
    case 'fib':
      return 'Fib Retracement';
    default:
      return 'Kuas';
  }
}

export function renderDrawingToolIcon(id: string): React.ReactNode {
  const s = 'currentColor';
  const bg = 'var(--tool-bg, #faf7ef)';
  switch (id) {
    // 1. PERALATAN TREN
    case 'trendline':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="5" y1="19" x2="19" y2="5" />
          <circle cx="5" cy="19" r="1.35" fill={bg} />
          <circle cx="19" cy="5" r="1.35" fill={bg} />
        </svg>
      );
    case 'ray':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="5" y1="19" x2="20" y2="4" />
          <circle cx="5" cy="19" r="1.35" fill={bg} />
          <circle cx="12.5" cy="11.5" r="1.35" fill={bg} />
        </svg>
      );
    case 'info_line':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="5" y1="17" x2="17" y2="5" />
          <circle cx="5" cy="17" r="1.35" fill={bg} />
          <circle cx="17" cy="5" r="1.35" fill={bg} />
          <rect x="13" y="13" width="7" height="6" rx="1.2" />
          <line x1="15" y1="15.2" x2="18" y2="15.2" />
          <line x1="15" y1="17" x2="17" y2="17" />
        </svg>
      );
    case 'extended_line':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="4" y1="20" x2="20" y2="4" />
          <circle cx="9.5" cy="14.5" r="1.35" fill={bg} />
          <circle cx="14.5" cy="9.5" r="1.35" fill={bg} />
        </svg>
      );
    case 'trend_angle':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="4.5" y1="18" x2="19.5" y2="18" />
          <line x1="4.5" y1="18" x2="17" y2="6" />
          <path d="M11.5 18a7 7 0 0 0-2-4.9" />
          <circle cx="4.5" cy="18" r="1.35" fill={bg} />
          <circle cx="13.5" cy="9.4" r="1.35" fill={bg} />
        </svg>
      );
    case 'horizontal':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="4" y1="12" x2="20" y2="12" />
          <circle cx="12" cy="12" r="1.4" fill={bg} />
        </svg>
      );
    case 'horizontal_ray':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="6" y1="12" x2="20" y2="12" />
          <circle cx="6" cy="12" r="1.4" fill={bg} />
        </svg>
      );
    case 'vertical':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="12" y1="4" x2="12" y2="20" />
          <circle cx="12" cy="12" r="1.4" fill={bg} />
        </svg>
      );
    case 'cross_line':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="12" y1="4" x2="12" y2="20" />
          <line x1="4" y1="12" x2="20" y2="12" />
          <circle cx="12" cy="12" r="1.4" fill={bg} />
        </svg>
      );
    case 'parallel_channel':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="4.5" y1="15" x2="16.5" y2="5" />
          <line x1="7.5" y1="19" x2="19.5" y2="9" />
          <circle cx="7.5" cy="12.5" r="1.3" fill={bg} />
          <circle cx="13.5" cy="7.5" r="1.3" fill={bg} />
          <circle cx="13.5" cy="14" r="1.3" fill={bg} />
        </svg>
      );
    case 'regression_trend':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <polygon points="5,10.5 19,4.5 19,13.5 5,19.5" />
          <line x1="5" y1="15" x2="19" y2="9" strokeDasharray="1.5 2" />
          <circle cx="5" cy="15" r="1.25" fill={bg} />
          <circle cx="19" cy="9" r="1.25" fill={bg} />
        </svg>
      );
    case 'flat_top_bottom':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="5" y1="11" x2="19" y2="6.5" />
          <line x1="5" y1="17" x2="19" y2="17" />
          <circle cx="6.5" cy="10.5" r="1.3" fill={bg} />
          <circle cx="17.5" cy="7" r="1.3" fill={bg} />
          <circle cx="17.5" cy="17" r="1.3" fill={bg} />
        </svg>
      );
    case 'disjoint_channel':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="5" y1="9.5" x2="19" y2="6" />
          <line x1="5" y1="14.5" x2="19" y2="18" />
          <circle cx="6.5" cy="9.1" r="1.3" fill={bg} />
          <circle cx="17.5" cy="6.4" r="1.3" fill={bg} />
          <circle cx="17.5" cy="17.6" r="1.3" fill={bg} />
        </svg>
      );
    case 'pitchfork':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="5.5" y1="18.5" x2="19.5" y2="4.5" />
          <line x1="5.5" y1="11.5" x2="15" y2="4.5" />
          <line x1="12.5" y1="18.5" x2="19.5" y2="9" />
          <line x1="5.5" y1="11.5" x2="12.5" y2="18.5" />
          <circle cx="5.5" cy="18.5" r="1.25" fill={bg} />
          <circle cx="7.5" cy="13.5" r="1.25" fill={bg} />
          <circle cx="10.5" cy="16.5" r="1.25" fill={bg} />
        </svg>
      );
    case 'schiff_pitchfork':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="5.5" y1="18.5" x2="9" y2="15" />
          <line x1="9" y1="15" x2="19.5" y2="5.5" />
          <line x1="5.5" y1="11.5" x2="16" y2="4.5" />
          <line x1="12.5" y1="18.5" x2="19.5" y2="10" />
          <line x1="5.5" y1="11.5" x2="12.5" y2="18.5" />
          <circle cx="5.5" cy="18.5" r="1.25" fill={bg} />
          <circle cx="7" cy="13" r="1.25" fill={bg} />
          <circle cx="12.5" cy="18.5" r="1.25" fill={bg} />
        </svg>
      );
    case 'modified_schiff_pitchfork':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="5.5" y1="18" x2="11" y2="14" />
          <line x1="11" y1="14" x2="19.5" y2="6.5" />
          <line x1="7.5" y1="10.5" x2="15.5" y2="4.5" />
          <line x1="14.5" y1="17.5" x2="19.5" y2="11.5" />
          <line x1="7.5" y1="10.5" x2="14.5" y2="17.5" />
          <circle cx="5.5" cy="18" r="1.25" fill={bg} />
          <circle cx="9.2" cy="12.2" r="1.25" fill={bg} />
          <circle cx="14.5" cy="17.5" r="1.25" fill={bg} />
        </svg>
      );
    case 'inside_pitchfork':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="5.5" y1="18" x2="13.5" y2="18" />
          <line x1="5.5" y1="18" x2="8.5" y2="9.5" />
          <line x1="8.5" y1="9.5" x2="13.5" y2="18" />
          <line x1="8.5" y1="9.5" x2="11.5" y2="4.5" />
          <line x1="11" y1="13.8" x2="15.5" y2="4.5" />
          <line x1="13.5" y1="18" x2="19" y2="4.5" />
          <circle cx="5.5" cy="18" r="1.25" fill={bg} />
          <circle cx="8.5" cy="10" r="1.25" fill={bg} />
          <circle cx="13.5" cy="18" r="1.25" fill={bg} />
        </svg>
      );

    // 2. GANN DAN FIBONACCI
    case 'fib_retracement':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="4.5" y1="6" x2="19.5" y2="6" />
          <line x1="4.5" y1="10" x2="19.5" y2="10" />
          <line x1="4.5" y1="14" x2="19.5" y2="14" />
          <line x1="4.5" y1="18" x2="19.5" y2="18" />
          <circle cx="7" cy="6" r="1.25" fill={bg} />
          <circle cx="17" cy="10" r="1.25" fill={bg} />
          <circle cx="7" cy="18" r="1.25" fill={bg} />
        </svg>
      );
    case 'fib_extension':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="5,11 10,5.5 16,9" />
          <circle cx="5" cy="11" r="1.25" fill={bg} />
          <circle cx="10" cy="5.5" r="1.25" fill={bg} />
          <circle cx="16" cy="9" r="1.25" fill={bg} />
          <line x1="5" y1="13.5" x2="19" y2="13.5" />
          <line x1="5" y1="16.5" x2="19" y2="16.5" />
          <line x1="5" y1="19.5" x2="19" y2="19.5" />
        </svg>
      );
    case 'fib_channel':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="4.5" y1="12" x2="19.5" y2="5.5" />
          <line x1="4.5" y1="16" x2="19.5" y2="9.5" />
          <line x1="4.5" y1="20" x2="19.5" y2="13.5" />
          <circle cx="9.5" cy="9.8" r="1.25" fill={bg} />
          <circle cx="17.5" cy="6.4" r="1.25" fill={bg} />
          <circle cx="14.5" cy="11.7" r="1.25" fill={bg} />
        </svg>
      );
    case 'fib_timezone':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="5" y1="4.5" x2="5" y2="19.5" />
          <line x1="8.5" y1="4.5" x2="8.5" y2="19.5" />
          <line x1="13.5" y1="4.5" x2="13.5" y2="19.5" />
          <line x1="19" y1="4.5" x2="19" y2="19.5" />
          <line x1="5" y1="8.5" x2="13.5" y2="15.5" strokeDasharray="1.5 2" />
          <circle cx="5" cy="8.5" r="1.25" fill={bg} />
          <circle cx="13.5" cy="15.5" r="1.25" fill={bg} />
        </svg>
      );
    case 'fib_speed_fan':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="5.5,5 5.5,19 19.5,19" />
          <line x1="5.5" y1="19" x2="11" y2="5" />
          <line x1="5.5" y1="19" x2="16.5" y2="5" />
          <line x1="5.5" y1="19" x2="19.5" y2="11" />
          <line x1="16" y1="5.5" x2="16" y2="19" strokeDasharray="1.5 2" />
          <circle cx="16" cy="8.5" r="1.25" fill={bg} />
        </svg>
      );
    case 'fib_trend_time':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="4.5,7 8,17 11.5,17" />
          <line x1="11.5" y1="5" x2="11.5" y2="19" />
          <line x1="15.5" y1="5" x2="15.5" y2="19" />
          <line x1="19.5" y1="5" x2="19.5" y2="19" />
          <circle cx="4.5" cy="7" r="1.25" fill={bg} />
          <circle cx="8" cy="17" r="1.25" fill={bg} />
          <circle cx="11.5" cy="17" r="1.25" fill={bg} />
        </svg>
      );
    case 'fib_circles':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="7.5" />
          <circle cx="12" cy="12" r="4.5" />
          <circle cx="12" cy="12" r="1.35" fill={bg} />
          <circle cx="17.3" cy="6.7" r="1.25" fill={bg} />
        </svg>
      );
    case 'fib_spiral':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12.5 12c0-1.1-.9-2-2-2a3 3 0 0 0-3 3c0 2.5 2 4.5 4.5 4.5 3.3 0 6-2.7 6-6 0-4.1-3.4-7.5-7.5-7.5" />
          <line x1="12" y1="12" x2="18.5" y2="5.5" />
          <circle cx="12" cy="12" r="1.25" fill={bg} />
          <circle cx="16.8" cy="7.2" r="1.25" fill={bg} />
        </svg>
      );
    case 'fib_arcs':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4.5 9a7.5 7.5 0 0 0 15 0" />
          <path d="M7 9a5 5 0 0 0 10 0" />
          <path d="M9.5 9a2.5 2.5 0 0 0 5 0" />
          <circle cx="9.5" cy="9" r="1.25" fill={bg} />
          <circle cx="14.5" cy="9" r="1.25" fill={bg} />
        </svg>
      );
    case 'fib_wedge':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="6" y1="5.5" x2="6" y2="18.5" />
          <line x1="6" y1="18.5" x2="18.5" y2="18.5" />
          <path d="M6 12a6.5 6.5 0 0 1 6.5 6.5" />
          <path d="M6 7.5a11 11 0 0 1 11 11" />
          <circle cx="6" cy="5.5" r="1.25" fill={bg} />
          <circle cx="6" cy="18.5" r="1.25" fill={bg} />
          <circle cx="18.5" cy="18.5" r="1.25" fill={bg} />
        </svg>
      );
    case 'pitchfan':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="5" y1="19" x2="9" y2="5" />
          <line x1="5" y1="19" x2="14" y2="5" />
          <line x1="5" y1="19" x2="19" y2="7.5" />
          <line x1="5" y1="19" x2="19.5" y2="12.5" />
          <line x1="5" y1="19" x2="19.5" y2="17" />
          <circle cx="5" cy="19" r="1.25" fill={bg} />
          <circle cx="10.5" cy="9.5" r="1.25" fill={bg} />
          <circle cx="16.5" cy="14" r="1.25" fill={bg} />
        </svg>
      );
    case 'gann_box':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <rect x="4.5" y="4.5" width="15" height="15" rx="0.5" />
          <line x1="4.5" y1="9.5" x2="19.5" y2="9.5" />
          <line x1="4.5" y1="14.5" x2="19.5" y2="14.5" />
          <line x1="9.5" y1="4.5" x2="9.5" y2="19.5" />
          <line x1="14.5" y1="4.5" x2="14.5" y2="19.5" />
          <circle cx="4.5" cy="4.5" r="1.25" fill={bg} />
          <circle cx="19.5" cy="19.5" r="1.25" fill={bg} />
        </svg>
      );
    case 'gann_square_fixed':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <rect x="4.5" y="4.5" width="15" height="15" rx="0.5" />
          <line x1="4.5" y1="19.5" x2="19.5" y2="4.5" />
          <line x1="4.5" y1="4.5" x2="19.5" y2="19.5" />
          <line x1="4.5" y1="12" x2="19.5" y2="12" />
          <line x1="12" y1="4.5" x2="12" y2="19.5" />
          <polygon points="12,4.5 19.5,12 12,19.5 4.5,12" />
          <circle cx="4.5" cy="19.5" r="1.25" fill={bg} />
          <circle cx="12" cy="12" r="1.25" fill={bg} />
        </svg>
      );
    case 'gann_square':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <rect x="4.5" y="4.5" width="15" height="15" rx="0.5" />
          <line x1="4.5" y1="19.5" x2="19.5" y2="4.5" />
          <line x1="4.5" y1="19.5" x2="12" y2="4.5" />
          <line x1="4.5" y1="19.5" x2="19.5" y2="12" />
          <line x1="4.5" y1="12" x2="19.5" y2="12" />
          <line x1="12" y1="4.5" x2="12" y2="19.5" />
          <circle cx="4.5" cy="4.5" r="1.25" fill={bg} />
          <circle cx="19.5" cy="19.5" r="1.25" fill={bg} />
        </svg>
      );
    case 'gann_fan':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="5" y1="19" x2="11" y2="4.5" />
          <line x1="5" y1="19" x2="16" y2="4.5" />
          <line x1="5" y1="19" x2="19.5" y2="8.5" />
          <line x1="5" y1="19" x2="19.5" y2="14" />
          <line x1="5" y1="19" x2="19.5" y2="19" />
          <circle cx="5" cy="19" r="1.25" fill={bg} />
          <circle cx="14.5" cy="9.5" r="1.25" fill={bg} />
        </svg>
      );

    // 3. MOTIF
    case 'xabcd':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="4.5,17 8,6.5 12,14 16,7 19.5,16" />
          <line x1="4.5" y1="17" x2="12" y2="14" strokeDasharray="1.5 1.8" />
          <line x1="8" y1="6.5" x2="16" y2="7" strokeDasharray="1.5 1.8" />
          <line x1="12" y1="14" x2="19.5" y2="16" strokeDasharray="1.5 1.8" />
          <circle cx="4.5" cy="17" r="1.2" fill={bg} />
          <circle cx="8" cy="6.5" r="1.2" fill={bg} />
          <circle cx="12" cy="14" r="1.2" fill={bg} />
          <circle cx="16" cy="7" r="1.2" fill={bg} />
          <circle cx="19.5" cy="16" r="1.2" fill={bg} />
        </svg>
      );
    case 'cypher':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="4.5,17 8,6.5 12,12.5 16,5 19.5,16" />
          <line x1="4.5" y1="17" x2="16" y2="5" strokeDasharray="1.5 1.8" />
          <circle cx="4.5" cy="17" r="1.2" fill={bg} />
          <circle cx="8" cy="6.5" r="1.2" fill={bg} />
          <circle cx="16" cy="5" r="1.2" fill={bg} />
          <circle cx="19.5" cy="16" r="1.2" fill={bg} />
          <path d="M13.3 16.5a1.5 1.5 0 1 0 0 2.6" />
        </svg>
      );
    case 'head_shoulders':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="4,17 6.5,10 9,15 12,5.5 15,15 17.5,10 20,17" />
          <line x1="4.5" y1="15" x2="19.5" y2="15" strokeDasharray="1.5 1.8" />
          <circle cx="6.5" cy="10" r="1.2" fill={bg} />
          <circle cx="12" cy="5.5" r="1.2" fill={bg} />
          <circle cx="17.5" cy="10" r="1.2" fill={bg} />
          <circle cx="9" cy="15" r="1.1" fill={bg} />
          <circle cx="15" cy="15" r="1.1" fill={bg} />
        </svg>
      );
    case 'abcd':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="5,17 8.5,6.5 15.5,15.5 19,6" />
          <line x1="5" y1="17" x2="15.5" y2="15.5" strokeDasharray="1.5 1.8" />
          <line x1="8.5" y1="6.5" x2="19" y2="6" strokeDasharray="1.5 1.8" />
          <circle cx="5" cy="17" r="1.25" fill={bg} />
          <circle cx="8.5" cy="6.5" r="1.25" fill={bg} />
          <circle cx="15.5" cy="15.5" r="1.25" fill={bg} />
          <circle cx="19" cy="6" r="1.25" fill={bg} />
        </svg>
      );
    case 'triangle_pattern':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <polygon points="5,6 19,12 5,18" />
          <polyline points="5,18 9,8 13,15 16.5,11" />
          <circle cx="5" cy="18" r="1.2" fill={bg} />
          <circle cx="9" cy="8" r="1.2" fill={bg} />
          <circle cx="13" cy="15" r="1.2" fill={bg} />
          <circle cx="19" cy="12" r="1.2" fill={bg} />
        </svg>
      );
    case 'three_drives':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="4.5,17.5 7,9.5 10,15.5 12.5,7 15.5,14 18.5,5.5" />
          <line x1="7" y1="9.5" x2="18.5" y2="5.5" strokeDasharray="1.5 1.8" />
          <line x1="4.5" y1="17.5" x2="15.5" y2="14" strokeDasharray="1.5 1.8" />
          <circle cx="7" cy="9.5" r="1.2" fill={bg} />
          <circle cx="12.5" cy="7" r="1.2" fill={bg} />
          <circle cx="18.5" cy="5.5" r="1.2" fill={bg} />
        </svg>
      );
    case 'elliott_impulse':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="6,5.5 7,4.5 7,8" />
          <polyline points="19,4.5 16.8,4.5 16.8,6.1 18.4,6.1 18.4,8 16.8,8" />
          <polyline points="4.5,18 7.5,13 10.5,16 14,10 16.5,13.5 19.5,9.5" />
          <circle cx="4.5" cy="18" r="1.15" fill={bg} />
          <circle cx="7.5" cy="13" r="1.15" fill={bg} />
          <circle cx="10.5" cy="16" r="1.15" fill={bg} />
          <circle cx="14" cy="10" r="1.15" fill={bg} />
          <circle cx="16.5" cy="13.5" r="1.15" fill={bg} />
          <circle cx="19.5" cy="9.5" r="1.15" fill={bg} />
        </svg>
      );
    case 'elliott_correction':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="6.5,8 8,4.5 9.5,8" />
          <line x1="7" y1="6.8" x2="9" y2="6.8" />
          <path d="M18.2 5a1.5 1.5 0 1 0 0 2.6" />
          <polyline points="4.5,17.5 9,11.5 14,17.5 19,10.5" />
          <circle cx="4.5" cy="17.5" r="1.2" fill={bg} />
          <circle cx="9" cy="11.5" r="1.2" fill={bg} />
          <circle cx="14" cy="17.5" r="1.2" fill={bg} />
          <circle cx="19" cy="10.5" r="1.2" fill={bg} />
        </svg>
      );
    case 'elliott_triangle':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="6.2,8 7.5,4.5 8.8,8" />
          <line x1="6.6" y1="6.8" x2="8.4" y2="6.8" />
          <polyline points="18,4.5 16,4.5 16,8 18,8" />
          <line x1="16" y1="6.2" x2="17.6" y2="6.2" />
          <polyline points="4.5,17.5 8,10.5 11.5,16.5 15,11.5 18.5,15.5" />
          <circle cx="4.5" cy="17.5" r="1.15" fill={bg} />
          <circle cx="8" cy="10.5" r="1.15" fill={bg} />
          <circle cx="11.5" cy="16.5" r="1.15" fill={bg} />
          <circle cx="15" cy="11.5" r="1.15" fill={bg} />
          <circle cx="18.5" cy="15.5" r="1.15" fill={bg} />
        </svg>
      );
    case 'elliott_double_combo':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="5.5,4.5 6.4,8 7.5,5.5 8.6,8 9.5,4.5" />
          <polyline points="15.8,4.5 17,6.3 18.2,4.5" />
          <line x1="17" y1="6.3" x2="17" y2="8" />
          <polyline points="4.5,17.5 9,11.5 14,17.5 19,10.5" />
          <circle cx="4.5" cy="17.5" r="1.2" fill={bg} />
          <circle cx="9" cy="11.5" r="1.2" fill={bg} />
          <circle cx="14" cy="17.5" r="1.2" fill={bg} />
          <circle cx="19" cy="10.5" r="1.2" fill={bg} />
        </svg>
      );
    case 'elliott_triple_combo':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="5.5,4.5 6.4,8 7.5,5.5 8.6,8 9.5,4.5" />
          <polyline points="15.8,4.5 18.2,4.5 15.8,8 18.2,8" />
          <polyline points="4.5,17.5 8,11.5 11.5,17.5 15.5,11.5 19,16.5" />
          <circle cx="4.5" cy="17.5" r="1.15" fill={bg} />
          <circle cx="8" cy="11.5" r="1.15" fill={bg} />
          <circle cx="11.5" cy="17.5" r="1.15" fill={bg} />
          <circle cx="15.5" cy="11.5" r="1.15" fill={bg} />
          <circle cx="19" cy="16.5" r="1.15" fill={bg} />
        </svg>
      );
    case 'cyclic_lines':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="5" y1="4.5" x2="5" y2="19.5" />
          <line x1="9.6" y1="4.5" x2="9.6" y2="19.5" />
          <line x1="14.3" y1="4.5" x2="14.3" y2="19.5" />
          <line x1="19" y1="4.5" x2="19" y2="19.5" />
          <circle cx="5" cy="10" r="1.3" fill={bg} />
          <circle cx="9.6" cy="14" r="1.3" fill={bg} />
        </svg>
      );
    case 'time_cycles':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4.5 14a3.75 3.75 0 0 1 7.5 0" />
          <path d="M12 14a3.75 3.75 0 0 1 7.5 0" />
          <circle cx="7" cy="14.5" r="1.3" fill={bg} />
          <circle cx="14.5" cy="14.5" r="1.3" fill={bg} />
        </svg>
      );
    case 'sine_line':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4.5 12.5c2-6.5 5.5-6.5 7.5 0s5.5 6.5 7.5 0" />
          <circle cx="7" cy="8.5" r="1.3" fill={bg} />
          <circle cx="17" cy="16.5" r="1.3" fill={bg} />
        </svg>
      );

    // 4. PROYEKSI DAN PENGUKURAN
    case 'long_position':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="5" y1="5.5" x2="19" y2="5.5" />
          <line x1="5" y1="13" x2="19" y2="13" />
          <line x1="5" y1="18.5" x2="19" y2="18.5" />
          <polyline points="11,7.5 11,11 13.5,11" />
          <circle cx="6.5" cy="13" r="1.3" fill={bg} />
          <circle cx="6.5" cy="18.5" r="1.3" fill={bg} />
        </svg>
      );
    case 'short_position':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="5" y1="5.5" x2="19" y2="5.5" />
          <line x1="5" y1="11" x2="19" y2="11" />
          <line x1="5" y1="18.5" x2="19" y2="18.5" />
          <path d="M13.2 13h-1.8a.9.9 0 0 0 0 1.8h1a.9.9 0 0 1 0 1.8h-1.8" />
          <circle cx="6.5" cy="5.5" r="1.3" fill={bg} />
          <circle cx="6.5" cy="11" r="1.3" fill={bg} />
        </svg>
      );
    case 'forecast':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="6.5" y1="5" x2="6.5" y2="8.5" />
          <rect x="4.75" y="8.5" width="3.5" height="6.5" rx="0.5" />
          <line x1="6.5" y1="15" x2="6.5" y2="19" />
          <line x1="12" y1="4" x2="12" y2="7" />
          <rect x="10.25" y="7" width="3.5" height="6" rx="0.5" />
          <line x1="12" y1="13" x2="12" y2="16.5" />
          <line x1="17.5" y1="6.5" x2="17.5" y2="13.5" />
          <circle cx="17.5" cy="16.5" r="1.15" />
        </svg>
      );
    case 'bars_pattern':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="5.25" y1="6.5" x2="5.25" y2="9.5" />
          <rect x="4" y="9.5" width="2.5" height="5" rx="0.4" />
          <line x1="5.25" y1="14.5" x2="5.25" y2="17.5" />
          <line x1="9.75" y1="4.5" x2="9.75" y2="7.5" />
          <rect x="8.5" y="7.5" width="2.5" height="5.5" rx="0.4" />
          <line x1="9.75" y1="13" x2="9.75" y2="15.5" />
          <line x1="14.25" y1="7.5" x2="14.25" y2="10.5" />
          <rect x="13" y="10.5" width="2.5" height="5" rx="0.4" />
          <line x1="14.25" y1="15.5" x2="14.25" y2="18.5" />
          <line x1="18.75" y1="5.5" x2="18.75" y2="8.5" />
          <rect x="17.5" y="8.5" width="2.5" height="4.5" rx="0.4" />
          <line x1="18.75" y1="13" x2="18.75" y2="15" />
        </svg>
      );
    case 'ghost_feed':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="6.5" y1="11" x2="6.5" y2="13" />
          <rect x="5" y="13" width="3" height="3.5" rx="0.4" />
          <line x1="6.5" y1="16.5" x2="6.5" y2="19" />
          <line x1="12" y1="8" x2="12" y2="10" />
          <rect x="10.5" y="10" width="3" height="3.5" rx="0.4" />
          <line x1="12" y1="13.5" x2="12" y2="16" />
          <line x1="17.5" y1="5" x2="17.5" y2="7" strokeDasharray="1.2 1.2" />
          <rect x="16" y="7" width="3" height="3.5" rx="0.4" strokeDasharray="1.5 1.5" />
          <line x1="17.5" y1="10.5" x2="17.5" y2="13" strokeDasharray="1.2 1.2" />
          <circle cx="9.2" cy="15.2" r="1.2" fill={bg} />
          <circle cx="17.5" cy="15" r="1.2" fill={bg} />
        </svg>
      );
    case 'projection':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 5.5v12.5h12.5A12.5 12.5 0 0 0 6 5.5z" />
          <circle cx="6" cy="5.5" r="1.25" fill={bg} />
          <circle cx="6" cy="18" r="1.25" fill={bg} />
          <circle cx="18.5" cy="18" r="1.25" fill={bg} />
        </svg>
      );
    case 'anchored_vwap':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="7" y1="7" x2="7" y2="9.5" />
          <rect x="5.5" y="9.5" width="3" height="4.5" rx="0.4" />
          <line x1="7" y1="14" x2="7" y2="16" />
          <line x1="12" y1="4.5" x2="12" y2="7" />
          <rect x="10.5" y="7" width="3" height="4.5" rx="0.4" />
          <line x1="12" y1="11.5" x2="12" y2="13.5" />
          <line x1="17" y1="5.5" x2="17" y2="7.5" />
          <rect x="15.5" y="7.5" width="3" height="4" rx="0.4" />
          <line x1="17" y1="11.5" x2="17" y2="13.5" />
          <path d="M4.5 18.5l4.5-2.5 4.5.8 6-4.5" />
          <circle cx="7" cy="17.1" r="1.25" fill={bg} />
        </svg>
      );
    case 'fixed_range_vp':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="6.5" y1="4.5" x2="6.5" y2="19.5" />
          <rect x="6.5" y="6" width="6" height="2.4" rx="0.4" />
          <rect x="6.5" y="10.3" width="8.5" height="2.4" rx="0.4" />
          <rect x="6.5" y="14.6" width="4.5" height="2.4" rx="0.4" />
          <line x1="18" y1="4.5" x2="18" y2="19.5" />
          <circle cx="6.5" cy="18.5" r="1.25" fill={bg} />
        </svg>
      );
    case 'anchored_vp':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="16.5" y1="4.5" x2="16.5" y2="19.5" />
          <rect x="9.5" y="6" width="7" height="2.4" rx="0.4" />
          <rect x="6.5" y="10.3" width="10" height="2.4" rx="0.4" />
          <rect x="11.5" y="14.6" width="5" height="2.4" rx="0.4" />
          <circle cx="6.5" cy="11.5" r="1.25" fill={bg} />
        </svg>
      );
    case 'price_range':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="5" y1="5.5" x2="19" y2="5.5" />
          <line x1="5" y1="18.5" x2="19" y2="18.5" />
          <line x1="12" y1="6" x2="12" y2="18.5" />
          <polyline points="9,9 12,6 15,9" />
          <circle cx="15.5" cy="5.5" r="1.25" fill={bg} />
        </svg>
      );
    case 'date_range':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="5.5" y1="5" x2="5.5" y2="19" />
          <line x1="18.5" y1="5" x2="18.5" y2="19" />
          <line x1="5.5" y1="12" x2="18" y2="12" />
          <polyline points="15,9 18,12 15,15" />
          <circle cx="5.5" cy="17.5" r="1.25" fill={bg} />
        </svg>
      );
    case 'date_price_range':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <rect x="5" y="5" width="14" height="14" rx="0.6" />
          <line x1="12" y1="6.5" x2="12" y2="17.5" />
          <line x1="6.5" y1="12" x2="17.5" y2="12" />
          <polyline points="10,8.5 12,6.5 14,8.5" />
          <polyline points="15.5,10 17.5,12 15.5,14" />
          <circle cx="5" cy="5" r="1.25" fill={bg} />
          <circle cx="19" cy="19" r="1.25" fill={bg} />
        </svg>
      );

    // 5. BENTUK-BENTUK GEOMETRIS
    case 'brush':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M15.5 4.5l4 4L9.5 18.5H5.5v-4L15.5 4.5z" />
          <path d="M13.5 6.5l4 4" />
          <path d="M4.5 20.5c2.5-1 4.5 1 7.5 0s4.5-1 6.5 0" />
        </svg>
      );
    case 'highlighter':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14.5 4.5l5 5-7 7-5-5 7-7z" />
          <path d="M7.5 11.5L4.5 15l3.5 3.5 3.5-3" />
          <line x1="4.5" y1="19.5" x2="11" y2="19.5" />
        </svg>
      );
    case 'arrow_marker':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <polygon points="5,19 13.5,8.8 10.5,7.2 19,5 16.8,13.5 15.2,10.5" fill={s} fillOpacity="0.16" />
        </svg>
      );
    case 'arrow':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="5.5" y1="18.5" x2="18.5" y2="5.5" />
          <polyline points="12.5,5.5 18.5,5.5 18.5,11.5" />
          <circle cx="5.5" cy="18.5" r="1.3" fill={bg} />
          <circle cx="14" cy="10" r="1.3" fill={bg} />
        </svg>
      );
    case 'arrow_up':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <polygon points="12,4.5 5.5,11.5 9.5,11.5 9.5,19.5 14.5,19.5 14.5,11.5 18.5,11.5" />
        </svg>
      );
    case 'arrow_down':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <polygon points="12,19.5 5.5,12.5 9.5,12.5 9.5,4.5 14.5,4.5 14.5,12.5 18.5,12.5" />
        </svg>
      );
    case 'rectangle':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <rect x="5" y="5" width="14" height="14" rx="0.5" />
          <circle cx="5" cy="5" r="1.25" fill={bg} />
          <circle cx="19" cy="5" r="1.25" fill={bg} />
          <circle cx="5" cy="19" r="1.25" fill={bg} />
          <circle cx="19" cy="19" r="1.25" fill={bg} />
        </svg>
      );
    case 'rotated_rectangle':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <polygon points="12,4.5 19.5,12 12,19.5 4.5,12" />
          <circle cx="12" cy="4.5" r="1.25" fill={bg} />
          <circle cx="19.5" cy="12" r="1.25" fill={bg} />
          <circle cx="12" cy="19.5" r="1.25" fill={bg} />
          <circle cx="4.5" cy="12" r="1.25" fill={bg} />
        </svg>
      );
    case 'path':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="4.5,16.5 8.5,10 13,14.5 19,7" />
          <polyline points="14.5,7 19,7 19,11.5" />
          <circle cx="4.5" cy="16.5" r="1.25" fill={bg} />
          <circle cx="8.5" cy="10" r="1.25" fill={bg} />
          <circle cx="13" cy="14.5" r="1.25" fill={bg} />
        </svg>
      );
    case 'circle':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="7.5" />
          <circle cx="17.3" cy="6.7" r="1.25" fill={bg} />
          <circle cx="12" cy="12" r="1" fill={s} stroke="none" />
        </svg>
      );
    case 'ellipse':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <ellipse cx="12" cy="12" rx="8" ry="5.5" />
          <circle cx="12" cy="6.5" r="1.2" fill={bg} />
          <circle cx="12" cy="17.5" r="1.2" fill={bg} />
          <circle cx="4" cy="12" r="1.2" fill={bg} />
          <circle cx="20" cy="12" r="1.2" fill={bg} />
        </svg>
      );
    case 'polyline':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <polygon points="6,18 6,10 12,5 18,9.5 13,13.5 16.5,18" />
          <circle cx="6" cy="18" r="1.2" fill={bg} />
          <circle cx="6" cy="10" r="1.2" fill={bg} />
          <circle cx="12" cy="5" r="1.2" fill={bg} />
          <circle cx="18" cy="9.5" r="1.2" fill={bg} />
          <circle cx="13" cy="13.5" r="1.2" fill={bg} />
          <circle cx="16.5" cy="18" r="1.2" fill={bg} />
        </svg>
      );
    case 'triangle':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <polygon points="12,5 5,18 19,18" />
          <circle cx="12" cy="5" r="1.25" fill={bg} />
          <circle cx="5" cy="18" r="1.25" fill={bg} />
          <circle cx="19" cy="18" r="1.25" fill={bg} />
        </svg>
      );
    case 'arc':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5.5 17.5A12 12 0 0 0 17.5 5.5" />
          <line x1="5.5" y1="17.5" x2="17.5" y2="5.5" />
          <circle cx="5.5" cy="17.5" r="1.25" fill={bg} />
          <circle cx="17.5" cy="5.5" r="1.25" fill={bg} />
          <circle cx="15" cy="14" r="1.25" fill={bg} />
        </svg>
      );
    case 'curve':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 18Q7.5 7.5 18 6" />
          <circle cx="6" cy="18" r="1.25" fill={bg} />
          <circle cx="9.8" cy="10" r="1.25" fill={bg} />
          <circle cx="18" cy="6" r="1.25" fill={bg} />
        </svg>
      );
    case 'double_curve':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 17c4 0 5-5 7-5s3-5 7-5" />
          <circle cx="5" cy="17" r="1.25" fill={bg} />
          <circle cx="12" cy="12" r="1.25" fill={bg} />
          <circle cx="19" cy="7" r="1.25" fill={bg} />
        </svg>
      );

    // 6. ANOTASI
    case 'text':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="6" y1="6" x2="18" y2="6" />
          <line x1="12" y1="6" x2="12" y2="18.5" />
          <line x1="9" y1="18.5" x2="15" y2="18.5" />
        </svg>
      );
    case 'anchored_text':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="5" y1="6" x2="14" y2="6" />
          <line x1="9.5" y1="6" x2="9.5" y2="17" />
          <line x1="7" y1="17" x2="12" y2="17" />
          <line x1="17" y1="11.5" x2="17" y2="19" />
          <line x1="15" y1="14" x2="19" y2="14" />
          <path d="M14.5 16.8a2.5 2.5 0 0 0 5 0" />
        </svg>
      );
    case 'note':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <rect x="6" y="4.5" width="12" height="9.5" rx="1" />
          <line x1="9" y1="7.5" x2="15" y2="7.5" />
          <line x1="12" y1="7.5" x2="12" y2="11.5" />
          <line x1="12" y1="14" x2="12" y2="18.5" />
          <circle cx="12" cy="19.5" r="1.25" fill={bg} />
        </svg>
      );
    case 'price_note':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <rect x="6" y="4.5" width="12" height="9.5" rx="1" />
          <line x1="12" y1="6.3" x2="12" y2="12.2" />
          <path d="M13.5 7.4h-2a1 1 0 0 0 0 1.9h1a1 1 0 0 1 0 1.9h-2" />
          <line x1="12" y1="14" x2="12" y2="18.5" />
          <circle cx="12" cy="19.5" r="1.25" fill={bg} />
        </svg>
      );
    case 'pin':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 20s-5.5-5.2-5.5-9.5a5.5 5.5 0 1 1 11 0C17.5 14.8 12 20 12 20z" />
          <circle cx="12" cy="10.5" r="1.8" />
        </svg>
      );
    case 'table':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <rect x="4.5" y="5" width="15" height="14" rx="1" />
          <line x1="4.5" y1="9.6" x2="19.5" y2="9.6" />
          <line x1="4.5" y1="14.3" x2="19.5" y2="14.3" />
          <line x1="9.5" y1="5" x2="9.5" y2="19" />
          <line x1="14.5" y1="5" x2="14.5" y2="19" />
        </svg>
      );
    case 'callout':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 6h14v9H9.5L5 19V6z" />
          <line x1="8.5" y1="9.5" x2="15.5" y2="9.5" />
          <line x1="8.5" y1="12" x2="13" y2="12" />
        </svg>
      );
    case 'comment':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 12.5A5.5 5.5 0 0 1 10.5 7h3A5.5 5.5 0 0 1 19 12.5 5.5 5.5 0 0 1 13.5 18H5v-5.5z" />
        </svg>
      );
    case 'price_label':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 6h12.5v8.5h-8.5L6 18V6z" />
          <circle cx="6" cy="18.5" r="1.25" fill={bg} />
        </svg>
      );
    case 'signpost':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="10" r="5.5" />
          <polygon points="12,7 12.9,9 15,9.2 13.4,10.6 13.9,12.7 12,11.6 10.1,12.7 10.6,10.6 9,9.2 11.1,9" />
          <line x1="12" y1="15.5" x2="12" y2="20" />
        </svg>
      );
    case 'flag':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="6" y1="4.5" x2="6" y2="19.5" />
          <polygon points="6,5.5 18,5.5 14.8,9.8 18,14 6,14" />
        </svg>
      );
    case 'image_stamp':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <rect x="4.5" y="5" width="15" height="14" rx="1.2" />
          <circle cx="8.5" cy="9.5" r="1.2" />
          <polyline points="5,17 10,12 13.5,15.5 16,13 19.5,17" />
        </svg>
      );
    default:
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={s} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="5" y1="19" x2="19" y2="5" />
        </svg>
      );
  }
}

interface DrawingToolsBottomModalProps {
  isOpen: boolean;
  onClose: () => void;
  isDarkTheme: boolean;
  isPenMode: boolean;
  activeToolId: string;
  onSelectTool: (tool: DrawingToolItem) => void;
  onDisablePenMode: () => void;
  showFavoritesOnChart?: boolean;
  onToggleShowFavoritesOnChart?: (next: boolean) => void;
  onFavoriteToolsChange?: (ids: string[]) => void;
}

export const DrawingToolsBottomModal: React.FC<DrawingToolsBottomModalProps> = ({
  isOpen,
  onClose,
  isDarkTheme,
  isPenMode,
  activeToolId,
  onSelectTool,
  onDisablePenMode,
  showFavoritesOnChart: showFavoritesOnChartProp,
  onToggleShowFavoritesOnChart,
  onFavoriteToolsChange,
}) => {
  const activeToolMeta = useMemo(
    () => DRAWING_TOOLS_LIST.find((t) => t.id === activeToolId) || DRAWING_TOOLS_LIST[0],
    [activeToolId]
  );

  const [activeCategory, setActiveCategory] = useState<DrawingTabId>(
    isPenMode ? activeToolMeta.category : 'favorites'
  );
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [favoriteToolIds, setFavoriteToolIds] = useState<string[]>(() => loadFavoriteToolIds());
  const [internalShowFavoritesOnChart, setInternalShowFavoritesOnChart] = useState<boolean>(() =>
    loadShowFavoritesOnChart()
  );
  const [favoriteOrientation, setFavoriteOrientation] = useState<FavoriteToolbarOrientation>(() =>
    loadFavoriteBarOrientation()
  );
  const [favoritePromptTool, setFavoritePromptTool] = useState<DrawingToolItem | null>(null);

  const showFavoritesOnChart =
    showFavoritesOnChartProp !== undefined
      ? showFavoritesOnChartProp
      : internalShowFavoritesOnChart;

  const longPressTimerRef = useRef<number | null>(null);
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null);
  const suppressNextClickIdRef = useRef<string | null>(null);

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressStartRef.current = null;
  };

  useEffect(() => {
    return () => clearLongPressTimer();
  }, []);

  useEffect(() => {
    if (isOpen) {
      const latestFavs = loadFavoriteToolIds();
      setFavoriteToolIds(latestFavs);
      setInternalShowFavoritesOnChart(loadShowFavoritesOnChart());
      setFavoriteOrientation(loadFavoriteBarOrientation());
      setActiveCategory((prev) => {
        if (!isPenMode) return 'favorites';
        if (prev === 'favorites' && latestFavs.includes(activeToolId)) return 'favorites';
        return activeToolMeta.category;
      });
      setSearchQuery('');
      setFavoritePromptTool(null);
      suppressNextClickIdRef.current = null;
    } else {
      clearLongPressTimer();
    }
  }, [isOpen, isPenMode, activeToolId, activeToolMeta.category]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (favoritePromptTool) {
          setFavoritePromptTool(null);
          return;
        }
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose, favoritePromptTool]);

  const favoriteSet = useMemo(() => new Set(favoriteToolIds), [favoriteToolIds]);

  const toggleFavoriteTool = (toolId: string) => {
    const exists = favoriteToolIds.includes(toolId);
    const next = exists
      ? favoriteToolIds.filter((id) => id !== toolId)
      : [...favoriteToolIds, toolId];
    setFavoriteToolIds(next);
    saveFavoriteToolIds(next);
    onFavoriteToolsChange?.(next);
  };

  const handleToggleShowOnChart = () => {
    const next = !showFavoritesOnChart;
    saveShowFavoritesOnChart(next);
    setInternalShowFavoritesOnChart(next);
    onToggleShowFavoritesOnChart?.(next);
  };

  const handleSelectFavoriteOrientation = (next: FavoriteToolbarOrientation) => {
    saveFavoriteBarOrientation(next);
    setFavoriteOrientation(next);
  };

  const displayedTools = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      return DRAWING_TOOLS_LIST.filter((t) => t.label.toLowerCase().includes(q));
    }
    if (activeCategory === 'favorites') {
      return favoriteToolIds
        .map((id) => DRAWING_TOOLS_LIST.find((t) => t.id === id))
        .filter((t): t is DrawingToolItem => Boolean(t));
    }
    return DRAWING_TOOLS_LIST.filter((t) => t.category === activeCategory);
  }, [searchQuery, activeCategory, favoriteToolIds]);

  if (!isOpen) return null;

  return (
    <div
      id="drawing_tools_bottom_modal_wrapper"
      className="fixed inset-0 z-[100] flex flex-col justify-end select-none font-['Plus_Jakarta_Sans',sans-serif]"
    >
      {/* Backdrop */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.18 }}
        onClick={onClose}
        className="fixed inset-0 bg-[#121110]/65 cursor-pointer"
      />

      {/* Slide-Up Bottom Sheet — Institutional ICT/SMC & Rounded */}
      <motion.div
        id="drawing_tools_bottom_sheet"
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={{ type: 'spring', damping: 30, stiffness: 350, mass: 0.9 }}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        className="relative z-10 w-full max-w-xl mx-auto h-[84dvh] max-h-[84dvh] flex flex-col fintech-sheet border-t border-x sm:border-b rounded-t-2xl sm:rounded-2xl sm:mb-4 overflow-hidden"
      >
        <div className="absolute inset-0 pointer-events-none opacity-20 dark:opacity-5 editorial-ledger-lines z-0" />

        {/* Floating Split-Capsule Header Bar */}
        <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-4 pt-2.5 fintech-floating-header select-none">
          <div className="pointer-events-none flex items-center justify-between gap-2">
            {/* Left Floating Capsule */}
            <div className="pointer-events-auto relative h-[50px] px-4 py-[5px] rounded-full fintech-capsule flex items-center min-w-0 text-left">
              <div className="min-w-0">
                <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] uppercase block leading-none mb-0.5 truncate">
                  ALAT GAMBAR CHART
                </span>
                <h2 className="text-sm sm:text-base font-black text-[#121110] dark:text-[#f5f2eb] tracking-tight leading-tight">
                  Tools
                </h2>
              </div>
            </div>

            {/* Right Floating Action(s) */}
            {isPenMode ? (
              <div className="pointer-events-auto relative h-[50px] p-[5px] rounded-full fintech-capsule flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    onDisablePenMode();
                    onClose();
                  }}
                  title="Nonaktifkan Alat Gambar"
                  className="h-[38px] px-3 rounded-full fintech-pill-inactive hover:border-[#ea580c] text-[11px] font-bold text-[#716d66] dark:text-[#a69e91] hover:text-[#ea580c] flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <XCircle className="w-3.5 h-3.5" strokeWidth={1} />
                  <span>Selesai</span>
                </button>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Tutup Menu Tools"
                  className="w-[38px] h-[38px] rounded-full flex items-center justify-center fintech-pill-inactive hover:bg-[#ea580c] text-[#716d66] dark:text-[#a69e91] hover:text-[#faf7ef] hover:border-[#ea580c] transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" strokeWidth={1} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={onClose}
                aria-label="Tutup Menu Tools"
                className="pointer-events-auto relative w-[50px] h-[50px] rounded-full flex items-center justify-center fintech-capsule hover:bg-[#ea580c] text-[#716d66] dark:text-[#a69e91] hover:text-[#faf7ef] hover:border-[#ea580c] transition-colors cursor-pointer active:scale-95 shrink-0"
              >
                <X className="w-4 h-4" strokeWidth={1} />
              </button>
            )}
          </div>
        </header>

        {/* Scrollable Content Area (Search + Category Tabs + Tool Grid pass cleanly behind floating bars) */}
        <div
          className="relative z-10 flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pt-[68px] space-y-3"
          style={
            favoriteToolIds.length > 0
              ? { paddingBottom: 'max(78px, calc(64px + env(safe-area-inset-bottom, 14px)))' }
              : { paddingBottom: 'max(18px, env(safe-area-inset-bottom, 18px))' }
          }
        >
          {/* Search Input & Category Tabs */}
          <div className="space-y-2.5 pb-1">
            {/* Search Bar ("Cari") */}
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl fintech-input focus-within:border-[#ea580c]">
              <Search className="w-4 h-4 text-[#716d66] dark:text-[#a69e91] shrink-0" strokeWidth={1} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari"
                className="w-full bg-transparent text-xs sm:text-sm font-medium text-[#121110] dark:text-[#f5f2eb] placeholder:text-[#716d66] dark:placeholder:text-[#a69e91] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="text-[#716d66] hover:text-[#ea580c] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" strokeWidth={1} />
                </button>
              )}
            </div>

            {/* Scrollable Category Tabs */}
            {!searchQuery.trim() && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {DRAWING_CATEGORIES.map((cat) => {
                  const active = activeCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setActiveCategory(cat.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap border cursor-pointer transition-colors shrink-0 inline-flex items-center gap-1.5 ${
                        active
                          ? BTN_ACTIVE_FINTECH
                          : 'bg-transparent text-[#716d66] dark:text-[#a69e91] border-transparent hover:text-[#121110] dark:hover:text-[#f5f2eb]'
                      }`}
                    >
                      {cat.id === 'favorites' && (
                        <Star
                          strokeWidth={1}
                          className={`w-3 h-3 shrink-0 ${
                            active
                              ? 'text-[#faf7ef] fill-[#faf7ef]'
                              : favoriteToolIds.length > 0
                              ? 'text-[#ea580c] fill-[#ea580c]'
                              : 'text-current'
                          }`}
                        />
                      )}
                      <span>{cat.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          {displayedTools.length === 0 ? (
            <div className="py-12 px-4 text-center fintech-subcard rounded-xl">
              {activeCategory === 'favorites' && !searchQuery.trim() ? (
                <>
                  <div className="w-8 h-8 mx-auto mb-2.5 rounded-lg bg-[#faf7ef] dark:bg-[#181614] border border-[#ded6c5] dark:border-[#302b26] flex items-center justify-center">
                    <Star className="w-4 h-4 text-[#ea580c]" strokeWidth={1} />
                  </div>
                  <p className="text-xs font-bold text-[#121110] dark:text-[#f5f2eb]">
                    Belum ada tools favorit
                  </p>
                  <p className="text-[11px] text-[#716d66] dark:text-[#a69e91] mt-1">
                    Ketuk ikon bintang atau tekan tahan salah satu tools untuk menambahkannya ke tab Favorit.
                  </p>
                </>
              ) : (
                <>
                  <p className="text-xs font-bold text-[#121110] dark:text-[#f5f2eb]">
                    Alat gambar tidak ditemukan
                  </p>
                  <p className="text-[11px] text-[#716d66] dark:text-[#a69e91] mt-1">
                    Coba kata kunci lain seperti Garis, Fib, Motif, atau Teks.
                  </p>
                </>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              {displayedTools.map((tool) => {
                const isSelected = isPenMode && activeToolId === tool.id;
                const isFavorite = favoriteSet.has(tool.id);
                return (
                  <div key={tool.id} className="relative h-[86px]">
                    <button
                      id={`btn_draw_tool_${tool.id}`}
                      type="button"
                      onContextMenu={(e) => e.preventDefault()}
                      onPointerDown={(e) => {
                        if (e.button !== 0 && e.pointerType === 'mouse') return;
                        clearLongPressTimer();
                        longPressStartRef.current = { x: e.clientX, y: e.clientY };
                        longPressTimerRef.current = window.setTimeout(() => {
                          suppressNextClickIdRef.current = tool.id;
                          longPressTimerRef.current = null;
                          longPressStartRef.current = null;
                          setFavoritePromptTool(tool);
                        }, 420);
                      }}
                      onPointerMove={(e) => {
                        if (!longPressStartRef.current) return;
                        if (
                          Math.abs(e.clientX - longPressStartRef.current.x) > 8 ||
                          Math.abs(e.clientY - longPressStartRef.current.y) > 8
                        ) {
                          clearLongPressTimer();
                        }
                      }}
                      onPointerUp={() => clearLongPressTimer()}
                      onPointerCancel={() => clearLongPressTimer()}
                      onClick={() => {
                        if (suppressNextClickIdRef.current === tool.id) {
                          suppressNextClickIdRef.current = null;
                          return;
                        }
                        onSelectTool(tool);
                        onClose();
                      }}
                      style={
                        {
                          '--tool-bg': isSelected
                            ? '#ea580c'
                            : isDarkTheme
                            ? '#201d1a'
                            : '#f4efe4',
                        } as React.CSSProperties
                      }
                      className={`w-full h-full px-2 py-2.5 rounded-xl flex flex-col items-center justify-between border text-center transition-colors cursor-pointer ${
                        isSelected
                          ? BTN_ACTIVE_FINTECH
                          : 'fintech-subcard hover:border-[#ea580c] text-[#121110] dark:text-[#f5f2eb]'
                      }`}
                    >
                      <span className="h-7 flex items-center justify-center shrink-0 mt-1">
                        {renderDrawingToolIcon(tool.id)}
                      </span>
                      <span className="h-[28px] w-full flex items-center justify-center">
                        <span className="text-[11px] font-semibold leading-[1.2] break-words line-clamp-2">
                          {tool.label}
                        </span>
                      </span>
                    </button>

                    <button
                      type="button"
                      id={`btn_fav_tool_${tool.id}`}
                      aria-label={isFavorite ? `Hapus ${tool.label} dari favorit` : `Simpan ${tool.label} ke favorit`}
                      aria-pressed={isFavorite}
                      title={isFavorite ? 'Hapus dari Favorit' : 'Simpan ke Favorit'}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        clearLongPressTimer();
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleFavoriteTool(tool.id);
                      }}
                      className="absolute top-1 left-1 z-10 w-6 h-6 rounded-md bg-transparent flex items-center justify-center cursor-pointer transition-all active:scale-90"
                    >
                      <Star
                        strokeWidth={1}
                        className={`w-3.5 h-3.5 transition-colors ${
                          isFavorite
                            ? isSelected
                              ? 'text-[#faf7ef] fill-[#faf7ef]'
                              : 'text-[#ea580c] fill-[#ea580c] dark:text-[#fb923c] dark:fill-[#fb923c]'
                            : isSelected
                              ? 'text-[#faf7ef]/75 hover:text-[#faf7ef]'
                              : 'text-[#716d66]/55 dark:text-[#a69e91]/50 hover:text-[#ea580c] dark:hover:text-[#fb923c]'
                        }`}
                      />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Floating Fintech Footer Toggle + Compact Orientation Symbol Buttons */}
        {favoriteToolIds.length > 0 && (
          <div
            className="pointer-events-none absolute bottom-0 inset-x-0 z-30 px-3 sm:px-4 pt-2 fintech-floating-footer select-none"
            style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom, 12px))' }}
          >
            <div
              className={`pointer-events-auto relative w-full h-[50px] pl-3.5 pr-2 sm:pl-4 sm:pr-2.5 rounded-full fintech-capsule flex items-center justify-between gap-2 text-[#121110] dark:text-[#f5f2eb] ${
                showFavoritesOnChart ? 'ring-1 ring-[#ea580c]/30' : ''
              }`}
            >
              <button
                type="button"
                id="btn_toggle_show_favorites_on_chart"
                role="switch"
                aria-checked={showFavoritesOnChart}
                onClick={handleToggleShowOnChart}
                className="flex-1 min-w-0 h-full flex items-center justify-between gap-2 cursor-pointer transition-opacity active:scale-[0.99] text-left"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Star
                    strokeWidth={1}
                    className={`w-4 h-4 shrink-0 ${
                      showFavoritesOnChart
                        ? 'text-[#ea580c] fill-[#ea580c]'
                        : 'text-[#ea580c]'
                    }`}
                  />
                  <span className="text-xs sm:text-[13px] font-bold tracking-tight truncate">
                    Tampilkan favorit di chart
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`hidden sm:inline text-[10px] font-mono-num font-bold uppercase tracking-wider ${
                      showFavoritesOnChart
                        ? 'text-[#ea580c]'
                        : 'text-[#716d66] dark:text-[#a69e91]'
                    }`}
                  >
                    {showFavoritesOnChart ? 'AKTIF' : 'MATI'}
                  </span>
                  <span
                    aria-hidden="true"
                    className={`w-9 h-5 rounded-full relative inline-flex items-center transition-colors ${
                      showFavoritesOnChart
                        ? 'bg-[#ea580c]'
                        : 'bg-[#ded6c5] dark:bg-[#302b26]'
                    }`}
                  >
                    <span
                      className={`w-3.5 h-3.5 rounded-full fintech-knob transition-transform ${
                        showFavoritesOnChart ? 'translate-x-[19px]' : 'translate-x-[3px]'
                      }`}
                    />
                  </span>
                </div>
              </button>

              <div className="w-px h-5 bg-[#ded6c5]/80 dark:bg-[#302b26] shrink-0" />

              <div
                className="flex items-center gap-0.5 p-0.5 rounded-full fintech-pill-inactive border shrink-0"
                role="group"
                aria-label="Orientasi toolbar favorit di chart"
              >
                <button
                  type="button"
                  id="btn_tools_fav_orient_horizontal"
                  title="Tampilan horizontal"
                  aria-label="Tampilan favorit horizontal"
                  aria-pressed={favoriteOrientation === 'horizontal'}
                  onClick={() => handleSelectFavoriteOrientation('horizontal')}
                  className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-colors active:scale-95 ${
                    favoriteOrientation === 'horizontal'
                      ? BTN_ACTIVE_FINTECH
                      : 'text-[#716d66] dark:text-[#a69e91] hover:text-[#121110] dark:hover:text-[#f5f2eb]'
                  }`}
                >
                  <svg
                    viewBox="0 0 16 16"
                    className="w-3.5 h-3.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <rect x="1.5" y="5" width="13" height="6" rx="1.8" />
                    <line x1="5" y1="7" x2="5" y2="9" />
                    <line x1="8" y1="7" x2="8" y2="9" />
                    <line x1="11" y1="7" x2="11" y2="9" />
                  </svg>
                </button>

                <button
                  type="button"
                  id="btn_tools_fav_orient_vertical"
                  title="Tampilan vertikal"
                  aria-label="Tampilan favorit vertikal"
                  aria-pressed={favoriteOrientation === 'vertical'}
                  onClick={() => handleSelectFavoriteOrientation('vertical')}
                  className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-colors active:scale-95 ${
                    favoriteOrientation === 'vertical'
                      ? BTN_ACTIVE_FINTECH
                      : 'text-[#716d66] dark:text-[#a69e91] hover:text-[#121110] dark:hover:text-[#f5f2eb]'
                  }`}
                >
                  <svg
                    viewBox="0 0 16 16"
                    className="w-3.5 h-3.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <rect x="5" y="1.5" width="6" height="13" rx="1.8" />
                    <line x1="7" y1="5" x2="9" y2="5" />
                    <line x1="7" y1="8" x2="9" y2="8" />
                    <line x1="7" y1="11" x2="9" y2="11" />
                  </svg>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Long-Press Favorite Action Prompt */}
        {favoritePromptTool && (() => {
          const isFav = favoriteSet.has(favoritePromptTool.id);
          return (
            <div
              onClick={() => setFavoritePromptTool(null)}
              className="absolute inset-0 z-30 bg-[#121110]/60 flex items-end sm:items-center justify-center p-4"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                style={
                  {
                    '--tool-bg': isDarkTheme ? '#201d1a' : '#f4efe4',
                  } as React.CSSProperties
                }
                className="w-full max-w-xs fintech-popover rounded-2xl p-4 space-y-3"
              >
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-lg fintech-subcard flex items-center justify-center shrink-0 text-[#121110] dark:text-[#f5f2eb]">
                    {renderDrawingToolIcon(favoritePromptTool.id)}
                  </div>
                  <div className="min-w-0 flex-1 text-left">
                    <span className="text-[9.5px] font-mono-num font-bold tracking-wider text-[#ea580c] uppercase block leading-none mb-0.5">
                      TOOLS FAVORIT
                    </span>
                    <p className="text-sm font-black text-[#121110] dark:text-[#f5f2eb] truncate">
                      {favoritePromptTool.label}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setFavoritePromptTool(null)}
                    className="flex-1 h-9 px-3 rounded-lg fintech-pill-inactive text-xs font-bold text-[#716d66] dark:text-[#a69e91] hover:text-[#121110] dark:hover:text-[#f5f2eb] cursor-pointer transition-colors"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      toggleFavoriteTool(favoritePromptTool.id);
                      setFavoritePromptTool(null);
                    }}
                    className={`flex-[1.5] h-9 px-3 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                      isFav
                        ? 'fintech-pill-inactive text-[#dc2626] dark:text-[#f87171]'
                        : BTN_PRIMARY_FINTECH
                    }`}
                  >
                    <Star className={`w-3.5 h-3.5 ${isFav ? '' : 'fill-current'}`} />
                    <span>{isFav ? 'Hapus dari Favorit' : 'Tambah ke Favorit'}</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
      </motion.div>
    </div>
  );
};
