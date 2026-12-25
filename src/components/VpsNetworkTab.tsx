import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  ExternalLink,
  Globe,
  Info,
  Loader2,
  Mail,
  Network,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { vpsShopApi, type ParsedNatPortRange } from '../services/vpsShopService';
import { BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';
import type {
  VpsDomainListResponse,
  VpsPrivateNetworkResponse,
  VpsShopOrder,
  VpsSmtpInfoResponse,
} from '../types/vpsShop';

export interface VpsNetworkTabProps {
  order: VpsShopOrder;
  natRange: ParsedNatPortRange;
  effectiveAgentPort: number;
  onSelectAgentPort: (port: number) => void;
  onOrderUpdated: (order: VpsShopOrder) => void;
  showToast: (msg: string, type?: 'success' | 'error') => void;
  copyText: (text: string, key: string) => void;
  copiedKey: string | null;
}

const inputCls =
  'w-full h-9 px-3 rounded-xl border border-neutral-200 dark:border-[#2a2e39] bg-white dark:bg-[#131722] text-xs text-[#131722] dark:text-[#e5e5e5] outline-none focus:border-[#ea580c]';

function pendingStatusLabel(status: string): { label: string; cls: string } {
  switch (status) {
    case 'menunggu_dns':
      return {
        label: 'Menunggu A Record',
        cls: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30',
      };
    case 'menunggu_txt':
      return {
        label: 'Menunggu TXT',
        cls: 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/30',
      };
    case 'berhenti':
      return {
        label: 'Berhenti (>30 hari)',
        cls: 'bg-red-500/12 text-red-700 dark:text-red-300 border-red-500/30',
      };
    default:
      return {
        label: 'Dalam Antrean',
        cls: 'bg-neutral-500/12 text-neutral-600 dark:text-neutral-300 border-neutral-300 dark:border-[#2a2e39]',
      };
  }
}

export const VpsNetworkTab: React.FC<VpsNetworkTabProps> = ({
  order,
  natRange,
  effectiveAgentPort,
  onSelectAgentPort,
  onOrderUpdated,
  showToast,
  copyText,
  copiedKey,
}) => {
  const vps = order.vps!;
  const isDedicated = vps.sharedPorts === false || Boolean(vps.dedicatedIpv4?.length);

  // Domains & Subdomain state
  const [domainsData, setDomainsData] = useState<VpsDomainListResponse | null>(null);
  const [domainsLoading, setDomainsLoading] = useState(false);
  const [domainsErr, setDomainsErr] = useState<string | null>(null);

  const [newDomain, setNewDomain] = useState('');
  const [newDomainPort, setNewDomainPort] = useState('80');
  const [newDomainWaitDns, setNewDomainWaitDns] = useState(true);
  const [newDomainTujuan, setNewDomainTujuan] = useState<'situs' | 'panel'>('situs');
  const [addingDomain, setAddingDomain] = useState(false);

  const [editingDomain, setEditingDomain] = useState<string | null>(null);
  const [editDomainPort, setEditDomainPort] = useState('');
  const [busyDomain, setBusyDomain] = useState<string | null>(null);

  const [subdomainPortInput, setSubdomainPortInput] = useState('80');
  const [subdomainBusy, setSubdomainBusy] = useState(false);

  // Private network state
  const [privNet, setPrivNet] = useState<VpsPrivateNetworkResponse | null>(null);
  const [privNetLoading, setPrivNetLoading] = useState(false);
  const [privNetBusy, setPrivNetBusy] = useState(false);
  const [privNetErr, setPrivNetErr] = useState<string | null>(null);

  // SMTP port 25 state
  const [smtpData, setSmtpData] = useState<VpsSmtpInfoResponse | null>(null);
  const [smtpLoading, setSmtpLoading] = useState(false);
  const [smtpErr, setSmtpErr] = useState<string | null>(null);
  const [smtpDomain, setSmtpDomain] = useState('');
  const [smtpKind, setSmtpKind] = useState<'transaksional' | 'newsletter' | 'server_email'>(
    'transaksional'
  );
  const [smtpVolume, setSmtpVolume] = useState('100');
  const [smtpNote, setSmtpNote] = useState('');
  const [smtpAgree, setSmtpAgree] = useState(false);
  const [smtpBusy, setSmtpBusy] = useState(false);

  const loadDomains = useCallback(async () => {
    setDomainsLoading(true);
    setDomainsErr(null);
    try {
      const data = await vpsShopApi.getDomains(order.id);
      setDomainsData(data);
      if (data.subdomain_port) {
        setSubdomainPortInput(String(data.subdomain_port));
      }
    } catch (err: any) {
      setDomainsErr(err?.message || 'Gagal memuat daftar domain VPS.');
    } finally {
      setDomainsLoading(false);
    }
  }, [order.id]);

  const loadPrivateNetwork = useCallback(async () => {
    setPrivNetLoading(true);
    setPrivNetErr(null);
    try {
      const data = await vpsShopApi.getPrivateNetwork(order.id);
      setPrivNet(data);
    } catch (err: any) {
      setPrivNetErr(err?.message || 'Gagal memuat status jaringan privat.');
    } finally {
      setPrivNetLoading(false);
    }
  }, [order.id]);

  const loadSmtp = useCallback(async () => {
    setSmtpLoading(true);
    setSmtpErr(null);
    try {
      const data = await vpsShopApi.getSmtp(order.id);
      setSmtpData(data);
    } catch (err: any) {
      setSmtpErr(err?.message || 'Gagal memuat status port 25 / SMTP.');
    } finally {
      setSmtpLoading(false);
    }
  }, [order.id]);

  useEffect(() => {
    void loadDomains();
    void loadPrivateNetwork();
    void loadSmtp();
  }, [loadDomains, loadPrivateNetwork, loadSmtp]);

  const handleAddDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newDomain.trim().toLowerCase().replace(/\.+$/, '');
    if (!cleaned || !cleaned.includes('.')) {
      showToast('Masukkan nama domain yang valid (contoh: app.domainku.com).', 'error');
      return;
    }
    const parsedPort = Math.round(Number(newDomainPort || 80));
    if (!Number.isInteger(parsedPort) || parsedPort < 80 || parsedPort > 65535) {
      showToast('Port tujuan domain harus antara 80 sampai 65535.', 'error');
      return;
    }
    setAddingDomain(true);
    try {
      const res = await vpsShopApi.addDomain(order.id, {
        domain: cleaned,
        port: parsedPort,
        tunggu_dns: newDomainWaitDns,
        tujuan: vps.panelUrl ? newDomainTujuan : 'situs',
      });
      setDomainsData(res);
      setNewDomain('');
      if (res.hasil?.status === 'menunggu') {
        showToast(
          res.hasil.message ||
            `Domain ${cleaned} masuk antrean otomatis menunggu DNS & TXT siap.`,
          'success'
        );
      } else {
        showToast(`Domain ${cleaned} berhasil terpasang dengan HTTPS.`, 'success');
      }
    } catch (err: any) {
      showToast(err?.message || 'Gagal menambahkan domain.', 'error');
    } finally {
      setAddingDomain(false);
    }
  };

  const handleRecheckPendingDomain = async (domain: string, port: number, tujuan: string) => {
    setBusyDomain(domain);
    try {
      const res = await vpsShopApi.addDomain(order.id, {
        domain,
        port,
        tunggu_dns: true,
        tujuan: tujuan === 'panel' ? 'panel' : 'situs',
      });
      setDomainsData(res);
      if (res.hasil?.status === 'terpasang') {
        showToast(`DNS valid! Domain ${domain} sekarang sudah terpasang.`, 'success');
      } else {
        showToast(res.hasil?.message || 'DNS masih belum siap. Cek kembali A & TXT record.', 'error');
      }
    } catch (err: any) {
      showToast(err?.message || 'Gagal memeriksa ulang DNS domain.', 'error');
    } finally {
      setBusyDomain(null);
    }
  };

  const handleSaveDomainPort = async (domain: string) => {
    const parsedPort = Math.round(Number(editDomainPort));
    if (!Number.isInteger(parsedPort) || parsedPort < 80 || parsedPort > 65535) {
      showToast('Port tujuan harus antara 80 sampai 65535.', 'error');
      return;
    }
    setBusyDomain(domain);
    try {
      const res = await vpsShopApi.updateDomainPort(order.id, domain, parsedPort);
      setDomainsData(res);
      setEditingDomain(null);
      showToast(`Port ${domain} diubah ke ${parsedPort}.`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal mengubah port domain.', 'error');
    } finally {
      setBusyDomain(null);
    }
  };

  const handleDeleteDomain = async (domain: string) => {
    setBusyDomain(domain);
    try {
      const res = await vpsShopApi.deleteDomain(order.id, domain);
      setDomainsData(res);
      showToast(`Domain ${domain} dilepas.`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal menghapus domain.', 'error');
    } finally {
      setBusyDomain(null);
    }
  };

  const handleToggleSubdomain = async (enable: boolean) => {
    setSubdomainBusy(true);
    try {
      const res = enable
        ? await vpsShopApi.enableSubdomain(order.id)
        : await vpsShopApi.disableSubdomain(order.id);
      setDomainsData(res);
      if (res.subdomain_port) setSubdomainPortInput(String(res.subdomain_port));
      showToast(
        enable
          ? 'Subdomain sementara HTTPS diaktifkan.'
          : 'Subdomain sementara dinonaktifkan.',
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'Gagal memperbarui subdomain sementara.', 'error');
    } finally {
      setSubdomainBusy(false);
    }
  };

  const handleSaveSubdomainPort = async () => {
    const parsedPort = Math.round(Number(subdomainPortInput));
    if (!Number.isInteger(parsedPort) || parsedPort < 80 || parsedPort > 65535) {
      showToast('Port subdomain harus antara 80 sampai 65535.', 'error');
      return;
    }
    setSubdomainBusy(true);
    try {
      const res = await vpsShopApi.updateSubdomainPort(order.id, parsedPort);
      setDomainsData(res);
      showToast(`Port subdomain diubah ke ${parsedPort}.`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal mengubah port subdomain.', 'error');
    } finally {
      setSubdomainBusy(false);
    }
  };

  const handleTogglePrivateNetwork = async (nextEnabled: boolean) => {
    setPrivNetBusy(true);
    setPrivNetErr(null);
    try {
      const res = await vpsShopApi.updatePrivateNetwork(order.id, nextEnabled);
      setPrivNet(res);
      if (order.vps) {
        onOrderUpdated({
          ...order,
          vps: {
            ...order.vps,
            privateNetwork: res.enabled,
            privateIp: res.private_ip,
          },
        });
      }
      showToast(
        nextEnabled ? 'Jaringan privat diaktifkan.' : 'Jaringan privat dinonaktifkan.',
        'success'
      );
    } catch (err: any) {
      setPrivNetErr(err?.message || 'Gagal memperbarui jaringan privat.');
    } finally {
      setPrivNetBusy(false);
    }
  };

  const handleRequestSmtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = smtpDomain.trim().toLowerCase().replace(/\.+$/, '');
    if (!cleaned || !cleaned.includes('.')) {
      showToast('Masukkan domain pengirim email yang valid.', 'error');
      return;
    }
    const vol = Math.round(Number(smtpVolume));
    if (!Number.isInteger(vol) || vol < 1 || vol > 1_000_000) {
      showToast('Perkiraan volume email per hari harus 1–1.000.000.', 'error');
      return;
    }
    if (!smtpAgree) {
      showToast('Centang persetujuan aturan anti-spam terlebih dahulu.', 'error');
      return;
    }
    setSmtpBusy(true);
    try {
      const res = await vpsShopApi.requestSmtp(order.id, {
        sender_domain: cleaned,
        mail_kind: smtpKind,
        volume_per_day: vol,
        note: smtpNote.trim() || undefined,
        agree: true,
      });
      setSmtpData(res);
      showToast('Pengajuan pembukaan port 25 / SMTP dikirim.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal mengajukan port 25 / SMTP.', 'error');
    } finally {
      setSmtpBusy(false);
    }
  };

  const handleCancelSmtp = async () => {
    setSmtpBusy(true);
    try {
      const res = await vpsShopApi.cancelSmtp(order.id);
      setSmtpData(res);
      showToast('Pengajuan SMTP dibatalkan.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal membatalkan pengajuan SMTP.', 'error');
    } finally {
      setSmtpBusy(false);
    }
  };

  const activeDomains = domainsData?.domains || [];
  const pendingDomains = domainsData?.menunggu || [];
  const targetA = domainsData?.public_ip || vps.publicIp || '—';

  return (
    <div className="space-y-4">
      {/* 1. Port TCP & UDP Explanation (TokenKoding API Architecture) */}
      <div className="rounded-xl p-3.5 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39] space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="text-xs font-bold text-[#131722] dark:text-white inline-flex items-center gap-1.5">
            <Network className="w-3.5 h-3.5 text-[#ea580c]" />
            <span>Port TCP &amp; UDP</span>
          </div>
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border border-neutral-200 dark:border-[#2a2e39] bg-white dark:bg-[#131722] text-neutral-600 dark:text-neutral-300">
            {isDedicated ? 'IPv4 Dedicated' : 'IPv4 Bersama (NAT)'}
          </span>
        </div>

        {isDedicated ? (
          <div className="text-[11px] text-emerald-700 dark:text-emerald-300 bg-emerald-500/8 border border-emerald-500/25 rounded-xl p-2.5 leading-relaxed">
            Seluruh port masuk TCP &amp; UDP (1–65535) terbuka langsung ke IPv4 Dedicated{' '}
            <span className="font-mono font-bold">
              {vps.dedicatedIpv4?.[0] || vps.publicIp}
            </span>{' '}
            tanpa perlu aturan penerusan port. Pastikan aplikasi listen di{' '}
            <span className="font-mono">0.0.0.0</span> dan diizinkan oleh firewall VPS (UFW).
          </div>
        ) : (
          <>
            <div className="rounded-xl p-2.5 bg-amber-500/8 border border-amber-500/25 flex items-start gap-2 text-[11px] text-amber-900 dark:text-amber-200 leading-relaxed">
              <Info className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <div className="space-y-1">
                <div className="font-bold">
                  TokenKoding tidak menyediakan tambah aturan port TCP/UDP manual.
                </div>
                <p>
                  Pada IPv4 bersama, seluruh <strong>{natRange.totalCount || 19} port NAT</strong>{' '}
                  (<span className="font-mono font-semibold">{natRange.label}</span>){' '}
                  <strong>otomatis diteruskan untuk TCP &amp; UDP</strong> ke nomor port yang sama
                  di dalam VPS (tidak bisa forward port bebas seperti 11434).
                </p>
                <p className="text-[10.5px] opacity-90">
                  Butuh port bebas TCP/UDP? Gunakan <strong>IPv6</strong> (semua port terbuka
                  langsung), <strong>IPv4 Dedicated</strong>, atau hubungkan{' '}
                  <strong>Domain HTTPS</strong> di bawah untuk layanan HTTP/API di port 80–65535.
                </p>
              </div>
            </div>

            {natRange.usablePorts.length > 0 && (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-1.5">
                  {natRange.usablePorts.slice(0, 10).map((p) => {
                    const picked = effectiveAgentPort === p;
                    const addr = vps.publicIp ? `${vps.publicIp}:${p}` : String(p);
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => {
                          onSelectAgentPort(p);
                          copyText(addr, `net_port_${p}`);
                        }}
                        className={`h-7 px-2 rounded-lg text-[10.5px] font-mono font-bold border inline-flex items-center gap-1 cursor-pointer transition-colors ${
                          picked
                            ? 'bg-[#ea580c] border-[#ea580c] text-white'
                            : 'bg-white dark:bg-[#131722] border-neutral-200 dark:border-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] hover:border-[#ea580c]/60'
                        }`}
                      >
                        <span>{p}</span>
                        {copiedKey === `net_port_${p}` && <Check className="w-3 h-3" />}
                      </button>
                    );
                  })}
                </div>
                <div className="rounded-lg p-2 bg-neutral-900 text-neutral-100 text-[10px] font-mono flex items-center justify-between gap-2">
                  <span className="truncate">
                    sudo ufw allow {effectiveAgentPort}/tcp &amp;&amp; sudo ufw allow{' '}
                    {effectiveAgentPort}/udp
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      copyText(
                        `sudo ufw allow ${effectiveAgentPort}/tcp && sudo ufw allow ${effectiveAgentPort}/udp`,
                        'ufw_cmd'
                      )
                    }
                    className="text-orange-400 shrink-0 font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedKey === 'ufw_cmd' ? (
                      <Check className="w-3 h-3" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>{copiedKey === 'ufw_cmd' ? 'Disalin' : 'Salin'}</span>
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* 2. Domain & Website (HTTPS port 80/443 -> internal port 80–65535) */}
      <div className="rounded-xl p-3.5 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-bold text-[#131722] dark:text-white inline-flex items-center gap-1.5">
            <Globe className="w-3.5 h-3.5 text-[#ea580c]" />
            <span>
              Domain &amp; Website (80/443){' '}
              <span className="font-mono text-neutral-500 font-normal">
                ({activeDomains.length}
                {domainsData?.max ? `/${domainsData.max}` : ''})
              </span>
            </span>
          </div>
          <button
            type="button"
            disabled={domainsLoading}
            onClick={() => void loadDomains()}
            className="h-7 px-2 rounded-lg border border-neutral-200 dark:border-[#2a2e39] bg-white dark:bg-[#131722] text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${domainsLoading ? 'animate-spin' : ''}`} />
            <span>Segarkan</span>
          </button>
        </div>

        <p className="text-[11px] text-neutral-500 leading-relaxed">
          Meneruskan traffic HTTPS publik (SSL otomatis) ke port aplikasi HTTP apa pun di dalam
          VPS (port <span className="font-mono">80–65535</span>, misalnya{' '}
          <span className="font-mono">3000</span>, <span className="font-mono">8080</span>, atau{' '}
          <span className="font-mono">11434</span>).
        </p>

        {/* DNS Verification Guide */}
        <div className="rounded-xl p-2.5 bg-white dark:bg-[#131722] border border-neutral-200 dark:border-[#2a2e39] space-y-2 text-[10.5px]">
          <div className="font-bold text-[#131722] dark:text-neutral-200">
            Pasang 2 DNS Record ini (Cloudflare: DNS Only / awan abu-abu):
          </div>
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="font-mono font-bold text-[#ea580c]">A</span>{' '}
              <span className="text-neutral-500">→</span>{' '}
              <code className="font-mono font-bold text-[#131722] dark:text-[#e5e5e5]">
                {targetA}
              </code>
            </div>
            {targetA !== '—' && (
              <button
                type="button"
                onClick={() => copyText(targetA, 'dns_a')}
                className="text-[#ea580c] font-bold shrink-0 inline-flex items-center gap-1 cursor-pointer"
              >
                {copiedKey === 'dns_a' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copiedKey === 'dns_a' ? 'Disalin' : 'Salin'}</span>
              </button>
            )}
          </div>
          {domainsData?.txt_value && (
            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-neutral-100 dark:border-[#2a2e39]">
              <div className="min-w-0">
                <span className="font-mono font-bold text-sky-600 dark:text-sky-400">TXT</span>{' '}
                <code className="font-mono text-neutral-600 dark:text-neutral-300">
                  {domainsData.txt_name || '_domain-verify'}
                </code>{' '}
                <span className="text-neutral-500">→</span>{' '}
                <code className="font-mono font-semibold break-all text-[#131722] dark:text-[#e5e5e5]">
                  {domainsData.txt_value}
                </code>
              </div>
              <button
                type="button"
                onClick={() => copyText(domainsData.txt_value || '', 'dns_txt')}
                className="text-[#ea580c] font-bold shrink-0 inline-flex items-center gap-1 cursor-pointer"
              >
                {copiedKey === 'dns_txt' ? (
                  <Check className="w-3 h-3" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                <span>{copiedKey === 'dns_txt' ? 'Disalin' : 'Salin'}</span>
              </button>
            </div>
          )}
        </div>

        {domainsErr && (
          <div className="rounded-xl p-2.5 bg-red-500/10 border border-red-500/30 text-[11px] text-red-600 dark:text-red-300">
            {domainsErr}
          </div>
        )}

        {/* Add Domain Form */}
        <form onSubmit={(e) => void handleAddDomain(e)} className="space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_100px] gap-2">
            <input
              type="text"
              value={newDomain}
              onChange={(e) => setNewDomain(e.target.value)}
              placeholder="app.domainku.com"
              className={`${inputCls} font-mono`}
            />
            <input
              type="number"
              min={80}
              max={65535}
              value={newDomainPort}
              onChange={(e) => setNewDomainPort(e.target.value)}
              placeholder="Port (80)"
              className={`${inputCls} font-mono`}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-1.5 text-[11px] text-neutral-600 dark:text-neutral-300 cursor-pointer">
              <input
                type="checkbox"
                checked={newDomainWaitDns}
                onChange={(e) => setNewDomainWaitDns(e.target.checked)}
                className="accent-[#ea580c]"
              />
              <span>Antrekan otomatis jika DNS belum siap</span>
            </label>

            {vps.panelUrl && (
              <select
                value={newDomainTujuan}
                onChange={(e) => setNewDomainTujuan(e.target.value as 'situs' | 'panel')}
                className="h-7 px-2 rounded-lg border border-neutral-200 dark:border-[#2a2e39] bg-white dark:bg-[#131722] text-[10.5px]"
              >
                <option value="situs">Tujuan: Situs</option>
                <option value="panel">Tujuan: Panel</option>
              </select>
            )}
          </div>

          <button
            type="submit"
            disabled={addingDomain}
            className={`w-full h-9 rounded-full ${BTN_PRIMARY_FINTECH} text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60`}
          >
            {addingDomain ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Plus className="w-3.5 h-3.5" />
            )}
            <span>Tambahkan Domain</span>
          </button>
        </form>

        {/* Active Domains */}
        {activeDomains.length > 0 && (
          <div className="space-y-1.5 pt-1">
            <div className="text-[10.5px] font-bold text-neutral-500 uppercase tracking-wide">
              Terpasang ({activeDomains.length})
            </div>
            {activeDomains.map((d) => {
              const isEditing = editingDomain === d.domain;
              const isBusy = busyDomain === d.domain;
              return (
                <div
                  key={d.domain}
                  className="rounded-xl p-2.5 bg-white dark:bg-[#131722] border border-neutral-200 dark:border-[#2a2e39] space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <a
                        href={`https://${d.domain}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-mono font-bold text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] inline-flex items-center gap-1 truncate max-w-full"
                      >
                        <span className="truncate">{d.domain}</span>
                        <ExternalLink className="w-3 h-3 shrink-0 opacity-60" />
                      </a>
                      <div className="text-[10px] font-mono text-neutral-500">
                        HTTPS 443 → HTTP :{d.port}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          if (isEditing) {
                            setEditingDomain(null);
                          } else {
                            setEditingDomain(d.domain);
                            setEditDomainPort(String(d.port));
                          }
                        }}
                        className="h-7 px-2 rounded-lg border border-neutral-200 dark:border-[#2a2e39] text-[10.5px] font-semibold cursor-pointer hover:border-[#ea580c]"
                      >
                        Port
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDeleteDomain(d.domain)}
                        aria-label={`Hapus ${d.domain}`}
                        className="h-7 w-7 rounded-lg border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Trash2 className="w-3 h-3" />
                        )}
                      </button>
                    </div>
                  </div>

                  {isEditing && (
                    <div className="flex items-center gap-2 pt-1 border-t border-neutral-100 dark:border-[#2a2e39]">
                      <input
                        type="number"
                        min={80}
                        max={65535}
                        value={editDomainPort}
                        onChange={(e) => setEditDomainPort(e.target.value)}
                        className={`${inputCls} h-8 font-mono text-[11px]`}
                      />
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleSaveDomainPort(d.domain)}
                        className="h-8 px-3 rounded-lg bg-[#ea580c] text-white text-[11px] font-bold shrink-0 inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                      >
                        <Save className="w-3 h-3" />
                        <span>Simpan</span>
                      </button>
                    </div>
                  )}

                  {d.a_record_saran && (
                    <div className="text-[10px] text-amber-700 dark:text-amber-300">
                      Saran A record: <span className="font-mono font-bold">{d.a_record_saran}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Pending Domains Queue */}
        {pendingDomains.length > 0 && (
          <div className="space-y-1.5 pt-1">
            <div className="text-[10.5px] font-bold text-neutral-500 uppercase tracking-wide inline-flex items-center gap-1">
              <Clock className="w-3 h-3" />
              <span>Menunggu DNS ({pendingDomains.length})</span>
            </div>
            {pendingDomains.map((d) => {
              const badge = pendingStatusLabel(d.status);
              const isBusy = busyDomain === d.domain;
              return (
                <div
                  key={d.domain}
                  className="rounded-xl p-2.5 bg-white dark:bg-[#131722] border border-neutral-200 dark:border-[#2a2e39] space-y-1.5 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono font-bold text-[#131722] dark:text-[#e5e5e5] truncate">
                        {d.domain}{' '}
                        <span className="text-[10px] font-normal text-neutral-500">:{d.port}</span>
                      </div>
                      <span
                        className={`inline-block mt-1 px-2 py-0.5 rounded-full text-[9.5px] font-bold border ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleRecheckPendingDomain(d.domain, d.port, d.tujuan)}
                        className="h-7 px-2 rounded-lg border border-neutral-200 dark:border-[#2a2e39] text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer hover:border-[#ea580c]"
                      >
                        <RefreshCw className={`w-3 h-3 ${isBusy ? 'animate-spin' : ''}`} />
                        <span>Cek</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDeleteDomain(d.domain)}
                        aria-label={`Batalkan ${d.domain}`}
                        className="h-7 w-7 rounded-lg border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 inline-flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                  {d.pesan && (
                    <div className="text-[10px] text-neutral-500 leading-relaxed">{d.pesan}</div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 3. Subdomain Sementara (HTTPS tanpa domain sendiri) */}
      <div className="rounded-xl p-3.5 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-bold text-[#131722] dark:text-white inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[#ea580c]" />
            <span>Subdomain Sementara (HTTPS)</span>
          </div>
          <button
            type="button"
            disabled={subdomainBusy}
            onClick={() => void handleToggleSubdomain(!domainsData?.subdomain)}
            className={`h-7 px-3 rounded-lg text-[10.5px] font-bold cursor-pointer disabled:opacity-60 ${
              domainsData?.subdomain
                ? 'border border-red-300 dark:border-red-800 text-red-600 dark:text-red-300 bg-white dark:bg-[#131722]'
                : 'bg-[#ea580c] text-white'
            }`}
          >
            {subdomainBusy ? '...' : domainsData?.subdomain ? 'Matikan' : 'Aktifkan'}
          </button>
        </div>

        {domainsData?.subdomain ? (
          <div className="rounded-lg p-2 bg-white dark:bg-[#131722] border border-neutral-200 dark:border-[#2a2e39] flex items-center justify-between gap-2">
            <a
              href={`https://${domainsData.subdomain}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[11px] font-mono font-bold text-[#ea580c] truncate inline-flex items-center gap-1"
            >
              <span className="truncate">https://{domainsData.subdomain}</span>
              <ExternalLink className="w-3 h-3 shrink-0" />
            </a>
            <button
              type="button"
              onClick={() => copyText(`https://${domainsData.subdomain}`, 'sub_url')}
              className="text-[10.5px] font-bold text-neutral-500 hover:text-[#ea580c] shrink-0 cursor-pointer"
            >
              {copiedKey === 'sub_url' ? 'Disalin' : 'Salin'}
            </button>
          </div>
        ) : (
          <p className="text-[11px] text-neutral-500">
            Aktifkan alamat HTTPS siap pakai tanpa perlu membeli domain sendiri.
          </p>
        )}

        <div className="flex items-center gap-2">
          <input
            type="number"
            min={80}
            max={65535}
            value={subdomainPortInput}
            onChange={(e) => setSubdomainPortInput(e.target.value)}
            placeholder="Port tujuan (80–65535)"
            className={`${inputCls} h-8 font-mono text-[11px]`}
          />
          <button
            type="button"
            disabled={subdomainBusy}
            onClick={() => void handleSaveSubdomainPort()}
            className="h-8 px-3 rounded-xl border border-neutral-200 dark:border-[#2a2e39] bg-white dark:bg-[#131722] hover:border-[#ea580c] text-[11px] font-bold shrink-0 cursor-pointer disabled:opacity-60"
          >
            Set Port
          </button>
        </div>
      </div>

      {/* 4. Private Network */}
      <div className="rounded-xl p-3.5 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39] space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-bold text-[#131722] dark:text-white inline-flex items-center gap-1.5">
            <Network className="w-3.5 h-3.5 text-[#ea580c]" />
            <span>Jaringan Privat</span>
          </div>
          <button
            type="button"
            disabled={privNetBusy || privNetLoading}
            onClick={() => void handleTogglePrivateNetwork(!(privNet?.enabled ?? vps.privateNetwork))}
            className={`h-7 px-3 rounded-lg text-[10.5px] font-bold cursor-pointer disabled:opacity-60 ${
              privNet?.enabled
                ? 'border border-neutral-300 dark:border-[#2a2e39] bg-white dark:bg-[#131722] text-neutral-700 dark:text-neutral-200'
                : 'bg-[#ea580c] text-white'
            }`}
          >
            {privNetBusy ? '...' : privNet?.enabled ? 'Nonaktifkan' : 'Aktifkan'}
          </button>
        </div>

        {privNetErr && <div className="text-[11px] text-red-600 dark:text-red-400">{privNetErr}</div>}

        {(privNet?.private_ip || vps.privateIp) && (
          <div className="rounded-lg p-2 bg-white dark:bg-[#131722] border border-neutral-200 dark:border-[#2a2e39] flex items-center justify-between gap-2 text-[11px]">
            <span className="font-mono font-bold text-[#131722] dark:text-[#e5e5e5]">
              {privNet?.private_ip || vps.privateIp}
            </span>
            <button
              type="button"
              onClick={() => copyText(privNet?.private_ip || vps.privateIp || '', 'priv_net_ip')}
              className="text-[10.5px] font-bold text-[#ea580c] inline-flex items-center gap-1 cursor-pointer"
            >
              {copiedKey === 'priv_net_ip' ? (
                <Check className="w-3 h-3" />
              ) : (
                <Copy className="w-3 h-3" />
              )}
              <span>{copiedKey === 'priv_net_ip' ? 'Disalin' : 'Salin'}</span>
            </button>
          </div>
        )}
      </div>

      {/* 5. Port 25 / SMTP Keluar */}
      <div className="rounded-xl p-3.5 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-bold text-[#131722] dark:text-white inline-flex items-center gap-1.5">
            <Mail className="w-3.5 h-3.5 text-[#ea580c]" />
            <span>Port 25 / SMTP Keluar</span>
          </div>
          {smtpData && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border border-neutral-200 dark:border-[#2a2e39] bg-white dark:bg-[#131722] uppercase">
              {smtpData.status}
            </span>
          )}
        </div>

        {smtpLoading && !smtpData ? (
          <div className="text-[11px] text-neutral-500 inline-flex items-center gap-1.5">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#ea580c]" />
            <span>Memeriksa status SMTP...</span>
          </div>
        ) : smtpErr ? (
          <div className="text-[11px] text-red-600 dark:text-red-400">{smtpErr}</div>
        ) : smtpData?.status === 'menunggu' ? (
          <div className="space-y-2 text-[11px] text-amber-800 dark:text-amber-200">
            <p>
              Pengajuan untuk <span className="font-mono font-bold">{smtpData.request?.sender_domain}</span>{' '}
              sedang ditinjau oleh tim penyedia.
            </p>
            <button
              type="button"
              disabled={smtpBusy}
              onClick={() => void handleCancelSmtp()}
              className="h-8 px-3 rounded-lg border border-red-300 dark:border-red-800 text-red-600 dark:text-red-300 text-[11px] font-bold cursor-pointer disabled:opacity-60"
            >
              Batalkan Pengajuan
            </button>
          </div>
        ) : smtpData?.status === 'terbuka' ? (
          <div className="text-[11px] text-emerald-700 dark:text-emerald-300">
            Port 25 keluar sudah dibuka khusus lewat IPv4 Dedicated VPS ini.
          </div>
        ) : smtpData && !smtpData.eligible ? (
          <div className="text-[11px] text-neutral-500 leading-relaxed">
            Port 25 keluar tertutup bawaan (gunakan SMTP port 587/465).{' '}
            {smtpData.reason ||
              'Pembukaan port 25 hanya tersedia untuk VPS yang memiliki IPv4 Dedicated.'}
          </div>
        ) : smtpData?.eligible ? (
          <form onSubmit={(e) => void handleRequestSmtp(e)} className="space-y-2">
            <input
              type="text"
              value={smtpDomain}
              onChange={(e) => setSmtpDomain(e.target.value)}
              placeholder="Domain pengirim (mis. tokosaya.com)"
              className={`${inputCls} font-mono`}
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={smtpKind}
                onChange={(e) => setSmtpKind(e.target.value as any)}
                className={inputCls}
              >
                <option value="transaksional">Transaksional</option>
                <option value="newsletter">Newsletter</option>
                <option value="server_email">Server Email</option>
              </select>
              <input
                type="number"
                min={1}
                max={1000000}
                value={smtpVolume}
                onChange={(e) => setSmtpVolume(e.target.value)}
                placeholder="Email/hari"
                className={`${inputCls} font-mono`}
              />
            </div>
            <input
              type="text"
              value={smtpNote}
              onChange={(e) => setSmtpNote(e.target.value)}
              placeholder="Catatan tambahan (opsional)"
              className={inputCls}
            />
            <label className="inline-flex items-center gap-1.5 text-[10.5px] text-neutral-600 dark:text-neutral-300 cursor-pointer">
              <input
                type="checkbox"
                checked={smtpAgree}
                onChange={(e) => setSmtpAgree(e.target.checked)}
                className="accent-[#ea580c]"
              />
              <span>Saya menyetujui aturan anti-spam &amp; reputasi IP penyedia.</span>
            </label>
            <button
              type="submit"
              disabled={smtpBusy}
              className={`w-full h-9 rounded-full ${BTN_PRIMARY_FINTECH} text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60`}
            >
              {smtpBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
              <span>Ajukan Pembukaan Port 25</span>
            </button>
          </form>
        ) : null}
      </div>
    </div>
  );
};
