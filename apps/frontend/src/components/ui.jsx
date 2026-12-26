import React from 'react';

export const STATUS_TEXT = {
  good: 'text-success',
  warn: 'text-warning',
  bad: 'text-error',
  info: 'text-info',
  unknown: 'text-dark-on-surface-variant',
};

export const STATUS_DOT = {
  good: 'bg-success',
  warn: 'bg-warning',
  bad: 'bg-error',
  info: 'bg-info',
  unknown: 'bg-dark-outline',
};

export const buttonPrimary = 'future-primary inline-flex items-center justify-center gap-2 rounded bg-accent text-on-accent px-4 py-2 font-body text-label-lg transition-colors duration-state-change ease-state-change focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50';

export const buttonSecondary = 'inline-flex items-center justify-center gap-2 rounded border border-dark-outline-variant bg-dark-surface-container px-3.5 py-2 font-body text-label-lg text-dark-on-surface transition-colors duration-state-change ease-state-change hover:border-dark-primary hover:bg-dark-surface-container-high focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dark-primary disabled:cursor-not-allowed disabled:opacity-50';

export const buttonDanger = 'inline-flex items-center justify-center gap-2 rounded border border-error/50 bg-error-container/40 px-4 py-2 font-body text-label-lg text-error transition-colors duration-state-change ease-state-change hover:bg-error-container/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-error disabled:cursor-not-allowed disabled:opacity-50';

export const buttonGhost = 'inline-flex items-center gap-1.5 font-body text-label-lg text-dark-primary transition-colors duration-state-change ease-state-change hover:text-dark-on-surface disabled:cursor-not-allowed disabled:opacity-50';

export const inputClasses = 'min-w-0 w-full rounded border border-dark-outline-variant bg-dark-surface-container-lowest px-3 py-1.5 font-body text-body-md text-dark-on-surface placeholder:text-dark-on-surface-variant focus:border-dark-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary disabled:cursor-not-allowed disabled:opacity-60';

export const cardClasses = 'rounded-md border border-dark-outline-variant bg-dark-surface-container-low';

export function Icon({ name, className = 'text-title-md', fill = false }) {
  return (
    <span
      className={`material-symbols-outlined shrink-0 leading-none ${className}`}
      aria-hidden="true"
      style={fill ? { fontVariationSettings: "'FILL' 1, 'wght' 400, 'GRAD' 0, 'opsz' 24" } : undefined}
    >
      {name}
    </span>
  );
}

export function StatusPill({ kind = 'unknown', children, dot = true, className = '' }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap font-mono text-mono-sm ${STATUS_TEXT[kind] || STATUS_TEXT.unknown} ${className}`}>
      {dot && <span className={`inline-block h-1.5 w-1.5 rounded-full ${STATUS_DOT[kind] || STATUS_DOT.unknown}`} aria-hidden="true" />}
      {children}
    </span>
  );
}

export function Panel({ as: Tag = 'section', className = '', children, ...rest }) {
  return <Tag className={`${cardClasses} ${className}`} {...rest}>{children}</Tag>;
}

export function Field({ label, children, className = '' }) {
  return (
    <label className={`flex min-w-0 flex-col gap-1.5 ${className}`}>
      <span className="font-body text-label-sm uppercase tracking-wider text-dark-on-surface-variant">{label}</span>
      {children}
    </label>
  );
}

export function Alert({ kind = 'error', children, className = '' }) {
  const tone = {
    error: 'border-error/40 bg-error-container/30 text-error',
    warning: 'border-warning/30 bg-warning-container/40 text-on-warning-container',
    success: 'border-success/30 bg-success-container/40 text-on-success-container',
    info: 'border-info/30 bg-info-container/40 text-on-info-container',
  }[kind] || 'border-dark-outline-variant bg-dark-surface-container text-dark-on-surface';
  return <div role={kind === 'error' ? 'alert' : 'status'} className={`rounded border px-3.5 py-2.5 font-body text-body-md ${tone} ${className}`}>{children}</div>;
}

export function EmptyState({ icon = 'inbox', title, children, className = '' }) {
  return (
    <div className={`flex flex-col items-center justify-center gap-2 rounded border border-dashed border-dark-outline-variant bg-dark-surface-container-lowest px-5 py-9 text-center ${className}`}>
      <Icon name={icon} className="text-[32px] text-dark-on-surface-variant" />
      {title && <strong className="font-title text-title-md text-dark-on-surface">{title}</strong>}
      {children && <p className="max-w-xl font-body text-body-md text-dark-on-surface-variant">{children}</p>}
    </div>
  );
}

export function LoadingState({ label = 'Loading…' }) {
  return (
    <div className="flex items-center justify-center gap-2 rounded border border-dark-outline-variant bg-dark-surface-container-lowest px-5 py-10 font-mono text-mono-sm text-dark-on-surface-variant">
      <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-accent" aria-hidden="true" />
      {label}
    </div>
  );
}
