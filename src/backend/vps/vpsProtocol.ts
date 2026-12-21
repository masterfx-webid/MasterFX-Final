import type {
  AutoSignalIndicatorSettings,
  AutoSignalItem,
  AutoSignalSlTpConfig,
  Candle,
  MtAutoTradeConfig,
  NotificationItem,
  SmcCalculatedOutput,
  SmcMtfSettings,
  StopGridBotStrategyConfig,
  VpsActiveChartConfig,
  VpsMarketSource,
  VpsMtCredentialsPayload,
  VpsWorkerStatus,
} from '../../types';

export function sanitizeVpsUserId(raw?: unknown): string {
  if (typeof raw !== 'string') return 'default';
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  return cleaned || 'default';
}

export function normalizeVpsSource(raw?: unknown, symbolId?: string): VpsMarketSource {
  if (raw === 'broker') return 'broker';
  if (raw === 'tradingview') return 'tradingview';
  if (typeof symbolId === 'string' && symbolId.startsWith('bq_broker_')) return 'broker';
  return 'tradingview';
}

export function normalizeSymbolCodeForSource(
  source: VpsMarketSource,
  symbolCode: string,
  brokerSymbol?: string
): string {
  if (source === 'broker') {
    return String(brokerSymbol || symbolCode || '')
      .replace(/^bq_broker_/i, '')
      .trim();
  }
  return String(symbolCode || 'XAUUSD')
    .replace(/^bq_/i, '')
    .trim()
    .toUpperCase();
}

export function buildMarketSeriesKey(
  source: VpsMarketSource,
  symbolCode: string,
  granularity: number,
  userId?: string
): string {
  const gran = Math.max(60, Math.round(Number(granularity) || 300));
  if (source === 'broker') {
    const uid = sanitizeVpsUserId(userId);
    const cleanBroker = String(symbolCode || '').replace(/^bq_broker_/i, '').trim();
    return `broker:${uid}:${cleanBroker}:${gran}`;
  }
  const cleanTv = String(symbolCode || 'XAUUSD').replace(/^bq_/i, '').trim().toUpperCase();
  return `tv:${cleanTv}:${gran}`;
}

export interface VpsTerminalAuditEvent {
  id: string;
  ts: number;
  userId: string;
  terminalId: string;
  event:
    | 'ticket_issued'
    | 'session_opened'
    | 'session_closed'
    | 'auth_failed'
    | 'cross_user_denied'
    | 'rate_limited'
    | 'timeout';
  username: string;
  remoteIp: string;
  detail: string;
}

export type VpsWsClientMessage =
  | {
      type: 'subscribe';
      userId: string;
      chart: VpsActiveChartConfig;
      smcSettings?: SmcMtfSettings;
      autoTradeConfig?: MtAutoTradeConfig;
      indicatorConfig?: AutoSignalIndicatorSettings;
      slTpConfig?: AutoSignalSlTpConfig;
      stopGridConfig?: StopGridBotStrategyConfig;
      signalScope?: {
        symbolIds: string[];
      };
      clientConfigSeq?: number;
    }
  | {
      type: 'update_config';
      userId: string;
      chart?: VpsActiveChartConfig;
      smcSettings?: SmcMtfSettings;
      autoTradeConfig?: MtAutoTradeConfig;
      indicatorConfig?: AutoSignalIndicatorSettings;
      slTpConfig?: AutoSignalSlTpConfig;
      stopGridConfig?: StopGridBotStrategyConfig;
      signalScope?: {
        symbolIds: string[];
      };
      mtCredentials?: VpsMtCredentialsPayload | null;
      mtSessionId?: string;
      clientConfigSeq?: number;
      forceSync?: boolean;
    }
  | {
      type: 'load_more_history';
      requestId: string;
      userId: string;
      chart: VpsActiveChartConfig;
      beforeEpoch: number;
    }
  | {
      type: 'request_signals';
      userId: string;
    }
  | {
      type: 'mark_notifications_read';
      userId: string;
      ids?: string[];
      all?: boolean;
    }
  | {
      type: 'terminal:open';
      userId: string;
      terminalId: string;
      ticket: string;
      cols?: number;
      rows?: number;
    }
  | {
      type: 'terminal:input';
      userId: string;
      terminalId: string;
      data: string;
    }
  | {
      type: 'terminal:resize';
      userId: string;
      terminalId: string;
      cols: number;
      rows: number;
    }
  | {
      type: 'terminal:close';
      userId: string;
      terminalId: string;
    }
  | {
      type: 'ping';
      ts: number;
    };

export type VpsWsServerMessage =
  | {
      type: 'hello';
      mode: 'remote-vps' | 'cloud-vps';
      userId: string;
      uptimeSec: number;
      dbEngine: 'sqlite' | 'json-wal';
      serverTimeMs: number;
    }
  | {
      type: 'candles:snapshot';
      source: VpsMarketSource;
      symbolId: string;
      symbolCode: string;
      granularity: number;
      candles: Candle[];
      livePrice: number | null;
      prevPrice: number | null;
      dayOpenPrice: number | null;
      bid?: number | null;
      ask?: number | null;
      earlier?: boolean;
      requestId?: string;
      serverTimeMs: number;
    }
  | {
      type: 'candles:tick';
      source: VpsMarketSource;
      symbolId: string;
      symbolCode: string;
      granularity: number;
      candle: Candle;
      isNewCandle: boolean;
      livePrice: number;
      prevPrice: number | null;
      dayOpenPrice: number | null;
      bid?: number | null;
      ask?: number | null;
      serverTimeMs: number;
    }
  | {
      type: 'indicator:update';
      userId: string;
      source: VpsMarketSource;
      symbolId: string;
      granularity: number;
      smcData: SmcCalculatedOutput;
      computedAtMs: number;
      cacheHit: boolean;
    }
  | {
      type: 'signals:snapshot';
      userId: string;
      signals: AutoSignalItem[];
      activeCount: number;
      lastScanAtMs: number | null;
    }
  | {
      type: 'signals:update';
      userId: string;
      signals: AutoSignalItem[];
      activeCount: number;
      lastScanAtMs: number | null;
    }
  | {
      type: 'vps:status';
      userId: string;
      status: VpsWorkerStatus;
    }
  | {
      type: 'notification:new';
      userId: string;
      notification: NotificationItem;
      unreadCount: number;
    }
  | {
      type: 'notifications:read';
      userId: string;
      ids?: string[];
      all?: boolean;
      unreadCount: number;
    }
  | {
      type: 'terminal:ready';
      userId: string;
      terminalId: string;
      username: string;
      hostname: string;
      shell: string;
      cols: number;
      rows: number;
      pid: number;
    }
  | {
      type: 'terminal:data';
      userId: string;
      terminalId: string;
      data: string;
    }
  | {
      type: 'terminal:exit';
      userId: string;
      terminalId: string;
      code: number | null;
      reason: string;
    }
  | {
      type: 'terminal:error';
      userId: string;
      terminalId?: string;
      message: string;
      code?: string;
    }
  | {
      type: 'pong';
      ts: number;
      serverTimeMs: number;
    }
  | {
      type: 'error';
      message: string;
    };
