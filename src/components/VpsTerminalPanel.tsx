import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import {
  ArrowDown,
  Check,
  ClipboardPaste,
  Copy,
  Eraser,
  HelpCircle,
  Keyboard,
  Maximize2,
  Minimize2,
  Play,
  RefreshCw,
  Terminal as TerminalIcon,
  Wifi,
  WifiOff,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { vpsAutoTradeService } from '../services/vpsAutoTradeService';
import { vpsStreamService } from '../services/vpsStreamService';

interface VpsTerminalPanelProps {
  host: string;
  username: string;
  agentPort?: number;
  onClose: () => void;
}

type TerminalConnState = 'connecting' | 'connected' | 'disconnected';

const IME_SENTINEL = '\u200B';

function generateTerminalId(): string {
  const bytes = new Uint8Array(6);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `term_${hex}`;
}

function applyCtrlModifier(ch: string): string {
  const code = ch.charCodeAt(0);
  if (code >= 97 && code <= 122) {
    return String.fromCharCode(code - 96);
  }
  if (code >= 64 && code <= 95) {
    return String.fromCharCode(code - 64);
  }
  if (ch === '?') return '\x7f';
  return ch;
}

function extractVisibleTerminalText(term: XTerm): string {
  const buf = term.buffer.active;
  const start = buf.viewportY;
  const end = Math.min(buf.length - 1, start + term.rows - 1);
  const lines: string[] = [];
  for (let row = start; row <= end; row++) {
    const line = buf.getLine(row);
    if (line) {
      lines.push(line.translateToString(true));
    }
  }
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') {
    lines.pop();
  }
  return lines.join('\n');
}

interface MasterFxHelpItem {
  cmd: string;
  desc: string;
  showInBanner?: boolean;
}

function getMasterFxHelpCommands(agentPort: number): MasterFxHelpItem[] {
  const raw = Math.round(Number(agentPort) || 3847);
  const port = raw === 443 ? 443 : Math.max(1024, Math.min(65535, raw));
  return [
    {
      cmd: 'systemctl status masterfx-autotrade',
      desc: 'Cek status layanan Auto-Trade 24/7',
      showInBanner: true,
    },
    {
      cmd: 'systemctl restart masterfx-autotrade',
      desc: 'Restart engine auto-trade VPS',
      showInBanner: true,
    },
    {
      cmd: 'journalctl -u masterfx-autotrade -f',
      desc: 'Pantau log live (Ctrl+C keluar)',
      showInBanner: true,
    },
    {
      cmd: 'journalctl -u masterfx-autotrade -n 40',
      desc: 'Tampilkan 40 baris log terakhir',
      showInBanner: true,
    },
    {
      cmd: `curl -s http://127.0.0.1:${port}/health`,
      desc: 'Cek status HTTP & SQLite agen',
      showInBanner: true,
    },
    {
      cmd: 'ls -lh /opt/masterfx-autotrade',
      desc: 'Cek file agen, state.json & folder data/',
      showInBanner: true,
    },
    {
      cmd: `ss -tulpn | grep ${port}`,
      desc: 'Cek port agen aktif di VPS Linux',
      showInBanner: true,
    },
    {
      cmd: 'systemctl stop masterfx-autotrade',
      desc: 'Hentikan sementara layanan 24/7',
    },
    {
      cmd: 'systemctl start masterfx-autotrade',
      desc: 'Jalankan kembali layanan 24/7',
    },
    {
      cmd: 'ls -lh /opt/masterfx-autotrade/data',
      desc: 'Cek database masterfx-vps.sqlite',
    },
    {
      cmd: 'ufw status',
      desc: 'Cek aturan firewall UFW di VPS',
    },
  ];
}

function padBoxRow(plainText: string, styledText = plainText, innerWidth = 41): string {
  const pad = Math.max(0, innerWidth - plainText.length);
  return `\x1b[38;5;244m│\x1b[0m ${styledText}${' '.repeat(pad)} \x1b[38;5;244m│\x1b[0m`;
}

function writeMasterFxWelcomeBanner(
  term: XTerm,
  _host: string,
  _username: string,
  agentPort: number
) {
  const raw = Math.round(Number(agentPort) || 3847);
  const port = raw === 443 ? 443 : Math.max(1024, Math.min(65535, raw));
  const topBorder = `\x1b[38;5;244m╭${'─'.repeat(43)}╮\x1b[0m`;
  const midBorder = `\x1b[38;5;244m├${'─'.repeat(43)}┤\x1b[0m`;
  const botBorder = `\x1b[38;5;244m╰${'─'.repeat(43)}╯\x1b[0m`;

  // 35-col Unicode block logo centered inside 41-col inner box (3 spaces left + 35 + 3 spaces right)
  const logoLines: Array<[string, string]> = [
    ['█▄ ▄█ ▄▀▄ ▄▀▀ ▀█▀ █▀▀ █▀▄', '   █▀▀ ▀▄▀'],
    ['█ ▀ █ █▀█ ▀▀▄  █  █▀  █▀▄', '   █▀   █ '],
    ['▀   ▀ ▀ ▀ ▀▀▀  ▀  ▀▀▀ ▀ ▀', '   ▀   ▀ ▀'],
  ];

  term.writeln(topBorder);
  for (const [left, right] of logoLines) {
    const plain = `   ${left}${right}   `;
    const styled = `   \x1b[1;38;5;48m${left}\x1b[1;38;5;208m${right}\x1b[0m   `;
    term.writeln(padBoxRow(plain, styled, 41));
  }

  const subPlain = `MASTERFX VPS 24/7 · PORT ${port}`;
  const subPadLeft = Math.floor((41 - subPlain.length) / 2);
  const subPadRight = Math.max(0, 41 - subPlain.length - subPadLeft);
  const subFullPlain = `${' '.repeat(subPadLeft)}${subPlain}${' '.repeat(subPadRight)}`;
  const subStyled = `${' '.repeat(subPadLeft)}\x1b[1;97mMASTERFX VPS 24/7\x1b[38;5;245m · \x1b[1;38;5;214mPORT ${port}\x1b[0m${' '.repeat(subPadRight)}`;
  term.writeln(padBoxRow(subFullPlain, subStyled, 41));

  term.writeln(midBorder);
  term.writeln(
    padBoxRow(
      'PERINTAH BANTUAN KELOLA MASTERFX',
      '\x1b[1;38;5;214mPERINTAH BANTUAN KELOLA MASTERFX\x1b[0m',
      41
    )
  );

  const bannerCommands = getMasterFxHelpCommands(port).filter((item) => item.showInBanner);
  for (const item of bannerCommands) {
    term.writeln(padBoxRow(item.cmd, `\x1b[38;5;81m${item.cmd}\x1b[0m`, 41));
    const descPlain = `  ${item.desc}`;
    term.writeln(padBoxRow(descPlain, `\x1b[38;5;247m${descPlain}\x1b[0m`, 41));
  }

  term.writeln(botBorder);
  term.writeln('\x1b[38;5;246mMenyambungkan PTY · Ketuk (?) untuk salin\x1b[0m');
}

export const VpsTerminalPanel: React.FC<VpsTerminalPanelProps> = ({
  host,
  username,
  agentPort = 3847,
  onClose,
}) => {
  const isTouchViewport =
    typeof window !== 'undefined' ? window.innerWidth < 768 : false;

  const terminalIdRef = useRef<string>(generateTerminalId());
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<XTerm | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const resizeTimerRef = useRef<number | null>(null);
  const inertiaRafRef = useRef<number | null>(null);
  const mountedRef = useRef<boolean>(true);
  const userClosedRef = useRef<boolean>(false);
  const startingRef = useRef<boolean>(false);
  const sessionAttemptRef = useRef<number>(0);
  const suppressNextTapRef = useRef<boolean>(false);
  const isScrolledUpRef = useRef<boolean>(false);

  const [connState, setConnState] = useState<TerminalConnState>('connecting');
  const [ptyStatusText, setPtyStatusText] = useState<string>('Menyiapkan PTY...');
  const [activeUsername, setActiveUsername] = useState<string>(username || 'root');
  const [activeHostname, setActiveHostname] = useState<string>(host);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(isTouchViewport);
  const [fontSize, setFontSize] = useState<number>(() =>
    typeof window !== 'undefined' && window.innerWidth < 480 ? 10 : 13
  );
  const fontSizeRef = useRef<number>(fontSize);

  const [ctrlActive, setCtrlActive] = useState<boolean>(false);
  const ctrlActiveRef = useRef<boolean>(false);
  const connStateRef = useRef<TerminalConnState>('connecting');

  const [scrolledLines, setScrolledLines] = useState<number>(0);
  const [hasSelection, setHasSelection] = useState<boolean>(false);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [showHelpSheet, setShowHelpSheet] = useState<boolean>(false);
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);
  const [showPasteFallback, setShowPasteFallback] = useState<boolean>(false);
  const [pasteFallbackText, setPasteFallbackText] = useState<string>('');
  const [viewportBox, setViewportBox] = useState<{ height: number; offsetTop: number } | null>(null);

  useEffect(() => {
    ctrlActiveRef.current = ctrlActive;
  }, [ctrlActive]);

  useEffect(() => {
    connStateRef.current = connState;
  }, [connState]);

  useEffect(() => {
    fontSizeRef.current = fontSize;
  }, [fontSize]);

  const stopScrollInertia = useCallback(() => {
    if (inertiaRafRef.current !== null) {
      cancelAnimationFrame(inertiaRafRef.current);
      inertiaRafRef.current = null;
    }
  }, []);

  const refreshScrollState = useCallback(() => {
    const term = termRef.current;
    if (!term) return;
    const buf = term.buffer.active;
    const isAlt = buf.type === 'alternate';
    const diff = isAlt ? 0 : Math.max(0, buf.baseY - buf.viewportY);
    isScrolledUpRef.current = diff > 0;
    setScrolledLines((prev) => (prev !== diff ? diff : prev));
  }, []);

  const syncPtyDimensions = useCallback(() => {
    const term = termRef.current;
    const fitAddon = fitAddonRef.current;
    if (!term || !fitAddon || !containerRef.current) return;
    try {
      fitAddon.fit();
      if (connStateRef.current === 'connected') {
        vpsStreamService.resizeTerminal(terminalIdRef.current, term.cols, term.rows);
        setPtyStatusText(`PTY ${term.cols}x${term.rows}`);
      }
      refreshScrollState();
    } catch {
      // ignore transient resize errors while mounting/unmounting
    }
  }, [refreshScrollState]);

  const sendInputWithModifiers = useCallback((rawData: string) => {
    if (connStateRef.current !== 'connected' || !rawData) return;
    let outgoing = rawData;
    if (ctrlActiveRef.current && rawData.length === 1) {
      outgoing = applyCtrlModifier(rawData);
      setCtrlActive(false);
    }
    vpsStreamService.sendTerminalInput(terminalIdRef.current, outgoing);
  }, []);

  const waitForRemoteWsConnected = useCallback(async (timeoutMs = 7000): Promise<boolean> => {
    if (vpsStreamService.isConnected() && vpsStreamService.getMode() === 'remote-vps') {
      return true;
    }
    vpsStreamService.connect();
    return await new Promise<boolean>((resolve) => {
      let done = false;
      let timer: number | null = null;
      const unsub = vpsStreamService.onConnectionChange((connected, mode) => {
        if (!done && connected && mode === 'remote-vps') {
          done = true;
          if (timer !== null) clearTimeout(timer);
          unsub();
          resolve(true);
        }
      });
      timer = window.setTimeout(() => {
        if (!done) {
          done = true;
          unsub();
          resolve(vpsStreamService.isConnected() && vpsStreamService.getMode() === 'remote-vps');
        }
      }, timeoutMs);
    });
  }, []);

  const startTerminalSession = useCallback(async () => {
    if (!mountedRef.current || userClosedRef.current || startingRef.current) return;
    startingRef.current = true;
    const myAttempt = ++sessionAttemptRef.current;
    setConnState('connecting');
    setPtyStatusText('Menghubungkan PTY...');
    setErrorBanner(null);

    try {
      const wsReady = await waitForRemoteWsConnected(7000);
      if (!mountedRef.current || userClosedRef.current || sessionAttemptRef.current !== myAttempt) {
        return;
      }
      if (!wsReady) {
        setConnState('disconnected');
        setPtyStatusText('WebSocket terputus');
        setErrorBanner('Koneksi WebSocket ke VPS terputus. Tekan Reconnect untuk mencoba ulang.');
        return;
      }

      setPtyStatusText('Otorisasi sesi...');
      const ticketRes = await vpsAutoTradeService.requestTerminalTicket();
      if (!mountedRef.current || userClosedRef.current || sessionAttemptRef.current !== myAttempt) {
        return;
      }

      if (!ticketRes.success || !ticketRes.ticket) {
        setConnState('disconnected');
        setPtyStatusText('Otorisasi ditolak');
        setErrorBanner(ticketRes.error || 'Gagal mengotorisasi sesi terminal.');
        return;
      }

      if (ticketRes.username) setActiveUsername(ticketRes.username);
      if (ticketRes.hostname) setActiveHostname(ticketRes.hostname);

      const newTermId = generateTerminalId();
      const prevTermId = terminalIdRef.current;
      if (prevTermId && prevTermId !== newTermId) {
        vpsStreamService.closeTerminal(prevTermId);
      }
      terminalIdRef.current = newTermId;

      if (fitAddonRef.current && containerRef.current) {
        try {
          fitAddonRef.current.fit();
        } catch {}
      }

      const cols = termRef.current?.cols || 80;
      const rows = termRef.current?.rows || 24;
      setPtyStatusText(`PTY ${cols}x${rows}...`);

      const sent = vpsStreamService.openTerminal({
        terminalId: newTermId,
        ticket: ticketRes.ticket,
        cols,
        rows,
      });

      if (!sent) {
        setConnState('disconnected');
        setPtyStatusText('Gagal membuka PTY');
        setErrorBanner('Koneksi WebSocket terputus saat membuka terminal.');
      }
    } finally {
      if (sessionAttemptRef.current === myAttempt) {
        startingRef.current = false;
      }
    }
  }, [waitForRemoteWsConnected]);

  // Adapt modal height seamlessly when Android soft keyboard opens/closes
  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    const updateViewport = () => {
      if (!mountedRef.current) return;
      setViewportBox({
        height: Math.max(240, Math.round(vv.height)),
        offsetTop: Math.max(0, Math.round(vv.offsetTop)),
      });
      if (resizeTimerRef.current !== null) clearTimeout(resizeTimerRef.current);
      resizeTimerRef.current = window.setTimeout(() => {
        syncPtyDimensions();
        if (!isScrolledUpRef.current) {
          termRef.current?.scrollToBottom();
        }
      }, 60);
    };
    updateViewport();
    vv.addEventListener('resize', updateViewport);
    vv.addEventListener('scroll', updateViewport);
    return () => {
      vv.removeEventListener('resize', updateViewport);
      vv.removeEventListener('scroll', updateViewport);
    };
  }, [syncPtyDimensions]);

  // Initialize xterm.js + FitAddon + Android IME Single-Emit Guard + Touch Scroll + WS Stream
  useEffect(() => {
    mountedRef.current = true;
    userClosedRef.current = false;
    startingRef.current = false;

    const term = new XTerm({
      cursorBlink: true,
      cursorStyle: 'block',
      fontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
      fontSize: fontSizeRef.current,
      lineHeight: 1.24,
      letterSpacing: 0,
      scrollback: 5000,
      scrollSensitivity: 1.5,
      smoothScrollDuration: 90,
      scrollOnUserInput: true,
      convertEol: false,
      theme: {
        background: '#0b0d10',
        foreground: '#e5ece8',
        cursor: '#22c55e',
        cursorAccent: '#0b0d10',
        selectionBackground: 'rgba(34, 197, 94, 0.28)',
        black: '#111827',
        red: '#ef4444',
        green: '#22c55e',
        yellow: '#eab308',
        blue: '#3b82f6',
        magenta: '#a855f7',
        cyan: '#06b6d4',
        white: '#e5e5e5',
        brightBlack: '#6b7280',
        brightRed: '#f87171',
        brightGreen: '#4ade80',
        brightYellow: '#facc15',
        brightBlue: '#60a5fa',
        brightMagenta: '#c084fc',
        brightCyan: '#22d3ee',
        brightWhite: '#ffffff',
      },
    });

    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    termRef.current = term;
    fitAddonRef.current = fitAddon;

    const hostEl = containerRef.current;

    // Android IME / Gboard Double-Typing Prevention (capture phase on hostEl before xterm's textarea listeners)
    let imeComposing = false;
    let last229At = 0;
    let lastNormalKeyAt = 0;
    let justCommittedAt = 0;
    let lastCommittedText = '';

    const resetTextareaSentinel = () => {
      const ta = term.textarea;
      if (!ta) return;
      ta.value = isTouchViewport ? IME_SENTINEL : '';
      if (isTouchViewport && document.activeElement === ta) {
        try {
          ta.setSelectionRange(1, 1);
        } catch {}
      }
    };

    const isTermTextarea = (target: EventTarget | null) =>
      Boolean(term.textarea && target === term.textarea);

    const handleCaptureKeyDown = (e: KeyboardEvent) => {
      if (!isTermTextarea(e.target)) return;
      if (e.keyCode === 229 || e.key === 'Unidentified') {
        last229At = performance.now();
        // Prevent xterm's CompositionHelper._handleAnyTextareaChanges from racing with Android input/compositionend
        e.stopPropagation();
      } else if (!e.isComposing && e.key !== 'Process') {
        lastNormalKeyAt = performance.now();
      }
    };

    const handleCaptureCompositionStart = (e: CompositionEvent) => {
      if (!isTermTextarea(e.target)) return;
      imeComposing = true;
      last229At = performance.now();
      e.stopPropagation();
    };

    const handleCaptureCompositionUpdate = (e: CompositionEvent) => {
      if (!isTermTextarea(e.target)) return;
      last229At = performance.now();
      e.stopPropagation();
    };

    const handleCaptureCompositionEnd = (e: CompositionEvent) => {
      if (!isTermTextarea(e.target)) return;
      imeComposing = false;
      e.stopPropagation();
      const rawData = typeof e.data === 'string' && e.data.length > 0
        ? e.data
        : term.textarea?.value || '';
      const cleaned = rawData.replace(/\u200B/g, '');
      resetTextareaSentinel();
      if (cleaned) {
        justCommittedAt = performance.now();
        lastCommittedText = cleaned;
        sendInputWithModifiers(cleaned);
      }
    };

    const handleCaptureInput = (e: Event) => {
      if (!isTermTextarea(e.target)) return;
      const ie = e as InputEvent;
      const now = performance.now();

      if (imeComposing || ie.isComposing) {
        e.stopPropagation();
        return;
      }

      if (now - lastNormalKeyAt < 120 && last229At < lastNormalKeyAt) {
        e.stopPropagation();
        resetTextareaSentinel();
        return;
      }

      const fromAndroidIme = now - last229At < 220 || isTouchViewport;
      if (!fromAndroidIme) {
        return;
      }

      e.stopPropagation();
      const inputType = ie.inputType || '';

      if (inputType === 'deleteContentBackward') {
        resetTextareaSentinel();
        sendInputWithModifiers('\x7f');
        return;
      }

      if (inputType === 'insertLineBreak' || inputType === 'insertParagraph') {
        resetTextareaSentinel();
        sendInputWithModifiers('\r');
        return;
      }

      const rawText = typeof ie.data === 'string'
        ? ie.data
        : (term.textarea?.value || '').replace(/\u200B/g, '');
      const cleaned = rawText.replace(/\u200B/g, '');
      resetTextareaSentinel();

      if (!cleaned) return;
      if (now - justCommittedAt < 50 && cleaned === lastCommittedText) {
        return;
      }
      sendInputWithModifiers(cleaned);
    };

    const handleCaptureFocus = (e: FocusEvent) => {
      if (!isTermTextarea(e.target)) return;
      if (isTouchViewport) {
        window.setTimeout(resetTextareaSentinel, 0);
      }
    };

    if (hostEl) {
      hostEl.addEventListener('keydown', handleCaptureKeyDown, true);
      hostEl.addEventListener('compositionstart', handleCaptureCompositionStart, true);
      hostEl.addEventListener('compositionupdate', handleCaptureCompositionUpdate, true);
      hostEl.addEventListener('compositionend', handleCaptureCompositionEnd, true);
      hostEl.addEventListener('input', handleCaptureInput, true);
      hostEl.addEventListener('focus', handleCaptureFocus, true);

      term.open(hostEl);
      if (term.textarea) {
        term.textarea.setAttribute('autocapitalize', 'none');
        term.textarea.setAttribute('autocorrect', 'off');
        term.textarea.setAttribute('autocomplete', 'off');
        term.textarea.setAttribute('spellcheck', 'false');
        term.textarea.setAttribute('enterkeyhint', 'enter');
        term.textarea.setAttribute('data-gramm', 'false');
        term.textarea.setAttribute('data-lt-active', 'false');
        resetTextareaSentinel();
      }
      try {
        fitAddon.fit();
      } catch {}
    }

    writeMasterFxWelcomeBanner(term, host, username, agentPort);

    const dataSub = term.onData((rawData) => {
      sendInputWithModifiers(rawData);
      if (isTouchViewport) {
        window.setTimeout(resetTextareaSentinel, 0);
      }
    });

    const selectionSub = term.onSelectionChange(() => {
      setHasSelection(term.hasSelection());
    });

    const scrollSub = term.onScroll(() => {
      refreshScrollState();
    });

    const writeParsedSub = term.onWriteParsed(() => {
      refreshScrollState();
    });

    const unsubReady = vpsStreamService.onTerminalReady((evt) => {
      if (evt.terminalId !== terminalIdRef.current) return;
      connStateRef.current = 'connected';
      setConnState('connected');
      setActiveUsername(evt.username || username || 'root');
      setActiveHostname(evt.hostname || host);
      setPtyStatusText(`PTY ${evt.cols}x${evt.rows}`);
      setErrorBanner(null);
      window.setTimeout(() => {
        syncPtyDimensions();
        if (!isTouchViewport) {
          term.focus();
        }
      }, 40);
    });

    const unsubData = vpsStreamService.onTerminalData((evt) => {
      if (evt.terminalId !== terminalIdRef.current) return;
      term.write(evt.data);
    });

    const unsubExit = vpsStreamService.onTerminalExit((evt) => {
      if (evt.terminalId !== terminalIdRef.current) return;
      setConnState('disconnected');
      const reasonLabel =
        evt.reason === 'idle_timeout'
          ? 'Timeout idle 15 menit'
          : evt.reason === 'vps_paused_or_disconnected'
            ? 'Koneksi VPS dijeda / dicabut'
            : evt.reason || 'Sesi berakhir';
      setPtyStatusText(`Terputus (${reasonLabel})`);
      term.writeln(
        `\r\n\x1b[33m[Sesi Berakhir: ${reasonLabel}. Tekan Reconnect.]\x1b[0m`
      );
    });

    const unsubError = vpsStreamService.onTerminalError((evt) => {
      if (evt.terminalId && evt.terminalId !== terminalIdRef.current) return;
      if (evt.code === 'RATE_LIMITED' && connStateRef.current === 'connected') {
        setErrorBanner(evt.message);
        return;
      }
      setConnState('disconnected');
      setPtyStatusText('Terputus');
      setErrorBanner(evt.message);
      term.writeln(`\r\n\x1b[31m[Error: ${evt.message}]\x1b[0m`);
    });

    const unsubConn = vpsStreamService.onConnectionChange((connected, mode) => {
      if (!mountedRef.current || userClosedRef.current) return;
      if (!connected || mode !== 'remote-vps') {
        if (connStateRef.current === 'connected') {
          setConnState('disconnected');
          setPtyStatusText('WebSocket terputus...');
        }
      } else if (connStateRef.current === 'disconnected' && !startingRef.current) {
        void startTerminalSession();
      }
    });

    // Refit once JetBrains Mono webfont finishes loading for crisp column alignment
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!mountedRef.current) return;
        syncPtyDimensions();
        termRef.current?.refresh(0, Math.max(0, (termRef.current?.rows || 1) - 1));
      });
    }

    // Native Android / iOS touch vertical swipe & momentum scroll for xterm.js canvas
    let touchStartX = 0;
    let touchStartY = 0;
    let lastTouchY = 0;
    let lastMoveTime = 0;
    let scrollCarryPx = 0;
    let velocityPxPerMs = 0;
    let isTouchScrolling = false;

    const getLineHeightPx = () => Math.max(12, fontSizeRef.current * 1.24);

    const scrollByLines = (linesToScrollUp: number) => {
      if (linesToScrollUp === 0) return;
      if (term.buffer.active.type === 'normal') {
        term.scrollLines(-linesToScrollUp);
        refreshScrollState();
      } else if (connStateRef.current === 'connected') {
        const steps = Math.min(3, Math.abs(linesToScrollUp));
        const seq = linesToScrollUp > 0 ? '\x1b[A' : '\x1b[B';
        vpsStreamService.sendTerminalInput(terminalIdRef.current, seq.repeat(steps));
      }
    };

    const handleTouchStart = (e: TouchEvent) => {
      stopScrollInertia();
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      touchStartX = t.clientX;
      touchStartY = t.clientY;
      lastTouchY = t.clientY;
      lastMoveTime = performance.now();
      scrollCarryPx = 0;
      velocityPxPerMs = 0;
      isTouchScrolling = false;
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      const totalDx = Math.abs(t.clientX - touchStartX);
      const totalDy = Math.abs(t.clientY - touchStartY);

      if (!isTouchScrolling) {
        if (totalDy >= 7 && totalDy >= totalDx * 0.85) {
          isTouchScrolling = true;
          suppressNextTapRef.current = true;
        } else {
          return;
        }
      }

      if (e.cancelable) {
        e.preventDefault();
      }

      const now = performance.now();
      const dt = Math.max(1, now - lastMoveTime);
      const deltaY = t.clientY - lastTouchY;
      const instVelocity = deltaY / dt;
      velocityPxPerMs = velocityPxPerMs * 0.55 + instVelocity * 0.45;

      const linePx = getLineHeightPx();
      scrollCarryPx += deltaY;
      const wholeLines = Math.trunc(scrollCarryPx / linePx);
      if (wholeLines !== 0) {
        scrollCarryPx -= wholeLines * linePx;
        scrollByLines(wholeLines);
      }

      lastTouchY = t.clientY;
      lastMoveTime = now;
    };

    const handleTouchEnd = () => {
      if (!isTouchScrolling) return;
      isTouchScrolling = false;

      if (
        term.buffer.active.type !== 'normal' ||
        performance.now() - lastMoveTime > 95 ||
        Math.abs(velocityPxPerMs) < 0.14
      ) {
        return;
      }

      let currentVel = velocityPxPerMs;
      let momentumCarry = 0;
      let prevTime = performance.now();

      const stepMomentum = (now: number) => {
        if (!mountedRef.current) return;
        const dt = Math.min(48, Math.max(1, now - prevTime));
        prevTime = now;

        momentumCarry += currentVel * dt;
        const linePx = getLineHeightPx();
        const wholeLines = Math.trunc(momentumCarry / linePx);
        if (wholeLines !== 0) {
          momentumCarry -= wholeLines * linePx;
          term.scrollLines(-wholeLines);
          refreshScrollState();
        }

        const decay = Math.pow(0.92, dt / 16);
        currentVel *= decay;

        const atBoundary =
          (currentVel > 0 && term.buffer.active.viewportY <= 0) ||
          (currentVel < 0 && term.buffer.active.viewportY >= term.buffer.active.baseY);

        if (Math.abs(currentVel) > 0.035 && !atBoundary) {
          inertiaRafRef.current = requestAnimationFrame(stepMomentum);
        } else {
          inertiaRafRef.current = null;
        }
      };

      inertiaRafRef.current = requestAnimationFrame(stepMomentum);
    };

    if (hostEl) {
      hostEl.addEventListener('touchstart', handleTouchStart, { passive: true });
      hostEl.addEventListener('touchmove', handleTouchMove, { passive: false });
      hostEl.addEventListener('touchend', handleTouchEnd, { passive: true });
      hostEl.addEventListener('touchcancel', handleTouchEnd, { passive: true });
    }

    const ro = new ResizeObserver(() => {
      if (resizeTimerRef.current !== null) clearTimeout(resizeTimerRef.current);
      resizeTimerRef.current = window.setTimeout(() => {
        syncPtyDimensions();
      }, 50);
    });
    if (hostEl) {
      ro.observe(hostEl);
    }

    void startTerminalSession();

    return () => {
      mountedRef.current = false;
      startingRef.current = false;
      sessionAttemptRef.current += 1;
      stopScrollInertia();
      if (resizeTimerRef.current !== null) {
        clearTimeout(resizeTimerRef.current);
        resizeTimerRef.current = null;
      }
      if (hostEl) {
        hostEl.removeEventListener('keydown', handleCaptureKeyDown, true);
        hostEl.removeEventListener('compositionstart', handleCaptureCompositionStart, true);
        hostEl.removeEventListener('compositionupdate', handleCaptureCompositionUpdate, true);
        hostEl.removeEventListener('compositionend', handleCaptureCompositionEnd, true);
        hostEl.removeEventListener('input', handleCaptureInput, true);
        hostEl.removeEventListener('focus', handleCaptureFocus, true);
        hostEl.removeEventListener('touchstart', handleTouchStart);
        hostEl.removeEventListener('touchmove', handleTouchMove);
        hostEl.removeEventListener('touchend', handleTouchEnd);
        hostEl.removeEventListener('touchcancel', handleTouchEnd);
      }
      ro.disconnect();
      unsubReady();
      unsubData();
      unsubExit();
      unsubError();
      unsubConn();
      dataSub.dispose();
      selectionSub.dispose();
      scrollSub.dispose();
      writeParsedSub.dispose();
      vpsStreamService.closeTerminal(terminalIdRef.current);
      term.dispose();
      termRef.current = null;
      fitAddonRef.current = null;
    };
  }, [
    host,
    username,
    agentPort,
    isTouchViewport,
    refreshScrollState,
    sendInputWithModifiers,
    startTerminalSession,
    stopScrollInertia,
    syncPtyDimensions,
  ]);

  // Update xterm fontSize cleanly + resync PTY columns/rows
  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    if (term.options.fontSize !== fontSize) {
      term.options.fontSize = fontSize;
    }
    const t = window.setTimeout(() => {
      syncPtyDimensions();
    }, 30);
    return () => clearTimeout(t);
  }, [fontSize, syncPtyDimensions]);

  // Refit whenever fullscreen changes
  useEffect(() => {
    const t = window.setTimeout(() => {
      syncPtyDimensions();
    }, 80);
    return () => clearTimeout(t);
  }, [isFullscreen, syncPtyDimensions]);

  const sendRawToPty = useCallback((seq: string, focusXterm = false) => {
    if (connStateRef.current !== 'connected') return;
    vpsStreamService.sendTerminalInput(terminalIdRef.current, seq);
    if (focusXterm) {
      termRef.current?.focus();
    }
  }, []);

  const handleAdjustFontSize = (delta: number) => {
    setFontSize((prev) => {
      const next = Math.round((prev + delta) * 2) / 2;
      return Math.min(16, Math.max(8, next));
    });
  };

  const handleScrollToBottom = () => {
    stopScrollInertia();
    termRef.current?.scrollToBottom();
    refreshScrollState();
  };

  const handleExtraKey = useCallback(
    (key: 'tab' | 'esc' | 'up' | 'down' | 'left' | 'right' | 'ctrlc') => {
      if (key === 'tab') sendRawToPty('\t');
      else if (key === 'esc') sendRawToPty('\x1b');
      else if (key === 'up') sendRawToPty('\x1b[A');
      else if (key === 'down') sendRawToPty('\x1b[B');
      else if (key === 'left') sendRawToPty('\x1b[D');
      else if (key === 'right') sendRawToPty('\x1b[C');
      else if (key === 'ctrlc') {
        setCtrlActive(false);
        sendRawToPty('\x03');
      }
    },
    [sendRawToPty]
  );

  const handleClear = () => {
    stopScrollInertia();
    termRef.current?.clear();
    refreshScrollState();
  };

  const handleReconnect = () => {
    termRef.current?.writeln('\r\n\x1b[32m[Menyambungkan ulang PTY...]\x1b[0m');
    void startTerminalSession();
  };

  const showCopyToast = (msg: string) => {
    setCopyFeedback(msg);
    window.setTimeout(() => setCopyFeedback(null), 1800);
  };

  const handleCopy = async () => {
    const term = termRef.current;
    if (!term) return;
    const selected = term.getSelection();
    const textToCopy = selected || extractVisibleTerminalText(term);
    if (!textToCopy) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
      showCopyToast(selected ? 'Disalin' : 'Tersalin');
    } catch {
      showCopyToast('Diblokir');
    }
  };

  const handlePaste = async () => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
        const text = await navigator.clipboard.readText();
        if (text) {
          sendRawToPty(text);
          return;
        }
      }
      setShowPasteFallback((prev) => !prev);
    } catch {
      setShowPasteFallback((prev) => !prev);
    }
  };

  const handleSubmitPasteFallback = () => {
    if (pasteFallbackText) {
      sendRawToPty(pasteFallbackText);
      setPasteFallbackText('');
    }
    setShowPasteFallback(false);
  };

  const handleClosePanel = () => {
    userClosedRef.current = true;
    stopScrollInertia();
    vpsStreamService.closeTerminal(terminalIdRef.current);
    onClose();
  };

  const handleTerminalSurfaceTap = () => {
    if (suppressNextTapRef.current) {
      suppressNextTapRef.current = false;
      return;
    }
    if (!termRef.current?.hasSelection()) {
      termRef.current?.focus();
    }
  };

  const handleFocusKeyboard = () => {
    termRef.current?.focus();
  };

  const handleCopyCommand = async (cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmd(cmd);
      window.setTimeout(() => setCopiedCmd((prev) => (prev === cmd ? null : prev)), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleRunHelpCommand = (cmd: string) => {
    if (connStateRef.current !== 'connected') return;
    setShowHelpSheet(false);
    vpsStreamService.sendTerminalInput(terminalIdRef.current, `${cmd}\r`);
    termRef.current?.focus();
  };

  const helpCommands = getMasterFxHelpCommands(agentPort);

  const isConnected = connState === 'connected';
  const isConnecting = connState === 'connecting';

  const outerPositionStyle: React.CSSProperties | undefined =
    isFullscreen && viewportBox
      ? {
          height: `${viewportBox.height}px`,
          top: `${viewportBox.offsetTop}px`,
        }
      : undefined;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="MasterFX VPS Terminal"
      className={
        isFullscreen
          ? 'fixed inset-x-0 top-0 z-[120] bg-[#ffffff] dark:bg-[#131722] flex flex-col overflow-hidden'
          : 'fixed inset-0 z-[120] bg-black/55 flex items-center justify-center p-2 sm:p-4'
      }
      style={outerPositionStyle}
    >
      <div
        className={
          isFullscreen
            ? 'flex-1 w-full flex flex-col min-h-0 bg-[#ffffff] dark:bg-[#131722]'
            : 'w-full max-w-4xl h-[min(86dvh,720px)] rounded-2xl sm:rounded-3xl border border-[#e5e5e5] dark:border-[#2a2e39] bg-[#ffffff] dark:bg-[#131722] flex flex-col overflow-hidden'
        }
        style={
          !isFullscreen && viewportBox
            ? { maxHeight: `${Math.max(260, viewportBox.height - 16)}px` }
            : undefined
        }
      >
        {/* Clean Symmetrical Header */}
        <header className="px-3 py-2 sm:px-4 sm:py-2.5 border-b border-[#e5e5e5] dark:border-[#2a2e39] bg-[#ffffff] dark:bg-[#1e222d] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <div
              className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 ${
                isConnected
                  ? 'bg-[#089981]/12 border-[#089981]/35 text-[#059669] dark:text-[#34d399]'
                  : isConnecting
                    ? 'bg-[#ea580c]/12 border-[#ea580c]/35 text-[#ea580c] dark:text-[#fb923c]'
                    : 'bg-[#e11d48]/12 border-[#e11d48]/35 text-[#e11d48] dark:text-[#fb7185]'
              }`}
            >
              <TerminalIcon className="w-4 h-4" />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] sm:text-xs font-mono-num font-extrabold tracking-[0.05em] uppercase text-[#131722] dark:text-[#e5e5e5] whitespace-nowrap">
                  VPS TERMINAL
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[9px] font-mono-num font-bold uppercase shrink-0 ${
                    isConnected
                      ? 'fintech-badge-green'
                      : isConnecting
                        ? 'border-[#ea580c]/35 bg-[#ea580c]/10 text-[#c2410c] dark:text-[#fb923c] mfx-btn-skeleton'
                        : 'fintech-badge-red text-[#dc2626] dark:text-[#f87171]'
                  }`}
                >
                  {isConnected ? (
                    <Wifi className="w-2.5 h-2.5" />
                  ) : (
                    <WifiOff className="w-2.5 h-2.5" />
                  )}
                  <span>
                    {isConnected
                      ? 'Aktif'
                      : isConnecting
                        ? 'Konek'
                        : 'Putus'}
                  </span>
                </span>
              </div>

              <div className="text-[9.5px] sm:text-[10px] font-mono-num text-[#737373] dark:text-[#8a8a8a] truncate mt-0.5 tabular-nums">
                <span className="font-bold text-[#131722] dark:text-[#e5e5e5]">
                  {activeUsername}@{host || activeHostname}
                </span>
                {' · '}
                <span>{ptyStatusText}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              id="btn_terminal_help"
              onClick={() => setShowHelpSheet((prev) => !prev)}
              title="Perintah bantuan kelola MasterFX VPS"
              aria-label="Bantuan perintah MasterFX"
              className={`h-8 w-8 sm:w-auto sm:px-2.5 rounded-lg border flex items-center justify-center gap-1 text-[10.5px] font-mono-num font-bold cursor-pointer whitespace-nowrap ${
                showHelpSheet
                  ? 'border-[#089981]/55 bg-[#089981]/15 text-[#059669] dark:text-[#34d399]'
                  : 'fintech-pill-inactive text-[#131722] dark:text-[#e5e5e5]'
              }`}
            >
              <HelpCircle className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Bantuan</span>
            </button>

            <button
              type="button"
              id="btn_terminal_reconnect"
              onClick={handleReconnect}
              disabled={isConnecting}
              title="Sambungkan ulang sesi terminal"
              aria-label="Reconnect terminal"
              className={`h-8 w-8 sm:w-auto sm:px-2.5 rounded-lg fintech-pill-inactive flex items-center justify-center gap-1 text-[10.5px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] cursor-pointer whitespace-nowrap ${isConnecting ? 'mfx-btn-skeleton opacity-90' : ''}`}
            >
              <RefreshCw className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Reconnect</span>
            </button>

            {!isTouchViewport && (
              <button
                type="button"
                id="btn_terminal_fullscreen"
                onClick={() => setIsFullscreen((prev) => !prev)}
                title={isFullscreen ? 'Keluar Fullscreen' : 'Fullscreen'}
                aria-label={isFullscreen ? 'Keluar Fullscreen' : 'Fullscreen'}
                className="h-8 px-2.5 rounded-lg fintech-pill-inactive flex items-center justify-center gap-1 text-[10.5px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] cursor-pointer whitespace-nowrap"
              >
                {isFullscreen ? (
                  <Minimize2 className="w-3.5 h-3.5" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" />
                )}
              </button>
            )}

            <button
              type="button"
              id="btn_terminal_close"
              onClick={handleClosePanel}
              title="Tutup Terminal"
              aria-label="Tutup Terminal"
              className="h-8 w-8 sm:w-auto sm:px-2.5 rounded-lg border border-[#e11d48]/35 bg-[#e11d48]/10 hover:bg-[#e11d48]/18 flex items-center justify-center gap-1 text-[10.5px] font-mono-num font-bold text-[#be123c] dark:text-[#fda4af] cursor-pointer whitespace-nowrap"
            >
              <X className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Tutup</span>
            </button>
          </div>
        </header>

        {/* Simple Symmetrical Utility Bar (No unused quick-command chips) */}
        <div className="px-2.5 py-1.5 bg-[#f0f0f0] dark:bg-[#1e222d] border-b border-[#e5e5e5] dark:border-[#2a2e39] grid grid-cols-6 gap-1.5 shrink-0">
          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => handleAdjustFontSize(-1)}
            disabled={fontSize <= 8}
            aria-label="Perkecil font terminal"
            title="Perkecil huruf"
            className="h-7 px-1 rounded-md border border-[#e5e5e5] dark:border-[#363a45] bg-[#ffffff] dark:bg-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] flex items-center justify-center gap-0.5 text-[9.5px] sm:text-[10px] font-mono-num font-bold cursor-pointer disabled:opacity-40"
          >
            <ZoomOut className="w-3 h-3 shrink-0" />
            <span>A-</span>
          </button>

          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => handleAdjustFontSize(1)}
            disabled={fontSize >= 16}
            aria-label="Perbesar font terminal"
            title="Perbesar huruf"
            className="h-7 px-1 rounded-md border border-[#e5e5e5] dark:border-[#363a45] bg-[#ffffff] dark:bg-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] flex items-center justify-center gap-0.5 text-[9.5px] sm:text-[10px] font-mono-num font-bold cursor-pointer disabled:opacity-40"
          >
            <ZoomIn className="w-3 h-3 shrink-0" />
            <span>A+</span>
          </button>

          <button
            type="button"
            id="btn_terminal_clear"
            onPointerDown={(e) => e.preventDefault()}
            onClick={handleClear}
            title="Bersihkan layar terminal"
            className="h-7 px-1 rounded-md border border-[#e5e5e5] dark:border-[#363a45] bg-[#ffffff] dark:bg-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] flex items-center justify-center gap-1 text-[9.5px] sm:text-[10px] font-mono-num font-bold cursor-pointer"
          >
            <Eraser className="w-3 h-3 shrink-0" />
            <span>Clear</span>
          </button>

          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => void handleCopy()}
            title={hasSelection ? 'Salin teks terpilih' : 'Salin isi layar terminal'}
            className={`h-7 px-1 rounded-md border text-[9.5px] sm:text-[10px] font-mono-num font-bold flex items-center justify-center gap-1 cursor-pointer ${
              copyFeedback || hasSelection
                ? 'border-[#089981]/50 bg-[#089981]/15 text-[#059669] dark:text-[#34d399]'
                : 'border-[#e5e5e5] dark:border-[#363a45] bg-[#ffffff] dark:bg-[#2a2e39] text-[#131722] dark:text-[#e5e5e5]'
            }`}
          >
            {copyFeedback ? <Check className="w-3 h-3 shrink-0" /> : <Copy className="w-3 h-3 shrink-0" />}
            <span className="truncate">{copyFeedback || 'Copy'}</span>
          </button>

          <button
            type="button"
            disabled={!isConnected}
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => void handlePaste()}
            title="Tempel teks ke terminal"
            className="h-7 px-1 rounded-md border border-[#e5e5e5] dark:border-[#363a45] bg-[#ffffff] dark:bg-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] text-[9.5px] sm:text-[10px] font-mono-num font-bold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40"
          >
            <ClipboardPaste className="w-3 h-3 shrink-0" />
            <span>Paste</span>
          </button>

          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onClick={handleFocusKeyboard}
            title="Buka keyboard"
            aria-label="Buka keyboard terminal"
            className="h-7 px-1 rounded-md border border-[#089981]/40 bg-[#089981]/12 text-[#059669] dark:text-[#34d399] text-[9.5px] sm:text-[10px] font-mono-num font-bold flex items-center justify-center gap-1 cursor-pointer"
          >
            <Keyboard className="w-3 h-3 shrink-0" />
            <span>Ketik</span>
          </button>
        </div>

        {/* Error Alert Banner */}
        {errorBanner && (
          <div className="px-3 py-2 bg-[#e11d48]/12 border-b border-[#e11d48]/30 text-[11px] font-mono-num text-[#be123c] dark:text-[#fda4af] flex items-center justify-between gap-2 shrink-0">
            <span className="leading-snug">{errorBanner}</span>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="text-[10px] font-bold underline shrink-0 cursor-pointer"
            >
              Tutup
            </button>
          </div>
        )}

        {/* Paste Fallback Strip */}
        {showPasteFallback && (
          <div className="px-3 py-2 bg-[#161a20] border-b border-[#2a303a] flex items-center gap-2 shrink-0">
            <input
              type="text"
              value={pasteFallbackText}
              onChange={(e) => setPasteFallbackText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSubmitPasteFallback();
              }}
              placeholder="Tempel perintah lalu tekan Kirim..."
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoFocus
              className="flex-1 h-8 px-2.5 rounded-lg !bg-[#0b0d10] border !border-[#323946] text-xs font-mono-num !text-[#e5ece8] outline-none select-text"
            />
            <button
              type="button"
              onClick={handleSubmitPasteFallback}
              className="h-8 px-3 rounded-lg bg-[#089981] text-white text-[11px] font-mono-num font-bold cursor-pointer shrink-0"
            >
              Kirim
            </button>
            <button
              type="button"
              onClick={() => setShowPasteFallback(false)}
              className="h-8 px-2 rounded-lg bg-[#232830] text-[#d4d4d4] text-[11px] font-mono-num cursor-pointer shrink-0"
            >
              Batal
            </button>
          </div>
        )}

        {/* Real PTY Terminal Surface */}
        <div
          onClick={handleTerminalSurfaceTap}
          className="flex-1 min-h-0 bg-[#0b0d10] px-2.5 py-2 sm:p-3 overflow-hidden select-text relative masterfx-xterm-host"
        >
          <div
            ref={containerRef}
            className="w-full h-full"
            aria-label="Area output perintah Linux VPS"
          />

          {/* MasterFX VPS Management Command Reference Sheet */}
          {showHelpSheet && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute inset-2 sm:inset-3 z-40 rounded-xl border border-[#2d3543] bg-[#0f1318]/96 flex flex-col overflow-hidden"
            >
              <div className="px-3 py-2 border-b border-[#252c37] flex items-center justify-between gap-2 shrink-0">
                <div className="min-w-0">
                  <div className="text-[11px] font-mono-num font-extrabold uppercase tracking-wider text-[#34d399]">
                    Bantuan Kelola MasterFX VPS
                  </div>
                  <div className="text-[10px] font-mono-num text-[#a3a3a3] truncate">
                    Service masterfx-autotrade · Port {agentPort} · /opt/masterfx-autotrade
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowHelpSheet(false)}
                  className="h-7 px-2 rounded-md border border-[#374151] bg-[#1b212a] text-[#e5e5e5] text-[10px] font-mono-num font-bold cursor-pointer shrink-0"
                >
                  Tutup
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
                {helpCommands.map((item) => {
                  const isCopied = copiedCmd === item.cmd;
                  return (
                    <div
                      key={item.cmd}
                      className="rounded-lg border border-[#242b35] bg-[#151a22] px-2.5 py-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <code className="block text-[10.5px] sm:text-[11px] font-mono-num font-bold text-[#67e8f9] break-all">
                          {item.cmd}
                        </code>
                        <span className="block text-[10px] text-[#a3a3a3] mt-0.5 leading-snug">
                          {item.desc}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleCopyCommand(item.cmd)}
                          title="Salin perintah"
                          className="h-7 px-2 rounded-md border border-[#323a46] bg-[#1d232c] text-[#e5e5e5] text-[10px] font-mono-num font-bold flex items-center gap-1 cursor-pointer"
                        >
                          {isCopied ? (
                            <Check className="w-3 h-3 text-[#34d399]" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{isCopied ? 'OK' : 'Salin'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={!isConnected}
                          onClick={() => handleRunHelpCommand(item.cmd)}
                          title="Jalankan perintah di terminal"
                          className="h-7 px-2 rounded-md border border-[#089981]/50 bg-[#089981]/20 text-[#34d399] text-[10px] font-mono-num font-bold flex items-center gap-1 cursor-pointer disabled:opacity-40"
                        >
                          <Play className="w-2.5 h-2.5" />
                          <span>Run</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Floating Scroll-to-Bottom Button when scrolled up */}
          {scrolledLines > 0 && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                handleScrollToBottom();
              }}
              aria-label="Gulir ke bagian paling bawah terminal"
              className="absolute right-3 bottom-3 z-30 h-8 px-3 rounded-full border border-[#10b981]/55 bg-[#0f1720]/92 text-[#6ee7b7] flex items-center gap-1.5 text-[10.5px] font-mono-num font-bold cursor-pointer active:scale-95 transition-transform"
            >
              <ArrowDown className="w-3.5 h-3.5" />
              <span>Ke Bawah</span>
              <span className="text-[#a3a3a3] tabular-nums">+{scrolledLines}</span>
            </button>
          )}
        </div>

        {/* Simple Single-Row Symmetrical Terminal Extra Keys */}
        <footer className="bg-[#14171c] border-t border-[#262b34] px-2 py-1.5 shrink-0 pb-[max(0.45rem,env(safe-area-inset-bottom))]">
          <div className="grid grid-cols-8 gap-1">
            <button
              type="button"
              disabled={!isConnected}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => handleExtraKey('esc')}
              className="min-h-[38px] rounded-lg border border-[#2e3440] bg-[#1d2128] active:bg-[#2a303b] text-[#e5e5e5] text-[10px] font-mono-num font-bold cursor-pointer disabled:opacity-40"
            >
              ESC
            </button>

            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => setCtrlActive((prev) => !prev)}
              className={`min-h-[38px] rounded-lg border text-[10px] font-mono-num font-bold cursor-pointer transition-colors ${
                ctrlActive
                  ? 'bg-[#089981] border-[#10b981] text-white'
                  : 'bg-[#1d2128] border-[#2e3440] text-[#e5e5e5]'
              }`}
            >
              CTRL
            </button>

            <button
              type="button"
              disabled={!isConnected}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => handleExtraKey('tab')}
              className="min-h-[38px] rounded-lg border border-[#2e3440] bg-[#1d2128] active:bg-[#2a303b] text-[#e5e5e5] text-[10px] font-mono-num font-bold cursor-pointer disabled:opacity-40"
            >
              TAB
            </button>

            <button
              type="button"
              disabled={!isConnected}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => handleExtraKey('ctrlc')}
              title="Kirim Ctrl+C untuk hentikan proses"
              className="min-h-[38px] rounded-lg border border-[#e11d48]/45 bg-[#e11d48]/18 active:bg-[#e11d48]/30 text-[#fda4af] text-[10px] font-mono-num font-bold cursor-pointer disabled:opacity-40"
            >
              ^C
            </button>

            <button
              type="button"
              disabled={!isConnected}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => handleExtraKey('left')}
              aria-label="Panah Kiri"
              className="min-h-[38px] rounded-lg border border-[#2e3440] bg-[#1d2128] active:bg-[#2a303b] text-[#e5e5e5] text-xs font-mono-num font-bold cursor-pointer disabled:opacity-40"
            >
              ←
            </button>

            <button
              type="button"
              disabled={!isConnected}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => handleExtraKey('up')}
              aria-label="Panah Atas"
              className="min-h-[38px] rounded-lg border border-[#2e3440] bg-[#1d2128] active:bg-[#2a303b] text-[#e5e5e5] text-xs font-mono-num font-bold cursor-pointer disabled:opacity-40"
            >
              ↑
            </button>

            <button
              type="button"
              disabled={!isConnected}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => handleExtraKey('down')}
              aria-label="Panah Bawah"
              className="min-h-[38px] rounded-lg border border-[#2e3440] bg-[#1d2128] active:bg-[#2a303b] text-[#e5e5e5] text-xs font-mono-num font-bold cursor-pointer disabled:opacity-40"
            >
              ↓
            </button>

            <button
              type="button"
              disabled={!isConnected}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => handleExtraKey('right')}
              aria-label="Panah Kanan"
              className="min-h-[38px] rounded-lg border border-[#2e3440] bg-[#1d2128] active:bg-[#2a303b] text-[#e5e5e5] text-xs font-mono-num font-bold cursor-pointer disabled:opacity-40"
            >
              →
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
};
