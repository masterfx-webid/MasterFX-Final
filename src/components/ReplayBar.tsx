import React, { useState, useRef, useEffect } from 'react';
import { 
  Scissors, 
  Play, 
  Pause, 
  StepBack, 
  StepForward, 
  FastForward, 
  X, 
} from 'lucide-react';
import { Candle } from '../types';
import { BTN_ACTIVE_FINTECH, BTN_TAB_ACTIVE_FINTECH, BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';

interface ReplayBarProps {
  isActive: boolean;
  isCutMode: boolean;
  isPlaying: boolean;
  replayIndex: number;
  totalCandles: number;
  currentCandle?: Candle | null;
  speed: number; // in milliseconds
  granularity?: number;
  onOpenTimeframeModal?: () => void;
  onToggleCutMode: () => void;
  onStepBackward: () => void;
  onTogglePlay: () => void;
  onStepForward: () => void;
  onChangeSpeed: (speedMs: number) => void;
  onJumpToRealtime: () => void;
  onCloseReplay: () => void;
  onSeek: (index: number) => void;
}

const SPEED_OPTIONS = [
  { label: '0.1x', ms: 5000, desc: '1 bar / 5 detik' },
  { label: '0.5x', ms: 2000, desc: '1 bar / 2 detik' },
  { label: '1x', ms: 1000, desc: '1 bar / 1 detik' },
  { label: '2x', ms: 500, desc: '2 bar / detik' },
  { label: '3x', ms: 333, desc: '3 bar / detik' },
  { label: '5x', ms: 200, desc: '5 bar / detik' },
  { label: '10x', ms: 100, desc: '10 bar / detik' },
];

export const ReplayBar: React.FC<ReplayBarProps> = React.memo(({
  isActive,
  isCutMode,
  isPlaying,
  replayIndex,
  totalCandles,
  speed,
  onToggleCutMode,
  onStepBackward,
  onTogglePlay,
  onStepForward,
  onChangeSpeed,
  onJumpToRealtime,
  onCloseReplay,
}) => {
  const [isSpeedOpen, setIsSpeedOpen] = useState(false);
  const dockRef = useRef<HTMLDivElement | null>(null);
  const speedButtonRef = useRef<HTMLButtonElement | null>(null);
  const [speedMenuPos, setSpeedMenuPos] = useState<{ left: number; bottom: number }>({ left: 16, bottom: 72 });

  const computeSpeedMenuPos = () => {
    if (!speedButtonRef.current) return null;
    const btnRect = speedButtonRef.current.getBoundingClientRect();
    const dockRect = dockRef.current?.getBoundingClientRect();
    const popupWidth = 188;
    const viewportGap = 14;
    const minLeft = dockRect ? Math.max(viewportGap, dockRect.left + 6) : viewportGap;
    const maxLeft = dockRect
      ? Math.min(window.innerWidth - popupWidth - viewportGap, dockRect.right - popupWidth - 6)
      : window.innerWidth - popupWidth - viewportGap;
    const desiredLeft = btnRect.left + btnRect.width / 2 - popupWidth / 2;
    const clampedLeft = Math.max(minLeft, Math.min(maxLeft, desiredLeft));
    const anchorTop = dockRect ? dockRect.top : btnRect.top - 7;
    return {
      left: Math.round(clampedLeft),
      bottom: Math.round(window.innerHeight - anchorTop + 12),
    };
  };

  // Update speed menu position relative to dock & button whenever opened or resized
  useEffect(() => {
    if (!isSpeedOpen) return;
    const update = () => {
      const next = computeSpeedMenuPos();
      if (next) setSpeedMenuPos(next);
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [isSpeedOpen]);

  if (!isActive) return null;

  const currentSpeedOption = SPEED_OPTIONS.find((s) => s.ms === speed) || SPEED_OPTIONS[2]; // default 1x
  const isAtEnd = replayIndex >= totalCandles - 1;
  const isAtStart = replayIndex <= 0;

  const handleSpeedButtonClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isSpeedOpen) {
      const next = computeSpeedMenuPos();
      if (next) setSpeedMenuPos(next);
    }
    setIsSpeedOpen((prev) => !prev);
  };

  return (
    <>
      <div
        className="w-full px-2.5 sm:px-4 pt-1 pb-1.5 shrink-0 z-30 bg-transparent pointer-events-none select-none font-['Plus_Jakarta_Sans',sans-serif]"
      >
        <div
          ref={dockRef}
          id="replay_bar_bottom_dock"
          className="pointer-events-auto relative w-full max-w-[540px] sm:max-w-[560px] lg:max-w-2xl mx-auto h-[50px] rounded-full fintech-capsule px-[7px] sm:px-2 flex items-center gap-1 min-[390px]:gap-1.5 sm:gap-2"
        >
          {/* Left Group (3 equal circular buttons) */}
          <div className="flex items-center gap-1 min-[390px]:gap-1.5 sm:gap-2 shrink-0">
            {/* 1. Cut / Select Bar Point Button */}
            <button
              id="btn_replay_cut_mode"
              type="button"
              onClick={onToggleCutMode}
              title={isCutMode ? 'Batalkan mode potong' : 'Potong: Pilih candle pada grafik untuk memotong histori'}
              aria-label={isCutMode ? 'Batalkan mode potong' : 'Potong histori candle'}
              className={`w-9 h-9 rounded-full transition-all cursor-pointer flex items-center justify-center shrink-0 active:scale-95 border ${
                isCutMode
                  ? BTN_ACTIVE_FINTECH
                  : 'bg-[#f0f0f0] dark:bg-[#2a2e39] hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] border-[#e5e5e5] dark:border-[#363a45]'
              }`}
            >
              <Scissors className={`w-3.5 h-3.5 ${isCutMode ? 'text-[#ffffff]' : 'text-[#ea580c] dark:text-[#fb923c]'}`} />
            </button>

            {/* 2. Speed Pill Selector */}
            <div className="relative shrink-0">
              <button
                ref={speedButtonRef}
                id="btn_replay_speed_toggle"
                type="button"
                onClick={handleSpeedButtonClick}
                title="Atur Kecepatan Simulasi Replay"
                aria-label="Atur Kecepatan Simulasi Replay"
                className={`w-9 h-9 rounded-full text-[10.5px] font-mono-num font-black uppercase transition-all cursor-pointer flex items-center justify-center active:scale-95 border ${
                  isSpeedOpen
                    ? BTN_ACTIVE_FINTECH
                    : 'bg-[#f0f0f0] dark:bg-[#2a2e39] hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] border-[#e5e5e5] dark:border-[#363a45]'
                }`}
              >
                <span>{currentSpeedOption.label}</span>
              </button>
            </div>

            {/* 3. Step Backward Button */}
            <button
              id="btn_replay_step_backward"
              type="button"
              onClick={onStepBackward}
              disabled={isAtStart}
              title="Mundur 1 Bar / Candle"
              aria-label="Mundur 1 Bar"
              className="w-9 h-9 rounded-full transition-colors cursor-pointer flex items-center justify-center shrink-0 hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39] active:scale-95 border border-[#e5e5e5] dark:border-[#363a45] bg-[#ffffff] dark:bg-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] disabled:opacity-30 disabled:pointer-events-none"
            >
              <StepBack className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Center Primary CTA: Play / Pause Button (Centered Symmetrically) */}
          <button
            id="btn_replay_play_pause"
            type="button"
            onClick={onTogglePlay}
            title={isPlaying ? 'Jeda Simulasi' : 'Mulai Putar Simulasi Bar'}
            aria-label={isPlaying ? 'Jeda Simulasi' : 'Putar Simulasi'}
            className={`flex-1 min-w-[76px] h-9 px-3 rounded-full transition-all cursor-pointer flex items-center justify-center gap-1.5 active:scale-[0.98] border ${
              isPlaying
                ? BTN_ACTIVE_FINTECH
                : BTN_PRIMARY_FINTECH
            }`}
          >
            {isPlaying ? (
              <>
                <Pause className="w-3.5 h-3.5 shrink-0" />
                <span className="text-[10.5px] font-mono-num font-bold uppercase leading-none">Jeda</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 shrink-0" />
                <span className="text-[10.5px] font-mono-num font-bold uppercase leading-none">Putar</span>
              </>
            )}
          </button>

          {/* Right Group (3 equal circular buttons matching Left Group) */}
          <div className="flex items-center gap-1 min-[390px]:gap-1.5 sm:gap-2 shrink-0">
            {/* 4. Step Forward Button */}
            <button
              id="btn_replay_step_forward"
              type="button"
              onClick={onStepForward}
              disabled={isAtEnd}
              title="Maju 1 Bar / Candle"
              aria-label="Maju 1 Bar"
              className="w-9 h-9 rounded-full transition-colors cursor-pointer flex items-center justify-center shrink-0 hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39] active:scale-95 border border-[#e5e5e5] dark:border-[#363a45] bg-[#ffffff] dark:bg-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] disabled:opacity-30 disabled:pointer-events-none"
            >
              <StepForward className="w-3.5 h-3.5" />
            </button>

            {/* 5. Jump to End (Realtime) */}
            <button
              id="btn_replay_jump_realtime"
              type="button"
              onClick={onJumpToRealtime}
              title="Lompat ke Data Terkini (Real-time)"
              aria-label="Lompat ke Data Terkini"
              className="w-9 h-9 rounded-full shrink-0 flex items-center justify-center text-[#737373] dark:text-[#8a8a8a] hover:text-[#ea580c] dark:hover:text-[#fb923c] transition-colors cursor-pointer hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39] active:scale-95 border border-[#e5e5e5] dark:border-[#363a45] bg-[#ffffff] dark:bg-[#2a2e39]"
            >
              <FastForward className="w-3.5 h-3.5" />
            </button>

            {/* 6. Close Replay Button */}
            <button
              id="btn_replay_close_bar"
              type="button"
              onClick={onCloseReplay}
              title="Tutup Mode Bar Replay"
              aria-label="Tutup Mode Bar Replay"
              className="w-9 h-9 rounded-full shrink-0 fintech-pill-primary hover:bg-[#ea580c] hover:text-[#ffffff] hover:border-[#ea580c] active:scale-95 flex items-center justify-center transition-all cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Speed Dropdown Menu */}
      {isSpeedOpen && (
        <>
          <div
            className="pointer-events-auto fixed inset-0 z-40"
            onClick={() => setIsSpeedOpen(false)}
          />
          <div
            id="menu_replay_speed_options"
            style={{
              position: 'fixed',
              left: `${speedMenuPos.left}px`,
              bottom: `${speedMenuPos.bottom}px`,
            }}
            className="pointer-events-auto z-50 fintech-popover rounded-2xl p-1.5 w-[188px] overflow-hidden font-['Plus_Jakarta_Sans',sans-serif]"
          >
            <div className="px-3 py-1.5 mb-0.5 text-[10px] font-mono-num font-black uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a] border-b border-[#e5e5e5] dark:border-[#2a2e39]">
              KECEPATAN REPLAY
            </div>
            {SPEED_OPTIONS.map((opt) => {
              const isSelected = opt.ms === speed;
              return (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => {
                    onChangeSpeed(opt.ms);
                    setIsSpeedOpen(false);
                  }}
                  className={`w-full text-left px-3 py-1.5 rounded-xl text-xs font-mono-num font-bold flex items-center justify-between gap-2 transition-colors cursor-pointer bg-transparent ${
                    isSelected
                      ? BTN_TAB_ACTIVE_FINTECH
                      : 'text-[#131722] dark:text-[#e5e5e5] hover:bg-[#f0f0f0]/60 dark:hover:bg-[#2a2e39] hover:text-[#ea580c] dark:hover:text-[#fb923c]'
                  }`}
                >
                  <span>{opt.label}</span>
                  <span className={`text-[10px] whitespace-nowrap ${isSelected ? 'opacity-85' : 'text-[#737373] dark:text-[#8a8a8a]'}`}>
                    {opt.desc}
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}
    </>
  );
});

ReplayBar.displayName = 'ReplayBar';
