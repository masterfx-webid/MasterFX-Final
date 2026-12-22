import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import type {
  DrawingTemplateItem,
  DrawingTemplateStyle,
  EnginePenStroke,
} from '../utils/drawingToolsEngine';
import {
  isStrokeMatchingTemplate,
  isStrokeStyleAtDefault,
} from '../utils/drawingToolsEngine';
import { BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';

export const TemplateGridPlusIcon: React.FC<{ className?: string }> = ({
  className = 'w-4 h-4',
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
  >
    <rect x="3.5" y="3.5" width="7" height="7" rx="1" />
    <rect x="13.5" y="3.5" width="7" height="7" rx="1" />
    <rect x="3.5" y="13.5" width="7" height="7" rx="1" />
    <line x1="17" y1="14" x2="17" y2="20" />
    <line x1="14" y1="17" x2="20" y2="17" />
  </svg>
);

const TemplateStyleSwatch: React.FC<{
  style: DrawingTemplateStyle;
  isDarkTheme: boolean;
}> = ({ style, isDarkTheme }) => {
  if (style.positionConfig) {
    return (
      <span
        className={`w-[22px] h-[16px] rounded-[4px] border overflow-hidden flex flex-col shrink-0 ${
          isDarkTheme ? 'border-[#363a45]' : 'border-[#e5e5e5]'
        }`}
        aria-hidden="true"
      >
        <span
          className="flex-1 w-full"
          style={{
            backgroundColor: style.positionConfig.targetFillColor || '#089981',
            opacity: Math.max(0.45, Math.min(1, style.positionConfig.targetFillOpacity ?? 0.35) + 0.3),
          }}
        />
        <span
          className="flex-1 w-full"
          style={{
            backgroundColor: style.positionConfig.stopFillColor || '#f23645',
            opacity: Math.max(0.45, Math.min(1, style.positionConfig.stopFillOpacity ?? 0.35) + 0.3),
          }}
        />
      </span>
    );
  }

  const strokeWidth = Math.max(1.25, Math.min(3, Number(style.width) || 1));
  const dashArray =
    style.lineStyle === 'DASHED'
      ? '4 2.5'
      : style.lineStyle === 'DOTTED'
        ? '1.5 2.5'
        : undefined;
  const hasFill =
    Boolean(style.fillColor) &&
    style.fillEnabled !== false &&
    (style.fillOpacity ?? 0) > 0;

  return (
    <span
      className={`w-[22px] h-[16px] rounded-[4px] border flex items-center justify-center shrink-0 overflow-hidden ${
        isDarkTheme ? 'border-[#363a45] bg-[#1e222d]' : 'border-[#e5e5e5] bg-[#ffffff]'
      }`}
      style={
        hasFill
          ? {
              backgroundColor: style.fillColor,
              borderColor: style.color || (isDarkTheme ? '#363a45' : '#e5e5e5'),
            }
          : undefined
      }
      aria-hidden="true"
    >
      <svg viewBox="0 0 20 12" className="w-[18px] h-[10px]">
        <line
          x1="2"
          y1="6"
          x2="18"
          y2="6"
          stroke={style.color || '#64748b'}
          strokeWidth={strokeWidth}
          strokeDasharray={dashArray}
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
};

interface DrawingTemplateMenuContentProps {
  stroke: EnginePenStroke;
  toolLabel: string;
  templates: DrawingTemplateItem[];
  isDarkTheme: boolean;
  onOpenSaveModal: () => void;
  onApplyDefault: () => void;
  onApplyTemplate: (template: DrawingTemplateItem) => void;
  onDeleteTemplate: (templateId: string) => void;
  inSheet?: boolean;
}

export const DrawingTemplateMenuContent: React.FC<DrawingTemplateMenuContentProps> = ({
  stroke,
  toolLabel,
  templates,
  isDarkTheme,
  onOpenSaveModal,
  onApplyDefault,
  onApplyTemplate,
  onDeleteTemplate,
  inSheet = false,
}) => {
  const isAtDefault = isStrokeStyleAtDefault(stroke);
  const dividerCls = isDarkTheme ? 'border-[#2a2e39]' : 'border-[#e5e5e5]';
  const rowHoverCls = isDarkTheme ? 'hover:bg-[#2a2e39]' : 'hover:bg-[#f0f0f0]';
  const mutedTextCls = isDarkTheme ? 'text-[#8a8a8a]' : 'text-[#737373]';

  return (
    <div className="text-[13px] font-medium select-none">
      {/* Scope Header */}
      <div
        className={`px-3.5 py-2 border-b ${dividerCls} flex items-center justify-between gap-2 ${
          isDarkTheme ? 'bg-[#2a2e39]' : 'bg-[#f0f0f0]'
        }`}
      >
        <span className={`text-[10px] font-bold uppercase tracking-wider shrink-0 ${mutedTextCls}`}>
          Template
        </span>
        <span className="text-[10.5px] font-black uppercase tracking-wide text-[#ea580c] dark:text-[#fb923c] truncate">
          {toolLabel}
        </span>
      </div>

      {/* Primary TradingView Template Actions */}
      <div className={`border-b ${dividerCls}`}>
        <button
          type="button"
          onClick={onOpenSaveModal}
          className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer font-semibold transition-colors ${rowHoverCls}`}
        >
          <span className="whitespace-nowrap truncate">Simpan sebagai...</span>
          <Plus className={`w-4 h-4 shrink-0 ${mutedTextCls}`} strokeWidth={1} />
        </button>

        <button
          type="button"
          onClick={onApplyDefault}
          className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer font-semibold border-t ${dividerCls} transition-colors ${rowHoverCls}`}
        >
          <span className="flex items-center gap-2 min-w-0">
            <RotateCcw className={`w-3.5 h-3.5 shrink-0 ${mutedTextCls}`} strokeWidth={1} />
            <span className="whitespace-nowrap truncate">Terapkan default</span>
          </span>
          {isAtDefault && (
            <Check
              className="w-4 h-4 shrink-0 text-[#ea580c] dark:text-[#fb923c]"
              strokeWidth={1.5}
            />
          )}
        </button>
      </div>

      {/* Saved Templates Section */}
      {templates.length > 0 ? (
        <div>
          <div className={`px-3.5 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider ${mutedTextCls}`}>
            Tersimpan ({templates.length})
          </div>
          <div
            className={`${inSheet ? 'max-h-[42vh]' : 'max-h-48'} overflow-y-auto divide-y ${
              isDarkTheme ? 'divide-[#2a2e39]/70' : 'divide-[#e5e5e5]/70'
            }`}
          >
            {templates.map((tpl) => {
              const isMatched = isStrokeMatchingTemplate(stroke, tpl);
              return (
                <div
                  key={tpl.id}
                  className={`flex items-center justify-between transition-colors ${rowHoverCls}`}
                >
                  <button
                    type="button"
                    onClick={() => onApplyTemplate(tpl)}
                    className="flex-1 px-3.5 py-2.5 flex items-center gap-2.5 text-left cursor-pointer min-w-0"
                  >
                    <TemplateStyleSwatch style={tpl.style} isDarkTheme={isDarkTheme} />
                    <span className="flex-1 min-w-0">
                      <span className="block truncate font-semibold">{tpl.name}</span>
                      {tpl.style.labelText && (
                        <span className={`block truncate text-[10.5px] ${mutedTextCls}`}>
                          “{tpl.style.labelText}”
                        </span>
                      )}
                    </span>
                    {isMatched && (
                      <Check
                        className="w-4 h-4 shrink-0 text-[#ea580c] dark:text-[#fb923c]"
                        strokeWidth={1.5}
                      />
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label={`Hapus template ${tpl.name}`}
                    title={`Hapus template ${tpl.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteTemplate(tpl.id);
                    }}
                    className={`px-3 py-2.5 ${mutedTextCls} hover:text-[#dc2626] cursor-pointer shrink-0 transition-colors`}
                  >
                    <Trash2 className="w-3.5 h-3.5" strokeWidth={1} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className={`px-3.5 py-3 text-[11.5px] ${mutedTextCls}`}>
          Belum ada template tersimpan untuk {toolLabel}.
        </div>
      )}
    </div>
  );
};

interface SaveDrawingTemplateModalProps {
  isOpen: boolean;
  toolLabel: string;
  existingTemplates: DrawingTemplateItem[];
  isDarkTheme: boolean;
  onClose: () => void;
  onSave: (name: string) => void;
}

export const SaveDrawingTemplateModal: React.FC<SaveDrawingTemplateModalProps> = ({
  isOpen,
  toolLabel,
  existingTemplates,
  isDarkTheme,
  onClose,
  onSave,
}) => {
  const [name, setName] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setName('');
    const raf = requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  const trimmed = name.trim();
  const duplicateTemplate = trimmed
    ? existingTemplates.find((t) => t.name.trim().toLowerCase() === trimmed.toLowerCase())
    : undefined;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!trimmed) return;
    onSave(trimmed);
    onClose();
  };

  const surfaceCls = isDarkTheme
    ? 'bg-[#1e222d] border-[#2a2e39] text-[#e5e5e5]'
    : 'bg-[#ffffff] border-[#e5e5e5] text-[#131722]';
  const dividerCls = isDarkTheme ? 'border-[#2a2e39]' : 'border-[#e5e5e5]';
  const mutedCls = isDarkTheme ? 'text-[#8a8a8a]' : 'text-[#737373]';

  return createPortal(
    <div
      className="fixed inset-0 z-[260] flex items-center justify-center p-4 bg-[#131722]/60 pointer-events-auto select-none font-['Plus_Jakarta_Sans',sans-serif]"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-sm rounded-2xl border shadow-2xl overflow-hidden ${surfaceCls}`}
      >
        <div
          className={`px-4 py-3 border-b ${dividerCls} flex items-center justify-between gap-2 ${
            isDarkTheme ? 'bg-[#2a2e39]' : 'bg-[#f0f0f0]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[#ea580c] dark:text-[#fb923c] shrink-0">
              <TemplateGridPlusIcon className="w-4 h-4" />
            </span>
            <h3 className="text-[13px] font-black uppercase tracking-wide truncate">
              Simpan Template Gambar
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog simpan template"
            className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
              isDarkTheme
                ? 'text-[#8a8a8a] hover:bg-[#2a2e39] hover:text-[#e5e5e5]'
                : 'text-[#737373] hover:bg-[#f0f0f0] hover:text-[#131722]'
            }`}
          >
            <X className="w-4 h-4" strokeWidth={1} />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="drawing_template_name_input"
              className={`text-[11px] font-bold uppercase tracking-wider ${mutedCls}`}
            >
              Nama Template
            </label>
            <span className="text-[10.5px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-md bg-[#ea580c]/12 text-[#ea580c] dark:text-[#fb923c]">
              {toolLabel}
            </span>
          </div>

          <input
            ref={inputRef}
            id="drawing_template_name_input"
            type="text"
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Mis. BSL, Support H4, TP 1..."
            className={`w-full h-10 px-3 rounded-xl border text-[13px] font-medium focus:border-[#ea580c] focus:outline-none transition-colors ${
              isDarkTheme
                ? 'bg-[#2a2e39] border-[#363a45] text-[#e5e5e5] placeholder:text-[#737373]'
                : 'bg-[#f0f0f0] border-[#e5e5e5] text-[#131722] placeholder:text-[#737373]'
            }`}
          />

          {duplicateTemplate && (
            <p className="text-[11.5px] font-medium text-[#ea580c] dark:text-[#fb923c]">
              Template “{duplicateTemplate.name}” sudah ada — simpan untuk menimpa pengaturan lama.
            </p>
          )}

          {existingTemplates.length > 0 && (
            <div className="space-y-1.5 pt-0.5">
              <span className={`block text-[10.5px] font-semibold ${mutedCls}`}>
                Atau pilih nama yang ada untuk menimpa:
              </span>
              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                {existingTemplates.map((tpl) => {
                  const selected = tpl.name.toLowerCase() === trimmed.toLowerCase();
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => {
                        setName(tpl.name);
                        inputRef.current?.focus();
                      }}
                      className={`px-2.5 py-1 rounded-lg border text-[11.5px] font-semibold cursor-pointer transition-colors ${
                        selected
                          ? 'border-[#ea580c] bg-[#ea580c]/15 text-[#ea580c] dark:text-[#fb923c]'
                          : isDarkTheme
                            ? 'border-[#363a45] bg-[#2a2e39] text-[#e5e5e5] hover:border-[#737373]'
                            : 'border-[#e5e5e5] bg-[#f0f0f0] text-[#131722] hover:border-[#737373]'
                      }`}
                    >
                      {tpl.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className={`px-4 py-3 border-t ${dividerCls} flex items-center justify-end gap-2`}>
          <button
            type="button"
            onClick={onClose}
            className={`h-9 px-4 rounded-xl border text-[12.5px] font-semibold cursor-pointer transition-colors ${
              isDarkTheme
                ? 'border-[#363a45] bg-[#2a2e39] text-[#e5e5e5] hover:bg-[#2a2e39]'
                : 'border-[#e5e5e5] bg-[#f0f0f0] text-[#131722] hover:bg-[#f0f0f0]'
            }`}
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={!trimmed}
            className={`h-9 px-4 rounded-xl text-[12.5px] font-bold cursor-pointer transition-all disabled:opacity-45 disabled:cursor-not-allowed ${BTN_PRIMARY_FINTECH}`}
          >
            {duplicateTemplate ? 'Timpa Template' : 'Simpan'}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
};
