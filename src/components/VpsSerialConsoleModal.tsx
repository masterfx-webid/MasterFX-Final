import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import {
  Check,
  ClipboardPaste,
  Copy,
  Loader2,
  Play,
  RefreshCw,
  Terminal as TerminalIcon,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { vpsShopApi } from '../services/vpsShopService';
import { BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';

export interface VpsSerialConsoleModalProps {
  orderId: string;
  vpsName: string;
  publicIp?: string | null;
  loginUser?: string | null;
  agentPort: number;
  onDetectedAgentToken?: (token: string, agentPort: number) => void;
  onClose: () => void;
}

type ConsoleState = 'connecting' | 'connected' | 'disconnected' | 'error';

const TOKEN_RE = /TOKEN_AGEN=([0-9a-f]{32,128})/i;
const PORT_RE = /AGENT_PORT=(\d{2,5})/i;

export const VpsSerialConsoleModal: React.FC<VpsSerialConsoleModalProps> = ({
  orderId,
  vpsName,
  publicIp,
  loginUser,
  agentPort,
  onDetectedAgentToken,
  onClose,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<XTerm | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const bufRef = useRef<string>('');
  const disposedRef = useRef<boolean>(false);

  const [connState, setConnState] = useState<ConsoleState>('connecting');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [consoleMode, setConsoleMode] = useState<string>('serial');
  const [detectedToken, setDetectedToken] = useState<string | null>(null);
  const [detectedPort, setDetectedPort] = useState<number>(agentPort);
  const [copiedToken, setCopiedToken] = useState(false);

  const safePort =
    agentPort === 443 ? 443 : Math.max(1024, Math.min(65535, Math.round(Number(agentPort) || 3847)));

  const sendRaw = useCallback((text: string) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(text);
      } catch {
        // ignore closed socket
      }
    }
  }, []);

  const handleIncomingText = useCallback(
    (rawText: string) => {
      const term = termRef.current;
      if (term && rawText) {
        term.write(rawText);
      }
      if (!rawText) return;
      const cleaned = rawText
        .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
        .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '');
      bufRef.current += cleaned;
      if (bufRef.current.length > 24_000) {
        bufRef.current = bufRef.current.slice(-16_000);
      }
      const pm = PORT_RE.exec(bufRef.current);
      if (pm?.[1]) {
        const parsed = Number(pm[1]);
        if (Number.isInteger(parsed) && parsed >= 1024 && parsed <= 65535) {
          setDetectedPort(parsed);
        }
      }
      const tm = TOKEN_RE.exec(bufRef.current);
      if (tm?.[1]) {
        setDetectedToken(tm[1].trim());
      }
    },
    []
  );

  const connectConsole = useCallback(async () => {
    if (disposedRef.current) return;
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }

    setConnState('connecting');
    setErrorMsg(null);

    const term = termRef.current;
    term?.writeln('\r\n\x1b[38;5;208m[MasterFX]\x1b[0m Meminta sesi konsol VPS...');

    try {
      const session = await vpsShopApi.createConsoleTicket(orderId);
      if (disposedRef.current) return;
      setConsoleMode(session.mode || 'serial');

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}${session.wsPath}`;
      const ws = new WebSocket(wsUrl);
      ws.binaryType = 'arraybuffer';
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposedRef.current) {
          ws.close();
          return;
        }
        setConnState('connected');
        termRef.current?.writeln(
          '\x1b[32m[Terhubung]\x1b[0m Tekan Enter jika layar kosong untuk memunculkan prompt login.\r\n'
        );
        // Gentle wake after short delay so idle getty shows login prompt
        window.setTimeout(() => {
          if (wsRef.current === ws && ws.readyState === WebSocket.OPEN) {
            try {
              ws.send('\r');
            } catch {
              // ignore
            }
          }
        }, 700);
        termRef.current?.focus();
      };

      ws.onmessage = (ev) => {
        if (disposedRef.current) return;
        const data = ev.data;
        if (typeof data === 'string') {
          handleIncomingText(data);
        } else if (data instanceof ArrayBuffer) {
          handleIncomingText(new TextDecoder().decode(new Uint8Array(data)));
        } else if (data instanceof Blob) {
          void data
            .text()
            .then((txt) => handleIncomingText(txt))
            .catch(() => {});
        }
      };

      ws.onerror = () => {
        if (disposedRef.current) return;
        setConnState('error');
        setErrorMsg('Terjadi gangguan saat menyambungkan WebSocket konsol VPS.');
      };

      ws.onclose = (ev) => {
        if (disposedRef.current) return;
        if (wsRef.current === ws) wsRef.current = null;
        setConnState('disconnected');
        termRef.current?.writeln(
          `\r\n\x1b[33m[Terputus]\x1b[0m Sesi konsol ditutup${ev.reason ? `: ${ev.reason}` : ''}.`
        );
      };
    } catch (err: any) {
      if (disposedRef.current) return;
      const msg = err?.message || 'Gagal membuka konsol VPS.';
      setConnState('error');
      setErrorMsg(msg);
      termRef.current?.writeln(`\r\n\x1b[31m[Gagal]\x1b[0m ${msg}`);
    }
  }, [handleIncomingText, orderId]);

  useEffect(() => {
    disposedRef.current = false;
    const container = containerRef.current;
    if (!container) return undefined;

    const term = new XTerm({
      cursorBlink: true,
      fontSize: 12,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
      theme: {
        background: '#0d1117',
        foreground: '#e6edf3',
        cursor: '#ea580c',
        selectionBackground: 'rgba(234, 88, 12, 0.35)',
      },
      scrollback: 3000,
      convertEol: false,
    });
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(container);
    try {
      fitAddon.fit();
    } catch {
      // ignore initial fit race
    }

    termRef.current = term;
    fitRef.current = fitAddon;

    const onDataDisposable = term.onData((data) => {
      sendRaw(data);
    });

    const handleResize = () => {
      try {
        fitAddon.fit();
      } catch {
        // ignore
      }
    };
    window.addEventListener('resize', handleResize);
    const fitTimer = window.setTimeout(handleResize, 120);

    void connectConsole();

    return () => {
      disposedRef.current = true;
      window.clearTimeout(fitTimer);
      window.removeEventListener('resize', handleResize);
      onDataDisposable.dispose();
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
        wsRef.current = null;
      }
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
  }, [connectConsole, sendRaw]);

  const handleInstallAgent = () => {
    const origin =
      typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
    const cmd = `curl -fsSL "${origin}/api/vps/install.sh?port=${safePort}" | sudo bash\r`;
    sendRaw(cmd);
    termRef.current?.focus();
  };

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        sendRaw(text);
        termRef.current?.focus();
      }
    } catch {
      // ignore clipboard denial
    }
  };

  const handleCopyToken = () => {
    if (!detectedToken) return;
    navigator.clipboard?.writeText(detectedToken).catch(() => {});
    setCopiedToken(true);
    window.setTimeout(() => setCopiedToken(false), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Konsol VPS ${vpsName}`}
    >
      <div className="w-full sm:max-w-3xl h-[88dvh] sm:h-[82vh] bg-[#0d1117] text-[#e6edf3] rounded-t-2xl sm:rounded-2xl border border-[#2a2e39] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-3.5 py-2.5 bg-[#161b22] border-b border-[#2a2e39] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <TerminalIcon className="w-4 h-4 text-[#ea580c] shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-bold text-white truncate">
                Konsol VPS · {vpsName}
              </div>
              <div className="text-[10px] font-mono text-neutral-400 truncate">
                {loginUser || 'root'}@{publicIp || '—'} · {consoleMode.toUpperCase()}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span
              className={`h-6 px-2 rounded-full text-[10px] font-bold inline-flex items-center gap-1 border ${
                connState === 'connected'
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : connState === 'connecting'
                    ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                    : 'bg-red-500/15 text-red-300 border-red-500/30'
              }`}
            >
              {connState === 'connected' ? (
                <Wifi className="w-3 h-3" />
              ) : connState === 'connecting' ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <WifiOff className="w-3 h-3" />
              )}
              <span>
                {connState === 'connected'
                  ? 'Terhubung'
                  : connState === 'connecting'
                    ? 'Menyambung'
                    : 'Terputus'}
              </span>
            </span>

            <button
              type="button"
              onClick={() => void connectConsole()}
              title="Sambung ulang konsol"
              aria-label="Sambung ulang konsol"
              className="h-7 w-7 rounded-lg border border-[#30363d] bg-[#21262d] hover:border-[#ea580c] text-neutral-200 inline-flex items-center justify-center cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${connState === 'connecting' ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup konsol"
              className="h-7 w-7 rounded-lg border border-[#30363d] bg-[#21262d] hover:border-red-400 text-neutral-200 inline-flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Auto-detected Token Banner */}
        {detectedToken && (
          <div className="px-3.5 py-2 bg-emerald-950/70 border-b border-emerald-500/30 flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
            <div className="min-w-0">
              <div className="font-bold text-emerald-300">
                Agen MasterFX terpasang (Port {detectedPort})
              </div>
              <div className="font-mono text-[10px] text-emerald-100/80 truncate max-w-[230px] sm:max-w-sm">
                TOKEN_AGEN={detectedToken}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleCopyToken}
                className="h-7 px-2.5 rounded-lg border border-emerald-500/40 bg-emerald-900/50 text-emerald-200 font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                {copiedToken ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copiedToken ? 'Disalin' : 'Salin Token'}</span>
              </button>
              {onDetectedAgentToken && (
                <button
                  type="button"
                  onClick={() => onDetectedAgentToken(detectedToken, detectedPort)}
                  className={`h-7 px-2.5 rounded-lg ${BTN_PRIMARY_FINTECH} font-bold cursor-pointer`}
                >
                  Hubungkan Sekarang
                </button>
              )}
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="px-3.5 py-2 bg-red-950/70 border-b border-red-500/30 text-[11px] text-red-200 shrink-0">
            {errorMsg}
          </div>
        )}

        {/* Quick Actions Toolbar */}
        <div className="px-2.5 py-2 bg-[#161b22] border-b border-[#2a2e39] flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
          <button
            type="button"
            disabled={connState !== 'connected'}
            onClick={handleInstallAgent}
            className="h-7 px-2.5 rounded-lg bg-[#ea580c] hover:bg-[#c2410c] disabled:opacity-45 text-white text-[10.5px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
          >
            <Play className="w-3 h-3" />
            <span>Pasang Agen (Port {safePort})</span>
          </button>
          <button
            type="button"
            disabled={connState !== 'connected'}
            onClick={() => void handlePaste()}
            className="h-7 px-2 rounded-lg border border-[#30363d] bg-[#21262d] disabled:opacity-45 text-[10.5px] font-semibold text-neutral-200 inline-flex items-center gap-1 shrink-0 cursor-pointer"
          >
            <ClipboardPaste className="w-3 h-3" />
            <span>Tempel</span>
          </button>
          {[
            { label: 'Enter', seq: '\r' },
            { label: 'Tab', seq: '\t' },
            { label: 'Ctrl+C', seq: '\x03' },
            { label: 'Esc', seq: '\x1b' },
            { label: '↑', seq: '\x1b[A' },
            { label: '↓', seq: '\x1b[B' },
          ].map((k) => (
            <button
              key={k.label}
              type="button"
              disabled={connState !== 'connected'}
              onClick={() => {
                sendRaw(k.seq);
                termRef.current?.focus();
              }}
              className="h-7 px-2 rounded-lg border border-[#30363d] bg-[#21262d] disabled:opacity-45 text-[10.5px] font-mono font-bold text-neutral-200 shrink-0 cursor-pointer"
            >
              {k.label}
            </button>
          ))}
        </div>

        {/* Terminal Viewport */}
        <div
          ref={containerRef}
          className="flex-1 min-h-0 w-full p-2 bg-[#0d1117] overflow-hidden"
          onClick={() => termRef.current?.focus()}
        />
      </div>
    </div>
  );
};
