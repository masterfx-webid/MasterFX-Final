export type UserRole = 'admin' | 'user';
export type UserStatus = 'active' | 'suspended' | 'banned';
export type AnnouncementLevel = 'info' | 'warning' | 'critical' | 'promo';

export interface AuthUser {
  id: string;
  username: string;
  email: string;
  fullName: string;
  role: UserRole;
  status: UserStatus;
  avatarUrl: string | null;
  bannerUrl: string | null;
  bio: string | null;
  emailVerified: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PublicUserProfile {
  id: string;
  username: string;
  fullName: string;
  role: UserRole;
  avatarUrl: string | null;
  bannerUrl: string | null;
  bio: string | null;
  joinedAt: string;
  messageCount: number;
  isVerified: boolean;
  followersCount?: number;
  followingCount?: number;
  isFollowing?: boolean;
}

export interface DmThreadSummary {
  roomId: string;
  peer: PublicUserProfile;
  lastMessageText: string;
  lastMessageSenderId: string;
  lastMessageAt: string;
  messageCount: number;
}

export interface AppMenuToggleConfig {
  chart: boolean;
  signals: boolean;
  news: boolean;
  calendar: boolean;
  tv: boolean;
  journal: boolean;
  messages: boolean;
  account: boolean;
  donation: boolean;
  aiAssistant: boolean;
  backtest: boolean;
  metatrader: boolean;
  vpsAutotrade: boolean;
  pwaInstall: boolean;
}

export interface AppPlatformSettings {
  brand: {
    appName: string;
    tagline: string;
    supportEmail: string;
    termsUrl: string;
    privacyUrl: string;
    announcementTickerEnabled: boolean;
  };
  maintenance: {
    enabled: boolean;
    title: string;
    message: string;
    allowAdminBypass: boolean;
  };
  authPolicy: {
    allowRegistration: boolean;
    requireEmailVerification: boolean;
    defaultRole: UserRole;
    sessionTtlHours: number;
    maxLoginAttempts: number;
    lockoutMinutes: number;
    allowGuestChartAccess: boolean;
  };
  menus: AppMenuToggleConfig;
}

export interface AppAnnouncement {
  id: string;
  title: string;
  body: string;
  level: AnnouncementLevel;
  targetRole: 'all' | UserRole;
  isActive: boolean;
  createdBy: string | null;
  startsAt: string | null;
  endsAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogEntry {
  id: string;
  actorUserId: string | null;
  actorEmail: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  details: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: string;
}

export interface AdminSessionRow {
  tokenPrefix: string;
  userId: string;
  username: string;
  email: string;
  role: UserRole;
  ipAddress: string | null;
  userAgent: string | null;
  expiresAt: string;
  createdAt: string;
}

export interface DatabaseStatusInfo {
  engine: 'mysql' | 'local-fallback';
  configured: boolean;
  connected: boolean;
  hostMasked: string | null;
  port: number | null;
  databaseName: string | null;
  sslMode: string;
  serverVersion: string | null;
  latencyMs: number | null;
  lastError: string | null;
  lastCheckedAt: string;
  tables: Array<{ name: string; rowCount: number }>;
}

export interface AdminOverviewStats {
  totalUsers: number;
  activeUsers: number;
  suspendedUsers: number;
  bannedUsers: number;
  newUsers7d: number;
  activeSessions: number;
  activeAnnouncements: number;
  auditLogsCount: number;
  roleBreakdown: Record<UserRole, number>;
  serverUptimeSec: number;
  memoryRssMb: number;
  database: DatabaseStatusInfo;
  recentLogs: AuditLogEntry[];
}

export interface PublicAppConfig {
  brand: AppPlatformSettings['brand'];
  maintenance: AppPlatformSettings['maintenance'];
  menus: AppMenuToggleConfig;
  allowRegistration: boolean;
  allowGuestChartAccess: boolean;
  announcements: AppAnnouncement[];
  needsAdminSetup: boolean;
}

export const USER_ROLES: UserRole[] = ['admin', 'user'];
export const USER_STATUSES: UserStatus[] = ['active', 'suspended', 'banned'];
export const ANNOUNCEMENT_LEVELS: AnnouncementLevel[] = ['info', 'warning', 'critical', 'promo'];

export const DEFAULT_APP_SETTINGS: AppPlatformSettings = {
  brand: {
    appName: 'MasterFX',
    tagline: 'Charting SMC, Analisis Finansial & Multi-Market Terminal',
    supportEmail: 'support@masterfx.web.id',
    termsUrl: 'https://masterfx.web.id/terms',
    privacyUrl: 'https://masterfx.web.id/privacy',
    announcementTickerEnabled: true,
  },
  maintenance: {
    enabled: false,
    title: 'Pemeliharaan Sistem Terjadwal',
    message: 'MasterFX sedang melakukan peningkatan performa server dan database. Silakan kembali beberapa saat lagi.',
    allowAdminBypass: true,
  },
  authPolicy: {
    allowRegistration: true,
    requireEmailVerification: false,
    defaultRole: 'user',
    sessionTtlHours: 168,
    maxLoginAttempts: 8,
    lockoutMinutes: 15,
    allowGuestChartAccess: false,
  },
  menus: {
    chart: true,
    signals: true,
    news: true,
    calendar: true,
    tv: true,
    journal: true,
    messages: true,
    account: true,
    donation: true,
    aiAssistant: true,
    backtest: true,
    metatrader: true,
    vpsAutotrade: true,
    pwaInstall: true,
  },
};

export function normalizeUserRole(role?: string | null): UserRole {
  return role === 'admin' ? 'admin' : 'user';
}

export function isAdminRole(role?: string | null): boolean {
  return role === 'admin';
}

export function isFullAdminRole(role?: string | null): boolean {
  return role === 'admin';
}
