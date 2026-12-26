import React, { useEffect, useState } from 'react';
import { api, responseData, setAuthToken } from '../api';
import { Alert, Field, Icon, buttonGhost, buttonPrimary, inputClasses } from './ui';

export default function LoginModal({ onClose, onAuthenticated }) {
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ user_id: '', password: '', full_name: '' });
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    api('/api/auth/bootstrap-status')
      .then((result) => {
        if (!active) return;
        const needs = Boolean(responseData(result).needs_bootstrap);
        setNeedsBootstrap(needs);
        if (needs) setMode('bootstrap');
      })
      .catch((statusError) => {
        if (active) setError(statusError.message);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  const update = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }));

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const payload = mode === 'bootstrap'
        ? { user_id: form.user_id, password: form.password, full_name: form.full_name }
        : { user_id: form.user_id, password: form.password };
      const result = await api(mode === 'bootstrap' ? '/api/auth/bootstrap' : '/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = responseData(result);
      setAuthToken(data.token);
      onAuthenticated(data.user);
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="login-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-dark-surface-container-lowest/80 p-4"
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div className="flex w-full max-w-md flex-col gap-5 rounded-md border border-dark-outline-variant bg-dark-surface-container-low p-6">
        <header className="flex items-center justify-between gap-3 border-b border-dark-outline-variant pb-4">
          <div className="flex items-center gap-2.5">
            <Icon name="account_circle" className="text-title-lg" />
            <h2 id="login-modal-title" className="font-headline text-headline-md text-dark-on-surface">
              {mode === 'bootstrap' ? 'Create administrator' : 'Shift Sign In'}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close sign in"
            onClick={onClose}
            className="inline-flex items-center justify-center rounded border border-dark-outline-variant bg-dark-surface-container p-1.5 text-dark-on-surface-variant transition-colors duration-state-change hover:bg-dark-surface-container-high hover:text-dark-on-surface"
          >
            <Icon name="close" />
          </button>
        </header>

        <p className="font-body text-body-md text-dark-on-surface-variant">
          {mode === 'bootstrap'
            ? 'Set up the first administrator account for this dashboard.'
            : 'Sign in to access history, setup changes, system health, and well controls.'}
        </p>

        {error && <Alert kind="error">{error}</Alert>}

        <form className="flex flex-col gap-3.5" onSubmit={submit}>
          {mode === 'bootstrap' && (
            <Field label="Name">
              <input className={inputClasses} required autoComplete="name" value={form.full_name} onChange={update('full_name')} />
            </Field>
          )}
          <Field label="User ID">
            <input
              className={inputClasses}
              required
              minLength={3}
              maxLength={64}
              pattern="[A-Za-z0-9._-]+"
              autoComplete="username"
              value={form.user_id}
              onChange={update('user_id')}
            />
          </Field>
          <Field label="Password">
            <input
              className={inputClasses}
              type="password"
              required
              minLength={4}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={form.password}
              onChange={update('password')}
            />
          </Field>
          <button className={`${buttonPrimary} w-full`} disabled={busy}>
            {busy ? 'Please wait…' : mode === 'bootstrap' ? 'Create administrator' : 'Sign in'}
          </button>
        </form>

        {!(needsBootstrap && mode === 'bootstrap') && (
          <button
            type="button"
            className={`${buttonGhost} justify-center`}
            onClick={() => {
              setError('');
              setMode((current) => current === 'login' ? 'bootstrap' : 'login');
            }}
          >
            {mode === 'login' ? 'First time here? Create the first admin' : 'Back to sign in'}
          </button>
        )}
      </div>
    </div>
  );
}
