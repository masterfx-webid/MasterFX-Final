import { Env, ExecutionContext } from './types';
import {
  corsHeaders,
  corsHeadersForRequest,
  jsonResponse,
  errorResponse,
} from './utils';
import { isTransientMysqlError, runWithMysqlRequestScope } from './db/mysqlClient';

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
  handleGetPublicUserProfile,
  handleGetDmThreads,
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
  handleVpsInstallScript,
  handleVpsWorkerBundle,
} from './routes/vps';
import {
  handleVpsShopCatalog,
  handleVpsShopSuggestName,
  handleVpsShopListOrders,
  handleVpsShopCreateOrder,
  handleVpsShopGetOrder,
  handleVpsShopCancelOrder,
  handleVpsShopUserProvision,
  handleVpsShopRefreshVps,
  handleVpsShopConnectOrder,
  handleVpsShopCreateConsoleTicket,
  handleVpsShopConsoleWsUpgrade,
  handleVpsShopBindAgentToken,
  handleVpsShopPowerAction,
  handleVpsShopRenameVps,
  handleVpsShopResetPassword,
  handleVpsShopReinstallVps,
  handleVpsShopGetPanelLogin,
  handleVpsShopGetResources,
  handleVpsShopGetEvents,
  handleVpsShopGetAlerts,
  handleVpsShopUpdateAlerts,
  handleVpsShopGetDomains,
  handleVpsShopAddDomain,
  handleVpsShopUpdateDomainPort,
  handleVpsShopDeleteDomain,
  handleVpsShopEnableSubdomain,
  handleVpsShopUpdateSubdomainPort,
  handleVpsShopDisableSubdomain,
  handleVpsShopGetPrivateNetwork,
  handleVpsShopUpdatePrivateNetwork,
  handleVpsShopGetSmtp,
  handleVpsShopRequestSmtp,
  handleVpsShopCancelSmtp,
  handleAdminVpsShopGetConfig,
  handleAdminVpsShopUpdateConfig,
  handleAdminVpsShopTestTokenKoding,
  handleAdminVpsShopTestPayqris,
  handleAdminVpsShopListOrders,
  handleAdminVpsShopSyncOrder,
  handleAdminVpsShopProvisionOrder,
} from './routes/vpsShop';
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
  handleAdminUpdatePayqrisSupport,
  handlePayqrisCancelInvoice,
  handlePayqrisCreateInvoice,
  handlePayqrisInvoiceStatus,
  handlePayqrisQrProxy,
  handlePayqrisSummary,
  handlePayqrisWebhook,
} from './routes/payqris';
import { handleCloudflareUsage } from './routes/cloudflareAnalytics';
import {
  handleAuthMe,
  handleAuthStatus,
  handleBootstrapAdmin,
  handleBridgeExchange,
  handleBridgeToken,
  handleChangePassword,
  handleGetPublicAppConfig,
  handleLogin,
  handleLogout,
  handleRegister,
  handleUpdateProfile,
} from './routes/auth';
import {
  handleGetUserState,
  handleSaveUserState,
} from './routes/userState';
import {
  handleAdminAuditLogs,
  handleAdminCreateAnnouncement,
  handleAdminCreateUser,
  handleAdminDatabaseSchemaSql,
  handleAdminDatabaseStatus,
  handleAdminDatabaseSync,
  handleAdminDatabaseTest,
  handleAdminDeleteAnnouncement,
  handleAdminDeleteUser,
  handleAdminGetSettings,
  handleAdminListAnnouncements,
  handleAdminListSessions,
  handleAdminListUsers,
  handleAdminOverview,
  handleAdminRevokeSession,
  handleAdminRevokeUserSessions,
  handleAdminUpdateAnnouncement,
  handleAdminUpdateSettings,
  handleAdminUpdateUser,
} from './routes/admin';

export async function routeRequest(req: Request, env?: Env, ctx?: ExecutionContext): Promise<Response> {
  return runWithMysqlRequestScope(ctx, async () => {
    try {
      return await routeRequestInner(req, env, ctx);
    } catch (err) {
      if (isTransientMysqlError(err)) {
        return new Response(
          JSON.stringify({
            status: 'error',
            message: 'Koneksi database sedang dipulihkan. Silakan coba lagi sebentar.',
          }),
          {
            status: 503,
            headers: new Headers(
              corsHeadersForRequest(req, 'application/json; charset=utf-8', {
                'Cache-Control': 'no-cache, no-store, must-revalidate',
                'Retry-After': '2',
              })
            ),
          }
        );
      }
      throw err;
    }
  });
}

async function routeRequestInner(req: Request, env?: Env, ctx?: ExecutionContext): Promise<Response> {

  const url = new URL(req.url);
  const pathname = url.pathname;
  const method = req.method.toUpperCase();

  // Handle CORS preflight
  if (method === 'OPTIONS') {
    if (
      pathname.startsWith('/api/ai/deatcode/') ||
      pathname.startsWith('/api/prexzy') ||
      pathname === '/api/ai/chat' ||
      pathname.startsWith('/api/auth/') ||
      pathname.startsWith('/api/admin/') ||
      pathname.startsWith('/api/vps-shop/') ||
      pathname.startsWith('/api/user/') ||
      pathname.startsWith('/api/community/') ||
      pathname === '/api/app-config'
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

  // Public Platform Config (Menus, Maintenance Banner, Announcements, Plans)
  if (pathname === '/api/app-config' && method === 'GET') {
    return handleGetPublicAppConfig(req, env);
  }

  // Authentication & Account Routes
  if (pathname === '/api/auth/status' && method === 'GET') {
    return handleAuthStatus(req, env);
  }
  if (pathname === '/api/auth/bootstrap-admin' && method === 'POST') {
    return handleBootstrapAdmin(req, env);
  }
  if (pathname === '/api/auth/register' && method === 'POST') {
    return handleRegister(req, env);
  }
  if (pathname === '/api/auth/login' && method === 'POST') {
    return handleLogin(req, env);
  }
  if (pathname === '/api/auth/logout' && method === 'POST') {
    return handleLogout(req, env);
  }
  if (pathname === '/api/auth/me' && method === 'GET') {
    return handleAuthMe(req, env);
  }
  if (pathname === '/api/auth/profile' && (method === 'PATCH' || method === 'PUT')) {
    return handleUpdateProfile(req, env);
  }
  if (pathname === '/api/auth/password' && method === 'POST') {
    return handleChangePassword(req, env);
  }
  if (pathname === '/api/auth/bridge-token' && method === 'POST') {
    return handleBridgeToken(req, env);
  }
  if (pathname === '/api/auth/bridge-exchange' && method === 'POST') {
    return handleBridgeExchange(req, env);
  }

  // Per-User Cloud App State Sync (Encrypted in Mantahost MySQL mfx_user_state)
  if (pathname === '/api/user/state' && method === 'GET') {
    return handleGetUserState(req, env);
  }
  if (
    (pathname === '/api/user/state' && (method === 'PUT' || method === 'POST' || method === 'PATCH')) ||
    (pathname === '/api/user/state/flush' && method === 'POST')
  ) {
    return handleSaveUserState(req, env);
  }

  // Admin Console Routes (RBAC Protected)
  if (pathname === '/api/admin/overview' && method === 'GET') {
    return handleAdminOverview(req, env);
  }
  if (pathname === '/api/admin/users' && method === 'GET') {
    return handleAdminListUsers(req, url, env);
  }
  if (pathname === '/api/admin/users' && method === 'POST') {
    return handleAdminCreateUser(req, env);
  }
  if (pathname.startsWith('/api/admin/users/') && pathname.endsWith('/revoke-sessions') && method === 'POST') {
    const userId = decodeURIComponent(pathname.slice('/api/admin/users/'.length, -'/revoke-sessions'.length));
    return handleAdminRevokeUserSessions(req, userId, env);
  }
  if (pathname.startsWith('/api/admin/users/') && (method === 'PATCH' || method === 'PUT')) {
    const userId = decodeURIComponent(pathname.slice('/api/admin/users/'.length));
    return handleAdminUpdateUser(req, userId, env);
  }
  if (pathname.startsWith('/api/admin/users/') && method === 'DELETE') {
    const userId = decodeURIComponent(pathname.slice('/api/admin/users/'.length));
    return handleAdminDeleteUser(req, userId, env);
  }
  if (pathname === '/api/admin/sessions' && method === 'GET') {
    return handleAdminListSessions(req, env);
  }
  if (pathname === '/api/admin/sessions/revoke' && method === 'POST') {
    return handleAdminRevokeSession(req, env);
  }
  if (pathname === '/api/admin/settings' && method === 'GET') {
    return handleAdminGetSettings(req, env);
  }
  if (pathname === '/api/admin/settings' && (method === 'PUT' || method === 'PATCH')) {
    return handleAdminUpdateSettings(req, env);
  }
  if (pathname === '/api/admin/announcements' && method === 'GET') {
    return handleAdminListAnnouncements(req, env);
  }
  if (pathname === '/api/admin/announcements' && method === 'POST') {
    return handleAdminCreateAnnouncement(req, env);
  }
  if (pathname.startsWith('/api/admin/announcements/') && (method === 'PATCH' || method === 'PUT')) {
    const id = decodeURIComponent(pathname.slice('/api/admin/announcements/'.length));
    return handleAdminUpdateAnnouncement(req, id, env);
  }
  if (pathname.startsWith('/api/admin/announcements/') && method === 'DELETE') {
    const id = decodeURIComponent(pathname.slice('/api/admin/announcements/'.length));
    return handleAdminDeleteAnnouncement(req, id, env);
  }
  if (pathname === '/api/admin/audit-logs' && method === 'GET') {
    return handleAdminAuditLogs(req, url, env);
  }
  if (pathname === '/api/admin/database/status' && method === 'GET') {
    return handleAdminDatabaseStatus(req, env);
  }
  if (pathname === '/api/admin/database/test' && method === 'POST') {
    return handleAdminDatabaseTest(req, env);
  }
  if (pathname === '/api/admin/database/sync' && method === 'POST') {
    return handleAdminDatabaseSync(req, env);
  }
  if (pathname === '/api/admin/database/schema-sql' && method === 'GET') {
    return handleAdminDatabaseSchemaSql(req, env);
  }
  if (
    pathname.startsWith('/api/admin/payqris/supports/') &&
    (method === 'PATCH' || method === 'PUT')
  ) {
    const invoiceId = decodeURIComponent(
      pathname.slice('/api/admin/payqris/supports/'.length)
    );
    return handleAdminUpdatePayqrisSupport(req, env, invoiceId);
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

  // MasterFX Chat Persistence & Permanent Deletion
  if (pathname === '/api/community/messages' && method === 'GET') {
    return handleGetCommunityMessages(url, env, req);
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
  if (pathname === '/api/community/user-profile' && method === 'GET') {
    return handleGetPublicUserProfile(url, env, req);
  }
  if (pathname === '/api/community/dm-threads' && method === 'GET') {
    return handleGetDmThreads(env, req);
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
  if (pathname === '/api/vps/worker-bundle' && method === 'GET') {
    return handleVpsWorkerBundle(req, env);
  }
  if (pathname === '/api/vps/install.sh' && method === 'GET') {
    return handleVpsInstallScript(req, url);
  }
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

  // MasterFX TokenKoding VPS Shop (Buy VPS with QRIS + Admin Configuration)
  if (pathname === '/api/vps-shop/catalog' && method === 'GET') {
    return handleVpsShopCatalog(req, url, env);
  }
  if (pathname === '/api/vps-shop/suggest-name' && method === 'GET') {
    return handleVpsShopSuggestName(req, env);
  }
  if (pathname === '/api/vps-shop/orders' && method === 'GET') {
    return handleVpsShopListOrders(req, env);
  }
  if (pathname === '/api/vps-shop/orders' && method === 'POST') {
    return handleVpsShopCreateOrder(req, url, env);
  }
  if (pathname.startsWith('/api/vps-shop/orders/') && pathname.endsWith('/cancel') && method === 'POST') {
    const id = decodeURIComponent(pathname.slice('/api/vps-shop/orders/'.length, -'/cancel'.length));
    return handleVpsShopCancelOrder(req, id, env);
  }
  if (pathname.startsWith('/api/vps-shop/orders/') && pathname.endsWith('/provision') && method === 'POST') {
    const id = decodeURIComponent(pathname.slice('/api/vps-shop/orders/'.length, -'/provision'.length));
    return handleVpsShopUserProvision(req, id, env);
  }
  if (pathname.startsWith('/api/vps-shop/orders/') && pathname.endsWith('/refresh-vps') && method === 'POST') {
    const id = decodeURIComponent(pathname.slice('/api/vps-shop/orders/'.length, -'/refresh-vps'.length));
    return handleVpsShopRefreshVps(req, id, env);
  }
  if (pathname.startsWith('/api/vps-shop/orders/') && pathname.endsWith('/connect') && method === 'POST') {
    const id = decodeURIComponent(pathname.slice('/api/vps-shop/orders/'.length, -'/connect'.length));
    return handleVpsShopConnectOrder(req, id, env);
  }
  if (pathname.startsWith('/api/vps-shop/orders/')) {
    const rest = pathname.slice('/api/vps-shop/orders/'.length);
    const parts = rest.split('/').filter(Boolean);
    if (parts.length === 2) {
      const orderId = decodeURIComponent(parts[0]);
      const action = parts[1];
      if (action === 'console-ticket' && method === 'POST') return handleVpsShopCreateConsoleTicket(req, orderId, env);
      if (action === 'console' && method === 'GET') return handleVpsShopConsoleWsUpgrade(req, orderId, url, env);
      if (action === 'bind-agent-token' && method === 'POST') return handleVpsShopBindAgentToken(req, orderId, env);
      if (action === 'power' && method === 'POST') return handleVpsShopPowerAction(req, orderId, env);
      if (action === 'rename' && (method === 'PATCH' || method === 'PUT')) return handleVpsShopRenameVps(req, orderId, env);
      if (action === 'password' && method === 'POST') return handleVpsShopResetPassword(req, orderId, env);
      if (action === 'reinstall' && method === 'POST') return handleVpsShopReinstallVps(req, orderId, env);
      if (action === 'panel-login' && method === 'GET') return handleVpsShopGetPanelLogin(req, orderId, env);
      if (action === 'resources' && method === 'GET') return handleVpsShopGetResources(req, orderId, url, env);
      if (action === 'events' && method === 'GET') return handleVpsShopGetEvents(req, orderId, env);
      if (action === 'alerts' && method === 'GET') return handleVpsShopGetAlerts(req, orderId, env);
      if (action === 'alerts' && (method === 'PUT' || method === 'PATCH')) return handleVpsShopUpdateAlerts(req, orderId, env);
      if (action === 'domains' && method === 'GET') return handleVpsShopGetDomains(req, orderId, env);
      if (action === 'domains' && method === 'POST') return handleVpsShopAddDomain(req, orderId, env);
      if (action === 'subdomain' && method === 'POST') return handleVpsShopEnableSubdomain(req, orderId, env);
      if (action === 'subdomain' && (method === 'PATCH' || method === 'PUT')) return handleVpsShopUpdateSubdomainPort(req, orderId, env);
      if (action === 'subdomain' && method === 'DELETE') return handleVpsShopDisableSubdomain(req, orderId, env);
      if (action === 'private-network' && method === 'GET') return handleVpsShopGetPrivateNetwork(req, orderId, env);
      if (action === 'private-network' && (method === 'PUT' || method === 'PATCH')) return handleVpsShopUpdatePrivateNetwork(req, orderId, env);
      if (action === 'smtp' && method === 'GET') return handleVpsShopGetSmtp(req, orderId, env);
      if (action === 'smtp' && method === 'POST') return handleVpsShopRequestSmtp(req, orderId, env);
      if (action === 'smtp' && method === 'DELETE') return handleVpsShopCancelSmtp(req, orderId, env);
    } else if (parts.length === 3 && parts[1] === 'domains') {
      const orderId = decodeURIComponent(parts[0]);
      const domain = decodeURIComponent(parts[2]);
      if (method === 'PATCH' || method === 'PUT') return handleVpsShopUpdateDomainPort(req, orderId, domain, env);
      if (method === 'DELETE') return handleVpsShopDeleteDomain(req, orderId, domain, env);
    } else if (parts.length === 1 && method === 'GET') {
      return handleVpsShopGetOrder(req, decodeURIComponent(parts[0]), env);
    }
  }
  if (pathname === '/api/admin/vps-shop/config' && method === 'GET') {
    return handleAdminVpsShopGetConfig(req, url, env);
  }
  if (pathname === '/api/admin/vps-shop/config' && (method === 'PUT' || method === 'PATCH')) {
    return handleAdminVpsShopUpdateConfig(req, url, env);
  }
  if (pathname === '/api/admin/vps-shop/test-tokenkoding' && method === 'POST') {
    return handleAdminVpsShopTestTokenKoding(req, env);
  }
  if (pathname === '/api/admin/vps-shop/test-payqris' && method === 'POST') {
    return handleAdminVpsShopTestPayqris(req, env);
  }
  if (pathname === '/api/admin/vps-shop/orders' && method === 'GET') {
    return handleAdminVpsShopListOrders(req, env);
  }
  if (pathname.startsWith('/api/admin/vps-shop/orders/') && pathname.endsWith('/sync') && method === 'POST') {
    const id = decodeURIComponent(pathname.slice('/api/admin/vps-shop/orders/'.length, -'/sync'.length));
    return handleAdminVpsShopSyncOrder(req, id, env);
  }
  if (pathname.startsWith('/api/admin/vps-shop/orders/') && pathname.endsWith('/provision') && method === 'POST') {
    const id = decodeURIComponent(pathname.slice('/api/admin/vps-shop/orders/'.length, -'/provision'.length));
    return handleAdminVpsShopProvisionOrder(req, id, env);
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

  // PayQRIS Dynamic QRIS Payment Gateway & Webhook Integration
  if (pathname === '/api/payqris/summary' && (method === 'GET' || method === 'HEAD')) {
    return handlePayqrisSummary(req, url, env, ctx);
  }
  if (pathname === '/api/payqris/webhook' && method === 'POST') {
    return handlePayqrisWebhook(req, env, ctx);
  }
  if (pathname === '/api/payqris/invoices' && method === 'POST') {
    return handlePayqrisCreateInvoice(req, url, env);
  }
  if (pathname === '/api/payqris/status' && method === 'GET') {
    return handlePayqrisInvoiceStatus(req, url, env);
  }
  if (pathname === '/api/payqris/cancel' && method === 'POST') {
    return handlePayqrisCancelInvoice(req, url, env);
  }
  if (pathname.startsWith('/api/payqris/invoices/') && pathname.endsWith('/cancel') && method === 'POST') {
    const id = decodeURIComponent(
      pathname.slice('/api/payqris/invoices/'.length, -'/cancel'.length)
    );
    return handlePayqrisCancelInvoice(req, url, env, id);
  }
  if (pathname.startsWith('/api/payqris/invoices/') && method === 'GET') {
    const id = decodeURIComponent(pathname.slice('/api/payqris/invoices/'.length));
    return handlePayqrisInvoiceStatus(req, url, env, id);
  }
  if (pathname.startsWith('/api/payqris/qr/') && (method === 'GET' || method === 'HEAD')) {
    const refId = decodeURIComponent(pathname.slice('/api/payqris/qr/'.length));
    return handlePayqrisQrProxy(req, refId);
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
