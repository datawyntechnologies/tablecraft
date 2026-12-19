import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import {
  KeyRound,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import VendorLayout from './VendorLayout';
import { useAuth } from '../../context/AuthContext';
import { ConfirmDeleteModal } from '../../components/ConfirmDeleteModal';
import { Modal } from '../../components/Modal';
import {
  PERMISSION_CATALOG,
  type PermissionModuleKey,
  type VendorPermissions,
  type VendorRole,
  type VendorUser,
} from '../../shared/types';

interface StaffUser extends Omit<VendorUser, 'passwordHash'> {
  roleName?: string;
}

interface RoleDraft {
  id?: string;
  name: string;
  permissions: VendorPermissions;
}

const emptyRoleDraft = (): RoleDraft => ({ name: '', permissions: {} });

function togglePerm(perms: VendorPermissions, mod: PermissionModuleKey, action: string): VendorPermissions {
  const cur = new Set(perms[mod] || []);
  if (cur.has(action)) cur.delete(action);
  else cur.add(action);
  const next: VendorPermissions = { ...perms };
  if (cur.size === 0) delete next[mod];
  else next[mod] = Array.from(cur);
  return next;
}

export default function VendorUsersPage() {
  const { apiFetch, can, isVendorOwner, vendorUser } = useAuth();
  const [users, setUsers] = useState<StaffUser[]>([]);
  const [roles, setRoles] = useState<VendorRole[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [userModal, setUserModal] = useState<{
    mode: 'create' | 'edit';
    user?: StaffUser;
  } | null>(null);
  const [roleModal, setRoleModal] = useState<RoleDraft | null>(null);
  const [deleteUserTarget, setDeleteUserTarget] = useState<StaffUser | null>(null);
  const [deleteRoleTarget, setDeleteRoleTarget] = useState<VendorRole | null>(null);
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [selectedRoleIds, setSelectedRoleIds] = useState<string[]>([]);
  const [bulkDeleteUsersOpen, setBulkDeleteUsersOpen] = useState(false);
  const [bulkDeleteRolesOpen, setBulkDeleteRolesOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const canCreate = can('users', 'create');
  const canEdit = can('users', 'edit');
  const canDelete = can('users', 'delete');

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<{
        users: StaffUser[];
        roles: VendorRole[];
        currentUserId: string | null;
        isOwner: boolean;
      }>('/api/vendor/users');
      const roleMap = new Map(data.roles.map((r) => [r.id, r.name]));
      setUsers(data.users.map((u) => ({ ...u, roleName: roleMap.get(u.roleId) })));
      setRoles(data.roles);
      setCurrentUserId(data.currentUserId);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    load();
  }, [load]);

  const roleNameById = useMemo(() => new Map(roles.map((r) => [r.id, r.name])), [roles]);

  const deletableUsers = users.filter((u) => currentUserId !== u.id);
  const allUsersSelected = deletableUsers.length > 0 && deletableUsers.every((u) => selectedUserIds.includes(u.id));
  const toggleSelectUser = (id: string) =>
    setSelectedUserIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  const toggleSelectAllUsers = () =>
    setSelectedUserIds(allUsersSelected ? [] : deletableUsers.map((u) => u.id));

  const allRolesSelected = roles.length > 0 && roles.every((r) => selectedRoleIds.includes(r.id));
  const toggleSelectRole = (id: string) =>
    setSelectedRoleIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  const toggleSelectAllRoles = () =>
    setSelectedRoleIds(allRolesSelected ? [] : roles.map((r) => r.id));

  const bulkDeleteUsers = async () => {
    setBusy(true);
    try {
      const results = await Promise.allSettled(
        selectedUserIds.map((id) => apiFetch(`/api/vendor/users/${id}`, { method: 'DELETE' }))
      );
      const failed = results.filter((r) => r.status === 'rejected').length;
      const succeededIds = new Set(selectedUserIds.filter((_, i) => results[i].status === 'fulfilled'));
      setSelectedUserIds((prev) => prev.filter((id) => !succeededIds.has(id)));
      setBulkDeleteUsersOpen(false);
      flash(failed > 0 ? `Deleted ${succeededIds.size} user(s); ${failed} failed.` : `Deleted ${succeededIds.size} user(s).`);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const bulkDeleteRoles = async () => {
    setBusy(true);
    try {
      const results = await Promise.allSettled(
        selectedRoleIds.map((id) => apiFetch(`/api/vendor/roles/${id}`, { method: 'DELETE' }))
      );
      const failed = results.filter((r) => r.status === 'rejected').length;
      const succeededIds = new Set(selectedRoleIds.filter((_, i) => results[i].status === 'fulfilled'));
      setSelectedRoleIds((prev) => prev.filter((id) => !succeededIds.has(id)));
      setBulkDeleteRolesOpen(false);
      flash(failed > 0 ? `Deleted ${succeededIds.size} role(s); ${failed} failed (roles still assigned to users cannot be deleted).` : `Deleted ${succeededIds.size} role(s).`);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const flash = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(''), 3500);
  };

  return (
    <VendorLayout moduleKey="users" title="Users & Roles">
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-950">Users &amp; Roles</h1>
            <p className="text-sm text-slate-600 mt-0.5">
              Manage dashboard staff accounts and control exactly which modules each role can access.
            </p>
          </div>
          {isVendorOwner && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold w-fit">
              <ShieldCheck className="w-3.5 h-3.5" /> Owner account — full access
            </span>
          )}
          {!isVendorOwner && vendorUser && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-50 border border-sky-200 text-sky-800 text-xs font-semibold w-fit">
              Signed in as {vendorUser.name}
            </span>
          )}
        </div>

        {notice && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
            {notice}
          </div>
        )}
        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>
        )}

        {loading ? (
          <div className="grid lg:grid-cols-5 gap-6">
            <div className="lg:col-span-3 h-72 rounded-xl bg-white border border-slate-200 animate-pulse" />
            <div className="lg:col-span-2 h-72 rounded-xl bg-white border border-slate-200 animate-pulse" />
          </div>
        ) : (
          <div className="grid lg:grid-cols-5 gap-6 items-start">
            {/* Staff Users */}
            <section className="lg:col-span-3 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-slate-500" />
                  <h2 className="font-display text-base font-bold text-slate-950">Staff Users</h2>
                  <span className="text-xs text-slate-500">({users.length})</span>
                </div>
                <div className="flex items-center gap-2">
                  {canDelete && users.length > 1 && (
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 cursor-pointer mr-1">
                      <input
                        type="checkbox"
                        checked={allUsersSelected}
                        onChange={toggleSelectAllUsers}
                        className="w-3.5 h-3.5 accent-slate-900 cursor-pointer"
                      />
                      All
                    </label>
                  )}
                  {canDelete && selectedUserIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setBulkDeleteUsersOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 text-xs font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete ({selectedUserIds.length})
                    </button>
                  )}
                  {canCreate && (
                  <button
                    type="button"
                    onClick={() => setUserModal({ mode: 'create' })}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-white text-xs font-semibold cursor-pointer"
                    style={{ backgroundColor: '#0F172A' }}
                  >
                    <UserPlus className="w-3.5 h-3.5" /> Add User
                  </button>
                  )}
                </div>
              </div>
              {users.length === 0 ? (
                <p className="p-8 text-center text-sm text-slate-500">
                  No staff users yet. Create one to let team members log in.
                </p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {users.map((u) => {
                    const isSelf = currentUserId === u.id;
                    return (
                      <li
                        key={u.id}
                        className={`px-5 py-3.5 flex items-center justify-between gap-3 ${
                          selectedUserIds.includes(u.id) ? 'bg-red-50/50' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {canDelete && !isSelf && (
                            <input
                              type="checkbox"
                              checked={selectedUserIds.includes(u.id)}
                              onChange={() => toggleSelectUser(u.id)}
                              className="w-4 h-4 accent-slate-900 cursor-pointer shrink-0"
                              aria-label={`Select user ${u.name}`}
                            />
                          )}
                          <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate">
                            {u.name}
                            {isSelf && <span className="ml-2 text-[11px] font-medium text-slate-500">(you)</span>}
                          </p>
                          <p className="text-xs text-slate-500 truncate">
                            @{u.username}
                            {u.email ? ` · ${u.email}` : ''} · {u.roleName || roleNameById.get(u.roleId) || 'Staff'}
                          </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${
                              u.active
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-slate-100 text-slate-500 border-slate-200'
                            }`}
                          >
                            {u.active ? 'Active' : 'Deactivated'}
                          </span>
                          {canEdit && !isSelf && (
                            <button
                              type="button"
                              onClick={() => setUserModal({ mode: 'edit', user: u })}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 cursor-pointer"
                              aria-label="Edit user"
                              title="Edit user"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                          )}
                          {canDelete && !isSelf && (
                            <button
                              type="button"
                              onClick={() => setDeleteUserTarget(u)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                              aria-label="Delete user"
                              title="Delete user"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {/* Roles */}
            <section className="lg:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-slate-500" />
                  <h2 className="font-display text-base font-bold text-slate-950">Roles</h2>
                  <span className="text-xs text-slate-500">({roles.length})</span>
                </div>
                <div className="flex items-center gap-2">
                  {canDelete && roles.length > 0 && (
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 cursor-pointer mr-1">
                      <input
                        type="checkbox"
                        checked={allRolesSelected}
                        onChange={toggleSelectAllRoles}
                        className="w-3.5 h-3.5 accent-slate-900 cursor-pointer"
                      />
                      All
                    </label>
                  )}
                  {canDelete && selectedRoleIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setBulkDeleteRolesOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 text-xs font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete ({selectedRoleIds.length})
                    </button>
                  )}
                  {canCreate && (
                  <button
                    type="button"
                    onClick={() => setRoleModal(emptyRoleDraft())}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-white text-xs font-semibold cursor-pointer"
                    style={{ backgroundColor: '#0F172A' }}
                  >
                    <Plus className="w-3.5 h-3.5" /> New Role
                  </button>
                  )}
                </div>
              </div>
              <ul className="divide-y divide-slate-100">
                {roles.map((r) => {
                  const permCount = Object.values(r.permissions).reduce((s, a) => s + (a?.length || 0), 0);
                  const assignedCount = users.filter((u) => u.roleId === r.id).length;
                  return (
                    <li
                      key={r.id}
                      className={`px-5 py-3.5 flex items-center justify-between gap-3 ${
                        selectedRoleIds.includes(r.id) ? 'bg-red-50/50' : ''
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {canDelete && (
                          <input
                            type="checkbox"
                            checked={selectedRoleIds.includes(r.id)}
                            onChange={() => toggleSelectRole(r.id)}
                            className="w-4 h-4 accent-slate-900 cursor-pointer shrink-0"
                            aria-label={`Select role ${r.name}`}
                          />
                        )}
                        <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">{r.name}</p>
                        <p className="text-xs text-slate-500">
                          {permCount} permissions · {assignedCount} user{assignedCount === 1 ? '' : 's'}
                        </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() =>
                              setRoleModal({ id: r.id, name: r.name, permissions: JSON.parse(JSON.stringify(r.permissions)) })
                            }
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 cursor-pointer"
                            aria-label="Edit role"
                            title="Edit role permissions"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => setDeleteRoleTarget(r)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                            aria-label="Delete role"
                            title="Delete role"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          </div>
        )}
      </div>

      {/* Create / Edit User Modal */}
      <AnimatePresence>
      {userModal && (
        <UserFormModal
          key={userModal.mode === 'create' ? 'user-create' : `user-edit-${userModal.user?.id}`}
          mode={userModal.mode}
          user={userModal.user}
          roles={roles}
          onClose={() => setUserModal(null)}
          onSaved={async (msg) => {
            setUserModal(null);
            flash(msg);
            await load();
          }}
          onError={setError}
          apiFetch={apiFetch}
        />
      )}
      </AnimatePresence>

      {/* Role Permission Editor Modal */}
      <AnimatePresence>
      {roleModal && (
        <RoleFormModal
          key={roleModal.id ? `role-edit-${roleModal.id}` : 'role-create'}
          draft={roleModal}
          onChange={setRoleModal}
          onClose={() => setRoleModal(null)}
          onSaved={async (msg) => {
            setRoleModal(null);
            flash(msg);
            await load();
          }}
          onError={setError}
          apiFetch={apiFetch}
        />
      )}
      </AnimatePresence>

      <ConfirmDeleteModal
        open={Boolean(deleteUserTarget)}
        title="Delete Staff User"
        itemName={deleteUserTarget ? `${deleteUserTarget.name} (@${deleteUserTarget.username})` : undefined}
        description="This permanently removes the staff account. They will no longer be able to log in."
        confirmLabel="Delete User"
        onCancel={() => setDeleteUserTarget(null)}
        onConfirm={async () => {
          if (!deleteUserTarget) return;
          setBusy(true);
          try {
            await apiFetch(`/api/vendor/users/${deleteUserTarget.id}`, { method: 'DELETE' });
            setDeleteUserTarget(null);
            flash('User deleted.');
            await load();
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      />

      <ConfirmDeleteModal
        open={Boolean(deleteRoleTarget)}
        title="Delete Role"
        itemName={deleteRoleTarget?.name}
        description="The role will be permanently removed. Roles still assigned to users cannot be deleted."
        confirmLabel="Delete Role"
        onCancel={() => setDeleteRoleTarget(null)}
        onConfirm={async () => {
          if (!deleteRoleTarget) return;
          setBusy(true);
          try {
            await apiFetch(`/api/vendor/roles/${deleteRoleTarget.id}`, { method: 'DELETE' });
            setDeleteRoleTarget(null);
            flash('Role deleted.');
            await load();
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      />

      <ConfirmDeleteModal
        open={bulkDeleteUsersOpen}
        title="Delete Selected Users"
        itemName={`${selectedUserIds.length} user(s)`}
        description="This permanently removes the selected staff accounts. They will no longer be able to log in. This cannot be undone."
        confirmLabel="Delete Users"
        deleting={busy}
        onCancel={() => setBulkDeleteUsersOpen(false)}
        onConfirm={bulkDeleteUsers}
      />

      <ConfirmDeleteModal
        open={bulkDeleteRolesOpen}
        title="Delete Selected Roles"
        itemName={`${selectedRoleIds.length} role(s)`}
        description="The selected roles will be permanently removed. Roles still assigned to users cannot be deleted. This cannot be undone."
        confirmLabel="Delete Roles"
        deleting={busy}
        onCancel={() => setBulkDeleteRolesOpen(false)}
        onConfirm={bulkDeleteRoles}
      />
    </VendorLayout>
  );
}

// =========================================================================
// USER FORM MODAL
// =========================================================================
function UserFormModal({
  mode,
  user,
  roles,
  apiFetch,
  onClose,
  onSaved,
  onError,
}: {
  mode: 'create' | 'edit';
  user?: StaffUser;
  roles: VendorRole[];
  apiFetch: <T = unknown>(url: string, init?: RequestInit) => Promise<T>;
  onClose: () => void;
  onSaved: (msg: string) => void | Promise<void>;
  onError: (msg: string) => void;
}) {
  const [name, setName] = useState(user?.name || '');
  const [username, setUsername] = useState(user?.username || '');
  const [email, setEmail] = useState(user?.email || '');
  const [password, setPassword] = useState('');
  const [roleId, setRoleId] = useState(user?.roleId || roles[0]?.id || '');
  const [active, setActive] = useState(user?.active ?? true);
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    onError('');
    try {
      if (mode === 'create') {
        await apiFetch('/api/vendor/users', {
          method: 'POST',
          body: JSON.stringify({ name, username, email: email || undefined, password, roleId, active }),
        });
        await onSaved('User created. They can now log in with their username.');
      } else if (user) {
        const body: Record<string, unknown> = { name, username, email: email || undefined, roleId, active };
        if (password.trim()) body.password = password;
        await apiFetch(`/api/vendor/users/${user.id}`, { method: 'PATCH', body: JSON.stringify(body) });
        await onSaved('User updated.');
      }
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      onClose={onClose}
      panelClassName="max-w-lg"
      ariaLabel={mode === 'create' ? 'Create dashboard user' : `Edit ${user?.name ?? 'user'}`}
      disableBackdropClose={saving}
    >
      <form onSubmit={submit} className="flex flex-col">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <h3 className="font-display text-base font-bold text-slate-950">
            {mode === 'create' ? 'Create Dashboard User' : `Edit ${user?.name}`}
          </h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-600">Full name</span>
              <input required value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-600">Username</span>
              <input required value={username} onChange={(e) => setUsername(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono" />
            </label>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-600">Email (optional)</span>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-600">
                {mode === 'create' ? 'Password' : 'New password (leave blank to keep)'}
              </span>
              <input
                type="password"
                required={mode === 'create'}
                minLength={mode === 'create' ? 6 : undefined}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </label>
          </div>
          <label className="block">
            <span className="text-xs font-medium text-slate-600">Role &amp; permissions</span>
            <select value={roleId} onChange={(e) => setRoleId(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white">
              {roles.map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
          </label>
          {mode === 'edit' && (
            <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="rounded border-slate-300" />
              Account active (can log in)
            </label>
          )}
        </div>
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2.5">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer">
            Cancel
          </button>
          <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer disabled:opacity-60">
            <KeyRound className="w-3.5 h-3.5" /> {saving ? 'Saving...' : mode === 'create' ? 'Create User' : 'Save Changes'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// =========================================================================
// ROLE PERMISSION EDITOR MODAL
// =========================================================================
function RoleFormModal({
  draft,
  onChange,
  apiFetch,
  onClose,
  onSaved,
  onError,
}: {
  draft: RoleDraft;
  onChange: (d: RoleDraft) => void;
  apiFetch: <T = unknown>(url: string, init?: RequestInit) => Promise<T>;
  onClose: () => void;
  onSaved: (msg: string) => void | Promise<void>;
  onError: (msg: string) => void;
}) {
  const [name, setName] = useState(draft.name);
  const [perms, setPerms] = useState<VendorPermissions>(draft.permissions);
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    onError('');
    try {
      if (draft.id) {
        await apiFetch(`/api/vendor/roles/${draft.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ name, permissions: perms }),
        });
        await onSaved('Role updated. Changes apply to all assigned users immediately.');
      } else {
        await apiFetch('/api/vendor/roles', {
          method: 'POST',
          body: JSON.stringify({ name, permissions: perms }),
        });
        await onSaved('Role created.');
      }
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      onClose={onClose}
      panelClassName="max-w-2xl max-h-[90vh]"
      ariaLabel={draft.id ? `Edit role: ${draft.name}` : 'Create custom role'}
      disableBackdropClose={saving}
    >
      <form onSubmit={submit} className="flex flex-col max-h-[90vh]">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
          <h3 className="font-display text-base font-bold text-slate-950">
            {draft.id ? `Edit Role: ${draft.name}` : 'Create Custom Role'}
          </h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto space-y-5">
          <label className="block max-w-sm">
            <span className="text-xs font-medium text-slate-600">Role name</span>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Floor Manager, Marketing"
              className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </label>
          <div className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Module permissions</p>
            {PERMISSION_CATALOG.map((mod) => (
              <div key={mod.key} className="rounded-xl border border-slate-200 p-3.5">
                <p className="text-sm font-semibold text-slate-900 mb-2.5">{mod.label}</p>
                <div className="flex flex-wrap gap-2">
                  {mod.actions.map((a) => {
                    const active = (perms[mod.key] || []).includes(a.key);
                    return (
                      <button
                        key={a.key}
                        type="button"
                        onClick={() => setPerms((prev) => togglePerm(prev, mod.key, a.key))}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                          active
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-600 border-slate-300 hover:border-slate-400'
                        }`}
                      >
                        {a.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2.5 shrink-0">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer">
            Cancel
          </button>
          <button type="submit" disabled={saving || !name.trim()} className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer disabled:opacity-60">
            {saving ? 'Saving...' : draft.id ? 'Save Role' : 'Create Role'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
