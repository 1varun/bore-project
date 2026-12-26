import React, { useEffect, useRef, useState } from 'react';
import { Icon, StatusPill, buttonSecondary } from './ui';
import CopilotPanel from './CopilotPanel';
import { isPrivilegedAdmin } from '../lib/privilegedAdmin';

export const VIEWER_HIDDEN_PAGES = new Set(['modbus', 'outflow', 'well', 'assistantadmin', 'serverhealth']);

const NAV_GROUPS = [
  {
    label: 'Monitoring',
    items: [
      { id: 'overview', label: 'Overview', icon: 'dashboard' },
      { id: 'trends', label: 'Parameters Trends', icon: 'show_chart' },
      { id: 'energy', label: 'Energy Dashboard', icon: 'bolt' },
      { id: 'hydraulics', label: 'Live Hydraulics', icon: 'water_drop' },
      { id: 'camera', label: 'Camera Feed', icon: 'videocam' },
      { id: 'network', label: 'HMI Network Status', icon: 'lan' },
      { id: 'cms', label: 'CMS Monitoring', icon: 'troubleshoot' },
      { id: 'alarms', label: 'Alarm Centre', icon: 'notification_important' },
    ],
  },
  {
    label: 'Engineering',
    items: [
      { id: 'sensorfinder', label: '3D Sensor Finder', icon: 'view_in_ar' },
      { id: 'assistant', label: 'RigAI Assistant', icon: 'menu_book' },
      { id: 'sequence', label: 'Sequence Troubleshooting', icon: 'account_tree' },
      { id: 'setup', label: 'Setup Data Tracker', icon: 'history' },
      { id: 'runhours', label: 'Run Hours', icon: 'timer' },
      { id: 'drilling', label: 'Drilling Analytics', icon: 'insights' },
    ],
  },
  {
    label: 'Telemetry',
    items: [
      { id: 'modbus', label: 'Modbus Ingest', icon: 'sensors' },
      { id: 'outflow', label: 'Modbus/WITSML Egress', icon: 'output' },
    ],
  },
  {
    label: 'System',
    items: [
      { id: 'well', label: 'Well Session', icon: 'play_circle' },
      { id: 'serverhealth', label: 'Project Server Health', icon: 'monitor_heart' },
      { id: 'assistantadmin', label: 'Rig AI Assistant Admin', icon: 'admin_panel_settings', privilegedAdminOnly: true },
      { id: 'bugreports', label: 'Bug Reports', icon: 'bug_report' },
      { id: 'profile', label: 'Profile', icon: 'person' },
    ],
  },
];

export const PAGE_TITLES = {
  overview: 'Rig Overview',
  sensorfinder: '3D Sensor Finder',
  trends: 'Parameters Trends',
  setup: 'Setup Data Tracker',
  modbus: 'Modbus Ingest',
  outflow: 'Modbus/WITSML Egress',
  drilling: 'Drilling Analytics',
  sequence: 'Sequence Troubleshooting',
  runhours: 'Run Hours',
  hydraulics: 'Live Hydraulics',
  well: 'Well Session',
  energy: 'Energy Dashboard',
  camera: 'Camera Feed',
  cms: 'CMS Monitoring',
  network: 'HMI Network Status',
  alarms: 'Alarm Centre',
  serverhealth: 'Project Server Health',
  operations: 'Rig Operations',
  assistant: 'RigAI Assistant',
  assistantadmin: 'Rig AI Assistant Admin',
  bugreports: 'Bug Reports',
  profile: 'Profile & Access',
};

function activeWellLabel(appState) {
  const active = appState.activeSession;
  if (!active) return 'No active well';
  return active.well_name || `Well ${active.well_id ?? active.id ?? ''}`;
}

function computeDashboardScale() {
  if (typeof window === 'undefined') return 1;
  const stepped = Math.floor((window.innerHeight / 1055) * 20) / 20;
  return Math.max(1, Math.min(2.2, stepped));
}

export default function Shell({ page, onPageChange, user, onLogin, live, appState, children }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [uiScale, setUiScale] = useState(computeDashboardScale);
  const [collapsed, setCollapsed] = useState(false);
  const [clock, setClock] = useState(() => new Date());
  const previousPage = useRef(page);
  const sidebarHovered = useRef(false);
  const dashboardTitle = appState.dashboardTitle || 'Bore.Project';

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const applyScale = () => {
      const nextScale = computeDashboardScale();
      const nextViewportHeight = `${window.innerHeight / nextScale}px`;
      document.documentElement.style.setProperty('--ui-viewport-height', nextViewportHeight);
      document.documentElement.style.setProperty('--ui-scale', String(nextScale));
      setUiScale(nextScale);
    };
    applyScale();
    window.addEventListener('resize', applyScale);
    return () => window.removeEventListener('resize', applyScale);
  }, []);

  useEffect(() => {
    const pageChanged = previousPage.current !== page;
    previousPage.current = page;
    if (pageChanged) {
      setSidebarOpen(false);
      if (!sidebarHovered.current) setCollapsed(true);
    }
  }, [page]);

  useEffect(() => {
    if (collapsed) return undefined;
    const timer = window.setTimeout(() => {
      if (!sidebarHovered.current) setCollapsed(true);
    }, 20000);
    return () => window.clearTimeout(timer);
  }, [collapsed]);

  useEffect(() => {
    if (!sidebarOpen) return undefined;
    const timer = window.setTimeout(() => setSidebarOpen(false), 20000);
    return () => window.clearTimeout(timer);
  }, [sidebarOpen]);

  const isPrivilegedAdminUser = isPrivilegedAdmin(user);
  const groups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => {
      if (!user) return item.id === 'overview';
      if (user.role === 'viewer' && VIEWER_HIDDEN_PAGES.has(item.id)) return false;
      if (item.adminOnly && user.role !== 'admin') return false;
      if (item.privilegedAdminOnly && !isPrivilegedAdminUser) return false;
      return true;
    }),
  })).filter((group) => group.items.length > 0);

  return (
    <div
      className={`cyber-shell flex min-h-screen flex-col bg-dark-surface font-body text-dark-on-surface selection:bg-dark-primary selection:text-dark-on-primary ${page === 'sensorfinder' ? 'is-sensorfinder-shell' : ''}`}
      style={{
        zoom: uiScale,
        minHeight: `var(--ui-viewport-height, ${typeof window !== 'undefined' ? `${window.innerHeight / uiScale}px` : '100vh'})`,
      }}
    >
      <header className="app-header cyber-header relative flex flex-wrap items-center justify-between gap-4 border-b border-dark-outline-variant bg-dark-surface-container-lowest px-4 py-3 lg:px-6">
        <div className="flex min-w-0 shrink-0 items-center gap-3">
          <button
            type="button"
            aria-label="Open navigation"
            onClick={() => setSidebarOpen(true)}
            className="inline-flex items-center justify-center rounded border border-dark-outline-variant bg-dark-surface-container-low p-2 text-dark-on-surface hover:bg-dark-surface-container lg:hidden"
          >
            <Icon name="menu" />
          </button>
          <div className="flex min-w-0 items-center gap-3">
            <img
              src="/logo.png"
              alt=""
              aria-hidden="true"
              className="h-9 w-9 shrink-0 rounded border border-dark-outline-variant object-cover"
            />
            <div className="flex min-w-0 items-baseline gap-2">
              <div className="truncate font-headline text-headline-md tracking-tight text-dark-on-surface">{dashboardTitle}</div>
              <div className="truncate font-mono text-mono-sm text-dark-on-surface-variant">{activeWellLabel(appState)}</div>
            </div>
          </div>
        </div>

        <div className="flex flex-col items-center text-center lg:absolute lg:left-1/2 lg:-translate-x-1/2">
          <h1 className="text-center font-headline text-headline-lg tracking-tight text-dark-on-surface">{PAGE_TITLES[page] || 'Rig Overview'}</h1>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 lg:gap-3">
          <StatusPill kind={live.connected ? 'good' : 'bad'} className="hidden sm:inline-flex">
            {live.connected ? 'Live' : 'Offline'}
          </StatusPill>
          {user ? (
            <>
              <button
                type="button"
                onClick={() => setCopilotOpen(true)}
                title="Open RigAI"
                aria-label="Open RigAI"
                className="copilot-toggle inline-flex items-center gap-2 rounded border border-dark-outline-variant bg-dark-surface-container-low px-3 py-2 font-body text-label-lg text-dark-on-surface transition-colors duration-state-change hover:bg-dark-surface-container-high"
              >
                <Icon name="auto_awesome" />
                <span className="hidden max-w-[8rem] truncate sm:inline">RigAI</span>
              </button>
              <button
                type="button"
                onClick={() => onPageChange('profile')}
                title="Open profile"
                className="inline-flex items-center gap-2 rounded border border-dark-outline-variant bg-dark-surface-container-low px-3 py-2 font-body text-label-lg text-dark-on-surface transition-colors duration-state-change hover:bg-dark-surface-container-high"
              >
                <Icon name="account_circle" />
                <span className="hidden max-w-[12rem] truncate sm:inline">{user.full_name || user.user_id}</span>
              </button>
            </>
          ) : (
            <button type="button" onClick={onLogin} className={buttonSecondary}>
              <Icon name="account_circle" />
              <span>Sign in</span>
            </button>
          )}
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {sidebarOpen && (
          <button
            type="button"
            aria-label="Close navigation"
            onClick={() => setSidebarOpen(false)}
            className="fixed inset-0 z-30 bg-dark-surface-container-lowest/80 lg:hidden"
          />
        )}
        <aside
          className={`app-sidebar cyber-sidebar fixed inset-y-0 left-0 z-40 flex w-64 shrink-0 flex-col justify-between border-r border-dark-outline-variant bg-dark-surface-container-lowest transition-transform duration-surface-enter ease-surface-enter ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'} lg:static lg:translate-x-0 ${collapsed ? 'is-collapsed lg:w-[72px]' : 'lg:w-64'}`}
          onMouseEnter={() => {
            sidebarHovered.current = true;
            setCollapsed(false);
          }}
          onMouseLeave={() => {
            sidebarHovered.current = false;
            setCollapsed(true);
          }}
        >
          <div className="flex flex-col gap-5 p-4">
            <nav aria-label="Primary navigation" className="flex flex-col gap-5">
              {groups.map((group, groupIndex) => (
                <div className="flex flex-col gap-1" key={group.label}>
                  <div className={`flex items-center justify-between gap-2 pb-1 ${collapsed ? 'lg:justify-center' : ''}`}>
                    <div className={`sidebar-group-title px-2.5 font-body text-label-sm font-semibold uppercase tracking-wider text-dark-on-surface-variant ${collapsed ? 'lg:hidden' : ''}`}>
                      {group.label}
                    </div>
                    <div className={`flex items-center gap-1 ${collapsed ? 'lg:mx-auto' : 'ml-auto'}`}>
                      {groupIndex === 0 && (
                        <button
                          type="button"
                          aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'}
                          aria-expanded={!collapsed}
                          onClick={() => setCollapsed((value) => !value)}
                          className="hidden items-center justify-center rounded border border-dark-outline bg-dark-surface-container-high p-1 text-dark-on-surface transition-colors duration-state-change hover:border-dark-primary hover:bg-dark-surface-container-highest lg:inline-flex"
                        >
                          <Icon name={collapsed ? 'chevron_right' : 'chevron_left'} />
                        </button>
                      )}
                      {groupIndex === 0 && (
                        <button
                          type="button"
                          aria-label="Close navigation"
                          onClick={() => setSidebarOpen(false)}
                          className="inline-flex items-center justify-center rounded p-1 text-dark-on-surface-variant hover:bg-dark-surface-container hover:text-dark-on-surface lg:hidden"
                        >
                          <Icon name="close" />
                        </button>
                      )}
                    </div>
                  </div>
                  {group.items.map((item) => {
                    const active = page === item.id;
                    const itemClass = `flex items-center gap-2.5 rounded px-2.5 py-2 font-body text-label-lg transition-colors duration-state-change ${active ? 'cyber-nav-active bg-dark-surface-container-high text-dark-on-surface' : 'text-dark-on-surface-variant hover:bg-dark-surface-container hover:text-dark-on-surface'} ${collapsed ? 'lg:justify-center' : ''}`;
                    if (item.href) {
                      return (
                        <a
                          key={item.id}
                          href={item.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={`${item.label} (opens in a new tab)`}
                          onClick={() => {
                            setSidebarOpen(false);
                            setCollapsed(true);
                          }}
                          className={itemClass}
                        >
                          <Icon name={item.icon} />
                          <span className={`truncate ${collapsed ? 'lg:hidden' : ''}`}>{item.label}</span>
                          <span className={`material-symbols-outlined ml-auto shrink-0 text-[15px] opacity-70 ${collapsed ? 'lg:hidden' : ''}`} aria-hidden="true">open_in_new</span>
                        </a>
                      );
                    }
                    return (
                      <button
                        type="button"
                        key={item.id}
                        title={item.label}
                        onClick={() => {
                          setSidebarOpen(false);
                          setCollapsed(true);
                          onPageChange(item.id);
                        }}
                        className={itemClass}
                      >
                        <Icon name={item.icon} />
                        <span className={`truncate ${collapsed ? 'lg:hidden' : ''}`}>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </nav>
          </div>

          <div className={`border-t border-dark-outline-variant p-4 ${collapsed ? 'lg:px-2' : ''}`}>
            <div className="flex items-center gap-2 font-mono text-mono-sm text-dark-on-surface-variant">
              <Icon name="schedule" />
              <span className={collapsed ? 'lg:hidden' : ''}>UTC</span>
              <span className={`ml-auto tabular-nums text-dark-on-surface ${collapsed ? 'lg:hidden' : ''}`}>
                {clock.toLocaleTimeString('en-GB', { timeZone: 'UTC', hour12: false })}
              </span>
            </div>
            <div className={`mt-3 flex items-center justify-between gap-2 font-mono text-mono-sm text-dark-on-surface-variant ${collapsed ? 'lg:hidden' : ''}`}>
              <span>{dashboardTitle}</span>
              <span>{appState.tags?.length ? `${appState.tags.length.toLocaleString()} tags` : 'no tags'}</span>
            </div>
          </div>
        </aside>

        <main className={`flex min-w-0 flex-1 flex-col gap-4 p-4 lg:p-5 ${page === 'hydraulics' ? 'is-hydraulics' : ''} ${page === 'sensorfinder' ? 'is-sensorfinder' : ''}`}>{children}</main>
      </div>
      <CopilotPanel open={copilotOpen} onClose={() => setCopilotOpen(false)} user={user} onLogin={onLogin} />
    </div>
  );
}
