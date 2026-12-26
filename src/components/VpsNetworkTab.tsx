import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Info, Loader2, Network, Server } from 'lucide-react';
import { vpsShopApi, type ParsedNatPortRange } from '../services/vpsShopService';
import type { VpsPrivateNetworkResponse, VpsShopOrder } from '../types/vpsShop';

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
  const displayPublicIp = vps.dedicatedIpv4?.[0] || vps.publicIp || '';

  // Private network state (internal communication between multiple MasterFX VPS servers)
  const [privNet, setPrivNet] = useState<VpsPrivateNetworkResponse | null>(null);
  const [privNetLoading, setPrivNetLoading] = useState(false);
  const [privNetBusy, setPrivNetBusy] = useState(false);
  const [privNetErr, setPrivNetErr] = useState<string | null>(null);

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

  useEffect(() => {
    void loadPrivateNetwork();
  }, [loadPrivateNetwork]);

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

  const ufwCommand = `sudo ufw allow ${effectiveAgentPort}/tcp && sudo ufw allow ${effectiveAgentPort}/udp`;
  const privateIp = privNet?.private_ip || vps.privateIp || '';

  return (
    <div className="space-y-4">
      {/* 1. Port Agen Robot Trading (TCP & UDP) */}
      <div className="rounded-xl p-3.5 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39] space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="text-xs font-bold text-[#131722] dark:text-white inline-flex items-center gap-1.5">
            <Network className="w-3.5 h-3.5 text-[#ea580c]" />
            <span>Port Agen Robot Trading (TCP &amp; UDP)</span>
          </div>
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border border-neutral-200 dark:border-[#2a2e39] bg-white dark:bg-[#131722] text-neutral-600 dark:text-neutral-300 shrink-0">
            {isDedicated ? 'IPv4 Dedicated' : 'IPv4 Bersama (NAT)'}
          </span>
        </div>

        {isDedicated ? (
          <div className="space-y-2.5">
            <div className="text-[11px] text-emerald-700 dark:text-emerald-300 bg-emerald-500/8 border border-emerald-500/25 rounded-xl p-2.5 leading-relaxed">
              Seluruh port masuk TCP &amp; UDP (1–65535) terbuka langsung ke IPv4 Dedicated{' '}
              <span className="font-mono font-bold">{displayPublicIp}</span>. Port agen Auto-Trade
              MasterFX aktif pada port <span className="font-mono font-bold">{effectiveAgentPort}</span>.
              Pastikan layanan mendengarkan di <span className="font-mono">0.0.0.0</span> dan
              diizinkan oleh firewall VPS (UFW).
            </div>

            <div className="rounded-lg p-2 bg-neutral-900 text-neutral-100 text-[10px] font-mono flex items-center justify-between gap-2">
              <span className="truncate">{ufwCommand}</span>
              <button
                type="button"
                onClick={() => copyText(ufwCommand, 'ufw_cmd')}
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
        ) : (
          <>
            <div className="rounded-xl p-2.5 bg-amber-500/8 border border-amber-500/25 flex items-start gap-2 text-[11px] text-amber-900 dark:text-amber-200 leading-relaxed">
              <Info className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <div className="space-y-1">
                <div className="font-bold">Port agen Auto-Trade sudah otomatis diteruskan.</div>
                <p>
                  Pada server IPv4 bersama, seluruh <strong>{natRange.totalCount || 19} port NAT</strong>{' '}
                  (<span className="font-mono font-semibold">{natRange.label}</span>){' '}
                  <strong>otomatis aktif untuk TCP &amp; UDP</strong> ke nomor port yang sama di dalam
                  VPS tanpa perlu menambah aturan manual.
                </p>
                <p className="text-[10.5px] opacity-90">
                  Pilih salah satu port di bawah untuk dipakai sebagai port agen MasterFX. Jika
                  memerlukan port bebas di luar rentang NAT, gunakan alamat <strong>IPv6</strong>{' '}
                  atau paket <strong>IPv4 Dedicated</strong>.
                </p>
              </div>
            </div>

            {natRange.usablePorts.length > 0 && (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-1.5">
                  {natRange.usablePorts.slice(0, 12).map((p) => {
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
                  <span className="truncate">{ufwCommand}</span>
                  <button
                    type="button"
                    onClick={() => copyText(ufwCommand, 'ufw_cmd')}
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

      {/* 2. Alamat IP Server (IPv4 & IPv6) */}
      {(displayPublicIp || vps.publicIpv6) && (
        <div className="rounded-xl p-3.5 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39] space-y-2.5">
          <div className="text-xs font-bold text-[#131722] dark:text-white inline-flex items-center gap-1.5">
            <Server className="w-3.5 h-3.5 text-[#ea580c]" />
            <span>Alamat IP Server</span>
          </div>

          <div className="space-y-2">
            {displayPublicIp && (
              <div className="rounded-lg p-2.5 bg-white dark:bg-[#131722] border border-neutral-200 dark:border-[#2a2e39] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">
                    {isDedicated ? 'IPv4 Dedicated' : 'IP Publik (IPv4)'}
                  </div>
                  <div className="text-xs font-mono font-bold text-[#131722] dark:text-[#e5e5e5] truncate">
                    {displayPublicIp}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => copyText(displayPublicIp, 'net_ipv4')}
                  className="text-[10.5px] font-bold text-[#ea580c] inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  {copiedKey === 'net_ipv4' ? (
                    <Check className="w-3 h-3" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  <span>{copiedKey === 'net_ipv4' ? 'Disalin' : 'Salin'}</span>
                </button>
              </div>
            )}

            {vps.publicIpv6 && (
              <div className="rounded-lg p-2.5 bg-white dark:bg-[#131722] border border-neutral-200 dark:border-[#2a2e39] space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">
                      IPv6 Publik (Semua Port Terbuka)
                    </div>
                    <div className="text-[11px] font-mono font-bold text-[#131722] dark:text-[#e5e5e5] truncate">
                      {vps.publicIpv6}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText(vps.publicIpv6 || '', 'net_ipv6')}
                    className="text-[10.5px] font-bold text-[#ea580c] inline-flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    {copiedKey === 'net_ipv6' ? (
                      <Check className="w-3 h-3" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>{copiedKey === 'net_ipv6' ? 'Disalin' : 'Salin'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. Jaringan Privat (Antar Server VPS MasterFX) */}
      <div className="rounded-xl p-3.5 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39] space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-bold text-[#131722] dark:text-white inline-flex items-center gap-1.5">
            <Network className="w-3.5 h-3.5 text-[#ea580c]" />
            <span>Jaringan Privat</span>
          </div>
          <button
            type="button"
            disabled={privNetBusy || privNetLoading}
            onClick={() =>
              void handleTogglePrivateNetwork(!(privNet?.enabled ?? vps.privateNetwork))
            }
            className={`h-7 px-3 rounded-lg text-[10.5px] font-bold cursor-pointer disabled:opacity-60 inline-flex items-center gap-1 ${
              privNet?.enabled ?? vps.privateNetwork
                ? 'border border-neutral-300 dark:border-[#2a2e39] bg-white dark:bg-[#131722] text-neutral-700 dark:text-neutral-200'
                : 'bg-[#ea580c] text-white'
            }`}
          >
            {privNetBusy || privNetLoading ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : privNet?.enabled ?? vps.privateNetwork ? (
              'Nonaktifkan'
            ) : (
              'Aktifkan'
            )}
          </button>
        </div>

        <p className="text-[11px] text-neutral-500 leading-relaxed">
          Hubungkan beberapa server VPS MasterFX secara internal lewat IP privat untuk komunikasi
          antar agen yang lebih cepat dan aman.
        </p>

        {privNetErr && <div className="text-[11px] text-red-600 dark:text-red-400">{privNetErr}</div>}

        {privateIp && (
          <div className="rounded-lg p-2 bg-white dark:bg-[#131722] border border-neutral-200 dark:border-[#2a2e39] flex items-center justify-between gap-2 text-[11px]">
            <span className="font-mono font-bold text-[#131722] dark:text-[#e5e5e5]">
              {privateIp}
            </span>
            <button
              type="button"
              onClick={() => copyText(privateIp, 'priv_net_ip')}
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
    </div>
  );
};
