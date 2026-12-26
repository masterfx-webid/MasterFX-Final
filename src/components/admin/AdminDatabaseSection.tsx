import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Database,
  Download,
  RefreshCw,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import { adminApi } from '../../services/authService';
import type { DatabaseStatusInfo } from '../../types/auth';

interface AdminDatabaseSectionProps {
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

const ENV_TEMPLATE = `POSTGRES_HOST=host_postgresql_anda
POSTGRES_PORT=5432
POSTGRES_DATABASE=nama_database_anda
POSTGRES_USER=username_database_anda
POSTGRES_PASSWORD=password_anda
POSTGRES_SSL=preferred`;

export const AdminDatabaseSection: React.FC<AdminDatabaseSectionProps> = ({ onNotify }) => {
  const [status, setStatus] = useState<DatabaseStatusInfo | null>(null);
  const [schemaSql, setSchemaSql] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [copiedEnv, setCopiedEnv] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [dbRes, sqlRes] = await Promise.all([
        adminApi.getDatabaseStatus(),
        adminApi.getDatabaseSchemaSql(),
      ]);
      setStatus(dbRes.database);
      setSchemaSql(sqlRes.sql);
    } catch (err: any) {
      onNotify(err?.message || 'Gagal memuat status database.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleTest = async () => {
    setBusy(true);
    try {
      const res = await adminApi.testDatabase();
      setStatus(res.database);
      onNotify(
        res.database.connected
          ? `Terhubung ke PostgreSQL (${res.database.serverVersion || 'PostgreSQL'}) · ${res.database.latencyMs ?? 0}ms`
          : `Belum terhubung ke PostgreSQL: ${res.database.lastError || 'periksa variabel server.'}`,
        res.database.connected ? 'success' : 'error'
      );
    } catch (err: any) {
      onNotify(err?.message || 'Tes koneksi gagal.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSyncSchema = async () => {
    setBusy(true);
    try {
      const res = await adminApi.syncDatabaseSchema();
      setStatus(res.database);
      onNotify('Skema tabel PostgreSQL berhasil disinkronisasi.', 'success');
    } catch (err: any) {
      onNotify(err?.message || 'Sinkronisasi skema gagal.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const copyText = async (text: string, type: 'env' | 'sql') => {
    try {
      await navigator.clipboard.writeText(text);
      if (type === 'env') {
        setCopiedEnv(true);
        setTimeout(() => setCopiedEnv(false), 1800);
      } else {
        setCopiedSql(true);
        setTimeout(() => setCopiedSql(false), 1800);
      }
      onNotify('Disalin ke clipboard.', 'success');
    } catch {
      onNotify('Gagal menyalin teks.', 'error');
    }
  };

  const downloadSql = () => {
    const blob = new Blob([schemaSql], { type: 'application/sql;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'masterfx-vpsmurah-postgresql.sql';
    a.click();
    URL.revokeObjectURL(url);
  };

  const totalRows = (status?.tables || []).reduce((acc, t) => acc + (Number(t.rowCount) || 0), 0);

  return (
    <div className="space-y-4">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 items-stretch">
        <div className="fintech-card rounded-xl p-4">
          <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
            Engine Aktif
          </div>
          <div className="mt-1.5 text-lg sm:text-xl font-black font-mono-num">
            {status?.engine === 'postgres' ? 'PostgreSQL' : 'Fallback'}
          </div>
        </div>
        <div className="fintech-card rounded-xl p-4">
          <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
            Mode SSL
          </div>
          <div className="mt-1.5 text-lg sm:text-xl font-black capitalize">
            {status?.sslMode || 'preferred'}
          </div>
        </div>
        <div className="fintech-card rounded-xl p-4">
          <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
            Total Baris
          </div>
          <div className="mt-1.5 text-lg sm:text-xl font-black font-mono-num tabular-nums">
            {totalRows.toLocaleString('id-ID')}
          </div>
        </div>
        <div className="fintech-card rounded-xl p-4">
          <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
            Latensi Query
          </div>
          <div className="mt-1.5 text-lg sm:text-xl font-black font-mono-num tabular-nums">
            {status?.latencyMs != null ? `${status.latencyMs} ms` : '—'}
          </div>
        </div>
      </div>

      {/* Connection Header */}
      <div className="rounded-xl fintech-card p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
              <h3 className="text-sm font-bold">Status Koneksi PostgreSQL (VPSMurah)</h3>
            </div>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              {status
                ? status.connected
                  ? `Terhubung · ${status.hostMasked}:${status.port} · ${status.databaseName}`
                  : `Mode Fallback Server · ${
                      status.configured
                        ? 'Kredensial terdeteksi namun koneksi TCP PostgreSQL belum aktif'
                        : 'Menunggu konfigurasi Environment Variables'
                    }`
                : 'Memuat status database...'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={busy || loading}
              onClick={() => void handleTest()}
              className="h-9 px-3.5 rounded-lg border border-neutral-200 dark:border-[#2a2e39] hover:border-[#ea580c] text-xs font-semibold disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
              Tes Koneksi PostgreSQL
            </button>
            <button
              type="button"
              disabled={busy || loading}
              onClick={() => void handleSyncSchema()}
              className="h-9 px-3.5 rounded-lg bg-[#ea580c] hover:bg-[#c2410c] text-white text-xs font-semibold disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
            >
              <Wrench className="w-3.5 h-3.5" />
              Sinkronisasi Tabel
            </button>
          </div>
        </div>

        {status?.lastError && !status.connected && (
          <div className="px-3.5 py-2.5 rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{status.lastError}</span>
          </div>
        )}
      </div>

      {/* Symmetrical 2-Col: Table Counts + Env Var Setup */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-5 rounded-xl fintech-card overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-neutral-200/80 dark:border-[#2a2e39]">
            <h4 className="text-sm font-bold">Struktur Tabel Platform</h4>
          </div>
          <div className="overflow-x-auto flex-1">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-neutral-50 dark:bg-[#1e222d]/60 border-b border-neutral-200/80 dark:border-[#2a2e39] text-[10.5px] uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">Nama Tabel</th>
                  <th className="py-2.5 px-4 text-right font-semibold">Baris</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200/70 dark:divide-[#2a2e39]">
                {(status?.tables || []).map((t) => (
                  <tr key={t.name} className="h-10 hover:bg-neutral-50/70 dark:hover:bg-[#1e222d]/35">
                    <td className="px-4 font-mono-num text-[#131722] dark:text-neutral-100">{t.name}</td>
                    <td className="px-4 text-right font-mono-num tabular-nums font-semibold">
                      {t.rowCount.toLocaleString('id-ID')}
                    </td>
                  </tr>
                ))}
                {(status?.tables || []).length === 0 && (
                  <tr>
                    <td colSpan={2} className="py-8 text-center text-neutral-500 dark:text-neutral-400">
                      Belum ada metadata tabel.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-7 rounded-xl fintech-card p-4 sm:p-5 flex flex-col justify-between gap-3">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-sm font-bold">Konfigurasi Environment Variables Server</h4>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                  Tambahkan di Settings → Secrets / `.env` server produksi (jangan pernah disimpan di frontend).
                </p>
              </div>
              <button
                type="button"
                onClick={() => void copyText(ENV_TEMPLATE, 'env')}
                className="h-8 px-3 rounded-lg border border-neutral-200 dark:border-[#2a2e39] hover:border-[#ea580c] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
              >
                {copiedEnv ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                Salin
              </button>
            </div>
            <pre className="p-3.5 rounded-lg bg-neutral-50 dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2a2e39] text-[11px] font-mono overflow-x-auto leading-relaxed">
              {ENV_TEMPLATE}
            </pre>
          </div>
          <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
            Catatan keamanan: ganti/rotate password database secara berkala di panel my.vpsmurah.co.id produksi.
          </p>
        </div>
      </div>

      {/* SQL Schema Export */}
      <div className="rounded-xl fintech-card p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-bold">Skema SQL PostgreSQL</h4>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
              Skema dibuat otomatis saat terhubung ke PostgreSQL, atau dapat diimpor manual melalui pgAdmin / psql.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void copyText(schemaSql, 'sql')}
              className="h-8 px-3 rounded-lg border border-neutral-200 dark:border-[#2a2e39] hover:border-[#ea580c] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              {copiedSql ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              Salin SQL
            </button>
            <button
              type="button"
              onClick={downloadSql}
              disabled={!schemaSql}
              className="h-8 px-3 rounded-lg border border-neutral-200 dark:border-[#2a2e39] hover:border-[#ea580c] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Unduh .sql
            </button>
          </div>
        </div>
        <pre className="p-3.5 rounded-lg bg-neutral-50 dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2a2e39] text-[11px] font-mono overflow-x-auto max-h-64 overflow-y-auto leading-relaxed">
          {schemaSql || 'Memuat skema SQL...'}
        </pre>
      </div>
    </div>
  );
};
