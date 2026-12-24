export type VpsOrderStatus =
  | 'AWAITING_PAYMENT'
  | 'PAID'
  | 'PROVISIONING'
  | 'PREPARING'
  | 'RUNNING'
  | 'PROVISION_FAILED'
  | 'EXPIRED'
  | 'CANCELLED'
  | 'FAILED';

export interface VpsShopPlanOverride {
  enabled: boolean;
  customPriceIdr?: number | null;
  displayName?: string | null;
  badge?: string | null;
  recommended?: boolean;
  stockLimit?: number | null;
}

export interface VpsShopPublicConfig {
  enabled: boolean;
  title: string;
  subtitle: string;
  supportNote: string;
  markupPercent: number;
  markupFlatIdr: number;
  allowedPeriods: number[];
  autoProvision: boolean;
  allowCustomTemplate: boolean;
  defaultLocation: string;
  defaultOs: string;
  defaultTemplate: string;
  planOverrides: Record<string, VpsShopPlanOverride>;
  qrisReady: boolean;
  tokenkodingReady: boolean;
  webhookConfigured: boolean;
}

export interface VpsShopAdminConfig {
  enabled: boolean;
  title: string;
  subtitle: string;
  supportNote: string;
  markupPercent: number;
  markupFlatIdr: number;
  allowedPeriods: number[];
  autoProvision: boolean;
  allowCustomTemplate: boolean;
  defaultLocation: string;
  defaultOs: string;
  defaultTemplate: string;
  planOverrides: Record<string, VpsShopPlanOverride>;
  hasTokenkodingApiKey: boolean;
  hasPayqrisApiKey: boolean;
  hasPayqrisWebhookSecret: boolean;
  webhookUrlHint: string;
  updatedAt: string | null;
}

export interface VpsCatalogPlan {
  key: string;
  displayName: string;
  vcpu: number;
  ramMb: number;
  diskGb: number;
  osFamily: 'linux';
  available: boolean;
  ipv4Included: boolean;
  ipv4Max: number;
  backupIdr: number;
  basePriceIdr: number;
  sellPriceIdr: number;
  enabled: boolean;
  badge: string | null;
  recommended: boolean;
  customPriceIdr: number | null;
  stockLimit: number | null;
  stockUsed: number;
  stockRemaining: number | null;
  outOfStock: boolean;
}

export interface VpsCatalogOs {
  key: string;
  family: 'linux';
  label: string;
}

export interface VpsCatalogLocation {
  key: string;
  name: string;
  city: string;
  countryCode: string;
  available: boolean;
  ipv6: boolean;
  ipv4Dedicated: boolean;
}

export interface VpsCatalogTemplate {
  key: string;
  label: string;
  description: string;
  minRamMb: number;
  minDiskGb: number;
  os: string[];
  requiresIpv4: boolean;
  requiresAgreementLabel: string | null;
  requiresAgreementUrl: string | null;
}

export interface VpsShopCatalogResponse {
  config: VpsShopPublicConfig;
  catalogEnabled: boolean;
  periodDays: number;
  portsPerVps: number;
  graceDays: number;
  endedDeleteDays: number;
  plans: VpsCatalogPlan[];
  osList: VpsCatalogOs[];
  locations: VpsCatalogLocation[];
  templates: VpsCatalogTemplate[];
  fetchedAt: string;
  warning: string | null;
}

export interface VpsConnectionDetails {
  vpsId: string;
  vpsStatus: string;
  pausedReason: string | null;
  publicIp: string | null;
  publicIpv6: string | null;
  location: string | null;
  region: string | null;
  sshPort: number | null;
  ports: number[];
  sshCommand: string | null;
  sshCommandIpv6: string | null;
  loginUser: string | null;
  panelUrl: string | null;
  setupStatus: string | null;
  lastError: string | null;
  readyAt: string | null;
  currentPeriodEnd: string | null;
}

export interface VpsShopOrder {
  id: string;
  userId: string;
  userEmail: string;
  userName: string;
  status: VpsOrderStatus;
  vpsName: string;
  planKey: string;
  planDisplayName: string;
  osKey: string;
  osFamily: 'linux';
  locationKey: string | null;
  templateKey: string | null;
  periods: number;
  vcpu: number;
  ramMb: number;
  diskGb: number;
  baseMonthlyIdr: number;
  unitMonthlyIdr: number;
  totalAmountIdr: number;
  payAmountIdr: number;
  uniqueCode: number;
  payqrisInvoiceId: string | null;
  payqrisReferenceId: string | null;
  qrisImageUrl: string | null;
  qrProxyUrl: string | null;
  qrisString: string | null;
  paymentExpiredAt: string | null;
  paidAt: string | null;
  cancelledAt: string | null;
  vps: VpsConnectionDetails | null;
  provisionAttempts: number;
  provisionError: string | null;
  hasSavedPassword?: boolean;
  needsPasswordReset?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface VpsShopConnectPrefill {
  orderId?: string;
  vpsName?: string;
  host: string;
  sshPort: number;
  username: string;
  agentPort: number;
  ports?: number[];
  expiresAtMs?: number | null;
  billingCycleDays?: number | null;
  hasSavedPassword?: boolean;
}

export interface CreateVpsOrderInput {
  name: string;
  plan: string;
  os: string;
  password: string;
  periods: number;
  location?: string;
  template?: string;
  templateAgreed?: boolean;
}

export interface UpdateVpsShopAdminConfigInput {
  enabled?: boolean;
  title?: string;
  subtitle?: string;
  supportNote?: string;
  markupPercent?: number;
  markupFlatIdr?: number;
  allowedPeriods?: number[];
  autoProvision?: boolean;
  allowCustomTemplate?: boolean;
  defaultLocation?: string;
  defaultOs?: string;
  defaultTemplate?: string;
  planOverrides?: Record<string, VpsShopPlanOverride>;
}
