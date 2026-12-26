import { appMemoryStore, sessionMemoryStore } from '../services/appMemoryStore';
import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw, Trash2 } from 'lucide-react';
import { BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends React.Component<Props, State> {
  public props: Props;
  public state: State;

  constructor(props: Props) {
    super(props);
    this.props = props;
    this.state = {
      hasError: false,
      error: null,
    };
  }

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('[ErrorBoundary caught error]:', error, errorInfo);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleResetAndReload = () => {
    try {
      if (typeof window !== 'undefined' && appMemoryStore) {
        appMemoryStore.clear();
      }
      if (typeof window !== 'undefined' && sessionMemoryStore) {
        sessionMemoryStore.clear();
      }
    } catch {
      // ignore
    }
    window.location.reload();
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="w-full h-full min-h-[100dvh] flex flex-col items-center justify-center bg-[#ffffff] dark:bg-[#131722] text-[#131722] dark:text-[#e5e5e5] p-6 font-['Plus_Jakarta_Sans',sans-serif] select-none">
          <div className="w-full max-w-sm fintech-card rounded-2xl p-6 flex flex-col items-center text-center">
            <div className="w-12 h-12 rounded-2xl fintech-subcard flex items-center justify-center text-[#ea580c] dark:text-[#fb923c] mb-4">
              <AlertTriangle className="w-6 h-6" />
            </div>

            <h2 className="text-base font-bold text-[#131722] dark:text-[#e5e5e5] mb-1">
              Memuat Ulang Tampilan
            </h2>
            <p className="text-xs text-[#737373] dark:text-[#8a8a8a] mb-4 leading-relaxed">
              Terjadi kendala visual sementara pada sesi ini. Anda dapat menyegarkan halaman atau membersihkan cache.
            </p>

            {this.state.error && (
              <div className="w-full max-h-24 overflow-auto p-2.5 fintech-subcard rounded-xl text-[10px] font-mono text-[#737373] dark:text-[#8a8a8a] text-left mb-5 break-all">
                {this.state.error.message || String(this.state.error)}
              </div>
            )}

            <div className="w-full flex flex-col gap-2">
              <button
                type="button"
                onClick={this.handleReload}
                className={`w-full py-2.5 px-4 ${BTN_PRIMARY_FINTECH} active:scale-98 rounded-xl font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer transition-all`}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Muat Ulang Halaman</span>
              </button>

              <button
                type="button"
                onClick={this.handleResetAndReload}
                className="w-full py-2 px-4 fintech-pill-inactive rounded-xl font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Reset Cache & Pulihkan</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
