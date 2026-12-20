import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Compass,
  Layers,
  Pause,
  Play,
  Settings,
  ShieldAlert,
  Target,
  TrendingUp,
} from 'lucide-react';
import { ChartSettings, SmcMtfSettings } from '../types';
import { IndicatorAnimatedChart, IndicatorPreviewId } from './IndicatorAnimatedChart';
import { INDICATOR_STRATEGY_GUIDES } from '../data/indicatorStrategyGuides';

export interface StrategyPageItemMeta {
  id: IndicatorPreviewId;
  title: string;
  subtitle: string;
  isActive: boolean;
  onToggle: () => void;
  onOpenSettings: () => void;
}

interface IndicatorStrategyPageProps {
  item: StrategyPageItemMeta;
  allItems: StrategyPageItemMeta[];
  onSelectIndicator: (id: IndicatorPreviewId) => void;
  onClose: () => void;
  chartSettings?: ChartSettings;
  smcSettings?: SmcMtfSettings;
}

const BLUEPRINT_CURVE_EASE = [0.16, 1, 0.3, 1] as const;

const getCursorTarget = (
  indicatorId: IndicatorPreviewId,
  activeStep: number,
  bull: string,
  bear: string,
  accent: string
): { x: number; y: number; color: string } => {
  switch (indicatorId) {
    case 'ob':
      return [
        { x: 118, y: 24, color: accent },
        { x: 74, y: 72, color: accent },
        { x: 168, y: 67, color: bull },
        { x: 256, y: 16, color: bull },
      ][activeStep] || { x: 168, y: 67, color: bull };
    case 'liq':
      return [
        { x: 106, y: 30, color: accent },
        { x: 166, y: 14, color: bear },
        { x: 196, y: 46, color: bear },
        { x: 250, y: 80, color: bear },
      ][activeStep] || { x: 166, y: 14, color: bear };
    case 'fvg':
      return [
        { x: 96, y: 26, color: bull },
        { x: 124, y: 55, color: bull },
        { x: 168, y: 55, color: accent },
        { x: 254, y: 16, color: bull },
      ][activeStep] || { x: 168, y: 55, color: accent };
    case 'fib':
      return [
        { x: 108, y: 18, color: bull },
        { x: 138, y: 48, color: bull },
        { x: 168, y: 66, color: accent },
        { x: 224, y: 14, color: bull },
      ][activeStep] || { x: 168, y: 66, color: accent };
    case 'tl':
      return [
        { x: 84, y: 61, color: accent },
        { x: 148, y: 43, color: accent },
        { x: 188, y: 18, color: bull },
        { x: 214, y: 58, color: bear },
      ][activeStep] || { x: 148, y: 43, color: accent };
    case 'sr':
      return [
        { x: 58, y: 48, color: bear },
        { x: 164, y: 18, color: bull },
        { x: 204, y: 44, color: accent },
        { x: 256, y: 14, color: bull },
      ][activeStep] || { x: 204, y: 44, color: accent };
    case 'ocl':
      return [
        { x: 56, y: 64, color: accent },
        { x: 116, y: 22, color: bull },
        { x: 190, y: 64, color: accent },
        { x: 254, y: 18, color: bull },
      ][activeStep] || { x: 190, y: 64, color: accent };
    case 'daily_bias':
      return [
        { x: 24, y: 54, color: accent },
        { x: 106, y: 80, color: bear },
        { x: 146, y: 50, color: bull },
        { x: 222, y: 18, color: bull },
      ][activeStep] || { x: 146, y: 50, color: bull };
    case 'kramat':
      return [
        { x: 66, y: 56, color: accent },
        { x: 104, y: 68, color: accent },
        { x: 154, y: 44, color: bull },
        { x: 254, y: 16, color: bull },
      ][activeStep] || { x: 154, y: 44, color: bull };
    case 'vp':
      return [
        { x: 122, y: 61.5, color: accent },
        { x: 146, y: 28, color: bull },
        { x: 184, y: 61, color: accent },
        { x: 252, y: 20, color: bull },
      ][activeStep] || { x: 184, y: 61, color: accent };
    case 'obos':
      return [
        { x: 76, y: 18, color: bear },
        { x: 184, y: 80, color: bull },
        { x: 184, y: 80, color: accent },
        { x: 246, y: 48, color: bull },
      ][activeStep] || { x: 184, y: 80, color: accent };
    case 'butterfly':
      return [
        { x: 144, y: 68, color: bear },
        { x: 188, y: 20, color: bear },
        { x: 188, y: 20, color: accent },
        { x: 230, y: 72, color: bull },
      ][activeStep] || { x: 188, y: 20, color: bear };
    case 'session':
      return [
        { x: 76, y: 68, color: bull },
        { x: 102, y: 80, color: bear },
        { x: 176, y: 48, color: accent },
        { x: 246, y: 18, color: bull },
      ][activeStep] || { x: 102, y: 80, color: bear };
    case 'candle_patterns':
      return [
        { x: 96, y: 82, color: bull },
        { x: 142, y: 40, color: bull },
        { x: 190, y: 36, color: accent },
        { x: 222, y: 15, color: bull },
      ][activeStep] || { x: 142, y: 40, color: bull };
    case 'bbma':
      return [
        { x: 54, y: 84, color: bull },
        { x: 152, y: 44, color: accent },
        { x: 184, y: 56, color: bull },
        { x: 242, y: 18, color: bull },
      ][activeStep] || { x: 152, y: 44, color: accent };
    case 'ma':
      return [
        { x: 66, y: 54, color: accent },
        { x: 104, y: 61, color: accent },
        { x: 172, y: 44, color: bull },
        { x: 224, y: 16, color: bull },
      ][activeStep] || { x: 172, y: 44, color: bull };
    case 'rally_smc':
      return [
        { x: 72, y: 64, color: accent },
        { x: 148, y: 62, color: accent },
        { x: 164, y: 68, color: bull },
        { x: 248, y: 20, color: bull },
      ][activeStep] || { x: 164, y: 68, color: bull };
    case 'market_structure':
      return [
        { x: 88, y: 40, color: bull },
        { x: 152, y: 58, color: bear },
        { x: 196, y: 36, color: bull },
        { x: 246, y: 18, color: bull },
      ][activeStep] || { x: 196, y: 36, color: bull };
  }
};

export const StrategyBlueprintSvg: React.FC<{
  indicatorId: IndicatorPreviewId;
  activeStep: number;
  prefersReducedMotion?: boolean;
}> = ({ indicatorId, activeStep, prefersReducedMotion = false }) => {
  const uid = useId().replace(/:/g, '');
  const gridPatternId = `bp-grid-${uid}`;
  const bullGradId = `bp-bull-${uid}`;
  const bearGradId = `bp-bear-${uid}`;

  const bull = '#089981';
  const bear = '#e11d48';
  const accent = '#ea580c';
  const subtle = 'rgba(120, 113, 108, 0.5)';

  const cursor = getCursorTarget(indicatorId, activeStep, bull, bear, accent);

  const renderScenario = () => {
    switch (indicatorId) {
      case 'ob':
        return (
          <>
            <line x1="16" y1="74" x2="108" y2="74" stroke={subtle} strokeWidth="1" strokeDasharray="3 3" />
            <text x="18" y="84" fontSize="7" fontWeight="700" fill="currentColor" opacity="0.58" fontFamily="monospace">SSL</text>
            <motion.rect
              x="64"
              y="60"
              width="174"
              height="16"
              rx="2"
              fill={bull}
              animate={{
                fillOpacity: activeStep === 1 ? 0.28 : activeStep === 2 ? 0.22 : 0.12,
                strokeOpacity: activeStep >= 1 ? 0.85 : 0.35,
              }}
              transition={{ duration: 0.35 }}
              stroke={bull}
              strokeWidth="1"
            />
            <line x1="64" y1="68" x2="238" y2="68" stroke={bull} strokeWidth="0.8" strokeDasharray="2 2" opacity="0.7" />
            <text x="70" y="71" fontSize="6.8" fontWeight="700" fill={bull} fontFamily="monospace">OB + 50% MT</text>
            <motion.path
              d="M 18 52 L 50 70 L 74 78 L 118 24 L 168 67 L 256 16"
              fill="none"
              stroke={activeStep >= 2 ? bull : accent}
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={{ pathLength: 0.2 }}
              animate={{ pathLength: activeStep === 0 ? 0.56 : activeStep === 1 ? 0.68 : activeStep === 2 ? 0.84 : 1 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.68, ease: BLUEPRINT_CURVE_EASE }}
            />
          </>
        );
      case 'liq':
        return (
          <>
            <line x1="20" y1="30" x2="192" y2="30" stroke={accent} strokeWidth="1.2" strokeDasharray="4 3" />
            <text x="22" y="23" fontSize="7.2" fontWeight="700" fill={accent} fontFamily="monospace">BSL (EQH)</text>
            <line x1="20" y1="80" x2="266" y2="80" stroke={bull} strokeWidth="1" strokeDasharray="3 3" opacity="0.75" />
            <text x="22" y="91" fontSize="7.2" fontWeight="700" fill={bull} fontFamily="monospace">TARGET SSL</text>
            <motion.path
              d="M 20 56 L 46 30 L 74 52 L 106 30 L 134 48 L 166 14 L 196 46 L 250 80"
              fill="none"
              stroke={activeStep >= 2 ? bear : accent}
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={{ pathLength: 0.2 }}
              animate={{ pathLength: activeStep === 0 ? 0.56 : activeStep === 1 ? 0.72 : activeStep === 2 ? 0.85 : 1 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.68, ease: BLUEPRINT_CURVE_EASE }}
            />
            {activeStep >= 1 && (
              <motion.g initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.25 }}>
                <circle cx="166" cy="14" r="7.5" fill={bear} fillOpacity="0.16" stroke={bear} strokeWidth="1" />
                <text x="177" y="16" fontSize="7" fontWeight="700" fill={bear} fontFamily="monospace">SWEEP!</text>
              </motion.g>
            )}
          </>
        );
      case 'fvg':
        return (
          <>
            <motion.rect
              x="70"
              y="44"
              width="162"
              height="22"
              rx="2"
              fill={bull}
              animate={{ fillOpacity: activeStep === 1 || activeStep === 2 ? 0.24 : 0.12 }}
              transition={{ duration: 0.35 }}
              stroke={bull}
              strokeWidth="1"
            />
            <line x1="70" y1="55" x2="232" y2="55" stroke={accent} strokeWidth="1" strokeDasharray="3 2" />
            <text x="75" y="52" fontSize="7" fontWeight="700" fill={bull} fontFamily="monospace">BISI · 50% CE</text>
            <motion.path
              d="M 22 76 L 56 66 L 96 26 L 136 32 L 168 55 L 254 16"
              fill="none"
              stroke={bull}
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={{ pathLength: 0.2 }}
              animate={{ pathLength: activeStep === 0 ? 0.48 : activeStep === 1 ? 0.65 : activeStep === 2 ? 0.8 : 1 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.68, ease: BLUEPRINT_CURVE_EASE }}
            />
          </>
        );
      case 'fib':
        return (
          <>
            {[
              { y: 18, lbl: '0.0', col: subtle, dash: '' },
              { y: 48, lbl: '0.5 EQ', col: accent, dash: '3 2' },
              { y: 66, lbl: '0.705 OTE', col: bull, dash: '' },
              { y: 82, lbl: '1.0', col: subtle, dash: '' },
            ].map((lv) => (
              <g key={lv.lbl}>
                <line x1="34" y1={lv.y} x2="234" y2={lv.y} stroke={lv.col} strokeWidth="0.95" strokeDasharray={lv.dash} />
                <text x="240" y={lv.y + 2.5} fontSize="7" fontWeight="700" fill={lv.col} fontFamily="monospace">{lv.lbl}</text>
              </g>
            ))}
            <motion.rect
              x="34"
              y="56"
              width="200"
              height="18"
              rx="1.5"
              fill={bull}
              animate={{ fillOpacity: activeStep === 2 ? 0.22 : 0.1 }}
              transition={{ duration: 0.35 }}
            />
            <motion.path
              d="M 24 82 L 108 18 L 168 66 L 224 14"
              fill="none"
              stroke={bull}
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={{ pathLength: 0.2 }}
              animate={{ pathLength: activeStep === 0 ? 0.45 : activeStep === 1 ? 0.65 : activeStep === 2 ? 0.78 : 1 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.68, ease: BLUEPRINT_CURVE_EASE }}
            />
          </>
        );
      case 'tl':
        return (
          <>
            <line x1="22" y1="78" x2="218" y2="24" stroke={bull} strokeWidth="1.5" />
            <line x1="22" y1="88" x2="218" y2="34" stroke={subtle} strokeWidth="0.9" strokeDasharray="3 3" />
            <text x="96" y="33" fontSize="7.2" fontWeight="700" fill={bull} fontFamily="monospace">TRENDLINE 28°</text>
            <motion.path
              d="M 22 78 L 56 50 L 84 61 L 122 30 L 148 43 L 188 18 L 214 58 L 260 82"
              fill="none"
              stroke={activeStep === 3 ? bear : bull}
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={{ pathLength: 0.2 }}
              animate={{ pathLength: activeStep === 0 ? 0.42 : activeStep === 1 ? 0.66 : activeStep === 2 ? 0.82 : 1 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.68, ease: BLUEPRINT_CURVE_EASE }}
            />
          </>
        );
      case 'sr':
        return (
          <>
            <motion.rect
              x="18"
              y="42"
              width="254"
              height="14"
              rx="2"
              fill={activeStep >= 2 ? bull : bear}
              animate={{ fillOpacity: activeStep >= 2 ? 0.2 : 0.14 }}
              transition={{ duration: 0.35 }}
              stroke={activeStep >= 2 ? bull : bear}
              strokeWidth="0.9"
            />
            <text x="24" y="51.5" fontSize="7" fontWeight="700" fill={activeStep >= 2 ? bull : bear} fontFamily="monospace">
              {activeStep >= 2 ? 'RES -> SUP FLIP' : 'RESISTANCE ZONE'}
            </text>
            <motion.path
              d="M 22 82 L 58 48 L 88 72 L 120 48 L 164 18 L 204 44 L 256 14"
              fill="none"
              stroke={bull}
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={{ pathLength: 0.2 }}
              animate={{ pathLength: activeStep === 0 ? 0.44 : activeStep === 1 ? 0.68 : activeStep === 2 ? 0.84 : 1 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.68, ease: BLUEPRINT_CURVE_EASE }}
            />
          </>
        );
      case 'ocl':
        return (
          <>
            <line x1="56" y1="64" x2="262" y2="64" stroke={bull} strokeWidth="1.25" strokeDasharray={activeStep === 3 ? '4 3' : ''} />
            <circle cx="56" cy="64" r="3" fill={bull} />
            <text x="196" y="77" fontSize="7.2" fontWeight="700" fill={bull} fontFamily="monospace">
              {activeStep < 3 ? 'OCL · FRESH' : 'OCL · USED'}
            </text>
            <motion.path
              d="M 24 38 L 56 64 L 116 22 L 154 44 L 190 64 L 254 18"
              fill="none"
              stroke={bull}
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={{ pathLength: 0.2 }}
              animate={{ pathLength: activeStep === 0 ? 0.35 : activeStep === 1 ? 0.6 : activeStep === 2 ? 0.8 : 1 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.68, ease: BLUEPRINT_CURVE_EASE }}
            />
          </>
        );
      case 'daily_bias':
        return (
          <>
            <line x1="18" y1="20" x2="236" y2="20" stroke={bear} strokeWidth="0.9" strokeDasharray="3 3" />
            <text x="206" y="15.5" fontSize="7" fontWeight="700" fill={bear} fontFamily="monospace">PDH</text>
            <line x1="18" y1="54" x2="236" y2="54" stroke={accent} strokeWidth="1" strokeDasharray="3 2" />
            <text x="196" y="49.5" fontSize="7" fontWeight="700" fill={accent} fontFamily="monospace">D.OPEN</text>
            <line x1="18" y1="74" x2="236" y2="74" stroke={bull} strokeWidth="0.9" strokeDasharray="3 3" />
            <text x="206" y="85" fontSize="7" fontWeight="700" fill={bull} fontFamily="monospace">PDL</text>
            <rect x="252" y="22" width="12" height="32" rx="1.5" fill={bull} fillOpacity="0.82" />
            <line x1="258" y1="14" x2="258" y2="80" stroke={bull} strokeWidth="1.4" />
            <motion.path
              d="M 24 54 L 68 58 L 106 80 L 146 50 L 222 18"
              fill="none"
              stroke={bull}
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={{ pathLength: 0.2 }}
              animate={{ pathLength: activeStep === 0 ? 0.3 : activeStep === 1 ? 0.62 : activeStep === 2 ? 0.8 : 1 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.68, ease: BLUEPRINT_CURVE_EASE }}
            />
          </>
        );
      case 'kramat':
        return (
          <>
            <path d="M 18 46 L 104 68 L 104 54 L 18 28 Z" fill={`url(#${bearGradId})`} />
            <path d="M 104 72 L 266 24 L 266 40 L 104 78 Z" fill={`url(#${bullGradId})`} />
            <line x1="18" y1="28" x2="104" y2="54" stroke={bear} strokeWidth="1.3" />
            <line x1="104" y1="78" x2="266" y2="40" stroke={bull} strokeWidth="1.4" />
            <motion.path
              d="M 20 44 L 66 56 L 104 68 L 154 44 L 204 34 L 254 16"
              fill="none"
              stroke={activeStep >= 2 ? bull : bear}
              strokeWidth="2.1"
              strokeLinecap="round"
              initial={{ pathLength: 0.2 }}
              animate={{ pathLength: activeStep === 0 ? 0.35 : activeStep === 1 ? 0.56 : activeStep === 2 ? 0.78 : 1 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.68, ease: BLUEPRINT_CURVE_EASE }}
            />
          </>
        );
      case 'vp':
        return (
          <>
            {[
              { y: 18, w: 32, poc: false },
              { y: 31, w: 50, poc: false },
              { y: 44, w: 68, poc: false },
              { y: 57, w: 102, poc: true },
              { y: 70, w: 46, poc: false },
            ].map((row) => (
              <rect
                key={row.y}
                x="20"
                y={row.y}
                width={row.w}
                height="9"
                rx="1.5"
                fill={row.poc ? accent : bull}
                fillOpacity={row.poc ? 0.45 : 0.25}
              />
            ))}
            <line x1="20" y1="61.5" x2="268" y2="61.5" stroke={accent} strokeWidth="1.2" />
            <text x="248" y="55" fontSize="7.2" fontWeight="700" fill={accent} fontFamily="monospace">POC</text>
            <motion.path
              d="M 96 74 L 146 28 L 184 61 L 252 20"
              fill="none"
              stroke={bull}
              strokeWidth="2.1"
              strokeLinecap="round"
              initial={{ pathLength: 0.2 }}
              animate={{ pathLength: activeStep === 0 ? 0.38 : activeStep === 1 ? 0.6 : activeStep === 2 ? 0.8 : 1 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.68, ease: BLUEPRINT_CURVE_EASE }}
            />
          </>
        );
      case 'obos':
        return (
          <>
            <path d="M 18 24 Q 130 16 232 26" fill="none" stroke={bear} strokeWidth="1.15" />
            <path d="M 18 50 Q 130 46 232 50" fill="none" stroke={subtle} strokeWidth="0.9" strokeDasharray="3 3" />
            <path d="M 18 76 Q 130 74 232 76" fill="none" stroke={bull} strokeWidth="1.15" />
            <text x="238" y="28" fontSize="7" fontWeight="700" fill={bear} fontFamily="monospace">OB · SELL</text>
            <text x="238" y="78" fontSize="7" fontWeight="700" fill={bull} fontFamily="monospace">OS · BUY</text>
            <motion.path
              d="M 22 50 L 76 18 L 130 50 L 184 80 L 246 48"
              fill="none"
              stroke={accent}
              strokeWidth="2.1"
              strokeLinecap="round"
              initial={{ pathLength: 0.2 }}
              animate={{ pathLength: activeStep === 0 ? 0.35 : activeStep === 1 ? 0.62 : activeStep === 2 ? 0.82 : 1 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.68, ease: BLUEPRINT_CURVE_EASE }}
            />
            <circle cx="76" cy="18" r="3.4" fill={bear} />
            <circle cx="184" cy="80" r="3.4" fill={bull} />
          </>
        );
      case 'butterfly':
        return (
          <>
            <polygon points="22,28 72,76 110,46" fill={`url(#${bearGradId})`} />
            <polygon points="110,46 144,68 188,20" fill={`url(#${bearGradId})`} />
            <rect x="172" y="15" width="46" height="12" rx="2" fill={bear} fillOpacity="0.2" stroke={bear} strokeWidth="0.8" />
            <text x="195" y="23.5" textAnchor="middle" fontSize="6.8" fontWeight="700" fill={bear} fontFamily="monospace">PRZ (D)</text>
            <line x1="176" y1="54" x2="268" y2="54" stroke={bull} strokeWidth="0.95" strokeDasharray="3 3" />
            <line x1="176" y1="74" x2="268" y2="74" stroke={bull} strokeWidth="0.95" strokeDasharray="3 3" />
            <text x="248" y="50" fontSize="7" fontWeight="700" fill={bull} fontFamily="monospace">TP1</text>
            <text x="248" y="70" fontSize="7" fontWeight="700" fill={bull} fontFamily="monospace">TP2</text>
            <motion.path
              d="M 22 28 L 72 76 L 110 46 L 144 68 L 188 20 L 230 72"
              fill="none"
              stroke={bear}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={{ pathLength: 0.2 }}
              animate={{ pathLength: activeStep === 0 ? 0.56 : activeStep === 1 ? 0.78 : activeStep === 2 ? 0.85 : 1 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.68, ease: BLUEPRINT_CURVE_EASE }}
            />
          </>
        );
      case 'session':
        return (
          <>
            <rect x="16" y="44" width="66" height="34" rx="2" fill={bull} fillOpacity={activeStep === 0 ? 0.22 : 0.1} />
            <text x="22" y="54" fontSize="6.8" fontWeight="700" fill={bull} fontFamily="monospace">ASIA</text>
            <rect x="86" y="24" width="84" height="58" rx="2" fill={accent} fillOpacity={activeStep === 1 ? 0.2 : 0.08} />
            <text x="92" y="34" fontSize="6.8" fontWeight="700" fill={accent} fontFamily="monospace">LONDON</text>
            <rect x="174" y="14" width="96" height="54" rx="2" fill="#3b82f6" fillOpacity={activeStep >= 2 ? 0.2 : 0.08} />
            <text x="180" y="24" fontSize="6.8" fontWeight="700" fill="#3b82f6" fontFamily="monospace">NY AM</text>
            <motion.path
              d="M 20 62 L 46 50 L 76 68 L 102 80 L 144 38 L 176 48 L 246 18"
              fill="none"
              stroke={bull}
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={{ pathLength: 0.2 }}
              animate={{ pathLength: activeStep === 0 ? 0.35 : activeStep === 1 ? 0.65 : activeStep === 2 ? 0.88 : 1 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.68, ease: BLUEPRINT_CURVE_EASE }}
            />
          </>
        );
      case 'candle_patterns':
        return (
          <>
            <rect x="18" y="60" width="256" height="24" rx="2" fill={bull} fillOpacity={activeStep === 0 ? 0.16 : 0.08} />
            <text x="24" y="79" fontSize="6.5" fontWeight="700" fill={bull} fontFamily="monospace">DISCOUNT POI / OB</text>
            <line x1="44" y1="22" x2="44" y2="54" stroke={bear} strokeWidth="1.2" />
            <rect x="40" y="28" width="8" height="20" rx="1" fill={bear} />
            <line x1="68" y1="36" x2="68" y2="66" stroke={bear} strokeWidth="1.2" />
            <rect x="64" y="42" width="8" height="18" rx="1" fill={bear} />
            <line x1="96" y1="54" x2="96" y2="84" stroke={bull} strokeWidth="1.4" />
            <rect x="92" y="55" width="8" height="7" rx="1" fill={bull} />
            <text x="96" y="95" fontSize="6.5" fontWeight="800" fill={bull} textAnchor="middle" fontFamily="monospace">HMR A+</text>
            <line x1="128" y1="50" x2="128" y2="66" stroke={bear} strokeWidth="1.1" />
            <rect x="124" y="53" width="8" height="9" rx="1" fill={bear} />
            <line x1="142" y1="36" x2="142" y2="65" stroke={bull} strokeWidth="1.4" />
            <rect x="137" y="40" width="10" height="23" rx="1" fill={bull} />
            <rect x="121" y="34" width="29" height="33" rx="2" fill="none" stroke={bull} strokeWidth="0.9" strokeDasharray="2.5 2" />
            <text x="136" y="77" fontSize="6.5" fontWeight="800" fill={bull} textAnchor="middle" fontFamily="monospace">BE + SWP</text>
            <line x1="176" y1="24" x2="176" y2="48" stroke={bull} strokeWidth="1.3" />
            <rect x="172" y="28" width="8" height="16" rx="1" fill={bull} />
            <line x1="190" y1="31" x2="190" y2="42" stroke={accent} strokeWidth="1.2" />
            <rect x="186" y="33" width="8" height="7" rx="1" fill={accent} />
            <rect x="169" y="24" width="28" height="24" rx="1.5" fill="none" stroke={accent} strokeWidth="0.9" strokeDasharray="2 2" />
            <text x="183" y="19" fontSize="6.5" fontWeight="700" fill={accent} textAnchor="middle" fontFamily="monospace">IB</text>
            <line x1="222" y1="12" x2="222" y2="38" stroke={bull} strokeWidth="1.3" />
            <rect x="217" y="13" width="10" height="24" rx="1" fill={bull} />
            <text x="222" y="48" fontSize="6.5" fontWeight="800" fill={bull} textAnchor="middle" fontFamily="monospace">MRB</text>
          </>
        );
      case 'bbma':
        return (
          <>
            <path d="M 16 26 Q 124 18 232 14" fill="none" stroke="#2563eb" strokeWidth="1.15" />
            <path d="M 16 54 Q 124 50 232 41" fill="none" stroke={subtle} strokeWidth="0.9" strokeDasharray="3 2" />
            <path d="M 16 82 Q 124 78 232 67" fill="none" stroke="#2563eb" strokeWidth="1.15" />
            <path d="M 16 64 Q 128 60 232 47" fill="none" stroke="#059669" strokeWidth="1.5" />
            <text x="238" y="17" fontSize="6.5" fontWeight="700" fill="#2563eb" fontFamily="monospace">TOP BB</text>
            <text x="238" y="49" fontSize="6.5" fontWeight="700" fill="#059669" fontFamily="monospace">EMA 50</text>
            <text x="238" y="69" fontSize="6.5" fontWeight="700" fill="#2563eb" fontFamily="monospace">LOW BB</text>
            <path d="M 16 74 Q 116 72 232 54" fill="none" stroke="#c026d3" strokeWidth="1" />
            <motion.path
              d="M 24 62 L 54 84 L 84 74 L 112 79 L 152 44 L 184 56 L 232 18"
              fill="none"
              stroke={bull}
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={{ pathLength: 0.2 }}
              animate={{ pathLength: activeStep === 0 ? 0.42 : activeStep === 1 ? 0.68 : activeStep === 2 ? 0.84 : 1 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.68, ease: BLUEPRINT_CURVE_EASE }}
            />
            <text x="54" y="95" fontSize="6.5" fontWeight="700" fill={bull} textAnchor="middle" fontFamily="monospace">EXT</text>
            <text x="112" y="91" fontSize="6.5" fontWeight="700" fill={bull} textAnchor="middle" fontFamily="monospace">MHV</text>
            <text x="152" y="38" fontSize="6.5" fontWeight="700" fill={accent} textAnchor="middle" fontFamily="monospace">CSAK</text>
            <text x="184" y="67" fontSize="6.5" fontWeight="700" fill={bull} textAnchor="middle" fontFamily="monospace">RE·ZL</text>
            <text x="230" y="11" fontSize="6.5" fontWeight="700" fill={bull} textAnchor="middle" fontFamily="monospace">CSM</text>
          </>
        );
      case 'ma':
        return (
          <>
            {/* Multi-TF Moving Average curves ending cleanly at x=228 so right labels never overlap */}
            <path d="M 16 82 Q 124 71 228 53" fill="none" stroke={subtle} strokeWidth="1.25" strokeDasharray="3.5 2.5" />
            <path d="M 16 75 Q 116 57 228 33" fill="none" stroke={bull} strokeWidth="1.5" />
            <path d="M 16 68 Q 84 49 148 42 T 228 15" fill="none" stroke={accent} strokeWidth="1.7" />
            {/* Dedicated right-margin label gutter with clean connector ticks */}
            <line x1="230" y1="15" x2="236" y2="15" stroke={accent} strokeWidth="0.9" opacity="0.7" />
            <text x="239" y="17.5" fontSize="6.8" fontWeight="700" fill={accent} fontFamily="monospace">EMA 20</text>
            <line x1="230" y1="33" x2="236" y2="33" stroke={bull} strokeWidth="0.9" opacity="0.7" />
            <text x="239" y="35.5" fontSize="6.8" fontWeight="700" fill={bull} fontFamily="monospace">HMA 50</text>
            <line x1="230" y1="53" x2="236" y2="53" stroke={subtle} strokeWidth="0.9" opacity="0.7" />
            <text x="239" y="55.5" fontSize="6.8" fontWeight="700" fill={subtle} fontFamily="monospace">SMA 200 H1</text>
            {/* Dynamic price pullback & crossover */}
            <motion.path
              d="M 22 72 L 66 54 L 104 61 L 146 37 L 172 44 L 224 16"
              fill="none"
              stroke={bull}
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={{ pathLength: 0.2 }}
              animate={{ pathLength: activeStep === 0 ? 0.36 : activeStep === 1 ? 0.62 : activeStep === 2 ? 0.84 : 1 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.68, ease: BLUEPRINT_CURVE_EASE }}
            />
            <text x="104" y="74" fontSize="6.5" fontWeight="700" fill={accent} textAnchor="middle" fontFamily="monospace">CROSS</text>
            <text x="172" y="57" fontSize="6.5" fontWeight="700" fill={bull} textAnchor="middle" fontFamily="monospace">RETEST MA</text>
          </>
        );
      case 'rally_smc':
        return (
          <>
            <rect x="30" y="56" width="180" height="18" rx="2" fill={accent} fillOpacity={activeStep === 1 ? 0.22 : 0.12} stroke={accent} strokeWidth="0.8" />
            <text x="120" y="68" textAnchor="middle" fontSize="6.5" fontWeight="700" fill={accent} fontFamily="monospace">OTE 0.618–0.786</text>
            <line x1="88" y1="22" x2="262" y2="22" stroke={bear} strokeWidth="1.1" strokeDasharray="3 2.5" />
            <text x="234" y="18" fontSize="6.5" fontWeight="700" fill={bear} fontFamily="monospace">BSL TARGET</text>
            <path d="M 18 76 Q 130 62 256 36" fill="none" stroke="#2196F3" strokeWidth="1.35" />
            <path d="M 18 84 Q 132 74 256 54" fill="none" stroke="#FF9800" strokeWidth="1.25" />
            <motion.path
              d="M 20 74 L 56 78 L 106 28 L 164 68 L 248 20"
              fill="none"
              stroke={bull}
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={{ pathLength: 0.2 }}
              animate={{ pathLength: activeStep === 0 ? 0.35 : activeStep === 1 ? 0.65 : activeStep === 2 ? 0.8 : 1 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.68, ease: BLUEPRINT_CURVE_EASE }}
            />
            <circle cx="164" cy="68" r="3.4" fill={bull} />
            <text x="164" y="82" textAnchor="middle" fontSize="6.5" fontWeight="700" fill={bull} fontFamily="monospace">BUY POI + STOCH</text>
          </>
        );
      case 'market_structure':
        return (
          <>
            <line x1="68" y1="40" x2="128" y2="40" stroke={bull} strokeWidth="1.2" />
            <text x="98" y="36" textAnchor="middle" fontSize="6.5" fontWeight="700" fill={bull} fontFamily="monospace">BOS</text>
            <line x1="126" y1="58" x2="174" y2="58" stroke={bear} strokeWidth="1.15" strokeDasharray="3 2" />
            <text x="150" y="67" textAnchor="middle" fontSize="6.5" fontWeight="700" fill={bear} fontFamily="monospace">CHoCH</text>
            <line x1="168" y1="36" x2="232" y2="36" stroke={bull} strokeWidth="1.2" />
            <text x="200" y="32" textAnchor="middle" fontSize="6.5" fontWeight="700" fill={bull} fontFamily="monospace">BOS</text>
            <motion.path
              d="M 20 76 L 68 40 L 96 62 L 128 28 L 154 70 L 182 42 L 210 56 L 248 18"
              fill="none"
              stroke={bull}
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={{ pathLength: 0.2 }}
              animate={{ pathLength: activeStep === 0 ? 0.35 : activeStep === 1 ? 0.6 : activeStep === 2 ? 0.82 : 1 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.68, ease: BLUEPRINT_CURVE_EASE }}
            />
            <text x="68" y="34" textAnchor="middle" fontSize="6" fontWeight="700" fill={bull} fontFamily="monospace">HH</text>
            <text x="96" y="72" textAnchor="middle" fontSize="6" fontWeight="700" fill={bull} fontFamily="monospace">HL</text>
            <text x="154" y="80" textAnchor="middle" fontSize="6" fontWeight="700" fill={bear} fontFamily="monospace">LL</text>
            <text x="248" y="13" textAnchor="middle" fontSize="6" fontWeight="700" fill={bull} fontFamily="monospace">HH</text>
          </>
        );
    }
  };

  return (
    <div className="relative rounded-xl border border-[#ded6c5] dark:border-[#2c2823] bg-[#f6f2e9] dark:bg-[#0f0e0d] px-3 py-2.5 overflow-hidden">
      <div className="flex items-center justify-between mb-1.5 px-0.5">
        <span className="text-[9.5px] font-mono-num font-bold uppercase tracking-wider text-[#716d66] dark:text-[#9c9487]">
          BLUEPRINT STEP {String(activeStep + 1).padStart(2, '0')} / 04
        </span>
        <span className="text-[9.5px] font-mono-num font-semibold text-[#ea580c] dark:text-[#fb923c]">
          PRICE ACTION SIMULATOR
        </span>
      </div>
      <svg
        viewBox="0 0 300 100"
        className="w-full h-[112px] sm:h-[132px] text-[#121110] dark:text-[#f5f2eb] overflow-visible"
        aria-hidden="true"
      >
        <defs>
          <pattern id={gridPatternId} width="20" height="20" patternUnits="userSpaceOnUse">
            <path d="M 20 0 L 0 0 0 20" fill="none" stroke="currentColor" strokeOpacity="0.06" strokeWidth="0.7" />
          </pattern>
          <linearGradient id={bullGradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={bull} stopOpacity="0.24" />
            <stop offset="100%" stopColor={bull} stopOpacity="0.04" />
          </linearGradient>
          <linearGradient id={bearGradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={bear} stopOpacity="0.22" />
            <stop offset="100%" stopColor={bear} stopOpacity="0.04" />
          </linearGradient>
        </defs>

        <rect x="0" y="0" width="300" height="100" rx="4" fill={`url(#${gridPatternId})`} />

        {renderScenario()}

        {/* Subtle vertical crosshair projection line tracking active step */}
        <motion.line
          y1="6"
          y2="94"
          stroke={cursor.color}
          strokeWidth="0.8"
          strokeDasharray="2.5 2.5"
          animate={{ x1: cursor.x, x2: cursor.x, opacity: 0.35 }}
          transition={
            prefersReducedMotion
              ? { duration: 0 }
              : { type: 'spring', stiffness: 250, damping: 26 }
          }
        />

        {/* Breathing outer halo */}
        <motion.circle
          r="9"
          fill={cursor.color}
          animate={
            prefersReducedMotion
              ? { cx: cursor.x, cy: cursor.y, opacity: 0.16, scale: 1 }
              : {
                  cx: cursor.x,
                  cy: cursor.y,
                  scale: [1, 1.45, 1],
                  opacity: [0.28, 0.08, 0.28],
                }
          }
          transition={{
            cx: prefersReducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 250, damping: 24 },
            cy: prefersReducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 250, damping: 24 },
            scale: { duration: 1.8, repeat: Infinity, ease: 'easeInOut' },
            opacity: { duration: 1.8, repeat: Infinity, ease: 'easeInOut' },
          }}
        />

        {/* Crisp gliding focal dot */}
        <motion.circle
          r="4.2"
          fill={cursor.color}
          stroke="#faf7ef"
          strokeWidth="1.5"
          animate={{ cx: cursor.x, cy: cursor.y }}
          transition={
            prefersReducedMotion
              ? { duration: 0 }
              : { type: 'spring', stiffness: 250, damping: 24 }
          }
        />
      </svg>
    </div>
  );
};

type StrategyPageTab = 'ringkas' | 'jenis' | 'alur' | 'tips';

const STRATEGY_TABS: Array<{ id: StrategyPageTab; label: string }> = [
  { id: 'ringkas', label: 'Ringkas' },
  { id: 'jenis', label: 'Jenis' },
  { id: 'alur', label: 'Alur' },
  { id: 'tips', label: 'Tips Pro' },
];

export const IndicatorStrategyPage: React.FC<IndicatorStrategyPageProps> = ({
  item,
  allItems,
  onSelectIndicator,
  onClose,
  chartSettings,
  smcSettings,
}) => {
  const guide = INDICATOR_STRATEGY_GUIDES[item.id];
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [activeTab, setActiveTab] = useState<StrategyPageTab>('ringkas');
  const [activeStep, setActiveStep] = useState(0);
  const [isAutoPlaying, setIsAutoPlaying] = useState(true);

  const prefersReducedMotion = useMemo(
    () =>
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches),
    []
  );

  // Handle Escape key on the dedicated page so it returns to the indicator list
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [onClose]);

  // Reset tab, step & scroll to top whenever indicator changes
  useEffect(() => {
    setActiveTab('ringkas');
    setActiveStep(0);
    setIsAutoPlaying(true);
    scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [item.id]);

  // Auto-cycle 4 execution steps
  useEffect(() => {
    if (!isAutoPlaying || prefersReducedMotion || activeTab !== 'alur') return;
    const timer = window.setInterval(() => {
      setActiveStep((prev) => (prev + 1) % guide.steps.length);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [isAutoPlaying, guide.steps.length, prefersReducedMotion, activeTab]);

  const currentIndex = allItems.findIndex((x) => x.id === item.id);
  const prevItem = currentIndex > 0 ? allItems[currentIndex - 1] : allItems[allItems.length - 1];
  const nextItem = currentIndex < allItems.length - 1 ? allItems[currentIndex + 1] : allItems[0];
  const currentStep = guide.steps[activeStep] || guide.steps[0];

  return (
    <motion.div
      id="indicator_strategy_page"
      initial={prefersReducedMotion ? { opacity: 0 } : { x: '100%', opacity: 0.96 }}
      animate={prefersReducedMotion ? { opacity: 1 } : { x: '0%', opacity: 1 }}
      exit={prefersReducedMotion ? { opacity: 0 } : { x: '100%', opacity: 0.96 }}
      transition={{ duration: prefersReducedMotion ? 0.12 : 0.24, ease: [0.16, 1, 0.3, 1] }}
      className="fixed inset-0 z-[110] bg-[#f6f2e9] dark:bg-[#0f0e0d] flex flex-col w-full h-full overflow-hidden select-none will-change-transform font-['Plus_Jakarta_Sans',sans-serif]"
    >
      {/* Subtle Institutional Micro-Grid */}
      <div className="absolute inset-0 pointer-events-none opacity-20 dark:opacity-10 editorial-ledger-lines z-0" />

      {/* Floating Split-Capsule Top App Bar */}
      <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-6 pt-2.5 fintech-floating-header text-left select-none">
        <div className="pointer-events-none max-w-4xl mx-auto flex items-center justify-between gap-2 sm:gap-3">
          {/* Left Floating Capsule: Back + Indicator Title */}
          <div className="pointer-events-auto relative h-[50px] pl-1.5 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2.5 min-w-0 text-left">
            <button
              type="button"
              onClick={onClose}
              className="w-[38px] h-[38px] shrink-0 fintech-pill-inactive active:scale-95 flex items-center justify-center text-[#121110] dark:text-[#f5f2eb] transition-all cursor-pointer rounded-full"
              title="Kembali ke Daftar Indikator"
              aria-label="Kembali ke Daftar Indikator"
            >
              <ArrowLeft className="w-4 h-4 text-[#ea580c]" />
            </button>

            <div className="min-w-0 text-left">
              <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] uppercase block leading-none mb-0.5 truncate">
                {guide.ictTerm}
              </span>
              <h1 className="text-[13px] sm:text-sm font-black font-sans text-[#121110] dark:text-[#f5f2eb] tracking-tight uppercase truncate leading-tight">
                {item.title}
              </h1>
            </div>
          </div>

          {/* Right Floating Capsule: Quick Settings & Toggle Switch */}
          <div className="pointer-events-auto relative h-[50px] px-2.5 rounded-full fintech-capsule flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={item.onOpenSettings}
              title={`Atur parameter ${item.title}`}
              aria-label={`Atur parameter ${item.title}`}
              className="w-9 h-9 rounded-full flex items-center justify-center fintech-pill-inactive hover:bg-[#ea580c] hover:text-[#faf7ef] hover:border-[#ea580c] transition-all cursor-pointer active:scale-95"
            >
              <Settings className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={item.onToggle}
              title={item.isActive ? 'Nonaktifkan Indikator' : 'Aktifkan Indikator'}
              aria-label={item.isActive ? `Nonaktifkan ${item.title}` : `Aktifkan ${item.title}`}
              className={`relative w-12 h-7 p-1 rounded-full transition-colors cursor-pointer flex items-center border active:scale-95 ${
                item.isActive
                  ? 'bg-[#ea580c] border-[#ea580c]'
                  : 'bg-[#e4ddd0] dark:bg-[#2a2621] border-[#d0c7b7] dark:border-[#3a342e]'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full fintech-knob transition-transform transform ${
                  item.isActive ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>
      </header>

      {/* Scrollable Dedicated Strategy Page Content */}
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto overscroll-contain relative z-10 pt-[calc(60px+max(10px,env(safe-area-inset-top,10px)))] px-3 sm:px-6"
        style={{ paddingBottom: 'max(28px, env(safe-area-inset-bottom, 28px))' }}
      >
        <div className="max-w-4xl mx-auto w-full space-y-3 sm:space-y-3.5">
          {/* 1. Compact Hero Visual & Core Summary */}
          <motion.section
            key={`hero-${item.id}`}
            initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="rounded-2xl border border-[#ded6c5] dark:border-[#2c2823] bg-[#faf7ef] dark:bg-[#161412] overflow-hidden"
          >
            <div className="px-4 pt-3.5 pb-2.5 flex items-start justify-between gap-3">
              <h2 className="text-sm sm:text-base font-bold text-[#121110] dark:text-[#f5f2eb] leading-snug text-left text-balance">
                {guide.conceptHeadline}
              </h2>
              <span className="text-[11px] font-mono-num font-bold text-[#089981] dark:text-[#34d399] shrink-0 whitespace-nowrap pt-0.5">
                R:R {guide.rrEstimate}
              </span>
            </div>

            <div className="px-2.5 pb-2.5">
              <IndicatorAnimatedChart
                indicatorId={item.id}
                chartSettings={chartSettings}
                smcSettings={smcSettings}
                heightClassName="h-[180px] sm:h-[220px]"
              />
            </div>

            <div className="px-4 pb-3.5 pt-1 text-left space-y-1.5">
              <p className="text-[12.5px] sm:text-[13px] text-[#544d42] dark:text-[#c7bfb2] leading-relaxed">
                {guide.conceptSummary}
              </p>
              <p className="text-[11px] text-[#716d66] dark:text-[#9c9487] leading-snug">
                {guide.origin.creator} <span aria-hidden="true">·</span> {guide.origin.year}
              </p>
            </div>
          </motion.section>

          {/* 2. Clean 4-Tab Segmented Navigation */}
          <div
            role="tablist"
            aria-label="Bagian Panduan Indikator"
            className="grid grid-cols-4 gap-1 p-1 rounded-2xl border border-[#ded6c5] dark:border-[#2c2823] bg-[#ede6d6] dark:bg-[#191613]"
          >
            {STRATEGY_TABS.map((tab) => {
              const isSelected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative min-h-[42px] px-2 py-2 rounded-xl text-[11.5px] sm:text-[12px] font-bold whitespace-nowrap shrink-0 flex items-center justify-center transition-colors cursor-pointer ${
                    isSelected
                      ? 'text-[#121110] dark:text-[#f5f2eb]'
                      : 'text-[#6e675c] dark:text-[#9c9487] hover:text-[#121110] dark:hover:text-[#f5f2eb]'
                  }`}
                >
                  {isSelected && (
                    <motion.span
                      layoutId="strategy-main-tab-bg"
                      transition={{ type: 'spring', stiffness: 440, damping: 36 }}
                      className="absolute inset-0 rounded-xl bg-[#faf7ef] dark:bg-[#24201b] border border-[#dcd2bf] dark:border-[#342e27] shadow-xs"
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-1.5">
                    {tab.label}
                    {tab.id === 'jenis' && (
                      <span
                        className={`text-[10px] font-mono-num font-bold ${
                          isSelected ? 'text-[#ea580c]' : 'text-[#8a8274] dark:text-[#7c7468]'
                        }`}
                      >
                        {guide.variantCatalog.length}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          {/* 3. Tab Panel Content */}
          <AnimatePresence mode="wait">
            {activeTab === 'ringkas' && (
              <motion.section
                key={`tab-ringkas-${item.id}`}
                role="tabpanel"
                initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: prefersReducedMotion ? 0 : -4 }}
                transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-3 text-left"
              >
                {/* Profil & Kondisi Ideal */}
                <div className="rounded-2xl border border-[#ded6c5] dark:border-[#2c2823] bg-[#faf7ef] dark:bg-[#161412] divide-y divide-[#ece4d4] dark:divide-[#26221d]">
                  <div className="px-4 py-3 flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-[12px] font-bold text-[#121110] dark:text-[#f5f2eb]">
                      <Compass className="w-4 h-4 text-[#ea580c] shrink-0" />
                      Profil &amp; Metodologi
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('jenis')}
                      className="text-[11px] font-bold text-[#ea580c] hover:underline whitespace-nowrap cursor-pointer"
                    >
                      Lihat {guide.variantCatalog.length} Penjelasan →
                    </button>
                  </div>

                  <div className="px-4 py-2.5 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5">
                    <div>
                      <span className="block text-[10.5px] font-semibold text-[#716d66] dark:text-[#9c9487]">
                        Pencipta &amp; Pelopor
                      </span>
                      <p className="text-[12px] font-semibold text-[#121110] dark:text-[#f5f2eb] leading-snug mt-0.5">
                        {guide.origin.creator}
                      </p>
                    </div>
                    <div>
                      <span className="block text-[10.5px] font-semibold text-[#716d66] dark:text-[#9c9487]">
                        Tahun / Era Diperkenalkan
                      </span>
                      <p className="text-[12px] font-mono-num font-semibold text-[#121110] dark:text-[#f5f2eb] leading-snug mt-0.5">
                        {guide.origin.year}
                      </p>
                    </div>
                    <div>
                      <span className="block text-[10.5px] font-semibold text-[#716d66] dark:text-[#9c9487]">
                        Metodologi Inti
                      </span>
                      <p className="text-[12px] text-[#544d42] dark:text-[#c7bfb2] leading-snug mt-0.5">
                        {guide.origin.methodology}
                      </p>
                    </div>
                    <div>
                      <span className="block text-[10.5px] font-semibold text-[#716d66] dark:text-[#9c9487]">
                        Kondisi Pasar Ideal
                      </span>
                      <p className="text-[12px] text-[#544d42] dark:text-[#c7bfb2] leading-snug mt-0.5">
                        {guide.origin.bestConditions}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Rencana Trade Ringkas (Entry / TP / SL / Invalidasi / Konfluensi) */}
                <div className="rounded-2xl border border-[#ded6c5] dark:border-[#2c2823] bg-[#faf7ef] dark:bg-[#161412] divide-y divide-[#ece4d4] dark:divide-[#26221d]">
                  <div className="px-4 py-3 grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-6">
                    <div className="space-y-1.5">
                      <span className="flex items-center gap-1.5 text-[11px] font-bold text-[#089981]">
                        <Target className="w-3.5 h-3.5 shrink-0" />
                        Aturan Entry &amp; Target
                      </span>
                      <p className="text-[12px] text-[#121110] dark:text-[#f5f2eb] leading-relaxed">
                        <strong className="font-bold">Entry:</strong> {guide.entryRule}
                      </p>
                      <p className="text-[12px] text-[#544d42] dark:text-[#c7bfb2] leading-relaxed">
                        <strong className="font-bold text-[#121110] dark:text-[#f5f2eb]">Target TP:</strong> {guide.tpRule}
                      </p>
                    </div>

                    <div className="space-y-1.5 pt-2.5 sm:pt-0 border-t sm:border-t-0 border-[#ece4d4] dark:border-[#26221d]">
                      <span className="flex items-center gap-1.5 text-[11px] font-bold text-[#e11d48]">
                        <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                        Stop Loss &amp; Invalidasi
                      </span>
                      <p className="text-[12px] text-[#121110] dark:text-[#f5f2eb] leading-relaxed">
                        <strong className="font-bold">Stop Loss:</strong> {guide.slRule}
                      </p>
                      <p className="text-[12px] text-[#544d42] dark:text-[#c7bfb2] leading-relaxed">
                        <strong className="font-bold text-[#121110] dark:text-[#f5f2eb]">Batal jika:</strong> {guide.invalidationRule}
                      </p>
                    </div>
                  </div>

                  <div className="px-4 py-3 flex items-start gap-2.5">
                    <Layers className="w-4 h-4 text-[#ea580c] shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <span className="block text-[10.5px] font-semibold text-[#716d66] dark:text-[#9c9487]">
                        Konfluensi Terbaik (Setup A+)
                      </span>
                      <span className="text-[12.5px] font-bold text-[#121110] dark:text-[#f5f2eb] leading-snug">
                        {guide.confluenceCombo}
                      </span>
                    </div>
                  </div>
                </div>
              </motion.section>
            )}

            {activeTab === 'jenis' && (
              <motion.section
                key={`tab-jenis-${item.id}`}
                role="tabpanel"
                initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: prefersReducedMotion ? 0 : -4 }}
                transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="rounded-2xl border border-[#ded6c5] dark:border-[#2c2823] bg-[#faf7ef] dark:bg-[#161412] overflow-hidden text-left"
              >
                <div className="px-4 py-3 border-b border-[#ece4d4] dark:border-[#26221d] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Layers className="w-4 h-4 text-[#ea580c] shrink-0" />
                    <h3 className="text-[12px] sm:text-[12.5px] font-bold text-[#121110] dark:text-[#f5f2eb] truncate">
                      {guide.variantCatalogTitle}
                    </h3>
                  </div>
                  <span className="text-[11px] font-mono-num font-bold text-[#716d66] dark:text-[#9c9487] shrink-0">
                    {guide.variantCatalog.length} Item
                  </span>
                </div>

                <div className="divide-y divide-[#ece4d4] dark:divide-[#26221d]">
                  {guide.variantCatalog.map((v, idx) => (
                    <div
                      key={`${item.id}-var-${v.code}`}
                      className="px-4 py-3 space-y-1"
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <div className="flex items-baseline gap-1.5 min-w-0">
                          <span className="text-[10.5px] font-mono-num font-bold text-[#8a8274] dark:text-[#7c7468] shrink-0">
                            {String(idx + 1).padStart(2, '0')}.
                          </span>
                          <span className="text-[11px] font-mono-num font-extrabold text-[#ea580c] shrink-0">
                            {v.code}
                          </span>
                          <span className="text-[#b8ae9c] dark:text-[#575046] shrink-0" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-[12.5px] font-bold text-[#121110] dark:text-[#f5f2eb] truncate">
                            {v.name}
                          </span>
                        </div>
                        <span className="text-[10.5px] font-mono-num font-semibold text-[#089981] dark:text-[#34d399] shrink-0 whitespace-nowrap">
                          {v.year}
                        </span>
                      </div>

                      <p className="text-[12px] text-[#544d42] dark:text-[#c7bfb2] leading-relaxed pl-6">
                        {v.role}
                      </p>

                      <p className="text-[10.5px] text-[#716d66] dark:text-[#9c9487] pl-6">
                        Pelopor: {v.creator}
                      </p>
                    </div>
                  ))}
                </div>
              </motion.section>
            )}

            {activeTab === 'alur' && (
              <motion.section
                key={`tab-alur-${item.id}`}
                role="tabpanel"
                initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: prefersReducedMotion ? 0 : -4 }}
                transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="rounded-2xl border border-[#ded6c5] dark:border-[#2c2823] bg-[#faf7ef] dark:bg-[#161412] p-3.5 sm:p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <TrendingUp className="w-4 h-4 text-[#089981] shrink-0" />
                    <span className="text-[12px] font-bold text-[#121110] dark:text-[#f5f2eb] truncate">
                      Simulasi Alur Eksekusi 4 Langkah
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setIsAutoPlaying((prev) => !prev)}
                    className="h-8 px-3 shrink-0 rounded-lg border border-[#ded6c5] dark:border-[#2c2823] bg-[#f6f2e9] dark:bg-[#1e1b17] text-[11px] font-semibold text-[#544d42] dark:text-[#d6cfc4] flex items-center gap-1.5 cursor-pointer hover:border-[#ea580c] transition-colors active:scale-95"
                  >
                    {isAutoPlaying ? (
                      <>
                        <Pause className="w-3.5 h-3.5 text-[#ea580c]" />
                        <span>Jeda</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5 text-[#089981]" />
                        <span>Putar</span>
                      </>
                    )}
                  </button>
                </div>

                <StrategyBlueprintSvg
                  indicatorId={item.id}
                  activeStep={activeStep}
                  prefersReducedMotion={prefersReducedMotion}
                />

                {/* 4 Interactive Step Tabs (2x2 symmetrical on mobile, 4-cols on sm+) */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {guide.steps.map((st, idx) => {
                    const isCur = idx === activeStep;
                    return (
                      <button
                        key={st.phase}
                        type="button"
                        onClick={() => {
                          setActiveStep(idx);
                          setIsAutoPlaying(false);
                        }}
                        className={`relative min-h-[48px] px-2.5 py-2 rounded-xl border text-left transition-colors cursor-pointer overflow-hidden active:scale-[0.98] ${
                          isCur
                            ? 'border-[#ea580c] dark:border-[#fb923c] bg-[#efe6d6] dark:bg-[#241f19]'
                            : 'border-[#e2dac8] dark:border-[#2a2520] bg-[#f6f2e9] dark:bg-[#12100e] hover:border-[#cbbda3]'
                        }`}
                      >
                        {isCur && (
                          <motion.div
                            layoutId="strategy-page-step-bar"
                            className="absolute bottom-0 inset-x-0 h-[2.5px] bg-[#ea580c]"
                            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                          />
                        )}
                        <span
                          className={`block text-[10px] font-mono-num font-bold leading-none mb-1 ${
                            isCur ? 'text-[#ea580c] dark:text-[#fb923c]' : 'text-[#716d66] dark:text-[#9c9487]'
                          }`}
                        >
                          {st.phase}
                        </span>
                        <span className="block text-[10.5px] font-bold text-[#121110] dark:text-[#f5f2eb] leading-tight">
                          {st.badge}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Animated Active Step Explanation */}
                <AnimatePresence mode="wait">
                  <motion.div
                    key={`${item.id}-page-step-${activeStep}`}
                    initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: prefersReducedMotion ? 0 : -6 }}
                    transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
                    className="pt-2.5 border-t border-[#ece4d4] dark:border-[#26221d] text-left"
                  >
                    <span className="block text-[12.5px] font-bold text-[#121110] dark:text-[#f5f2eb] mb-0.5">
                      Langkah {currentStep.phase}: {currentStep.title}
                    </span>
                    <p className="text-[12px] text-[#544d42] dark:text-[#c7bfb2] leading-relaxed">
                      {currentStep.detail}
                    </p>
                  </motion.div>
                </AnimatePresence>
              </motion.section>
            )}

            {activeTab === 'tips' && (
              <motion.section
                key={`tab-tips-${item.id}`}
                role="tabpanel"
                initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: prefersReducedMotion ? 0 : -4 }}
                transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="rounded-2xl border border-[#ded6c5] dark:border-[#2c2823] bg-[#faf7ef] dark:bg-[#161412] overflow-hidden text-left"
              >
                <div className="px-4 py-3 border-b border-[#ece4d4] dark:border-[#26221d] flex items-center justify-between gap-2">
                  <span className="text-[12px] font-bold text-[#121110] dark:text-[#f5f2eb]">
                    Tips Praktis &amp; Hal yang Dihindari
                  </span>
                  <span className="text-[11px] font-mono-num font-bold text-[#ea580c]">
                    {guide.proTips.length} Poin Kunci
                  </span>
                </div>

                <div className="divide-y divide-[#ece4d4] dark:divide-[#26221d]">
                  {guide.proTips.map((tip, i) => (
                    <div key={`${item.id}-tip-${i}`} className="px-4 py-3.5 space-y-1.5">
                      <div className="flex items-baseline gap-2">
                        <span className="text-[11px] font-mono-num font-bold text-[#ea580c] shrink-0">
                          {String(i + 1).padStart(2, '0')}
                        </span>
                        <span className="text-[10.5px] font-mono-num font-semibold text-[#716d66] dark:text-[#9c9487] shrink-0">
                          {tip.tag}
                        </span>
                      </div>

                      <h3 className="text-[13px] font-bold text-[#121110] dark:text-[#f5f2eb] leading-snug">
                        {tip.title}
                      </h3>

                      <p className="text-[12px] text-[#544d42] dark:text-[#c7bfb2] leading-relaxed">
                        {tip.detail}
                      </p>

                      <p className="text-[11.5px] text-[#9f1239] dark:text-[#fda4af] leading-snug flex items-start gap-1.5 pt-0.5">
                        <ShieldAlert className="w-3.5 h-3.5 text-[#e11d48] shrink-0 mt-0.5" />
                        <span>
                          <strong className="font-bold">Hindari:</strong> {tip.warning}
                        </span>
                      </p>
                    </div>
                  ))}
                </div>
              </motion.section>
            )}
          </AnimatePresence>

          {/* 4. Previous / Next Indicator Page Navigation */}
          <div className="grid grid-cols-2 gap-2.5 pt-0.5">
            <button
              type="button"
              onClick={() => onSelectIndicator(prevItem.id)}
              className="min-h-[48px] px-3 py-2 rounded-2xl border border-[#ded6c5] dark:border-[#2c2823] bg-[#faf7ef] dark:bg-[#161412] hover:border-[#ea580c] transition-colors flex items-center gap-2 text-left cursor-pointer active:scale-[0.99]"
            >
              <ArrowLeft className="w-4 h-4 text-[#ea580c] shrink-0" />
              <div className="min-w-0">
                <span className="block text-[9.5px] font-mono-num uppercase text-[#716d66] dark:text-[#9c9487]">
                  Sebelumnya
                </span>
                <span className="block text-[11.5px] font-bold text-[#121110] dark:text-[#f5f2eb] truncate">
                  {prevItem.title}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onSelectIndicator(nextItem.id)}
              className="min-h-[48px] px-3 py-2 rounded-2xl border border-[#ded6c5] dark:border-[#2c2823] bg-[#faf7ef] dark:bg-[#161412] hover:border-[#ea580c] transition-colors flex items-center justify-end gap-2 text-right cursor-pointer active:scale-[0.99]"
            >
              <div className="min-w-0">
                <span className="block text-[9.5px] font-mono-num uppercase text-[#716d66] dark:text-[#9c9487]">
                  Berikutnya
                </span>
                <span className="block text-[11.5px] font-bold text-[#121110] dark:text-[#f5f2eb] truncate">
                  {nextItem.title}
                </span>
              </div>
              <ArrowRight className="w-4 h-4 text-[#ea580c] shrink-0" />
            </button>
          </div>
        </div>
      </div>
    </motion.div>
  );
};

