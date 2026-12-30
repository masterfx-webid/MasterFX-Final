import { Env, ExecutionContext } from './types';
import { corsHeaders, corsHeadersForRequest, jsonResponse, errorResponse } from './utils';

import {
  handleBiquoteOhlc,
  handleBiquoteQuote,
  handleBiquoteLatest,
  handleBiquoteSymbols,
  handleTradingViewHistory,
} from './routes/biquote';
import { handleEvents } from './routes/events';
import { handleNews, handleNewsArticle } from './routes/news';
import { handleTranslate } from './routes/translate';
import {
  handleTvStream,
  handleBloombergManifest,
  handleAlJazeeraManifest,
} from './routes/tvStream';
import {
  handleTvScheduleBloomberg,
  handleTvScheduleCnbc,
  handleTvScheduleAlJazeera,
  handleTvChannels,
  handleTvScheduleGeneric,
} from './routes/tvSchedule';
import {
  handleTvHealth,
  handleTvHealthCheckBatch,
  handleTvHealthReportFailure,
} from './routes/tvHealth';
import { handlePrexzyAi } from './routes/prexzy';
import {
  handleMasterfxModels,
  handleAiCheckModel,
} from './routes/aiConfig';
import {
  handleDeatcodeModels,
  handleDeatcodeLogin,
  handleDeatcodeStatus,
  handleDeatcodeLogout,
  handleDeatcodeCheckModel,
  handleDeatcodeTokscale,
} from './routes/deatcode';
import {
  handleRuncomputerModels,
  handleRuncomputerModelPrice,
  handleRuncomputerLogin,
  handleRuncomputerStatus,
  handleRuncomputerLogout,
  handleRuncomputerCheckModel,
  handleRuncomputerUsage,
} from './routes/runcomputer';
import { handleTts } from './routes/tts';
import {
  handleGetSocialLinks,
  handleUpdateSocialLinks,
  handleCreateSocialLink,
  handlePatchSocialLink,
  handleToggleSocialLink,
  handleDeleteSocialLink,
  handleResetSocialLinks,
} from './routes/socialLinks';
import {
  handleJournalSearchBrokers,
  handleJournalConnect,
  handleJournalRenew,
  handleJournalStatus,
  handleJournalAccount,
  handleJournalLive,
  handleJournalOrders,
  handleJournalDisconnect,
  handleJournalSymbols,
  handleJournalQuotes,
  handleJournalStream,
  handleJournalBars,
  handleJournalOrderSend,
  handleJournalOrderModify,
  handleJournalOrderClose,
  handleJournalOrderCloseAll,
  handleJournalProbeAccess,
} from './routes/journal';
import {
  handleGetCommunityMessages,
  handlePostCommunityMessage,
  handlePostCommunitySignalState,
  handleDeleteCommunityMessages,
  handleVerifyCommunitySpecialCode,
} from './routes/community';
import {
  handleVpsProvision,
  handleVpsStatus,
  handleVpsSync,
  handleVpsPause,
  handleVpsClearRecords,
  handleVpsSignals,
  handleVpsCloudStatus,
  handleVpsCloudSync,
  handleVpsCloudPause,
  handleVpsCloudClearRecords,
  handleVpsCloudSignals,
  handleVpsTerminalTicket,
  handleVpsTerminalAudit,
  handleVpsWsTicket,
  handleVpsWsUpgrade,
} from './routes/vps';
import {
  handlePushVapidPublicKey,
  handlePushDiagnostics,
  handlePushListSubscriptions,
  handlePushSubscribe,
  handlePushUnsubscribe,
  handleGetNotifications,
  handleMarkNotificationsRead,
  handleClearNotifications,
  handleGetNotificationPreferences,
  handleUpdateNotificationPreferences,
  handleGetNotificationLogs,
  handleSendTestNotification,
} from './routes/notifications';
import {
  handleTrakteerSummary,
  handleTrakteerWebhook,
} from './routes/trakteer';
import { handleCloudflareUsage } from './routes/cloudflareAnalytics';

export async function routeRequest(req: Request, env?: Env, ctx?: ExecutionContext): Promise<Response> {

  const url = new URL(req.url);
  const pathname = url.pathname;
  const method = req.method.toUpperCase();

  // Handle CORS preflight
  if (method === 'OPTIONS') {
    if (
      pathname.startsWith('/api/ai/deatcode/') ||
      pathname.startsWith('/api/ai/runcomputer/') ||
      pathname.startsWith('/api/prexzy') ||
      pathname === '/api/ai/chat'
    ) {
      return new Response(null, {
        status: 204,
        headers: new Headers(corsHeadersForRequest(req, 'text/plain; charset=utf-8')),
      });
    }
    return new Response(null, {
      status: 204,
      headers: corsHeaders(),
    });
  }

  // Health check
  if (pathname === '/api/health' || pathname === '/api/healthz') {
    return jsonResponse({
      status: 'ok',
      ok: true,
      success: true,
      runtime: typeof (globalThis as any).WebSocketPair !== 'undefined' ? 'cloudflare-worker' : 'standard-web',
      timestamp: new Date().toISOString(),
    });
  }

  // MasterFX Official Social Links Management
  if (pathname === '/api/social-links' && method === 'GET') {
    return handleGetSocialLinks(req);
  }
  if (pathname === '/api/social-links' && method === 'PUT') {
    return handleUpdateSocialLinks(req);
  }
  if (pathname === '/api/social-links' && method === 'POST') {
    return handleCreateSocialLink(req);
  }
  if (pathname === '/api/social-links/reset' && method === 'POST') {
    return handleResetSocialLinks(req);
  }
  if (pathname.startsWith('/api/social-links/') && pathname.endsWith('/toggle') && method === 'POST') {
    return handleToggleSocialLink(req, url);
  }
  if (pathname.startsWith('/api/social-links/') && (method === 'PATCH' || method === 'PUT')) {
    return handlePatchSocialLink(req, url);
  }
  if (pathname.startsWith('/api/social-links/') && method === 'DELETE') {
    return handleDeleteSocialLink(req, url);
  }

  // MasterFX Community Chat Persistence & Permanent Deletion
  if (pathname === '/api/community/messages' && method === 'GET') {
    return handleGetCommunityMessages(url, env);
  }
  if (pathname === '/api/community/messages' && method === 'POST') {
    return handlePostCommunityMessage(req, env, ctx);
  }
  if (pathname === '/api/community/messages' && method === 'DELETE') {
    return handleDeleteCommunityMessages(req, env);
  }
  if (pathname === '/api/community/signal-state' && method === 'POST') {
    return handlePostCommunitySignalState(req, env);
  }
  if (pathname === '/api/community/special-code' && method === 'POST') {
    return handleVerifyCommunitySpecialCode(req, env);
  }

  // MasterFX Jurnal Trading (MT4 & MT5 REST Proxy & Session Management)
  if (pathname === '/api/journal/search-brokers') {
    return handleJournalSearchBrokers(req, url, env);
  }
  if (pathname === '/api/journal/connect' && method === 'POST') {
    return handleJournalConnect(req, env);
  }
  if (pathname === '/api/journal/renew' && method === 'POST') {
    return handleJournalRenew(req, env);
  }
  if (pathname === '/api/journal/status') {
    return handleJournalStatus(req, url, env);
  }
  if (pathname === '/api/journal/account') {
    return handleJournalAccount(req, url, env);
  }
  if (pathname === '/api/journal/live') {
    return handleJournalLive(req, url, env);
  }
  if (pathname === '/api/journal/orders') {
    return handleJournalOrders(req, url, env);
  }
  if (pathname === '/api/journal/disconnect' && (method === 'POST' || method === 'GET')) {
    return handleJournalDisconnect(req, url, env);
  }
  if (pathname === '/api/journal/symbols' && method === 'GET') {
    return handleJournalSymbols(req, url, env);
  }
  if (pathname === '/api/journal/quotes' && method === 'GET') {
    return handleJournalQuotes(req, url, env);
  }
  if (pathname === '/api/journal/stream' && method === 'GET') {
    return handleJournalStream(req, url, env);
  }
  if (pathname === '/api/journal/bars' && method === 'GET') {
    return handleJournalBars(req, url, env);
  }
  if (pathname === '/api/journal/order/send' && method === 'POST') {
    return handleJournalOrderSend(req, env);
  }
  if (pathname === '/api/journal/order/modify' && method === 'POST') {
    return handleJournalOrderModify(req, env);
  }
  if (pathname === '/api/journal/order/close' && method === 'POST') {
    return handleJournalOrderClose(req, env);
  }
  if (pathname === '/api/journal/order/close-all' && method === 'POST') {
    return handleJournalOrderCloseAll(req, env);
  }
  if (pathname === '/api/journal/probe-access' && method === 'POST') {
    return handleJournalProbeAccess(req, url, env);
  }

  // MasterFX 24/7 VPS Auto-Trade Provisioning & Remote Control
  if (pathname === '/api/vps/provision' && method === 'POST') {
    return handleVpsProvision(req, env);
  }
  if (pathname === '/api/vps/status' && method === 'POST') {
    return handleVpsStatus(req);
  }
  if (pathname === '/api/vps/sync' && method === 'POST') {
    return handleVpsSync(req);
  }
  if (pathname === '/api/vps/pause' && method === 'POST') {
    return handleVpsPause(req);
  }
  if (pathname === '/api/vps/clear-records' && method === 'POST') {
    return handleVpsClearRecords(req);
  }
  if (pathname === '/api/vps/signals' && method === 'POST') {
    return handleVpsSignals(req);
  }
  if (pathname === '/api/vps/cloud/status' && method === 'GET') {
    return handleVpsCloudStatus(req, url);
  }
  if (pathname === '/api/vps/cloud/sync' && method === 'POST') {
    return handleVpsCloudSync(req);
  }
  if (pathname === '/api/vps/cloud/pause' && method === 'POST') {
    return handleVpsCloudPause(req);
  }
  if (pathname === '/api/vps/cloud/clear-records' && method === 'POST') {
    return handleVpsCloudClearRecords(req);
  }
  if (pathname === '/api/vps/cloud/signals' && method === 'GET') {
    return handleVpsCloudSignals(req, url);
  }
  if (pathname === '/api/vps/terminal/ticket' && method === 'POST') {
    return handleVpsTerminalTicket(req, url);
  }
  if (pathname === '/api/vps/terminal/audit' && (method === 'GET' || method === 'POST')) {
    return handleVpsTerminalAudit(req, url);
  }
  if (pathname === '/api/vps/ws-ticket' && method === 'POST') {
    return handleVpsWsTicket(req, env);
  }
  if (pathname === '/api/vps/ws' && method === 'GET') {
    return handleVpsWsUpgrade(req, url, env, ctx);
  }

  // MasterFX 24/7 Web Push & Notification Center
  if (pathname === '/api/push/vapid-public-key' && (method === 'GET' || method === 'POST')) {
    return handlePushVapidPublicKey(req, url, env);
  }
  if (pathname === '/api/push/diagnostics' && (method === 'GET' || method === 'POST')) {
    return handlePushDiagnostics(req, url, env);
  }
  if (pathname === '/api/push/subscriptions' && (method === 'GET' || method === 'POST')) {
    return handlePushListSubscriptions(req, url, env);
  }
  if (pathname === '/api/push/subscribe' && (method === 'POST' || method === 'PUT')) {
    return handlePushSubscribe(req, url, env);
  }
  if (pathname === '/api/push/subscribe' && method === 'DELETE') {
    return handlePushUnsubscribe(req, url, env);
  }
  if (pathname === '/api/notifications' && (method === 'GET' || method === 'POST')) {
    return handleGetNotifications(req, url, env);
  }
  if (pathname === '/api/notifications' && method === 'DELETE') {
    return handleClearNotifications(req, url, env);
  }
  if (pathname === '/api/notifications/read' && method === 'POST') {
    return handleMarkNotificationsRead(req, url, env);
  }
  if (pathname === '/api/notifications/preferences' && method === 'GET') {
    return handleGetNotificationPreferences(req, url, env);
  }
  if (pathname === '/api/notifications/preferences' && (method === 'PUT' || method === 'POST')) {
    return handleUpdateNotificationPreferences(req, url, env);
  }
  if (pathname === '/api/notifications/logs' && (method === 'GET' || method === 'POST')) {
    return handleGetNotificationLogs(req, url, env);
  }
  if (pathname === '/api/notifications/test' && method === 'POST') {
    return handleSendTestNotification(req, url, env);
  }

  // Trakteer Public API Summary & Official Webhook Integration
  if (pathname === '/api/trakteer/summary' && (method === 'GET' || method === 'HEAD')) {
    return handleTrakteerSummary(req, url, env, ctx);
  }
  if (pathname === '/api/trakteer/webhook' && method === 'POST') {
    return handleTrakteerWebhook(req, env, ctx);
  }

  // Cloudflare GraphQL Analytics Usage & Remaining Credit Integration
  if (pathname === '/api/cloudflare/usage' && (method === 'GET' || method === 'HEAD')) {
    return handleCloudflareUsage(req, url, env, ctx);
  }

  // Biquote OHLC & Real-Time Feeds
  if (pathname === '/api/biquote/symbols') {
    return handleBiquoteSymbols(req, url);
  }
  if (pathname === '/api/biquote/quote') {
    return handleBiquoteQuote(req, url);
  }
  if (pathname === '/api/biquote/latest') {
    return handleBiquoteLatest(req, url);
  }
  if (pathname === '/api/biquote/ohlc') {
    return handleBiquoteOhlc(req, url);
  }

  // TradingView WebSocket (wss://data.tradingview.com/socket.io/websocket) Backup Historical Candles
  if (pathname === '/api/tradingview/history') {
    return handleTradingViewHistory(req, url);
  }

  // Economic Calendar Events
  if (pathname === '/api/events') {
    return handleEvents(req, url);
  }

  // MasterFX AI Engine Models & Health Probe
  if (pathname === '/api/ai/masterfx-models') {
    return handleMasterfxModels(req, url);
  }
  if (pathname === '/api/ai/check-model' && (method === 'POST' || method === 'OPTIONS')) {
    return handleAiCheckModel(req, url);
  }

  // Deatcode AI Proxy & Session Routes
  if (pathname === '/api/ai/deatcode/models') {
    return handleDeatcodeModels(req, url);
  }
  if (pathname === '/api/ai/deatcode/login' && (method === 'POST' || method === 'OPTIONS')) {
    return handleDeatcodeLogin(req, env);
  }
  if (pathname === '/api/ai/deatcode/status' && (method === 'GET' || method === 'OPTIONS')) {
    return handleDeatcodeStatus(req, env);
  }
  if (pathname === '/api/ai/deatcode/logout' && (method === 'POST' || method === 'OPTIONS')) {
    return handleDeatcodeLogout(req, env);
  }
  if (pathname === '/api/ai/deatcode/check-model' && (method === 'POST' || method === 'OPTIONS')) {
    return handleDeatcodeCheckModel(req, env);
  }
  if (pathname === '/api/ai/deatcode/tokscale' && (method === 'GET' || method === 'OPTIONS')) {
    return handleDeatcodeTokscale(req, url, env);
  }

  // RunComputer AI Proxy & Session Routes
  if (pathname === '/api/ai/runcomputer/models' && (method === 'GET' || method === 'OPTIONS')) {
    return handleRuncomputerModels(req, url, env);
  }
  if (pathname === '/api/ai/runcomputer/model-price' && (method === 'GET' || method === 'OPTIONS')) {
    return handleRuncomputerModelPrice(req, url);
  }
  if (pathname === '/api/ai/runcomputer/login' && (method === 'POST' || method === 'OPTIONS')) {
    return handleRuncomputerLogin(req, env);
  }
  if (pathname === '/api/ai/runcomputer/status' && (method === 'GET' || method === 'OPTIONS')) {
    return handleRuncomputerStatus(req, env);
  }
  if (pathname === '/api/ai/runcomputer/logout' && (method === 'POST' || method === 'OPTIONS')) {
    return handleRuncomputerLogout(req, env);
  }
  if (pathname === '/api/ai/runcomputer/check-model' && (method === 'POST' || method === 'OPTIONS')) {
    return handleRuncomputerCheckModel(req, env);
  }
  if (pathname === '/api/ai/runcomputer/usage' && (method === 'GET' || method === 'OPTIONS')) {
    return handleRuncomputerUsage(req, url, env);
  }

  // MasterFX AI Chat Endpoint
  if (pathname === '/api/prexzy/ask' || pathname === '/api/prexzy' || pathname === '/api/prexzy/chat' || pathname === '/api/ai/chat') {
    return handlePrexzyAi(req, url, env);
  }

  // Text-To-Speech (TTS) Audio Proxy
  if (pathname === '/api/tts') {
    return handleTts(req, url, env);
  }

  // News & Articles
  if (pathname === '/api/translate') {
    return handleTranslate(req, url, env);
  }
  if (pathname === '/api/news/article') {
    return handleNewsArticle(req, url, env);
  }
  if (pathname === '/api/news') {
    return handleNews(req, url, env);
  }

  // Live TV Streams & Manifests
  if (pathname === '/api/tv-stream') {
    return handleTvStream(req, url);
  }
  if (pathname === '/api/bloomberg-manifest') {
    return handleBloombergManifest(req, url);
  }
  if (pathname === '/api/aljazeera-manifest') {
    return handleAlJazeeraManifest(req, url);
  }

  // TV Schedules & Channels
  if (pathname === '/api/tv-health' || pathname === '/api/tv/health') {
    return handleTvHealth(req, url);
  }
  if (pathname === '/api/tv-health/check-batch' || pathname === '/api/tv/check-batch') {
    return handleTvHealthCheckBatch(req);
  }
  if (pathname === '/api/tv-health/report-failure') {
    return handleTvHealthReportFailure(req);
  }
  if (pathname === '/api/tv/channels' || pathname === '/api/tv-channels') {
    return handleTvChannels(req, url, env);
  }
  if (pathname === '/api/tv/schedule' || pathname === '/api/tv-schedule') {
    return handleTvScheduleGeneric(req, url, env);
  }
  if (pathname === '/api/tv-schedule/bloomberg') {
    return handleTvScheduleBloomberg(req, url, env);
  }
  if (pathname === '/api/tv-schedule/cnbc') {
    return handleTvScheduleCnbc(req, url, env);
  }
  if (pathname === '/api/tv-schedule/aljazeera') {
    return handleTvScheduleAlJazeera(req, url, env);
  }

  // 404 for unmatched /api/* routes
  if (pathname.startsWith('/api/')) {
    return errorResponse(`Endpoint ${pathname} not found`, 404);
  }

  // If deployed in Cloudflare Pages Functions and not an /api route, pass through
  return new Response('Not found', { status: 404 });
}
