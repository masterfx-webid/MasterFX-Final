import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronLeft,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  UserRound,
  X,
} from 'lucide-react';
import {
  aiConfigService,
  AI_MODEL_READY_MESSAGE,
  AI_MODEL_UNREACHABLE_MESSAGE,
  AiConfigState,
  MASTERFX_DEFAULT_MODEL,
  MASTERFX_PREXZY_MODELS,
} from '../services/aiConfigService';
import { AiBrandIcon } from './AiBrandIcon';
import {
  VOICE_MOTION_PROFILES,
  VoiceMotionProfileId,
  getVoiceCountByMotionProfile,
  resolveVoiceCharacterBundle,
} from '../constants/aiCharacters';
import {
  ALL_TTS_VOICES,
  TTS_VOICE_CATEGORIES,
  TtsVoiceCategory,
  resolveTtsVoice,
} from '../constants/ttsVoices';
import { aiPersonaService } from '../services/aiPersonaService';
import { speechService } from '../services/speechService';
import { AnimeSingleAssistantVisualizer } from './AnimeSingleAssistantVisualizer';
import { AnimeCharacterPortrait } from './AnimeCharacterPortrait';
import { FloatingScrollButtons } from './FloatingScrollButtons';

interface AiSettingsPageProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AiSettingsPage: React.FC<AiSettingsPageProps> = ({ isOpen, onClose }) => {
  const [aiState, setAiState] = useState<AiConfigState>(() => aiConfigService.getState());
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isAutoSyncingModels, setIsAutoSyncingModels] = useState<boolean>(false);
  const [masterfxSearch, setMasterfxSearch] = useState<string>('');
  const [masterfxCategoryFilter, setMasterfxCategoryFilter] = useState<string>('ALL');
  const [activeTab, setActiveTab] = useState<'models' | 'persona'>('models');
  const [selectedVoiceId, setSelectedVoiceId] = useState<string>(() =>
    speechService.getVoiceId()
  );
  const [voiceSearch, setVoiceSearch] = useState<string>('');
  const [voiceCategoryFilter, setVoiceCategoryFilter] = useState<'ALL' | TtsVoiceCategory>('ALL');
  const [voiceMotionFilter, setVoiceMotionFilter] = useState<'ALL' | VoiceMotionProfileId>('ALL');
  const [previewingVoiceId, setPreviewingVoiceId] = useState<string | null>(null);
  const [isSpeakingLive, setIsSpeakingLive] = useState<boolean>(() => speechService.isSpeaking());
  const activeClickSeqRef = useRef<number>(0);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const modelHealth = aiState.modelHealth || {};
  const masterfxModels = useMemo(
    () =>
      aiState.masterfxModels && aiState.masterfxModels.length > 0
        ? aiState.masterfxModels
        : MASTERFX_PREXZY_MODELS,
    [aiState.masterfxModels]
  );
  const masterfxMeta = aiState.masterfxCatalogMeta;

  useEffect(() => {
    const unsub = aiConfigService.subscribe(() => {
      setAiState({ ...aiConfigService.getState() });
    });
    const unsubVoice = speechService.onVoiceChange((nextId) => {
      setSelectedVoiceId(nextId);
    });
    const unsubSpeak = speechService.subscribe((speaking) => {
      setIsSpeakingLive(speaking);
      if (!speaking) {
        setPreviewingVoiceId(null);
      }
    });
    return () => {
      unsub();
      unsubVoice();
      unsubSpeak();
    };
  }, []);

  // Stop voice preview when closing settings page
  useEffect(() => {
    if (!isOpen) {
      if (previewingVoiceId) {
        speechService.stop();
        setPreviewingVoiceId(null);
      }
    }
  }, [isOpen, previewingVoiceId]);

  // Automatically sync catalog & check models whenever opened (and refresh periodically)
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    const runAutoSync = async (force: boolean) => {
      if (cancelled) return;
      setIsAutoSyncingModels(true);
      try {
        const syncRes = await aiConfigService.fetchMasterfxModels(force);
        if (cancelled) return;
        if (syncRes.fallbackFromRemovedModel) {
          setErrorMsg(
            `Model "${syncRes.fallbackFromRemovedModel}" tidak lagi tersedia. Dialihkan otomatis ke model aktif.`
          );
        }
        await aiConfigService.checkAllMasterfxModels(force);
      } finally {
        if (!cancelled) {
          setIsAutoSyncingModels(false);
        }
      }
    };

    void runAutoSync(false);
    const intervalId = window.setInterval(() => {
      void runAutoSync(true);
    }, 5 * 60_000);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, onClose]);

  const activeMasterfxModelObj = useMemo(
    () =>
      masterfxModels.find(
        (m) => m.id === (aiState.masterfxModel || MASTERFX_DEFAULT_MODEL)
      ) || masterfxModels[0],
    [masterfxModels, aiState.masterfxModel]
  );

  const getMasterfxVendorName = useCallback((m: (typeof masterfxModels)[number]): string | null => {
    if (m.featured || m.category === 'featured') {
      return m.id === 'gemini' ? 'Google' : null;
    }
    const clean = (m.provider || '').replace(/^(MasterFX|Prexzy)\s*·\s*/i, '').trim();
    if (!clean) return 'AI Chat';
    return clean;
  }, []);

  const masterfxFilterGroups = useMemo(() => {
    const VENDOR_PRIORITY = [
      'Google',
      'OpenAI',
      'Anthropic',
      'DeepSeek',
      'Meta',
      'xAI',
      'Mistral',
      'Qwen',
      'NVIDIA',
      'Zhipu GLM',
      'MiniMax',
      'OpenBMB',
      'Xiaomi',
      'StepFun',
      'Laguna',
    ];
    let featuredCount = 0;
    let readyCount = 0;
    let newCount = 0;
    const vendorCounts = new Map<string, number>();

    for (const m of masterfxModels) {
      if (m.featured || m.category === 'featured') featuredCount++;
      if (modelHealth[`masterfx:${m.id}`]?.status === 'ok') readyCount++;
      if (m.isNew) newCount++;
      const vendor = getMasterfxVendorName(m);
      if (vendor) {
        vendorCounts.set(vendor, (vendorCounts.get(vendor) || 0) + 1);
      }
    }

    const sortedVendors = Array.from(vendorCounts.entries())
      .filter(([v]) => v !== 'AI Chat' && v !== 'AI Pro' && v !== 'LLM')
      .sort(([a], [b]) => {
        const ia = VENDOR_PRIORITY.indexOf(a);
        const ib = VENDOR_PRIORITY.indexOf(b);
        if (ia >= 0 && ib >= 0) return ia - ib;
        if (ia >= 0) return -1;
        if (ib >= 0) return 1;
        return a.localeCompare(b);
      });

    const statusTabs: Array<{ id: string; label: string; brand: string }> = [
      { id: 'ALL', label: `Semua (${masterfxModels.length})`, brand: 'all' },
    ];
    if (featuredCount > 0) {
      statusTabs.push({ id: '__featured__', label: `Utama (${featuredCount})`, brand: 'featured' });
    }
    if (readyCount > 0) {
      statusTabs.push({ id: '__ready__', label: `Online (${readyCount})`, brand: 'ready' });
    }
    if (newCount > 0) {
      statusTabs.push({ id: '__new__', label: `Baru (${newCount})`, brand: 'new' });
    }

    const providerTabs: Array<{ id: string; label: string; brand: string }> = [];
    for (const [vendor, count] of sortedVendors) {
      providerTabs.push({ id: `vendor:${vendor}`, label: `${vendor} (${count})`, brand: vendor });
    }
    const otherProCount = (vendorCounts.get('AI Pro') || 0) + (vendorCounts.get('LLM') || 0);
    if (otherProCount > 0) {
      providerTabs.push({ id: 'vendor:AI Pro', label: `Lainnya (${otherProCount})`, brand: 'featured' });
    }
    const aiChatCount = vendorCounts.get('AI Chat') || 0;
    if (aiChatCount > 0) {
      providerTabs.push({ id: 'vendor:AI Chat', label: `AI Chat (${aiChatCount})`, brand: 'chat' });
    }

    return {
      statusTabs,
      providerTabs,
      allTabs: [...statusTabs, ...providerTabs],
    };
  }, [masterfxModels, modelHealth, getMasterfxVendorName]);

  useEffect(() => {
    if (masterfxCategoryFilter === 'ALL') return;
    if (!masterfxFilterGroups.allTabs.some((t) => t.id === masterfxCategoryFilter)) {
      setMasterfxCategoryFilter('ALL');
    }
  }, [masterfxCategoryFilter, masterfxFilterGroups]);

  const filteredMasterfxModels = useMemo(() => {
    const q = masterfxSearch.trim().toLowerCase();
    return masterfxModels.filter((m) => {
      if (masterfxCategoryFilter === '__featured__' && !(m.featured || m.category === 'featured')) {
        return false;
      }
      if (masterfxCategoryFilter === '__ready__' && modelHealth[`masterfx:${m.id}`]?.status !== 'ok') {
        return false;
      }
      if (masterfxCategoryFilter === '__new__' && !m.isNew) {
        return false;
      }
      if (masterfxCategoryFilter.startsWith('vendor:')) {
        const targetVendor = masterfxCategoryFilter.slice('vendor:'.length);
        const mVendor = getMasterfxVendorName(m);
        if (targetVendor === 'AI Pro') {
          if (mVendor !== 'AI Pro' && mVendor !== 'LLM') return false;
        } else if (mVendor !== targetVendor) {
          return false;
        }
      }
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q) ||
        m.provider.toLowerCase().includes(q) ||
        m.tier.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q)
      );
    });
  }, [masterfxModels, masterfxSearch, masterfxCategoryFilter, modelHealth, getMasterfxVendorName]);

  const masterfxSyncTimeLabel = useMemo(() => {
    if (!masterfxMeta?.fetchedAt) return null;
    try {
      return new Date(masterfxMeta.fetchedAt).toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return null;
    }
  }, [masterfxMeta?.fetchedAt]);

  const handleSelectMasterfxModel = async (modelId: string) => {
    const seq = ++activeClickSeqRef.current;
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const checkRes = await aiConfigService.checkModelHealth(modelId);
      if (seq !== activeClickSeqRef.current) return;

      if (checkRes.ok) {
        setSuccessMsg(AI_MODEL_READY_MESSAGE);
        aiConfigService.setMasterfxModel(modelId);
      } else {
        setErrorMsg(AI_MODEL_UNREACHABLE_MESSAGE);
      }
    } catch (err: any) {
      if (err?.name === 'AbortError' || seq !== activeClickSeqRef.current) return;
      setErrorMsg(AI_MODEL_UNREACHABLE_MESSAGE);
    }
  };

  const handleManualSyncMasterfxModels = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsAutoSyncingModels(true);
    try {
      const syncRes = await aiConfigService.fetchMasterfxModels(true);
      const total = syncRes.models.length;
      const addedCount = syncRes.meta.addedIds.length;
      const removedCount = syncRes.meta.removedIds.length;
      const parts: string[] = [`Daftar model disinkronkan: ${total} model AI chat`];
      if (addedCount > 0) parts.push(`+${addedCount} model baru`);
      if (removedCount > 0) parts.push(`-${removedCount} model dihapus`);
      if (syncRes.fallbackFromRemovedModel) {
        parts.push(`"${syncRes.fallbackFromRemovedModel}" hilang, dialihkan otomatis`);
      }
      setSuccessMsg(
        parts.length > 1 ? `${parts[0]} (${parts.slice(1).join(' · ')}).` : `${parts[0]}.`
      );
      await aiConfigService.checkAllMasterfxModels(true);
    } finally {
      setIsAutoSyncingModels(false);
    }
  };

  const onlineModelCount = useMemo(() => {
    let count = 0;
    for (const m of masterfxModels) {
      if (modelHealth[`masterfx:${m.id}`]?.status === 'ok') count++;
    }
    return count;
  }, [masterfxModels, modelHealth]);

  const cleanActiveProvider = useMemo(() => {
    return (activeMasterfxModelObj?.provider || 'MasterFX')
      .replace(/^Prexzy\s*·/i, 'MasterFX ·')
      .replace(/^MasterFX\s*·\s*LLM$/i, 'MasterFX · AI Pro');
  }, [activeMasterfxModelObj?.provider]);

  const showActiveTier = Boolean(
    activeMasterfxModelObj?.tier && !/^llm$/i.test(activeMasterfxModelObj.tier.trim())
  );

  const activeBundle = useMemo(
    () => resolveVoiceCharacterBundle(selectedVoiceId),
    [selectedVoiceId]
  );
  const activeCharacterObj = activeBundle.character;
  const activeVoiceObj = activeBundle.voice;
  const activeMotionObj = activeBundle.motion;

  const voiceCategoryCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: ALL_TTS_VOICES.length };
    for (const v of ALL_TTS_VOICES) {
      counts[v.category] = (counts[v.category] || 0) + 1;
    }
    return counts;
  }, []);

  const voiceMotionCounts = useMemo(() => getVoiceCountByMotionProfile(), []);

  const voiceBundles = useMemo(
    () => ALL_TTS_VOICES.map((v) => resolveVoiceCharacterBundle(v.id)),
    []
  );

  const filteredVoiceBundles = useMemo(() => {
    const q = voiceSearch.trim().toLowerCase();
    return voiceBundles.filter((b) => {
      const { voice: v, character: c, motion: m } = b;
      if (voiceCategoryFilter !== 'ALL' && v.category !== voiceCategoryFilter) {
        return false;
      }
      if (voiceMotionFilter !== 'ALL' && m.id !== voiceMotionFilter) {
        return false;
      }
      if (!q) return true;
      return (
        v.name.toLowerCase().includes(q) ||
        v.tag.toLowerCase().includes(q) ||
        v.description.toLowerCase().includes(q) ||
        v.id.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        c.role.toLowerCase().includes(q) ||
        c.originLabel.toLowerCase().includes(q) ||
        c.gender.toLowerCase().includes(q) ||
        (c.gender === 'female' ? 'wanita perempuan' : c.gender === 'male' ? 'pria laki' : 'robot android').includes(q) ||
        (c.palette?.label || '').toLowerCase().includes(q) ||
        m.label.toLowerCase().includes(q)
      );
    });
  }, [voiceBundles, voiceSearch, voiceCategoryFilter, voiceMotionFilter]);

  const handleSelectAndSpeakVoice = (voiceId: string) => {
    const bundle = resolveVoiceCharacterBundle(voiceId);
    const alreadyActive = activeVoiceObj.id === bundle.voice.id;

    // If user taps the already-selected card while it is speaking, stop cleanly
    if (alreadyActive && previewingVoiceId === bundle.voice.id) {
      speechService.stop();
      setPreviewingVoiceId(null);
      return;
    }

    // Select & sync character + voice immediately
    speechService.setVoiceId(bundle.voice.id);
    setSelectedVoiceId(bundle.voice.id);
    aiPersonaService.getCharacterId();
    setSuccessMsg(
      `${bundle.character.name} (${bundle.character.originLabel}) · ${bundle.voice.name} aktif & berbicara.`
    );
    setErrorMsg(null);

    // Immediately speak greeting on selection — no extra test button required
    speechService.prime();
    setPreviewingVoiceId(bundle.voice.id);
    const sample =
      bundle.character.themeKind === 'robot'
        ? `Sistem aktif. Saya ${bundle.character.name}, unit ${bundle.character.originLabel} siap menganalisa pasar.`
        : `Halo, saya ${bundle.character.name}, ${bundle.character.role} MasterFX Anda.`;
    speechService.previewVoice(bundle.voice.id, sample, () => {
      setPreviewingVoiceId((prev) => (prev === bundle.voice.id ? null : prev));
    });
  };

  const renderConnectionStatus = (
    entry?: { status: 'checking' | 'ok' | 'error'; latencyMs?: number },
    size: 'sm' | 'md' = 'sm'
  ) => {
    const textSize = size === 'md' ? 'text-xs' : 'text-[11px]';
    if (entry?.status === 'checking') {
      return (
        <span className={`inline-flex items-center gap-1.5 ${textSize} font-semibold text-[#9a6318] dark:text-[#e6b365] whitespace-nowrap shrink-0`}>
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          <span>Mengecek...</span>
        </span>
      );
    }
    if (entry?.status === 'ok') {
      return (
        <span className={`inline-flex items-center gap-1.5 ${textSize} font-semibold text-[#2f6b43] dark:text-[#6ec089] whitespace-nowrap shrink-0`}>
          <span className="w-1.5 h-1.5 rounded-full bg-[#3f8f5a] dark:bg-[#6ec089] shrink-0" />
          <span>{AI_MODEL_READY_MESSAGE}</span>
          {entry.latencyMs ? (
            <span className="font-mono-num text-[10.5px] opacity-75">
              · {(entry.latencyMs / 1000).toFixed(1)}d
            </span>
          ) : null}
        </span>
      );
    }
    if (entry?.status === 'error') {
      return (
        <span className={`inline-flex items-center gap-1.5 ${textSize} font-semibold text-[#b04b36] dark:text-[#eb8c76] whitespace-nowrap shrink-0`}>
          <span className="w-1.5 h-1.5 rounded-full bg-[#c25b44] dark:bg-[#eb8c76] shrink-0" />
          <span>{AI_MODEL_UNREACHABLE_MESSAGE}</span>
        </span>
      );
    }
    return (
      <span className={`inline-flex items-center gap-1.5 ${textSize} font-medium text-[#7c7468] dark:text-[#9c9488] whitespace-nowrap shrink-0`}>
        <span className="w-1.5 h-1.5 rounded-full bg-[#9a9082] dark:bg-[#6e675d] shrink-0" />
        <span>{AI_MODEL_UNREACHABLE_MESSAGE}</span>
      </span>
    );
  };

  return (
    <motion.div
      id="ai_settings_fullpage"
      translate="no"
      initial={{ x: '100%', opacity: 0.96 }}
      animate={{ x: '0%', opacity: 1 }}
      exit={{ x: '100%', opacity: 0.96 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className="fixed inset-0 z-[90] flex flex-col bg-[#f6f2e9] dark:bg-[#0f0e0d] text-[#121110] dark:text-[#f5f2eb] font-['Plus_Jakarta_Sans',sans-serif] overflow-hidden select-none will-change-transform notranslate"
    >
      {/* Subtle Editorial Grid */}
      <div className="absolute inset-0 pointer-events-none opacity-25 dark:opacity-10 editorial-ledger-lines z-0" />

      {/* Floating Split-Capsule Header */}
      <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-5 pt-2.5 fintech-floating-header text-left select-none">
        <div className="pointer-events-none max-w-3xl lg:max-w-4xl mx-auto flex items-center justify-between gap-2 sm:gap-3">
          {/* Left Floating Capsule: Back + Title */}
          <div className="pointer-events-auto relative h-[50px] pl-1.5 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2.5 min-w-0 text-left">
            <button
              type="button"
              id="btn_back_from_ai_settings"
              aria-label="Kembali"
              title="Kembali"
              onClick={() => {
                if (previewingVoiceId) {
                  speechService.stop();
                  setPreviewingVoiceId(null);
                }
                onClose();
              }}
              className="w-[38px] h-[38px] shrink-0 rounded-full fintech-pill-inactive active:scale-95 flex items-center justify-center text-[#121110] dark:text-[#f5f2eb] transition-all cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c]" />
            </button>
            <div className="min-w-0 text-left">
              <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] dark:text-[#fb923c] uppercase block leading-none mb-0.5 truncate">
                MasterFX AI
              </span>
              <h1 className="text-[13px] sm:text-sm font-black font-sans text-[#121110] dark:text-[#f5f2eb] tracking-tight uppercase truncate leading-tight">
                Pengaturan AI
              </h1>
            </div>
          </div>

          {/* Right Floating Capsule Button: Sync Models */}
          {activeTab === 'models' && (
            <button
              type="button"
              id="btn_header_sync_models"
              disabled={isAutoSyncingModels}
              onClick={() => void handleManualSyncMasterfxModels()}
              aria-label="Sinkron model AI"
              title="Sinkron model AI"
              className="pointer-events-auto relative w-[50px] h-[50px] shrink-0 rounded-full fintech-capsule hover:border-[#ea580c]/70 hover:text-[#c2410c] dark:hover:text-[#fdba74] flex items-center justify-center text-[#ea580c] dark:text-[#fb923c] transition-all cursor-pointer active:scale-95 disabled:opacity-70"
            >
              <RefreshCw className={`w-4 h-4 ${isAutoSyncingModels ? 'animate-spin' : ''}`} />
            </button>
          )}
        </div>
      </header>

      {/* Scrollable Body flowing smoothly underneath the floating translucent header */}
      <div
        ref={scrollContainerRef}
        className="relative z-10 flex-1 min-h-0 overflow-y-auto overscroll-contain no-scrollbar px-3 sm:px-5 pt-[calc(62px+max(10px,env(safe-area-inset-top,10px)))]"
        style={{ paddingBottom: 'max(64px, env(safe-area-inset-bottom, 64px))' }}
      >
        <div className="max-w-3xl lg:max-w-4xl mx-auto flex flex-col gap-4">
          {/* Symmetrical Floating Capsule Section Switcher */}
          <div className="fintech-capsule rounded-full p-[5px] grid grid-cols-2 gap-1">
            <button
              type="button"
              id="tab_ai_settings_models"
              onClick={() => setActiveTab('models')}
              className={`h-[38px] rounded-full text-xs sm:text-[13px] font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                activeTab === 'models'
                  ? 'bg-[#ea580c] text-[#faf7ef] shadow-xs'
                  : 'text-[#5c5448] dark:text-[#b5ada0] hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>Model AI</span>
            </button>
            <button
              type="button"
              id="tab_ai_settings_persona"
              onClick={() => setActiveTab('persona')}
              className={`h-[38px] rounded-full text-xs sm:text-[13px] font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                activeTab === 'persona'
                  ? 'bg-[#ea580c] text-[#faf7ef] shadow-xs'
                  : 'text-[#5c5448] dark:text-[#b5ada0] hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
              }`}
            >
              <UserRound className="w-3.5 h-3.5 shrink-0" />
              <span>Karakter &amp; Suara</span>
            </button>
          </div>
          {/* Status Alerts */}
          {errorMsg && (
            <div className="rounded-xl px-3.5 py-3 bg-[#f4e7e0] dark:bg-[#261b18] border border-[#dfc3b8] dark:border-[#3e2924] flex items-start gap-2.5 text-xs text-[#b04b36] dark:text-[#f29d89]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="flex-1 leading-relaxed font-semibold">{errorMsg}</span>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                aria-label="Tutup pesan"
                className="p-0.5 opacity-75 hover:opacity-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {successMsg && (
            <div className="rounded-xl px-3.5 py-3 bg-[#e9efe2] dark:bg-[#1a241e] border border-[#c6d5be] dark:border-[#2a3b30] flex items-start gap-2.5 text-xs text-[#2f6b43] dark:text-[#6ec089]">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="flex-1 leading-relaxed font-semibold">{successMsg}</span>
              <button
                type="button"
                onClick={() => setSuccessMsg(null)}
                aria-label="Tutup pesan"
                className="p-0.5 opacity-75 hover:opacity-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {activeTab === 'models' ? (
            <>
              {/* Active Model Summary Card — single clean surface, no nested sub-cards */}
              <section id="section_masterfx_dashboard" className="fintech-card rounded-2xl p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-[#f4ece4] dark:bg-[#241b16] border border-[#e3d3c3] dark:border-[#3d2d22] flex items-center justify-center shrink-0">
                  <AiBrandIcon
                    brand={`${activeMasterfxModelObj.id} ${activeMasterfxModelObj.name} ${activeMasterfxModelObj.provider}`}
                    className="w-6 h-6"
                  />
                </div>
                <div className="min-w-0">
                  <span className="text-[11px] font-semibold text-[#ea580c] dark:text-[#fb923c] block leading-none mb-1">
                    Model Aktif
                  </span>
                  <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-[#121110] dark:text-[#f5f2eb] leading-snug truncate">
                    {activeMasterfxModelObj.name}
                  </h2>
                </div>
              </div>

              <div className="pt-0.5 shrink-0">
                {renderConnectionStatus(modelHealth[`masterfx:${activeMasterfxModelObj.id}`], 'md')}
              </div>
            </div>

            <div className="mt-3.5 pt-3.5 border-t border-[#e5ded1] dark:border-[#302b26] space-y-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#5c5448] dark:text-[#a69e91]">
                <span className="font-semibold text-[#121110] dark:text-[#e7e2d8]">{cleanActiveProvider}</span>
                {showActiveTier && (
                  <>
                    <span aria-hidden="true" className="text-[#c0b6a5] dark:text-[#4e473e]">·</span>
                    <span>{activeMasterfxModelObj.tier}</span>
                  </>
                )}
                <span aria-hidden="true" className="text-[#c0b6a5] dark:text-[#4e473e]">·</span>
                <span className="font-mono-num">
                  {onlineModelCount} dari {masterfxModels.length} model online
                </span>
              </div>

              {activeMasterfxModelObj.description && (
                <p className="text-xs sm:text-[13px] text-[#5c5448] dark:text-[#a69e91] leading-relaxed">
                  {activeMasterfxModelObj.description}
                </p>
              )}
            </div>
          </section>

          {/* Model Catalog & Picker */}
          <section id="section_masterfx_models" className="fintech-card rounded-2xl p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3 pb-3.5 mb-4 border-b border-[#e5ded1] dark:border-[#302b26]">
              <div className="min-w-0">
                <h2 className="text-[15px] font-extrabold tracking-tight text-[#121110] dark:text-[#f5f2eb] leading-tight truncate">
                  Pilih Model AI
                </h2>
                <p className="text-xs text-[#7c7468] dark:text-[#a69e91] mt-0.5 truncate">
                  {masterfxModels.length} model tersedia
                  <span aria-hidden="true"> · </span>
                  {masterfxMeta?.source === 'fallback'
                    ? 'Katalog cadangan lokal'
                    : masterfxSyncTimeLabel
                      ? `Sinkron ${masterfxSyncTimeLabel}`
                      : 'Sinkron otomatis'}
                </p>
              </div>
              <button
                type="button"
                id="btn_sync_masterfx_models"
                disabled={isAutoSyncingModels}
                onClick={() => void handleManualSyncMasterfxModels()}
                className="h-9 px-3.5 rounded-full fintech-pill-inactive hover:border-[#ea580c]/50 text-xs font-semibold text-[#3f3931] dark:text-[#e7e2d8] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer active:scale-95 transition-all disabled:opacity-70"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c] ${isAutoSyncingModels ? 'animate-spin' : ''}`} />
                <span>{isAutoSyncingModels ? 'Mengecek' : 'Sinkron'}</span>
              </button>
            </div>

            {/* Live Catalog Change Notice (Added / Removed models) */}
            {((masterfxMeta?.addedIds?.length || 0) > 0 || (masterfxMeta?.removedIds?.length || 0) > 0) && (
              <div className="mb-4 rounded-xl px-3.5 py-2.5 bg-[#f4ede0] dark:bg-[#231e17] border border-[#e2d4bc] dark:border-[#3d3324] flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6d4f20] dark:text-[#e6b365]">
                <span className="font-bold text-[#ea580c] dark:text-[#fb923c]">
                  Pembaruan Katalog:
                </span>
                {masterfxMeta.addedIds.length > 0 && (
                  <span className="font-semibold">
                    +{masterfxMeta.addedIds.length} model baru
                  </span>
                )}
                {masterfxMeta.removedIds.length > 0 && (
                  <span className="font-semibold text-[#b04b36] dark:text-[#eb8c76]">
                    -{masterfxMeta.removedIds.length} model dihapus
                    {masterfxMeta.removedNames.length > 0 && masterfxMeta.removedNames.length <= 3
                      ? ` (${masterfxMeta.removedNames.join(', ')})`
                      : ''}
                  </span>
                )}
              </div>
            )}

            {/* Search & Two Separated Wrapped Filter Groups */}
            <div className="space-y-3.5 mb-4">
              <div className="relative">
                <Search className="w-4 h-4 text-[#7c7468] dark:text-[#a69e91] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  id="input_search_masterfx_models"
                  value={masterfxSearch}
                  onChange={(e) => setMasterfxSearch(e.target.value)}
                  placeholder="Cari nama atau penyedia model AI..."
                  className="w-full h-10 fintech-input focus:border-[#ea580c] dark:focus:border-[#fb923c] pl-9 pr-9 rounded-xl text-[13px] text-[#121110] dark:text-[#f5f2eb] placeholder-[#9b9284] outline-none select-text"
                />
                {masterfxSearch && (
                  <button
                    type="button"
                    onClick={() => setMasterfxSearch('')}
                    aria-label="Hapus pencarian"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#7c7468] hover:text-[#121110] dark:hover:text-[#f5f2eb] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Group 1: Filter & Status */}
              <div className="space-y-2">
                <span className="block text-[11px] font-semibold text-[#7c7468] dark:text-[#9c9488]">
                  Filter &amp; Status
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {masterfxFilterGroups.statusTabs.map((tab) => {
                    const active = masterfxCategoryFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setMasterfxCategoryFilter(tab.id)}
                        className={`h-8 px-3.5 rounded-full text-[11.5px] font-semibold whitespace-nowrap border inline-flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer ${
                          active
                            ? 'bg-[#ea580c] border-[#ea580c] text-[#faf7ef] shadow-xs'
                            : 'fintech-pill-inactive text-[#4c453b] dark:text-[#c7bfb2] hover:border-[#ea580c]/45'
                        }`}
                      >
                        <AiBrandIcon brand={tab.brand} className="w-3.5 h-3.5" inverted={active} />
                        <span className="font-mono-num">{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Group 2: Penyedia Model AI */}
              <div className="space-y-2 pt-3 border-t border-[#ebe3d5] dark:border-[#2a2520]">
                <span className="block text-[11px] font-semibold text-[#7c7468] dark:text-[#9c9488]">
                  Penyedia Model AI
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {masterfxFilterGroups.providerTabs.map((tab) => {
                    const active = masterfxCategoryFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setMasterfxCategoryFilter(tab.id)}
                        className={`h-8 px-3.5 rounded-full text-[11.5px] font-semibold whitespace-nowrap border inline-flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer ${
                          active
                            ? 'bg-[#ea580c] border-[#ea580c] text-[#faf7ef] shadow-xs'
                            : 'fintech-pill-inactive text-[#4c453b] dark:text-[#c7bfb2] hover:border-[#ea580c]/45'
                        }`}
                      >
                        <AiBrandIcon brand={tab.brand} className="w-3.5 h-3.5" inverted={active} />
                        <span className="font-mono-num">{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {filteredMasterfxModels.length === 0 ? (
              <div className="py-8 px-4 text-center space-y-3 border-t border-[#ebe3d5] dark:border-[#2a2520]">
                <p className="text-xs font-medium text-[#5c5448] dark:text-[#a69e91]">
                  Tidak ada model AI yang cocok dengan pencarian atau filter ini.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setMasterfxSearch('');
                    setMasterfxCategoryFilter('ALL');
                  }}
                  className="h-9 px-4 rounded-full fintech-pill-inactive text-xs font-semibold text-[#ea580c] dark:text-[#fb923c] hover:border-[#ea580c]/50 active:scale-95 transition-all cursor-pointer"
                >
                  Tampilkan Semua ({masterfxModels.length})
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredMasterfxModels.map((m) => {
                  const isSelected = activeMasterfxModelObj.id === m.id;
                  const checkState = modelHealth[`masterfx:${m.id}`];
                  const cleanProvider = (m.provider || '')
                    .replace(/^Prexzy\s*·/i, 'MasterFX ·')
                    .replace(/^MasterFX\s*·\s*LLM$/i, 'MasterFX · AI Pro');
                  const showTier = Boolean(m.tier && !/^llm$/i.test(m.tier.trim()));
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => void handleSelectMasterfxModel(m.id)}
                      className={`w-full rounded-xl border p-3.5 text-left transition-colors cursor-pointer flex flex-col gap-2.5 ${
                        isSelected
                          ? 'bg-[#f4ece4] dark:bg-[#241b16] border-[#d96930]/65'
                          : 'bg-[#faf7f0] dark:bg-[#191714] border-[#e5ded1] dark:border-[#2e2923] hover:border-[#d9b89c] dark:hover:border-[#4b382c]'
                      }`}
                    >
                      {/* Row 1: Brand Symbol, Model Name & Selection Indicator */}
                      <div className="flex items-center justify-between gap-2.5 w-full">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-8 h-8 rounded-lg bg-[#efe9dc] dark:bg-[#24201b] border border-[#e3dac9] dark:border-[#342f28] flex items-center justify-center shrink-0">
                            <AiBrandIcon brand={`${m.id} ${m.name} ${cleanProvider}`} className="w-4 h-4" />
                          </span>
                          <span className="text-[13.5px] font-bold text-[#121110] dark:text-[#f5f2eb] truncate">
                            {m.name}
                          </span>
                        </div>
                        {isSelected ? (
                          <span className="w-5 h-5 rounded-full bg-[#ea580c] text-[#faf7ef] flex items-center justify-center shrink-0">
                            <Check className="w-3 h-3" />
                          </span>
                        ) : (
                          <span className="w-5 h-5 rounded-full border border-[#cfc6b6] dark:border-[#463f36] bg-[#faf7f0] dark:bg-transparent shrink-0" />
                        )}
                      </div>

                      {/* Row 2: Description */}
                      <p className="text-xs text-[#5c5448] dark:text-[#a69e91] leading-relaxed line-clamp-2">
                        {m.description}
                      </p>

                      {/* Row 3: Unboxed Metadata & Inline Live Status */}
                      <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-[#e8e0d2] dark:border-[#2a2520] w-full">
                        <div className="flex items-center gap-1.5 min-w-0 text-[11px] text-[#7c7468] dark:text-[#9c9488] truncate">
                          <span className="font-semibold text-[#c2541a] dark:text-[#fb923c] truncate">
                            {cleanProvider}
                          </span>
                          {showTier && (
                            <>
                              <span aria-hidden="true" className="text-[#c0b6a5] dark:text-[#4e473e]">·</span>
                              <span className="truncate">{m.tier}</span>
                            </>
                          )}
                          {m.isNew && (
                            <>
                              <span aria-hidden="true" className="text-[#c0b6a5] dark:text-[#4e473e]">·</span>
                              <span className="font-semibold text-[#ea580c] dark:text-[#fb923c] shrink-0">Baru</span>
                            </>
                          )}
                        </div>
                        {renderConnectionStatus(checkState, 'sm')}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

              <section className="fintech-card rounded-2xl p-4 sm:p-5">
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-xl bg-[#e9efe2] dark:bg-[#1a241e] border border-[#c6d5be] dark:border-[#2a3b30] flex items-center justify-center shrink-0 mt-0.5">
                    <ShieldCheck className="w-4 h-4 text-[#2f6b43] dark:text-[#6ec089]" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-[13.5px] font-bold text-[#121110] dark:text-[#f5f2eb] mb-1">
                      Pengalihan Otomatis
                    </h2>
                    <p className="text-xs text-[#5c5448] dark:text-[#a69e91] leading-relaxed">
                      Jika model yang sedang dipilih sedang offline, MasterFX AI otomatis beralih ke
                      model lain yang tersedia agar analisa pasar dan tanya jawab tetap berjalan lancar.
                    </p>
                  </div>
                </div>
              </section>
            </>
          ) : (
            <>
              {/* Unified Active Character & Voice Hero (auto-speaks when any card is tapped, no test button) */}
              <section id="section_active_persona" className="fintech-card rounded-2xl p-4 sm:p-5">
                <div className="flex items-center gap-3.5">
                  <button
                    type="button"
                    onClick={() => handleSelectAndSpeakVoice(activeVoiceObj.id)}
                    aria-label={previewingVoiceId === activeVoiceObj.id ? 'Hentikan suara karakter aktif' : 'Putar sapaan karakter aktif'}
                    className="shrink-0 flex items-end justify-center cursor-pointer active:scale-95 transition-transform"
                  >
                    <AnimeSingleAssistantVisualizer
                      voiceState={
                        previewingVoiceId === activeVoiceObj.id || isSpeakingLive
                          ? 'speaking'
                          : 'idle'
                      }
                      voiceId={activeVoiceObj.id}
                      size="compact"
                    />
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-[11px] font-semibold text-[#ea580c] dark:text-[#fb923c] leading-none">
                        Karakter Aktif
                      </span>
                      <span
                        className={`text-[10.5px] font-bold leading-none ${
                          activeCharacterObj.gender === 'robot'
                            ? 'text-[#0891b2] dark:text-[#22d3ee]'
                            : activeCharacterObj.gender === 'male'
                            ? 'text-[#2563eb] dark:text-[#60a5fa]'
                            : 'text-[#ea580c] dark:text-[#fb923c]'
                        }`}
                      >
                        {activeCharacterObj.gender === 'robot'
                          ? 'Robot'
                          : activeCharacterObj.gender === 'male'
                          ? 'Pria'
                          : 'Wanita'}
                      </span>
                    </div>
                    <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-[#121110] dark:text-[#f5f2eb] leading-snug truncate">
                      {activeCharacterObj.name}
                    </h2>
                    <p className="text-xs font-semibold text-[#5c5448] dark:text-[#b8b0a3] truncate">
                      {activeCharacterObj.originLabel} · {activeVoiceObj.name}
                    </p>
                    <p className="text-[11px] text-[#7c7468] dark:text-[#9c9488] mt-1 line-clamp-2 leading-relaxed">
                      {activeCharacterObj.role} — {activeVoiceObj.description}
                    </p>
                  </div>
                </div>
              </section>

              {/* Unified Character & Voice Catalog (135 unique cultural, national & robot cards in symmetrical grid) */}
              <section id="section_ai_voices" className="fintech-card rounded-2xl p-4 sm:p-5">
                <div className="pb-3.5 mb-4 border-b border-[#e5ded1] dark:border-[#302b26]">
                  <h2 className="text-[15px] font-extrabold tracking-tight text-[#121110] dark:text-[#f5f2eb] leading-tight">
                    Pilih Karakter &amp; Suara
                  </h2>
                  <p className="text-xs text-[#7c7468] dark:text-[#a69e91] mt-0.5">
                    {ALL_TTS_VOICES.length} karakter unik · ketuk kartu untuk langsung memilih &amp; mendengarkan suara
                  </p>
                </div>

                {/* Search, Category & Character Filter */}
                <div className="space-y-3 mb-4">
                  <div className="relative">
                    <Search className="w-4 h-4 text-[#7c7468] dark:text-[#a69e91] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      id="input_search_ai_voices"
                      value={voiceSearch}
                      onChange={(e) => setVoiceSearch(e.target.value)}
                      placeholder="Cari nama suara, karakter anime, bahasa, atau efek..."
                      className="w-full h-10 fintech-input focus:border-[#ea580c] dark:focus:border-[#fb923c] pl-9 pr-9 rounded-xl text-[13px] text-[#121110] dark:text-[#f5f2eb] placeholder-[#9b9284] outline-none select-text"
                    />
                    {voiceSearch && (
                      <button
                        type="button"
                        onClick={() => setVoiceSearch('')}
                        aria-label="Hapus pencarian suara"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#7c7468] hover:text-[#121110] dark:hover:text-[#f5f2eb] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Category Tabs */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {TTS_VOICE_CATEGORIES.map((cat) => {
                      const active = voiceCategoryFilter === cat.id;
                      const count = voiceCategoryCounts[cat.id] || 0;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setVoiceCategoryFilter(cat.id)}
                          className={`h-8 px-3.5 rounded-full text-[11.5px] font-semibold whitespace-nowrap border inline-flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer ${
                            active
                              ? 'bg-[#ea580c] border-[#ea580c] text-[#faf7ef] shadow-xs'
                              : 'fintech-pill-inactive text-[#4c453b] dark:text-[#c7bfb2] hover:border-[#ea580c]/45'
                          }`}
                        >
                          <span className="font-mono-num">
                            {cat.label} ({count})
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Voice Style / Motion Profile Filter Strip */}
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                    <button
                      type="button"
                      onClick={() => setVoiceMotionFilter('ALL')}
                      className={`h-8 px-3.5 rounded-full text-[11.5px] font-semibold whitespace-nowrap border shrink-0 transition-all active:scale-95 cursor-pointer ${
                        voiceMotionFilter === 'ALL'
                          ? 'bg-[#121110] dark:bg-[#f5f2eb] border-[#121110] dark:border-[#f5f2eb] text-[#faf7ef] dark:text-[#121110] shadow-xs'
                          : 'fintech-pill-inactive text-[#4c453b] dark:text-[#c7bfb2] hover:border-[#ea580c]/45'
                      }`}
                    >
                      Semua Gaya ({ALL_TTS_VOICES.length})
                    </button>
                    {(Object.keys(VOICE_MOTION_PROFILES) as VoiceMotionProfileId[]).map((mId) => {
                      const prof = VOICE_MOTION_PROFILES[mId];
                      const active = voiceMotionFilter === mId;
                      const count = voiceMotionCounts[mId] || 0;
                      const shortLabel = prof.label.split('&')[0].trim();
                      return (
                        <button
                          key={mId}
                          type="button"
                          onClick={() => setVoiceMotionFilter(active ? 'ALL' : mId)}
                          className={`h-8 px-3.5 rounded-full text-[11.5px] font-semibold whitespace-nowrap border inline-flex items-center gap-1.5 shrink-0 transition-all active:scale-95 cursor-pointer ${
                            active
                              ? 'bg-[#f4ece4] dark:bg-[#2a1d15] border-[#ea580c] text-[#c2410c] dark:text-[#fb923c]'
                              : 'fintech-pill-inactive text-[#4c453b] dark:text-[#c7bfb2] hover:border-[#ea580c]/45'
                          }`}
                        >
                          <span>{shortLabel}</span>
                          <span className="font-mono-num text-[10px] opacity-70">{count}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {filteredVoiceBundles.length === 0 ? (
                  <div className="py-8 px-4 text-center space-y-3 border-t border-[#ebe3d5] dark:border-[#2a2520]">
                    <p className="text-xs font-medium text-[#5c5448] dark:text-[#a69e91]">
                      Tidak ada kombinasi karakter &amp; suara yang cocok dengan pencarian ini.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setVoiceSearch('');
                        setVoiceCategoryFilter('ALL');
                        setVoiceMotionFilter('ALL');
                      }}
                      className="h-9 px-4 rounded-full fintech-pill-inactive text-xs font-semibold text-[#ea580c] dark:text-[#fb923c] active:scale-95 transition-all cursor-pointer"
                    >
                      Tampilkan Semua ({ALL_TTS_VOICES.length})
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3">
                    {filteredVoiceBundles.map(({ voice, character, motion }) => {
                      const isSelected = activeVoiceObj.id === voice.id;
                      const isSpeakingThis =
                        isSelected && (previewingVoiceId === voice.id || isSpeakingLive);
                      const genderLabel =
                        character.gender === 'robot'
                          ? 'Robot'
                          : character.gender === 'male'
                          ? 'Pria'
                          : 'Wanita';
                      const genderColor =
                        character.gender === 'robot'
                          ? 'text-[#0891b2] dark:text-[#22d3ee]'
                          : character.gender === 'male'
                          ? 'text-[#2563eb] dark:text-[#60a5fa]'
                          : 'text-[#ea580c] dark:text-[#fb923c]';
                      return (
                        <button
                          key={voice.id}
                          type="button"
                          onClick={() => handleSelectAndSpeakVoice(voice.id)}
                          aria-pressed={isSelected}
                          aria-label={`Pilih & dengar ${character.name} (${character.originLabel}, ${voice.name})`}
                          className={`group rounded-2xl border p-2.5 sm:p-3 flex flex-col text-left transition-colors cursor-pointer active:scale-[0.98] ${
                            isSelected
                              ? 'bg-[#faf4ec] dark:bg-[#241b16] border-[#ea580c] ring-1 ring-[#ea580c]/30'
                              : 'bg-[#faf7f0] dark:bg-[#191714] border-[#e5ded1] dark:border-[#2e2923] hover:border-[#d9b89c] dark:hover:border-[#4b382c]'
                          }`}
                        >
                          {/* Tall Symmetrical Portrait Stage */}
                          <div className="relative w-full aspect-square rounded-xl bg-[#f3ede1]/75 dark:bg-[#211d18]/75 overflow-hidden flex items-end justify-center mb-2.5">
                            {isSelected ? (
                              <AnimeSingleAssistantVisualizer
                                voiceId={voice.id}
                                voiceState={isSpeakingThis ? 'speaking' : 'idle'}
                                size="card"
                                className="w-full h-full"
                              />
                            ) : (
                              <AnimeCharacterPortrait
                                character={character}
                                alt={`${character.name} - ${character.originLabel}`}
                                loading="lazy"
                                className="w-full h-full"
                              />
                            )}

                            {/* Top-right selection check / speaking pulse */}
                            {isSelected && (
                              <span
                                className={`absolute top-2 right-2 w-6 h-6 rounded-full flex items-center justify-center shadow-sm ${
                                  isSpeakingThis
                                    ? 'bg-[#059669] text-[#faf7ef]'
                                    : 'bg-[#ea580c] text-[#faf7ef]'
                                }`}
                              >
                                <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                              </span>
                            )}
                          </div>

                          {/* Row 1: Character Name + Gender/Robot Label */}
                          <div className="flex items-baseline justify-between gap-1.5 w-full">
                            <span className="text-[13.5px] sm:text-sm font-extrabold text-[#121110] dark:text-[#f5f2eb] truncate">
                              {character.name}
                            </span>
                            <span className={`text-[10.5px] font-bold shrink-0 ${genderColor}`}>
                              {genderLabel}
                            </span>
                          </div>

                          {/* Row 2: Origin/Culture & Voice Label */}
                          <div className="flex items-center gap-1.5 mt-0.5 min-w-0 w-full">
                            {character.palette?.swatchHex && (
                              <span
                                aria-hidden="true"
                                className="w-2 h-2 rounded-full shrink-0 border border-black/15"
                                style={{ backgroundColor: character.palette.swatchHex }}
                              />
                            )}
                            <span className="text-[11px] font-semibold text-[#5c5448] dark:text-[#b5ada0] truncate">
                              {character.originLabel} · {voice.name}
                            </span>
                          </div>

                          {/* Row 3: Concise Role & Description */}
                          <p className="text-[10.5px] text-[#7c7468] dark:text-[#9c9488] leading-snug line-clamp-2 mt-1">
                            {motion.label} · {voice.description}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </div>

      {/* Subtle Translucent Floating Bottom Fade */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 inset-x-0 h-12 z-20 fintech-floating-footer"
      />

      <FloatingScrollButtons
        containerRef={scrollContainerRef}
        idPrefix="ai_settings"
        isActive={isOpen}
        bottomOffset="calc(14px + max(10px, env(safe-area-inset-bottom, 0px)))"
      />
    </motion.div>
  );
};
