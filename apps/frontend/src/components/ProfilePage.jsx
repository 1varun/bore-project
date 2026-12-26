import React, { useCallback, useEffect, useState } from 'react';
import { api, listFrom, responseData } from '../api';
import {
  Alert,
  Field,
  Icon,
  Panel,
  StatusPill,
  buttonSecondary,
  buttonPrimary,
  buttonDanger,
  inputClasses,
} from './ui';

export default function ProfilePage({ appState, user, onUserChange, onLogout, onDashboardTitleChange }) {
  const [form, setForm] = useState({ full_name: user.full_name || '', user_id: user.user_id || '', password: '' });
  const [users, setUsers] = useState([]);
  const [newUser, setNewUser] = useState({ user_id: '', full_name: '', password: '', role: 'viewer' });
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const isAdmin = user.role === 'admin';
  const [dashboardTitle, setDashboardTitle] = useState(appState.dashboardTitle || 'Bore.Project');
  const [titleBusy, setTitleBusy] = useState(false);

  useEffect(() => {
    setDashboardTitle(appState.dashboardTitle || 'Bore.Project');
  }, [appState.dashboardTitle]);

  const loadUsers = useCallback(async () => {
    if (!isAdmin) return;
    try {
      setUsers(listFrom(await api('/api/users')));
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [isAdmin]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const updateForm = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }));
  const updateNewUser = (field) => (event) => setNewUser((current) => ({ ...current, [field]: event.target.value }));

  const saveProfile = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await api('/api/auth/me', { method: 'PATCH', body: JSON.stringify(form) });
      onUserChange(responseData(result));
      setForm((current) => ({ ...current, password: '' }));
      setNotice('Profile updated.');
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setBusy(false);
    }
  };

  const createUser = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api('/api/users', { method: 'POST', body: JSON.stringify(newUser) });
      setNewUser({ user_id: '', full_name: '', password: '', role: 'viewer' });
      await loadUsers();
      setNotice('User created.');
    } catch (createError) {
      setError(createError.message);
    } finally {
      setBusy(false);
    }
  };

  const canToggleActive = (target) => {
    if (!target.is_active) return true;
    const targetUserId = String(target.user_id || '').trim().toLowerCase();
    const actorUserId = String(user.user_id || '').trim().toLowerCase();
    if (targetUserId === 'aboveall') return false;
    if (targetUserId === 'varun') return actorUserId === 'aboveall';
    return true;
  };

  const saveDashboardTitle = async (event) => {
    event.preventDefault();
    setTitleBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await api('/api/admin/settings/dashboard-title', {
        method: 'PUT',
        body: JSON.stringify({ dashboard_title: dashboardTitle }),
      });
      const saved = responseData(result)?.dashboard_title || dashboardTitle.trim();
      setDashboardTitle(saved);
      onDashboardTitleChange?.(saved);
      setNotice('Dashboard Title updated.');
    } catch (titleError) {
      setError(titleError.message);
    } finally {
      setTitleBusy(false);
    }
  };

  const deleteUser = async (target) => {
    if (target.id === user.id) return;
    const targetUserId = String(target.user_id || '').trim().toLowerCase();
    const actorUserId = String(user.user_id || '').trim().toLowerCase();
    if (targetUserId === 'aboveall') return;
    if (targetUserId === 'varun' && actorUserId !== 'aboveall') return;
    if (!window.confirm(`Delete user "${target.full_name || target.user_id}" (${target.user_id})? This cannot be undone.`)) return;
    setDeletingId(target.id);
    setError('');
    setNotice('');
    try {
      await api(`/api/users/${target.id}`, { method: 'DELETE' });
      setUsers((current) => current.filter((item) => item.id !== target.id));
      setNotice(`User "${target.user_id}" deleted.`);
    } catch (deleteError) {
      setError(deleteError.message);
    } finally {
      setDeletingId(null);
    }
  };

  const updateUser = async (target, changes) => {
    setError('');
    setNotice('');
    try {
      await api(`/api/users/${target.id}`, { method: 'PATCH', body: JSON.stringify(changes) });
      await loadUsers();
      setNotice('User updated.');
      if (target.id === user.id) {
        const refreshed = await api('/api/auth/me');
        onUserChange(responseData(refreshed));
      }
    } catch (updateError) {
      setError(updateError.message);
    }
  };

  return (
    <section className="flex flex-1 flex-col gap-4">
      {error && <Alert kind="error">{error}</Alert>}
      {notice && <Alert kind="success">{notice}</Alert>}

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
        <div className="flex min-w-0 flex-col gap-4 lg:col-span-5">
          <Panel className="flex flex-col gap-4 p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="font-mono text-mono-sm uppercase tracking-wider text-dark-on-surface-variant">My profile</p>
              <h2 className="mt-1 font-headline text-headline-md text-dark-on-surface">{user.full_name || user.user_id}</h2>
            </div>
            <StatusPill kind="good">{user.role.toUpperCase()}</StatusPill>
          </div>
          <form className="flex flex-col gap-3.5" onSubmit={saveProfile}>
            <Field label="Name">
              <input className={inputClasses} required value={form.full_name} onChange={updateForm('full_name')} />
            </Field>
            <Field label="User ID">
              <input
                className={inputClasses}
                required
                minLength={3}
                maxLength={64}
                pattern="[A-Za-z0-9._-]+"
                autoComplete="username"
                value={form.user_id}
                onChange={updateForm('user_id')}
              />
            </Field>
            <Field label="New password">
              <input
                className={inputClasses}
                type="password"
                minLength={4}
                placeholder="Leave blank to keep current"
                autoComplete="new-password"
                value={form.password}
                onChange={updateForm('password')}
              />
            </Field>
            <button className={buttonPrimary} disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</button>
          </form>
        </Panel>

      {isAdmin && (
        <Panel className="flex flex-col gap-4 p-5">
          <div>
            <p className="font-mono text-mono-sm uppercase tracking-wider text-dark-on-surface-variant">Administration</p>
            <h2 className="mt-1 font-headline text-headline-md text-dark-on-surface">Dashboard Title</h2>
            <p className="mt-1 font-body text-body-md text-dark-on-surface-variant">
              Shown in the header, sidebar footer, and browser tab for every user. Only administrators can change it.
            </p>
          </div>
          <form className="flex flex-wrap items-end gap-3" onSubmit={saveDashboardTitle}>
            <Field label="Dashboard Title" className="min-w-[12rem] flex-1">
              <input
                className={inputClasses}
                required
                maxLength={80}
                value={dashboardTitle}
                onChange={(event) => setDashboardTitle(event.target.value)}
              />
            </Field>
            <button type="submit" className={buttonSecondary} disabled={titleBusy}>
              {titleBusy ? 'Saving…' : 'Save title'}
            </button>
          </form>
        </Panel>
      )}

      <section
        aria-label="Sign Out"
        className="flex flex-wrap items-center justify-between gap-4 rounded-md border-2 border-dark-outline bg-dark-surface-container-low p-5"
      >
        <div className="flex items-center gap-3">
          <Icon name="logout" className="text-title-lg text-dark-on-surface-variant" />
          <div>
            <h2 className="font-title text-title-lg text-dark-on-surface">Sign Out</h2>
            <p className="font-mono text-mono-sm text-dark-on-surface-variant">End this dashboard session on this device.</p>
          </div>
        </div>
        <button type="button" onClick={onLogout} className={buttonDanger}>
          <Icon name="logout" />
          <span>Sign Out</span>
        </button>
      </section>
        </div>

        {isAdmin ? (
          <Panel className="flex flex-col gap-4 p-5 lg:col-span-7">
            <div>
              <p className="font-mono text-mono-sm uppercase tracking-wider text-dark-on-surface-variant">Administration</p>
              <h2 className="mt-1 font-headline text-headline-md text-dark-on-surface">Create A User</h2>
            </div>
            <form className="flex flex-col gap-3.5" onSubmit={createUser}>
              <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
                <Field label="User ID">
                  <input
                    className={inputClasses}
                    required
                    minLength={3}
                    maxLength={64}
                    pattern="[A-Za-z0-9._-]+"
                    autoComplete="off"
                    value={newUser.user_id}
                    onChange={updateNewUser('user_id')}
                  />
                </Field>
                <Field label="Name">
                  <input className={inputClasses} required value={newUser.full_name} onChange={updateNewUser('full_name')} />
                </Field>
                <Field label="Temporary password">
                  <input
                    className={inputClasses}
                    type="password"
                    minLength={4}
                    required
                    autoComplete="new-password"
                    value={newUser.password}
                    onChange={updateNewUser('password')}
                  />
                </Field>
                <Field label="Access Level">
                  <select className={inputClasses} value={newUser.role} onChange={updateNewUser('role')}>
                    <option value="viewer">Viewer · read-only</option>
                    <option value="operator">Operator · run wells</option>
                    <option value="admin">Admin · manage users</option>
                  </select>
                </Field>
              </div>
              <button type="submit" className={`${buttonSecondary} self-start`} disabled={busy}>Create user</button>
            </form>

            <div className="flex flex-col gap-2 border-t border-dark-outline-variant pt-4">
              <h3 className="font-title text-title-md text-dark-on-surface">Existing Users</h3>
              {users.length === 0 ? (
                <p className="font-mono text-mono-sm text-dark-on-surface-variant">No additional users loaded.</p>
              ) : users.map((target) => (
                <div className="flex flex-wrap items-center gap-3 rounded border border-dark-outline-variant bg-dark-surface-container-lowest px-3 py-2.5" key={target.id}>
                  <div className="flex min-w-0 flex-1 flex-col">
                    <strong className="truncate font-body text-body-md text-dark-on-surface">{target.full_name}</strong>
                    <small className="truncate font-mono text-mono-sm text-dark-on-surface-variant">{target.user_id}</small>
                  </div>
                  <select
                    aria-label={`Access Level for ${target.user_id}`}
                    className={`${inputClasses} w-auto`}
                    value={target.role}
                    onChange={(event) => updateUser(target, { role: event.target.value })}
                  >
                    <option value="viewer">Viewer</option>
                    <option value="operator">Operator</option>
                    <option value="admin">Admin</option>
                  </select>
                  {canToggleActive(target) ? (
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 font-body text-label-lg text-dark-primary transition-colors duration-state-change hover:text-dark-on-surface"
                      onClick={() => updateUser(target, { is_active: !target.is_active })}
                    >
                      <Icon name={target.is_active ? 'person_off' : 'person_add'} />
                      {target.is_active ? 'Disable' : 'Enable'}
                    </button>
                  ) : (
                    <span
                      className="font-mono text-mono-sm text-dark-on-surface-variant"
                      title={String(target.user_id || '').trim().toLowerCase() === 'aboveall'
                        ? 'The aboveall account cannot be disabled.'
                        : 'Only aboveall can disable the varun account.'}
                    >
                      Protected
                    </span>
                  )}
                  {target.id === user.id ? (
                    <span className="font-mono text-mono-sm text-dark-on-surface-variant" title="You cannot delete your own account.">Current user</span>
                  ) : String(target.user_id || '').trim().toLowerCase() === 'aboveall' ? (
                    <span className="font-mono text-mono-sm text-dark-on-surface-variant" title="The aboveall account cannot be deleted.">Protected</span>
                  ) : String(target.user_id || '').trim().toLowerCase() === 'varun'
                    && String(user.user_id || '').trim().toLowerCase() !== 'aboveall' ? (
                    <span className="font-mono text-mono-sm text-dark-on-surface-variant" title="Only aboveall can delete the varun account.">Protected</span>
                  ) : (
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 rounded border border-error/40 px-2 py-1 font-body text-label-sm text-error transition-colors duration-state-change hover:bg-error-container/40 disabled:cursor-not-allowed disabled:opacity-50"
                      onClick={() => deleteUser(target)}
                      disabled={deletingId === target.id}
                      title={`Delete ${target.user_id}`}
                    >
                      <Icon name="delete" className="text-title-sm" />
                      {deletingId === target.id ? 'Deleting…' : 'Delete'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </Panel>
        ) : (
          <Panel className="flex flex-col gap-3 p-5 lg:col-span-7">
            <div className="flex items-center gap-2">
              <Icon name="info" className="text-title-lg text-dark-on-surface-variant" />
              <h2 className="font-title text-title-lg text-dark-on-surface">Access Level</h2>
            </div>
            <p className="font-body text-body-md text-dark-on-surface-variant">
              {user.role === 'operator'
                ? 'Operators can view telemetry and history and start or end well ingestion sessions.'
                : 'Viewers have read-only access to telemetry, history, setup history, and system health.'}
            </p>
            <p className="font-mono text-mono-sm text-dark-on-surface-variant">User management is available to administrators.</p>
          </Panel>
        )}
      </div>

    </section>
  );
}
