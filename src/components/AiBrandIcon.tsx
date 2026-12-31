import React from 'react';
import {
  Brain,
  CheckCircle2,
  Compass,
  Crown,
  Flame,
  Globe,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  MessageSquare,
  Percent,
  Scale,
  Search,
  Shield,
  Sparkles,
  Video,
  Zap,
} from 'lucide-react';

export type AiBrandKey =
  | 'deatcode'
  | 'xemarux'
  | 'google'
  | 'openai'
  | 'anthropic'
  | 'deepseek'
  | 'nvidia'
  | 'qwen'
  | 'mistral'
  | 'glm'
  | 'minimax'
  | 'openbmb'
  | 'xiaomi'
  | 'stepfun'
  | 'laguna'
  | 'meta'
  | 'xai'
  | 'moonshot'
  | 'microsoft'
  | 'subq'
  | 'bytedance'
  | 'happywan'
  | 'lintas'
  | 'swift'
  | 'powerbrain'
  | 'aiw3'
  | 'concise'
  | 'openindex'
  | 'ark'
  | 'seek'
  | 'all'
  | 'featured'
  | 'flagship'
  | 'balanced'
  | 'fast'
  | 'ready'
  | 'new'
  | 'discount'
  | 'media'
  | 'chat';

export function resolveAiBrandKey(input?: string | null): AiBrandKey {
  const raw = String(input || '').trim().toLowerCase();
  if (!raw) return 'chat';

  if (raw === 'deatcode' || raw.includes('deatcode')) return 'deatcode';
  if (raw === 'xemarux' || raw.includes('xemarux')) return 'xemarux';
  if (raw === 'all' || raw === 'semua') return 'all';
  if (raw === 'discount' || raw === 'diskon') return 'discount';
  if (raw === 'media' || raw === 'billing:media') return 'media';
  if (raw === '__featured__' || raw === 'utama' || raw === 'featured') return 'featured';
  if (raw === 'tier:flagship' || raw === 'flagship') return 'flagship';
  if (raw === 'tier:balanced' || raw === 'balanced' || raw === 'seimbang') return 'balanced';
  if (raw === 'tier:fast' || raw === 'fast' || raw === 'cepat') return 'fast';
  if (raw === '__ready__' || raw === 'siap' || raw === 'ready') return 'ready';
  if (raw === '__new__' || raw === 'baru' || raw === 'new') return 'new';

  if (/(subq|savant)/i.test(raw)) return 'subq';
  if (/(bytedance|doubao|\bseed\b|seed-)/i.test(raw)) return 'bytedance';
  if (/happywan/i.test(raw)) return 'happywan';
  if (/(claude|anthropic|sonnet|opus|haiku|fable)/i.test(raw)) return 'anthropic';
  if (/(gemini|jemini|gemma|google)/i.test(raw)) return 'google';
  if (/(openai|gpt|chatgpt|aiserv|aiwriter|\bo[134][-_ ])/i.test(raw)) return 'openai';
  if (/deepseek/i.test(raw)) return 'deepseek';
  if (/(nvidia|nemotron)/i.test(raw)) return 'nvidia';
  if (/(qwen|qwq|alibaba)/i.test(raw)) return 'qwen';
  if (/(mistral|mixtral|codestral)/i.test(raw)) return 'mistral';
  if (/(zhipu|chatglm|\bglm\b|glm-|z\.ai|\bzai\b)/i.test(raw)) return 'glm';
  if (/minimax/i.test(raw)) return 'minimax';
  if (/(openbmb|minicpm)/i.test(raw)) return 'openbmb';
  if (/(xiaomi|mimo)/i.test(raw)) return 'xiaomi';
  if (/(stepfun|step-\d|step\s+\d)/i.test(raw)) return 'stepfun';
  if (/laguna/i.test(raw)) return 'laguna';
  if (/(moonshot|kimi)/i.test(raw)) return 'moonshot';
  if (/(microsoft|\bphi\b|phi-\d|phi\d)/i.test(raw)) return 'microsoft';
  if (/lintas/i.test(raw)) return 'lintas';
  if (/(meta|llama)/i.test(raw)) return 'meta';
  if (/(xai|x\.ai|grok)/i.test(raw)) return 'xai';

  if (/(chatpro|swift)/i.test(raw)) return 'swift';
  if (/powerbrain/i.test(raw)) return 'powerbrain';
  if (/aiw3/i.test(raw)) return 'aiw3';
  if (/concise/i.test(raw)) return 'concise';
  if (/openindex/i.test(raw)) return 'openindex';
  if (/\bark\b/i.test(raw)) return 'ark';
  if (/(ai-seek|seek)/i.test(raw)) return 'seek';

  return 'chat';
}

interface AiBrandIconProps {
  brand?: string | null;
  className?: string;
  inverted?: boolean;
}

export const DeatcodeBrandIcon: React.FC<{ className?: string; inverted?: boolean }> = ({
  className = 'w-4 h-4',
  inverted = false,
}) => {
  const strokeColor = inverted ? '#FFFFFF' : '#d97757';
  const fillColor = inverted ? '#FFFFFF' : '#d97757';
  const bodyFill = inverted ? 'rgba(255,255,255,0.18)' : '#131722';

  return (
    <svg
      viewBox="0 0 100 100"
      fill="none"
      className={`${className} shrink-0`}
      aria-hidden="true"
    >
      <g
        fill="none"
        stroke={strokeColor}
        strokeWidth="6.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <line x1="16" y1="50" x2="84" y2="86" strokeWidth="8.5" />
        <line x1="84" y1="50" x2="16" y2="86" strokeWidth="8.5" />
        <circle cx="12.5" cy="45" r="4.5" fill={fillColor} stroke="none" />
        <circle cx="20.5" cy="54" r="4.5" fill={fillColor} stroke="none" />
        <circle cx="87.5" cy="45" r="4.5" fill={fillColor} stroke="none" />
        <circle cx="79.5" cy="54" r="4.5" fill={fillColor} stroke="none" />
        <circle cx="12.5" cy="91" r="4.5" fill={fillColor} stroke="none" />
        <circle cx="20.5" cy="82" r="4.5" fill={fillColor} stroke="none" />
        <circle cx="87.5" cy="91" r="4.5" fill={fillColor} stroke="none" />
        <circle cx="79.5" cy="82" r="4.5" fill={fillColor} stroke="none" />
        <path
          fill={bodyFill}
          d="M27 46 C27 28 37 17 50 17 C63 17 73 28 73 46 C73 54 70 59 65 61 L65 69 C65 73 62 76 58 76 L42 76 C38 76 35 73 35 69 L35 61 C30 59 27 54 27 46 Z"
        />
        <ellipse cx="40" cy="45" rx="6.4" ry="8" />
        <ellipse cx="60" cy="45" rx="6.4" ry="8" />
        <path d="M50 53 L45 62 Q50 65.5 55 62 Z" />
      </g>
    </svg>
  );
};

export const XemaruxBrandIcon: React.FC<{ className?: string; inverted?: boolean }> = ({
  className = 'w-4 h-4',
  inverted = false,
}) => {
  const strokeColor = inverted ? '#FFFFFF' : '#6366f1';
  const accentColor = inverted ? '#FFFFFF' : '#ea580c';
  const bgFill = inverted ? 'rgba(255,255,255,0.18)' : 'rgba(99,102,241,0.12)';

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={`${className} shrink-0`}
      aria-hidden="true"
    >
      <rect
        x="2.5"
        y="2.5"
        width="19"
        height="19"
        rx="5.5"
        fill={bgFill}
        stroke={strokeColor}
        strokeWidth="1.6"
      />
      <path
        d="M7.2 7.2 16.8 16.8"
        stroke={strokeColor}
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M16.8 7.2 7.2 16.8"
        stroke={accentColor}
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <circle cx="12" cy="12" r="1.5" fill={inverted ? '#FFFFFF' : '#131722'} />
    </svg>
  );
};

export const AiBrandIcon: React.FC<AiBrandIconProps> = ({
  brand,
  className = 'w-4 h-4',
  inverted = false,
}) => {
  const key = resolveAiBrandKey(brand);
  const cls = `${className} shrink-0`;

  switch (key) {
    case 'deatcode':
      return <DeatcodeBrandIcon className={className} inverted={inverted} />;
    case 'xemarux':
      return <XemaruxBrandIcon className={className} inverted={inverted} />;
    case 'all':
      return <LayoutGrid className={`${cls} ${inverted ? 'text-[#ffffff]' : 'text-[#ea580c] dark:text-[#fb923c]'}`} />;
    case 'featured':
      return <Sparkles className={`${cls} ${inverted ? 'text-[#ffffff]' : 'text-[#d97706] dark:text-[#fbbf24]'}`} />;
    case 'flagship':
      return <Crown className={`${cls} ${inverted ? 'text-[#ffffff]' : 'text-[#d97706] dark:text-[#fbbf24]'}`} />;
    case 'balanced':
      return <Scale className={`${cls} ${inverted ? 'text-[#ffffff]' : 'text-[#0284c7] dark:text-[#38bdf8]'}`} />;
    case 'fast':
      return <Zap className={`${cls} ${inverted ? 'text-[#ffffff]' : 'text-[#059669] dark:text-[#34d399]'}`} />;
    case 'ready':
      return <CheckCircle2 className={`${cls} ${inverted ? 'text-[#ffffff]' : 'text-[#3a6b49] dark:text-[#7bc491]'}`} />;
    case 'new':
      return <Flame className={`${cls} ${inverted ? 'text-[#ffffff]' : 'text-[#ea580c] dark:text-[#fb923c]'}`} />;
    case 'discount':
      return <Percent className={`${cls} ${inverted ? 'text-[#ffffff]' : 'text-[#059669] dark:text-[#34d399]'}`} />;
    case 'media':
      return <ImageIcon className={`${cls} ${inverted ? 'text-[#ffffff]' : 'text-[#7c3aed] dark:text-[#a78bfa]'}`} />;

    // Official-inspired crisp geometric AI vendor marks
    case 'google':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
          <path
            d="M12 2C12.35 7.45 16.55 11.65 22 12C16.55 12.35 12.35 16.55 12 22C11.65 16.55 7.45 12.35 2 12C7.45 11.65 11.65 7.45 12 2Z"
            fill={inverted ? 'currentColor' : '#2563EB'}
          />
        </svg>
      );

    case 'openai':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
          <path
            d="M21.2 10.1a5.4 5.4 0 0 0-.47-4.44 5.47 5.47 0 0 0-5.88-2.62A5.46 5.46 0 0 0 10.7 1.2a5.47 5.47 0 0 0-5.22 3.79 5.45 5.45 0 0 0-3.65 2.64 5.47 5.47 0 0 0 .67 6.41 5.4 5.4 0 0 0 .47 4.44 5.47 5.47 0 0 0 5.88 2.62 5.46 5.46 0 0 0 4.15 1.84 5.47 5.47 0 0 0 5.22-3.79 5.45 5.45 0 0 0 3.65-2.64 5.47 5.47 0 0 0-.67-6.41Z"
            stroke={inverted ? 'currentColor' : '#0F766E'}
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <circle
            cx="12"
            cy="12"
            r="3.2"
            stroke={inverted ? 'currentColor' : '#0F766E'}
            strokeWidth="1.75"
          />
        </svg>
      );

    case 'anthropic':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
          <path
            d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9"
            stroke={inverted ? 'currentColor' : '#D97757'}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <circle cx="12" cy="12" r="2.2" fill={inverted ? 'currentColor' : '#D97757'} />
        </svg>
      );

    case 'deepseek':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
          <path
            d="M3.5 13.5c2.2-5 6.8-7.5 11.4-6.5 2.4.5 4.2 1.8 5.6 3.5-1.9.3-3.1 1.2-4.2 2.5 1.2.4 2.1.4 3.2.1-1.5 3.1-4.8 5.4-8.8 5.4-3.7 0-6.2-2-7.2-5Z"
            fill={inverted ? 'currentColor' : '#4D6BFE'}
          />
          <circle cx="13.8" cy="10.8" r="1.15" fill={inverted ? '#ea580c' : '#FFFFFF'} />
        </svg>
      );

    case 'nvidia':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
          <path
            d="M2.5 12c2.2-3.6 5.6-5.5 9.5-5.5 3.9 0 7.3 1.9 9.5 5.5-2.2 3.6-5.6 5.5-9.5 5.5-3.9 0-7.3-1.9-9.5-5.5Z"
            stroke={inverted ? 'currentColor' : '#65A30D'}
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <path
            d="M12 8.7c1.9 0 3.3 1.4 3.3 3.3 0 1.9-1.4 3.3-3.3 3.3-1.9 0-3.3-1.4-3.3-3.3"
            stroke={inverted ? 'currentColor' : '#65A30D'}
            strokeWidth="1.9"
            strokeLinecap="round"
          />
          <circle cx="12" cy="12" r="1.4" fill={inverted ? 'currentColor' : '#65A30D'} />
        </svg>
      );

    case 'qwen':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
          <path
            d="M12 2.8 19.8 7.3v9.4L12 21.2l-7.8-4.5V7.3L12 2.8Z"
            stroke={inverted ? 'currentColor' : '#615CED'}
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <path
            d="M12 7.2 15.8 12 12 16.8 8.2 12 12 7.2Z"
            fill={inverted ? 'currentColor' : '#615CED'}
          />
        </svg>
      );

    case 'mistral':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
          <rect x="3" y="4" width="4" height="4" rx="0.8" fill={inverted ? 'currentColor' : '#F59E0B'} />
          <rect x="17" y="4" width="4" height="4" rx="0.8" fill={inverted ? 'currentColor' : '#F59E0B'} />
          <rect x="3" y="8" width="8" height="4" rx="0.6" fill={inverted ? 'currentColor' : '#ea580c'} />
          <rect x="13" y="8" width="8" height="4" rx="0.6" fill={inverted ? 'currentColor' : '#ea580c'} />
          <rect x="3" y="12" width="18" height="4" rx="0.6" fill={inverted ? 'currentColor' : '#ea580c'} />
          <rect x="3" y="16" width="4" height="4" rx="0.8" fill={inverted ? 'currentColor' : '#c2410c'} />
          <rect x="10" y="16" width="4" height="4" rx="0.8" fill={inverted ? 'currentColor' : '#c2410c'} />
          <rect x="17" y="16" width="4" height="4" rx="0.8" fill={inverted ? 'currentColor' : '#c2410c'} />
        </svg>
      );

    case 'glm':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
          <rect
            x="3.5"
            y="3.5"
            width="17"
            height="17"
            rx="4.5"
            fill={inverted ? 'currentColor' : '#2563EB'}
            fillOpacity={inverted ? '0.2' : '0.14'}
            stroke={inverted ? 'currentColor' : '#2563EB'}
            strokeWidth="1.8"
          />
          <path
            d="M8.5 8.5h7l-7 7h7"
            stroke={inverted ? 'currentColor' : '#2563EB'}
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'minimax':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
          <path
            d="M4 16V10M8 18V6M12 15V9M16 18V6M20 16V10"
            stroke={inverted ? 'currentColor' : '#E11D48'}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'openbmb':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
          <circle cx="8.5" cy="12" r="4.5" stroke={inverted ? 'currentColor' : '#0284C7'} strokeWidth="2" />
          <circle cx="15.5" cy="12" r="4.5" stroke={inverted ? 'currentColor' : '#0284C7'} strokeWidth="2" />
          <circle cx="12" cy="12" r="1.4" fill={inverted ? 'currentColor' : '#0284C7'} />
        </svg>
      );

    case 'xiaomi':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
          <rect
            x="3"
            y="3"
            width="18"
            height="18"
            rx="5.5"
            fill={inverted ? 'currentColor' : '#ea580c'}
            fillOpacity={inverted ? '0.2' : '0.15'}
            stroke={inverted ? 'currentColor' : '#ea580c'}
            strokeWidth="1.75"
          />
          <path
            d="M7.2 15.5v-5.2c0-.7.6-1.3 1.3-1.3h3.2c1.1 0 1.9.8 1.9 1.9v4.6M10.4 15.5v-4.2M16.8 15.5V9"
            stroke={inverted ? 'currentColor' : '#ea580c'}
            strokeWidth="1.9"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'stepfun':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
          <path
            d="M4 18h5v-4.5h5V9h6"
            stroke={inverted ? 'currentColor' : '#4F46E5'}
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="20" cy="9" r="1.6" fill={inverted ? 'currentColor' : '#4F46E5'} />
        </svg>
      );

    case 'laguna':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
          <path
            d="M3.5 14.5c2.2-2.2 4.5-2.2 6.7 0s4.5 2.2 6.7 0c1.4-1.4 2.7-1.9 3.6-1.5"
            stroke={inverted ? 'currentColor' : '#0891B2'}
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <path
            d="M5.5 9.8c2-2 4.1-2 6.1 0s4.1 2 6.1 0"
            stroke={inverted ? 'currentColor' : '#0891B2'}
            strokeWidth="2"
            strokeLinecap="round"
            opacity="0.7"
          />
        </svg>
      );

    case 'moonshot':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
          <path
            d="M19.2 14.8A7.8 7.8 0 0 1 9.2 4.8a8.4 8.4 0 1 0 10 10Z"
            fill={inverted ? 'currentColor' : '#1E293B'}
            stroke={inverted ? 'currentColor' : '#475569'}
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <circle cx="16.5" cy="7.5" r="1.4" fill={inverted ? 'currentColor' : '#38BDF8'} />
        </svg>
      );

    case 'microsoft':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
          <rect x="3" y="3" width="8.2" height="8.2" rx="1" fill={inverted ? 'currentColor' : '#F25022'} />
          <rect x="12.8" y="3" width="8.2" height="8.2" rx="1" fill={inverted ? 'currentColor' : '#7FBA00'} />
          <rect x="3" y="12.8" width="8.2" height="8.2" rx="1" fill={inverted ? 'currentColor' : '#00A4EF'} />
          <rect x="12.8" y="12.8" width="8.2" height="8.2" rx="1" fill={inverted ? 'currentColor' : '#FFB900'} />
        </svg>
      );

    case 'subq':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
          <path
            d="M12 2.6 20.4 7.4v9.2L12 21.4 3.6 16.6V7.4L12 2.6Z"
            stroke={inverted ? 'currentColor' : '#EA580C'}
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <path
            d="M8.3 13.8c1-2.5 2.4-2.5 3.7 0s2.7 2.5 3.7 0"
            stroke={inverted ? 'currentColor' : '#EA580C'}
            strokeWidth="2"
            strokeLinecap="round"
          />
          <circle cx="12" cy="8.2" r="1.5" fill={inverted ? 'currentColor' : '#EA580C'} />
        </svg>
      );

    case 'bytedance':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
          <rect x="4" y="6" width="3.2" height="12" rx="1" fill={inverted ? 'currentColor' : '#325AB4'} />
          <rect x="8.8" y="10" width="3.2" height="8" rx="1" fill={inverted ? 'currentColor' : '#38BDF8'} />
          <rect x="13.6" y="7.5" width="3.2" height="10.5" rx="1" fill={inverted ? 'currentColor' : '#2DD4BF'} />
          <rect x="18.2" y="4.5" width="2.4" height="13.5" rx="1" fill={inverted ? 'currentColor' : '#0EA5E9'} />
        </svg>
      );

    case 'happywan':
      return <Video className={`${cls} ${inverted ? 'text-[#ffffff]' : 'text-[#e11d48] dark:text-[#fb7185]'}`} />;

    case 'lintas':
      return <Globe className={`${cls} ${inverted ? 'text-[#ffffff]' : 'text-[#0ea5e9] dark:text-[#38bdf8]'}`} />;

    case 'meta':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
          <path
            d="M7.5 16.5c-2.5 0-4-2-4-4.5s1.5-4.5 3.8-4.5c2.1 0 3.4 2 4.7 4.5 1.3 2.5 2.6 4.5 4.7 4.5 2.3 0 3.8-2 3.8-4.5s-1.5-4.5-4-4.5c-2.1 0-3.4 2-4.5 4.2"
            stroke={inverted ? 'currentColor' : '#0668E1'}
            strokeWidth="2.1"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'xai':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
          <path
            d="M5 19L19 5M6.5 5l11 14"
            stroke={inverted ? 'currentColor' : 'currentColor'}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </svg>
      );

    // Curated MasterFX model icons
    case 'swift':
      return <Zap className={`${cls} ${inverted ? 'text-[#ffffff]' : 'text-[#ea580c] dark:text-[#fb923c]'}`} />;
    case 'powerbrain':
      return <Brain className={`${cls} ${inverted ? 'text-[#ffffff]' : 'text-[#b45309] dark:text-[#fbbf24]'}`} />;
    case 'aiw3':
      return <Layers className={`${cls} ${inverted ? 'text-[#ffffff]' : 'text-[#4f46e5] dark:text-[#818cf8]'}`} />;
    case 'concise':
      return <Sparkles className={`${cls} ${inverted ? 'text-[#ffffff]' : 'text-[#059669] dark:text-[#34d399]'}`} />;
    case 'openindex':
      return <Compass className={`${cls} ${inverted ? 'text-[#ffffff]' : 'text-[#0284c7] dark:text-[#38bdf8]'}`} />;
    case 'ark':
      return <Shield className={`${cls} ${inverted ? 'text-[#ffffff]' : 'text-[#7c3aed] dark:text-[#a78bfa]'}`} />;
    case 'seek':
      return <Search className={`${cls} ${inverted ? 'text-[#ffffff]' : 'text-[#c2410c] dark:text-[#fb923c]'}`} />;

    case 'chat':
    default:
      return <MessageSquare className={`${cls} ${inverted ? 'text-[#ffffff]' : 'text-[#9a6318] dark:text-[#d6b27c]'}`} />;
  }
};
