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

const ENV_TEMPLATE = `MYSQL_HOST=db.mantahost.com
MYSQL_PORT=3306
MYSQL_DATABASE=nama_database_anda
MYSQL_USER=username_database_anda
MYSQL_PASSWORD=password_baru_anda
MYSQL_SSL=preferred`;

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
          ? `Terhubung ke MySQL (${res.database.serverVersion || '8.0'}) · ${res.database.latencyMs ?? 0}ms`
          : `Belum terhubung ke MySQL: ${res.database.lastError || 'periksa variabel server.'}`,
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
      onNotify('Skema tabel MySQL 8.0 berhasil disinkronisasi.', 'success');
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
    a.download = 'masterfx-mantahost-mysql8.sql';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Connection Summary */}
      <div className="rounded-2xl fintech-card p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c]" />
              <h3 className="text-sm font-bold">Status Koneksi Mantahost MySQL 8.0</h3>
            </div>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              {status
                ? status.connected
                  ? `Terhubung · ${status.hostMasked}:${status.port} · ${status.databaseName}`
                  : `Mode Fallback Server · ${status.configured ? 'Kredensial terdeteksi namun koneksi MySQL gagal (lihat detail error di bawah)' : 'Menunggu konfigurasi Environment Variables'}`
                : 'Memuat status database...'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy || loading}
              onClick={() => void handleTest()}
              className="h-9 px-4 rounded-full fintech-pill-inactive text-xs font-bold disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
              Tes Koneksi MySQL
            </button>
            <button
              type="button"
              disabled={busy || loading}
              onClick={() => void handleSyncSchema()}
              className="h-9 px-4 rounded-full fintech-pill-primary text-xs font-black disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Wrench className="w-3.5 h-3.5" />
              Sinkronisasi Tabel
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-neutral-200 dark:border-[#2a2e39]">
          <div>
            <div className="text-[11px] text-neutral-500 dark:text-neutral-400">Engine Aktif</div>
            <div className="text-sm font-bold mt-0.5 font-mono">
              {status?.engine === 'mysql' ? 'MySQL 8.0' : 'Local Fallback'}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-neutral-500 dark:text-neutral-400">Mode SSL</div>
            <div className="text-sm font-bold mt-0.5 capitalize">{status?.sslMode || 'preferred'}</div>
          </div>
          <div>
            <div className="text-[11px] text-neutral-500 dark:text-neutral-400">Versi Server</div>
            <div className="text-sm font-bold mt-0.5 font-mono tabular-nums">
              {status?.serverVersion || '—'}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-neutral-500 dark:text-neutral-400">Latensi Query</div>
            <div className="text-sm font-bold mt-0.5 font-mono tabular-nums">
              {status?.latencyMs != null ? `${status.latencyMs} ms` : '—'}
            </div>
          </div>
        </div>

        {status?.lastError && !status.connected && (
          <div className="px-3 py-2.5 rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{status.lastError}</span>
          </div>
        )}
      </div>

      {/* Table Counts */}
      <div className="rounded-2xl fintech-card overflow-hidden">
        <div className="px-5 py-3 border-b border-neutral-200 dark:border-[#2a2e39]">
          <h4 className="text-xs font-semibold text-neutral-600 dark:text-neutral-300">
            Struktur Tabel Platform
          </h4>
        </div>
        <table className="w-full text-left border-collapse text-xs">
          <thead className="bg-neutral-50/80 dark:bg-[#1e222d]/60 border-b border-neutral-200 dark:border-[#2a2e39] text-neutral-500 dark:text-neutral-400">
            <tr>
              <th className="py-2 px-5">Nama Tabel</th>
              <th className="py-2 px-5 text-right">Jumlah Baris</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-200 dark:divide-[#2a2e39]">
            {(status?.tables || []).map((t) => (
              <tr key={t.name} className="h-10">
                <td className="px-5 font-mono text-neutral-900 dark:text-neutral-100">{t.name}</td>
                <td className="px-5 text-right font-mono tabular-nums font-semibold">{t.rowCount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Env var setup guide */}
      <div className="rounded-2xl fintech-card p-5 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-bold">Konfigurasi Environment Variables Server</h4>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              Tambahkan variabel ini di Settings → Secrets / `.env` server produksi (jangan pernah disimpan di kode frontend).
            </p>
          </div>
          <button
            type="button"
            onClick={() => void copyText(ENV_TEMPLATE, 'env')}
            className="h-8 px-3 rounded-lg border border-neutral-200 dark:border-[#2a2e39] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-neutral-100 dark:hover:bg-[#1e222d] cursor-pointer shrink-0"
          >
            {copiedEnv ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            Salin
          </button>
        </div>
        <pre className="p-3.5 rounded-lg bg-neutral-50 dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2a2e39] text-[11px] font-mono overflow-x-auto leading-relaxed">
          {ENV_TEMPLATE}
        </pre>
        <p className="text-xs text-neutral-500 dark:text-neutral-400">
          Catatan keamanan: karena password database sempat terlihat di tangkapan layar, segera ganti/rotate password database di panel Mantahost sebelum dipakai di server produksi.
        </p>
      </div>

      {/* SQL Schema Export */}
      <div className="rounded-2xl fintech-card p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-bold">Skema SQL MySQL 8.0</h4>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              Skema akan dibuat otomatis saat server terhubung ke MySQL, atau dapat diimpor manual melalui phpMyAdmin / CLI Mantahost.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void copyText(schemaSql, 'sql')}
              className="h-8 px-3 rounded-lg border border-neutral-200 dark:border-[#2a2e39] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-neutral-100 dark:hover:bg-[#1e222d] cursor-pointer"
            >
              {copiedSql ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              Salin SQL
            </button>
            <button
              type="button"
              onClick={downloadSql}
              disabled={!schemaSql}
              className="h-8 px-3 rounded-lg border border-neutral-200 dark:border-[#2a2e39] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-neutral-100 dark:hover:bg-[#1e222d] cursor-pointer disabled:opacity-50"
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
