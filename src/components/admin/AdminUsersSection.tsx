import React, { useCallback, useEffect, useState } from 'react';
import {
  Download,
  Edit3,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { adminApi } from '../../services/authService';
import {
  USER_ROLES,
  USER_STATUSES,
  isFullAdminRole,
  type AdminOverviewStats,
  type AuthUser,
  type UserRole,
  type UserStatus,
} from '../../types/auth';
import { ProfessionalSelect } from '../ProfessionalSelect';

interface AdminUsersSectionProps {
  currentUser: AuthUser;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
  overview?: AdminOverviewStats | null;
}

const ROLE_TEXT: Record<UserRole, string> = {
  admin: 'Admin',
  user: 'User',
};

const STATUS_COLOR: Record<UserStatus, string> = {
  active: 'text-emerald-700 dark:text-emerald-400',
  suspended: 'text-amber-700 dark:text-amber-400',
  banned: 'text-red-700 dark:text-red-400',
};

function formatDateShort(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export const AdminUsersSection: React.FC<AdminUsersSectionProps> = ({
  currentUser,
  onNotify,
  overview: overviewProp,
}) => {
  const canMutate = isFullAdminRole(currentUser.role);

  const [users, setUsers] = useState<AuthUser[]>([]);
  const [overview, setOverview] = useState<AdminOverviewStats | null>(overviewProp ?? null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 20;
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Modal state
  const [editorMode, setEditorMode] = useState<'create' | 'edit' | null>(null);
  const [editingUser, setEditingUser] = useState<AuthUser | null>(null);
  const [confirmDeleteUser, setConfirmDeleteUser] = useState<AuthUser | null>(null);
  const [saving, setSaving] = useState(false);

  const [formFullName, setFormFullName] = useState('');
  const [formUsername, setFormUsername] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [formRole, setFormRole] = useState<UserRole>('user');
  const [formStatus, setFormStatus] = useState<UserStatus>('active');

  useEffect(() => {
    if (overviewProp) setOverview(overviewProp);
  }, [overviewProp]);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const [res, ovRes] = await Promise.all([
        adminApi.listUsers({
          search: search.trim(),
          role: roleFilter,
          status: statusFilter,
          page,
          pageSize,
        }),
        adminApi.getOverview().catch(() => null),
      ]);
      setUsers(res.users);
      setTotal(res.total);
      if (ovRes) setOverview(ovRes);
    } catch (err: any) {
      onNotify(err?.message || 'Gagal memuat daftar user.', 'error');
    } finally {
      setLoading(false);
    }
  }, [search, roleFilter, statusFilter, page, onNotify]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadUsers();
    }, 180);
    return () => clearTimeout(t);
  }, [loadUsers]);

  const openCreateModal = () => {
    setEditingUser(null);
    setFormFullName('');
    setFormUsername('');
    setFormEmail('');
    setFormPassword('');
    setFormRole('user');
    setFormStatus('active');
    setEditorMode('create');
  };

  const openEditModal = (u: AuthUser) => {
    setEditingUser(u);
    setFormFullName(u.fullName);
    setFormUsername(u.username);
    setFormEmail(u.email);
    setFormPassword('');
    setFormRole(u.role);
    setFormStatus(u.status);
    setEditorMode('edit');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editorMode === 'create') {
        await adminApi.createUser({
          fullName: formFullName.trim(),
          username: formUsername.trim(),
          email: formEmail.trim(),
          password: formPassword,
          role: formRole,
          status: formStatus,
          emailVerified: true,
        });
        onNotify('User baru berhasil ditambahkan.', 'success');
      } else if (editorMode === 'edit' && editingUser) {
        await adminApi.updateUser(editingUser.id, {
          fullName: formFullName.trim(),
          username: formUsername.trim(),
          email: formEmail.trim(),
          ...(formPassword.trim() ? { password: formPassword } : {}),
          role: formRole,
          status: formStatus,
        });
        onNotify(`Data user @${formUsername} diperbarui.`, 'success');
      }
      setEditorMode(null);
      await loadUsers();
    } catch (err: any) {
      onNotify(err?.message || 'Gagal menyimpan perubahan user.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRevokeSessions = async (u: AuthUser) => {
    try {
      const res = await adminApi.revokeUserSessions(u.id);
      onNotify(`${res.revokedCount} sesi aktif @${u.username} telah diputus.`, 'success');
    } catch (err: any) {
      onNotify(err?.message || 'Gagal memutus sesi user.', 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteUser) return;
    setSaving(true);
    try {
      await adminApi.deleteUser(confirmDeleteUser.id);
      onNotify(`Akun @${confirmDeleteUser.username} berhasil dihapus.`, 'success');
      setConfirmDeleteUser(null);
      await loadUsers();
    } catch (err: any) {
      onNotify(err?.message || 'Gagal menghapus user.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = () => {
    const header = ['ID', 'Username', 'Email', 'Nama Lengkap', 'Role', 'Status', 'Terdaftar', 'Login Terakhir'];
    const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const rows = users.map((u) => [
      escape(u.id),
      escape(u.username),
      escape(u.email),
      escape(u.fullName),
      escape(u.role),
      escape(u.status),
      escape(u.createdAt),
      escape(u.lastLoginAt || ''),
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `masterfx-users-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const inputCls =
    'h-9 px-3 rounded-lg text-xs bg-neutral-50 dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] focus:border-[#ea580c] transition-colors outline-none';

  return (
    <div className="space-y-4">
      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 items-stretch">
        <div className="fintech-card rounded-xl p-4">
          <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
            Total User
          </div>
          <div className="mt-1.5 text-xl font-black font-mono-num tabular-nums">
            {overview?.totalUsers ?? total}
          </div>
          <div className="mt-0.5 text-[10.5px] text-neutral-500 dark:text-neutral-400 font-mono-num tabular-nums">
            +{overview?.newUsers7d ?? 0} dalam 7 hari
          </div>
        </div>
        <div className="fintech-card rounded-xl p-4">
          <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
            User Aktif
          </div>
          <div className="mt-1.5 text-xl font-black font-mono-num tabular-nums text-emerald-700 dark:text-emerald-400">
            {overview?.activeUsers ?? 0}
          </div>
          <div className="mt-0.5 text-[10.5px] text-neutral-500 dark:text-neutral-400 font-mono-num tabular-nums">
            {overview?.activeSessions ?? 0} sesi aktif
          </div>
        </div>
        <div className="fintech-card rounded-xl p-4">
          <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
            Tangguh / Blokir
          </div>
          <div className="mt-1.5 text-xl font-black font-mono-num tabular-nums text-amber-700 dark:text-amber-400">
            {(overview?.suspendedUsers ?? 0) + (overview?.bannedUsers ?? 0)}
          </div>
          <div className="mt-0.5 text-[10.5px] text-neutral-500 dark:text-neutral-400 font-mono-num tabular-nums">
            {overview?.suspendedUsers ?? 0} tangguh · {overview?.bannedUsers ?? 0} blokir
          </div>
        </div>
        <div className="fintech-card rounded-xl p-4">
          <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
            Admin
          </div>
          <div className="mt-1.5 text-xl font-black font-mono-num tabular-nums text-sky-700 dark:text-sky-400">
            {overview?.roleBreakdown.admin ?? 0}
          </div>
          <div className="mt-0.5 text-[10.5px] text-neutral-500 dark:text-neutral-400 font-mono-num tabular-nums">
            {overview?.roleBreakdown.user ?? 0} user reguler
          </div>
        </div>
      </div>

      {/* Toolbar */}
      <div className="fintech-card rounded-xl p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 flex-1 min-w-0">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Cari nama, username, email..."
              className={`${inputCls} w-full pl-9`}
            />
          </div>
          <div className="grid grid-cols-2 sm:flex items-center gap-2">
            <ProfessionalSelect
              className="sm:w-[144px]"
              buttonClassName="h-9"
              value={roleFilter}
              onChange={(v) => {
                setRoleFilter(v);
                setPage(1);
              }}
              options={[
                { value: '', label: 'Semua Role' },
                ...USER_ROLES.map((r) => ({ value: r, label: ROLE_TEXT[r] })),
              ]}
            />
            <ProfessionalSelect
              className="sm:w-[152px]"
              buttonClassName="h-9"
              value={statusFilter}
              onChange={(v) => {
                setStatusFilter(v);
                setPage(1);
              }}
              options={[
                { value: '', label: 'Semua Status' },
                ...USER_STATUSES.map((s) => ({
                  value: s,
                  label: s.charAt(0).toUpperCase() + s.slice(1),
                })),
              ]}
            />
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={() => void loadUsers()}
            title="Muat ulang"
            className="h-9 px-3 rounded-lg border border-neutral-200 dark:border-[#2a2e39] hover:border-[#ea580c] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Muat ulang</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={users.length === 0}
            className="h-9 px-3 rounded-lg border border-neutral-200 dark:border-[#2a2e39] hover:border-[#ea580c] text-xs font-semibold disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          {canMutate && (
            <button
              type="button"
              onClick={openCreateModal}
              className="h-9 px-3.5 rounded-lg bg-[#ea580c] hover:bg-[#c2410c] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Tambah User
            </button>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="rounded-xl fintech-card overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-[760px]">
          <thead>
            <tr className="border-b border-neutral-200/80 dark:border-[#2a2e39] bg-neutral-50 dark:bg-[#1e222d]/60 text-[10.5px] uppercase tracking-wider font-semibold text-neutral-500 dark:text-neutral-400">
              <th className="py-2.5 px-4">Pengguna</th>
              <th className="py-2.5 px-3">Role</th>
              <th className="py-2.5 px-3">Status</th>
              <th className="py-2.5 px-3">Terdaftar</th>
              <th className="py-2.5 px-3">Login Terakhir</th>
              <th className="py-2.5 px-4 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-200/70 dark:divide-[#2a2e39] text-xs">
            {loading && users.length === 0 ? (
              Array.from({ length: 4 }).map((_, i) => (
                <tr key={i} className="h-12">
                  <td colSpan={6} className="px-4">
                    <div className="h-4 bg-neutral-100 dark:bg-[#1e222d] rounded animate-pulse w-full" />
                  </td>
                </tr>
              ))
            ) : users.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-12 px-4 text-center text-neutral-500 dark:text-neutral-400">
                  Tidak ada user yang cocok dengan filter pencarian.
                </td>
              </tr>
            ) : (
              users.map((u) => (
                <tr
                  key={u.id}
                  className="h-12 hover:bg-neutral-50/70 dark:hover:bg-[#1e222d]/40 transition-colors"
                >
                  <td className="py-2 px-4">
                    <div className="font-semibold text-[#131722] dark:text-neutral-100 leading-tight">
                      {u.fullName}
                    </div>
                    <div className="text-[11px] text-neutral-500 dark:text-neutral-400 font-mono-num tabular-nums">
                      @{u.username} · {u.email}
                    </div>
                  </td>
                  <td className="py-2 px-3 font-medium text-neutral-700 dark:text-neutral-300 whitespace-nowrap">
                    {ROLE_TEXT[u.role]}
                  </td>
                  <td className={`py-2 px-3 font-semibold capitalize whitespace-nowrap ${STATUS_COLOR[u.status]}`}>
                    {u.status}
                  </td>
                  <td className="py-2 px-3 text-neutral-500 dark:text-neutral-400 font-mono-num tabular-nums whitespace-nowrap">
                    {formatDateShort(u.createdAt)}
                  </td>
                  <td className="py-2 px-3 text-neutral-500 dark:text-neutral-400 font-mono-num tabular-nums whitespace-nowrap">
                    {formatDateShort(u.lastLoginAt)}
                  </td>
                  <td className="py-2 px-4 text-right whitespace-nowrap">
                    {canMutate ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(u)}
                          title="Edit user"
                          className="h-7 px-2 rounded-lg border border-neutral-200 dark:border-[#2a2e39] hover:border-[#ea580c] text-neutral-700 dark:text-neutral-300 cursor-pointer transition-colors"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRevokeSessions(u)}
                          title="Putus semua sesi login"
                          className="h-7 px-2 rounded-lg border border-neutral-200 dark:border-[#2a2e39] hover:bg-amber-50 dark:hover:bg-amber-950/30 text-amber-700 dark:text-amber-400 cursor-pointer transition-colors"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                        </button>
                        {u.id !== currentUser.id && (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteUser(u)}
                            title="Hapus user"
                            className="h-7 px-2 rounded-lg border border-neutral-200 dark:border-[#2a2e39] hover:bg-red-50 dark:hover:bg-red-950/30 text-red-600 dark:text-red-400 cursor-pointer transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ) : (
                      <span className="text-neutral-400">Lihat saja</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500 dark:text-neutral-400">
        <span className="font-mono-num tabular-nums">
          Total {total} user · Halaman {page} dari {totalPages}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="h-8 px-3 rounded-lg border border-neutral-200 dark:border-[#2a2e39] hover:border-[#ea580c] disabled:opacity-40 cursor-pointer font-semibold transition-colors"
          >
            Sebelumnya
          </button>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="h-8 px-3 rounded-lg border border-neutral-200 dark:border-[#2a2e39] hover:border-[#ea580c] disabled:opacity-40 cursor-pointer font-semibold transition-colors"
          >
            Berikutnya
          </button>
        </div>
      </div>

      {/* Create / Edit Modal */}
      {editorMode && (
        <div className="fixed inset-0 z-[10100] flex items-center justify-center p-4 bg-[#131722]/60">
          <form
            onSubmit={handleSave}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#131722] border border-neutral-200 dark:border-[#2a2e39] p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between pb-3 border-b border-neutral-200 dark:border-[#2a2e39]">
              <h3 className="text-base font-bold">
                {editorMode === 'create' ? 'Tambah User Baru' : `Edit User @${editingUser?.username}`}
              </h3>
              <button
                type="button"
                onClick={() => setEditorMode(null)}
                className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-[#1e222d] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                  Nama Lengkap
                </label>
                <input
                  type="text"
                  required
                  value={formFullName}
                  onChange={(e) => setFormFullName(e.target.value)}
                  className={`${inputCls} w-full`}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                  Username
                </label>
                <input
                  type="text"
                  required
                  value={formUsername}
                  onChange={(e) => setFormUsername(e.target.value)}
                  className={`${inputCls} w-full`}
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                Email
              </label>
              <input
                type="email"
                required
                value={formEmail}
                onChange={(e) => setFormEmail(e.target.value)}
                className={`${inputCls} w-full`}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                  Role
                </label>
                <ProfessionalSelect
                  value={formRole}
                  onChange={(v) => setFormRole(v as UserRole)}
                  options={USER_ROLES.map((r) => ({ value: r, label: ROLE_TEXT[r] }))}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                  Status
                </label>
                <ProfessionalSelect
                  value={formStatus}
                  onChange={(v) => setFormStatus(v as UserStatus)}
                  options={USER_STATUSES.map((s) => ({
                    value: s,
                    label: s.charAt(0).toUpperCase() + s.slice(1),
                  }))}
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                {editorMode === 'create' ? 'Password Awal' : 'Reset Password (kosongkan jika tidak diubah)'}
              </label>
              <input
                type="password"
                required={editorMode === 'create'}
                minLength={editorMode === 'create' ? 8 : undefined}
                value={formPassword}
                onChange={(e) => setFormPassword(e.target.value)}
                placeholder="Minimal 8 karakter"
                className={`${inputCls} w-full`}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-neutral-200 dark:border-[#2a2e39]">
              <button
                type="button"
                onClick={() => setEditorMode(null)}
                className="h-9 px-4 rounded-lg border border-neutral-200 dark:border-[#2a2e39] text-xs font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-9 px-4 rounded-lg bg-[#ea580c] hover:bg-[#c2410c] text-white text-xs font-semibold disabled:opacity-60 cursor-pointer"
              >
                {saving ? 'Menyimpan...' : 'Simpan User'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation */}
      {confirmDeleteUser && (
        <div className="fixed inset-0 z-[10100] flex items-center justify-center p-4 bg-[#131722]/60">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#131722] border border-neutral-200 dark:border-[#2a2e39] p-6 space-y-4">
            <h3 className="text-base font-bold">Hapus User Permanen</h3>
            <p className="text-xs text-neutral-600 dark:text-neutral-400">
              Akun <strong>@{confirmDeleteUser.username}</strong> ({confirmDeleteUser.email}) beserta seluruh sesi loginnya akan dihapus permanen.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteUser(null)}
                className="h-9 px-4 rounded-lg border border-neutral-200 dark:border-[#2a2e39] text-xs font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleConfirmDelete()}
                className="h-9 px-4 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold disabled:opacity-60 cursor-pointer"
              >
                {saving ? 'Menghapus...' : 'Hapus Permanen'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
