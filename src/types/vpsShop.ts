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
  sharedPorts?: boolean;
  dedicatedIpv4?: string[];
  sshCommand: string | null;
  sshCommandIpv6: string | null;
  loginUser: string | null;
  panelUrl: string | null;
  setupStatus: string | null;
  lastError: string | null;
  readyAt: string | null;
  currentPeriodEnd: string | null;
  privateNetwork?: boolean;
  privateIp?: string | null;
  extraDiskGb?: number;
  totalDiskGb?: number;
  template?: string | null;
  deleteAfter?: string | null;
  osFamily?: string | null;
}

export type VpsPowerAction = 'start' | 'stop' | 'reboot' | 'poweroff';
export type VpsResourceRange = '1h' | '24h' | '7d' | '30d';

export interface VpsResourcesResponse {
  kind?: string;
  range: string;
  step_s: number;
  from: number;
  to: number;
  t: number[];
  cpu_avg: Array<number | null>;
  ram_avg: Array<number | null>;
  disk: Array<number | null>;
  net_rx_bps: Array<number | null>;
  net_tx_bps: Array<number | null>;
  totals?: Record<string, any> | null;
  latest?: Record<string, any> | null;
}

export interface VpsEventItem {
  type: string;
  actor: string;
  detail?: Record<string, any>;
  at: string;
}

export interface VpsAlertsUpdateInput {
  enabled: boolean;
  on_down: boolean;
  on_disk: boolean;
  on_cpu: boolean;
  on_ram: boolean;
  via_email: boolean;
  via_telegram: boolean;
}

export interface VpsAlertsConfig extends VpsAlertsUpdateInput {
  active?: Array<{
    kind: 'down' | 'disk' | 'cpu' | 'ram' | string;
    since: string;
  }>;
  telegram?: Record<string, any> | null;
}

export interface VpsDomainEntry {
  domain: string;
  port: number;
  created_at: string;
  a_record_now?: string | null;
  a_record_saran?: string | null;
}

export interface VpsPendingDomainEntry {
  domain: string;
  port: number;
  tujuan: 'situs' | 'panel' | string;
  status: 'menunggu_dns' | 'menunggu_txt' | 'menunggu' | 'berhenti' | string;
  pesan?: string | null;
  dibuat: string;
  dicek_terakhir?: string | null;
  cek_berikutnya?: string | null;
  percobaan?: number;
}

export interface VpsDomainListResponse {
  panel?: Record<string, any> | null;
  subdomain: string | null;
  subdomain_zone?: string;
  subdomain_port?: number;
  public_ip: string | null;
  txt_name?: string;
  txt_value?: string;
  max?: number | null;
  domains: VpsDomainEntry[];
  menunggu: VpsPendingDomainEntry[];
}

export interface VpsDomainAddInput {
  domain: string;
  port?: number;
  tujuan?: 'situs' | 'panel';
  tunggu_dns?: boolean;
}

export interface VpsDomainAddResponse extends VpsDomainListResponse {
  hasil?: {
    domain: string;
    status: 'terpasang' | 'menunggu' | string;
    code?: string;
    message?: string;
  };
}

export interface VpsPrivateNetworkPeer {
  id: string;
  name: string;
  private_ip: string | null;
  os?: string;
  enabled: boolean;
  connected: boolean;
}

export interface VpsPrivateNetworkResponse {
  enabled: boolean;
  private_ip: string | null;
  peers?: VpsPrivateNetworkPeer[];
}

export interface VpsSmtpInfoResponse {
  status: 'tertutup' | 'menunggu' | 'terbuka' | string;
  eligible: boolean;
  reason?: string | null;
  reapply_after?: string | null;
  request?: {
    id: string;
    status: 'pending' | 'approved' | 'rejected' | 'revoked' | 'canceled' | string;
    sender_domain: string;
    mail_kind: string;
    volume_per_day: number;
    note?: string | null;
    created_at: string;
    decided_at?: string | null;
    decision_note?: string | null;
    level?: number | null;
  } | null;
  agreement?: string;
  mail_kinds?: Array<{ key: string; label: string }>;
}

export interface VpsSmtpRequestInput {
  sender_domain: string;
  mail_kind: 'transaksional' | 'newsletter' | 'server_email';
  volume_per_day: number;
  note?: string;
  agree: true;
}

export interface VpsPanelLoginResponse {
  file: string;
  text: string;
}

export interface VpsReinstallInput {
  os: string;
  password?: string;
  sshKey?: string;
  template?: string;
  templateAgreed?: boolean;
  confirmWipe: true;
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
  publicIpv6?: string | null;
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
