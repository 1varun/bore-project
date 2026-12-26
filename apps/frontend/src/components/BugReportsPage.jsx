import React, { useCallback, useEffect, useState } from 'react';
import { api, responseData } from '../api';
import {
  Alert,
  EmptyState,
  Field,
  Icon,
  LoadingState,
  Panel,
  StatusPill,
  buttonPrimary,
  buttonSecondary,
  inputClasses,
} from './ui';
import { formatDateTime } from '../lib/format';
import { isPrivilegedAdmin } from '../lib/privilegedAdmin';

export default function BugReportsPage({ user }) {
  const [reports, setReports] = useState([]);
  const [reporterName, setReporterName] = useState('');
  const [description, setDescription] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [closingId, setClosingId] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const canClose = isPrivilegedAdmin(user);
  const openCount = reports.filter((report) => report.status === 'open').length;
  const closedCount = reports.length - openCount;

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await api('/api/bug-reports');
      const data = responseData(result);
      setReports(Array.isArray(data?.items) ? data.items : []);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const submitReport = async (event) => {
    event.preventDefault();
    if (!reporterName.trim() || !description.trim()) return;
    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      const result = await api('/api/bug-reports', {
        method: 'POST',
        body: JSON.stringify({
          reporter_name: reporterName.trim(),
          description: description.trim(),
        }),
      });
      const created = responseData(result);
      if (created?.id) setReports((current) => [created, ...current]);
      setDescription('');
      setNotice('Bug report submitted. Thank you.');
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setSubmitting(false);
    }
  };

  const closeReport = async (report) => {
    if (!canClose || report.status !== 'open') return;
    setClosingId(report.id);
    setError('');
    setNotice('');
    try {
      const result = await api(`/api/bug-reports/${report.id}/close`, { method: 'POST' });
      const updated = responseData(result);
      setReports((current) => current.map((item) => (
        item.id === report.id ? { ...item, ...updated } : item
      )));
      setNotice(`Bug report #${report.id} marked as closed.`);
    } catch (closeError) {
      setError(closeError.message);
    } finally {
      setClosingId(null);
    }
  };

  return (
    <section className="flex flex-1 flex-col gap-4">
      {error && <Alert kind="error">{error}</Alert>}
      {notice && <Alert kind="success">{notice}</Alert>}

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
        <Panel className="flex flex-col gap-4 p-5 lg:col-span-5">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded border border-dark-outline bg-dark-surface-container-high text-dark-primary">
              <Icon name="bug_report" className="text-title-lg" />
            </span>
            <div>
              <p className="font-mono text-mono-sm uppercase tracking-wider text-dark-on-surface-variant">Report an issue</p>
              <h2 className="font-title text-title-lg text-dark-on-surface">Submit Bug Report</h2>
            </div>
          </div>

          <form className="flex flex-col gap-4" onSubmit={submitReport}>
            <Field label="Your name">
              <input
                className={inputClasses}
                required
                maxLength={120}
                value={reporterName}
                onChange={(event) => setReporterName(event.target.value)}
                placeholder="Enter your name"
              />
            </Field>
            <Field label="Bug description">
              <textarea
                className={`${inputClasses} min-h-[9rem] resize-y`}
                required
                maxLength={5000}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="Describe what happened, where it happened, and what you expected to see…"
              />
            </Field>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="font-mono text-mono-sm text-dark-on-surface-variant">New reports start as Open.</span>
              <button
                type="submit"
                className={buttonPrimary}
                disabled={submitting || !reporterName.trim() || !description.trim()}
              >
                <Icon name="send" />
                {submitting ? 'Submitting…' : 'Submit Bug Report'}
              </button>
            </div>
          </form>
        </Panel>

        <Panel className="flex min-w-0 flex-col gap-3 p-5 lg:col-span-7">
          <header className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-mono text-mono-sm uppercase tracking-wider text-dark-on-surface-variant">Issue tracker</p>
              <h2 className="font-title text-title-lg text-dark-on-surface">Previously Submitted Bug Reports</h2>
            </div>
            <div className="flex flex-wrap items-center gap-3 font-mono text-mono-sm">
              <span className="text-warning">Open {openCount}</span>
              <span className="text-success">Closed {closedCount}</span>
              <button type="button" className={buttonSecondary} onClick={loadReports} disabled={loading}>
                <Icon name="refresh" />
                Refresh
              </button>
            </div>
          </header>

          {canClose ? (
            <p className="font-mono text-mono-sm text-dark-on-surface-variant">You can close open reports as a privileged administrator.</p>
          ) : (
            <p className="font-mono text-mono-sm text-dark-on-surface-variant">Only the varun or aboveall administrator can close reports.</p>
          )}

          {loading ? (
            <LoadingState label="Loading bug reports…" />
          ) : reports.length === 0 ? (
            <EmptyState icon="bug_report" title="No bug reports yet">
              Use the form to submit the first bug report.
            </EmptyState>
          ) : (
            <div className="overflow-x-auto rounded border border-dark-outline-variant">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-dark-outline-variant bg-dark-surface-container">
                    {['ID', 'Reported By', 'Description', 'Submitted', 'Status', 'Action'].map((heading) => (
                      <th key={heading} scope="col" className="whitespace-nowrap px-3 py-2 font-body text-label-sm uppercase tracking-wider text-dark-on-surface-variant">
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-dark-outline-variant">
                  {reports.map((report) => (
                    <tr key={report.id} className="align-top hover:bg-dark-surface-container">
                      <td className="whitespace-nowrap px-3 py-3 font-mono text-mono-md tabular-nums text-dark-on-surface">#{report.id}</td>
                      <td className="px-3 py-3">
                        <div className="whitespace-nowrap font-body text-body-md text-dark-on-surface">{report.reporter_name}</div>
                        {report.submitted_by && (
                          <div className="mt-0.5 font-mono text-mono-sm text-dark-on-surface-variant">by {report.submitted_by}</div>
                        )}
                      </td>
                      <td className="max-w-[28rem] px-3 py-3">
                        <p className="whitespace-pre-wrap break-words font-body text-body-md text-dark-on-surface">{report.description}</p>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 font-mono text-mono-sm tabular-nums text-dark-on-surface-variant">
                        <div>{formatDateTime(report.created_at)}</div>
                        {report.closed_at && (
                          <div className="mt-0.5">Closed {formatDateTime(report.closed_at)}</div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <StatusPill kind={report.status === 'closed' ? 'good' : 'warn'}>
                          {report.status === 'closed' ? 'CLOSED' : 'OPEN'}
                        </StatusPill>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        {report.status === 'open' && canClose ? (
                          <button
                            type="button"
                            className={buttonSecondary}
                            onClick={() => closeReport(report)}
                            disabled={closingId === report.id}
                          >
                            <Icon name="task_alt" />
                            {closingId === report.id ? 'Closing…' : 'Mark Closed'}
                          </button>
                        ) : (
                          <span className="font-mono text-mono-sm text-dark-on-surface-variant">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </section>
  );
}
