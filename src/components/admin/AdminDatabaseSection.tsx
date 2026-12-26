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

const PG_ENV_TEMPLATE = `# PostgreSQL (my.vpsmurah.co.id) — otomatis terdeteksi
DB_ENGINE=postgres
POSTGRES_HOST=host_database_vpsmurah
POSTGRES_PORT=16000
POSTGRES_DATABASE=nama_database_anda
POSTGRES_USER=username_database_anda
POSTGRES_PASSWORD=password_database_anda
POSTGRES_SSL=preferred

# Atau cukup satu baris Connection URI:
# DATABASE_URL=postgresql://USERNAME:PASSWORD@HOST:16000/DATABASE`;

const MYSQL_ENV_TEMPLATE = `# MySQL / MariaDB — otomatis terdeteksi
DB_ENGINE=mysql
MYSQL_HOST=host_database_mysql
MYSQL_PORT=3306
MYSQL_DATABASE=nama_database_anda
MYSQL_USER=username_database_anda
MYSQL_PASSWORD=password_database_anda
MYSQL_SSL=preferred

# Atau cukup satu baris Connection URI:
# DATABASE_URL=mysql://USERNAME:PASSWORD@HOST:3306/DATABASE`;

export const AdminDatabaseSection: React.FC<AdminDatabaseSectionProps> = ({ onNotify }) => {
  const [status, setStatus] = useState<DatabaseStatusInfo | null>(null);
  const [schemaSql, setSchemaSql] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [copiedEnv, setCopiedEnv] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [templateEngine, setTemplateEngine] = useState<'postgres' | 'mysql'>('postgres');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [dbRes, sqlRes] = await Promise.all([
        adminApi.getDatabaseStatus(),
        adminApi.getDatabaseSchemaSql(),
      ]);
      setStatus(dbRes.database);
      setSchemaSql(sqlRes.sql);
      if (dbRes.database?.engine === 'postgres' || dbRes.database?.engine === 'mysql') {
        setTemplateEngine(dbRes.database.engine);
      }
    } catch (err: any) {
      onNotify(err?.message || 'Gagal memuat status database.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  const activeEngineLabel =
    status?.engine === 'postgres' ? 'PostgreSQL' : status?.engine === 'mysql' ? 'MySQL' : 'SQL';

  const activeTemplate = templateEngine === 'postgres' ? PG_ENV_TEMPLATE : MYSQL_ENV_TEMPLATE;

  const handleTest = async () => {
    setBusy(true);
    try {
      const res = await adminApi.testDatabase();
      setStatus(res.database);
      const label = res.database.engine === 'postgres' ? 'PostgreSQL' : 'MySQL';
      onNotify(
        res.database.connected
          ? `Terhubung ke ${label} (${res.database.serverVersion || label}) · ${res.database.latencyMs ?? 0}ms`
          : `Belum terhubung ke ${label}: ${res.database.lastError || 'periksa variabel server.'}`,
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
      const label = res.database.engine === 'postgres' ? 'PostgreSQL' : 'MySQL';
      onNotify(`Skema tabel ${label} berhasil disinkronisasi.`, 'success');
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
    a.download =
      status?.engine === 'postgres'
        ? 'masterfx-vpsmurah-postgresql.sql'
        : 'masterfx-vpsmurah-mysql.sql';
    a.click();
    URL.revokeObjectURL(url);
  };

  const totalRows = (status?.tables || []).reduce((acc, t) => acc + (Number(t.rowCount) || 0), 0);
  const defaultPort = status?.engine === 'postgres' ? 16000 : 3306;

  return (
    <div className="space-y-4">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 items-stretch">
        <div className="fintech-card rounded-xl p-4">
          <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
            Engine Aktif
          </div>
          <div className="mt-1.5 text-lg sm:text-xl font-black font-mono-num">
            {status?.configured ? activeEngineLabel : 'Fallback'}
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
              <h3 className="text-sm font-bold">
                Status Koneksi VPSMurah {activeEngineLabel}
              </h3>
            </div>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              {status
                ? status.connected
                  ? `Terhubung · ${status.hostMasked}:${status.port} · ${status.databaseName}`
                  : `Mode Fallback Server · ${
                      status.configured
                        ? `Kredensial terdeteksi namun koneksi TCP ${status.port || defaultPort} belum aktif`
                        : 'Menunggu konfigurasi Environment Variables (PostgreSQL / MySQL)'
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
              Tes Koneksi {activeEngineLabel}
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
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h4 className="text-sm font-bold">Konfigurasi Environment Variables Server</h4>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                  Mendukung PostgreSQL maupun MySQL/MariaDB secara otomatis. Tambahkan di Settings → Secrets / `.env` server.
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setTemplateEngine('postgres')}
                  className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                    templateEngine === 'postgres'
                      ? 'bg-[#ea580c] border-[#ea580c] text-white'
                      : 'border-neutral-200 dark:border-[#2a2e39] hover:border-[#ea580c]'
                  }`}
                >
                  PostgreSQL
                </button>
                <button
                  type="button"
                  onClick={() => setTemplateEngine('mysql')}
                  className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                    templateEngine === 'mysql'
                      ? 'bg-[#ea580c] border-[#ea580c] text-white'
                      : 'border-neutral-200 dark:border-[#2a2e39] hover:border-[#ea580c]'
                  }`}
                >
                  MySQL
                </button>
                <button
                  type="button"
                  onClick={() => void copyText(activeTemplate, 'env')}
                  className="h-8 px-3 rounded-lg border border-neutral-200 dark:border-[#2a2e39] hover:border-[#ea580c] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  {copiedEnv ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  Salin
                </button>
              </div>
            </div>
            <pre className="p-3.5 rounded-lg bg-neutral-50 dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2a2e39] text-[11px] font-mono overflow-x-auto leading-relaxed">
              {activeTemplate}
            </pre>
          </div>
          <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
            Catatan keamanan: ganti/rotate password database secara berkala di panel my.vpsmurah.co.id.
          </p>
        </div>
      </div>

      {/* SQL Schema Export */}
      <div className="rounded-xl fintech-card p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-bold">Skema SQL {activeEngineLabel}</h4>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
              Skema dibuat otomatis saat terhubung ke PostgreSQL atau MySQL, atau dapat diimpor manual melalui psql / pgAdmin / phpMyAdmin.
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
