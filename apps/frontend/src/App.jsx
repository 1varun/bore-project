import React, { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import {
  api,
  authToken,
  clearAuthToken,
  listFrom,
  responseData,
} from './api';
import useLiveData from './hooks/useLiveData';
import Shell, { VIEWER_HIDDEN_PAGES } from './components/Shell';
import { isPrivilegedAdmin } from './lib/privilegedAdmin';
import LoginModal from './components/LoginModal';
import OverviewPage from './components/OverviewPage';
import SetupChangeLogPage from './components/SetupChangeLogPage';
import WellSessionPage from './components/WellSessionPage';
import MonitoringModulePage from './components/MonitoringModulePage';
import EnergyDashboardPage from './components/EnergyDashboardPage';
import OperationsPage from './components/OperationsPage';
import NetworkHealthPage from './components/NetworkHealthPage';
import CameraPage from './components/CameraPage';
import ProjectServerHealthPage from './components/ProjectServerHealthPage';
import RunHoursPage from './components/RunHoursPage';
import SequenceTroubleshootingPage from './components/SequenceTroubleshootingPage';
import EngineeringModulePage from './components/EngineeringModulePage';
import ModbusIngestPage from './components/ModbusIngestPage';
import ModbusWitsmlEgressPage from './components/ModbusWitsmlEgressPage';
import ProfilePage from './components/ProfilePage';
import BugReportsPage from './components/BugReportsPage';
import { LoadingState } from './components/ui';

const TrendsPage = lazy(() => import('./components/TrendsPage'));
const HydraulicsPage = lazy(() => import('./components/HydraulicsPage'));
const SensorFinderPage = lazy(() => import('./components/SensorFinderPage'));
const ManualAssistantPage = lazy(() => import('./components/ManualAssistantPage'));
const ManualAdminPage = lazy(() => import('./components/ManualAdminPage'));

const INITIAL_STATE = {
  wells: [],
  tags: [],
  tagsLoaded: false,
  status: null,
  health: null,
  dashboardTitle: 'Bore.Project',
  activeSession: null,
  apiError: '',
  tagsError: '',
  wellsError: '',
  refreshError: '',
  healthError: '',
};

function App() {
  const live = useLiveData();
  const [activePage, setActivePage] = useState('overview');
  const [user, setUser] = useState(null);
  const [showLogin, setShowLogin] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);
  const [state, setState] = useState(INITIAL_STATE);

  useEffect(() => {
    const expire = () => {
      setUser(null);
      setActivePage('overview');
      setShowLogin(false);
    };
    window.addEventListener('boreline-auth-expired', expire);
    if (authToken()) {
      api('/api/auth/me')
        .then((result) => setUser(responseData(result)))
        .catch(() => clearAuthToken())
        .finally(() => setAuthChecked(true));
    } else {
      setAuthChecked(true);
    }
    return () => window.removeEventListener('boreline-auth-expired', expire);
  }, []);

  const refresh = useCallback(async () => {
    if (!user) {
      const [overviewResult, healthResult, settingsResult] = await Promise.allSettled([
        api('/api/public/overview'),
        api('/api/health'),
        api('/api/public/settings'),
      ]);
      setState((current) => {
        const next = { ...current };
        if (overviewResult.status === 'fulfilled') {
          const payload = responseData(overviewResult.value);
          next.tags = Array.isArray(payload?.tags) ? payload.tags : [];
          next.tagsLoaded = true;
          next.tagsError = '';
          next.activeSession = payload?.active_session || null;
          next.status = { running: Boolean(payload?.active_session), active_session: payload?.active_session || null };
          next.apiError = '';
        } else {
          next.tagsLoaded = true;
          next.tagsError = overviewResult.reason.message;
          next.apiError = overviewResult.reason.message;
        }
        if (healthResult.status === 'fulfilled') {
          next.health = healthResult.value;
          next.healthError = '';
        } else {
          next.healthError = healthResult.reason.message;
        }
        if (settingsResult.status === 'fulfilled') {
          const settings = responseData(settingsResult.value);
          next.dashboardTitle = settings?.dashboard_title || current.dashboardTitle || 'Bore.Project';
        }
        return next;
      });
      return;
    }

    const paths = [
      ['status', '/api/ingestion/status'],
      ['tags', '/api/tags/configured'],
      ['wells', '/api/wells'],
      ['health', '/api/health'],
      ['settings', '/api/public/settings'],
    ];
    const results = await Promise.allSettled(paths.map(([, path]) => api(path)));
    setState((current) => {
      const next = { ...current };
      results.forEach((result, index) => {
        const [key] = paths[index];
        if (result.status === 'rejected') {
          if (key === 'tags') {
            next.tagsError = result.reason.message;
            next.tagsLoaded = true;
          } else if (key === 'wells') next.wellsError = result.reason.message;
          else if (key === 'health') next.healthError = result.reason.message;
          else if (key === 'status') next.refreshError = result.reason.message;
          return;
        }
        const payload = responseData(result.value);
        if (key === 'tags') {
          next.tags = listFrom(result.value);
          next.tagsError = '';
          next.tagsLoaded = true;
        } else if (key === 'wells') {
          next.wells = listFrom(result.value);
          next.wellsError = '';
        } else if (key === 'status') {
          next.status = payload;
          next.refreshError = '';
          next.apiError = '';
        } else if (key === 'health') {
          next.health = result.value;
          next.healthError = '';
        } else if (key === 'settings') {
          next.dashboardTitle = payload?.dashboard_title || next.dashboardTitle || 'Bore.Project';
        }
      });
      next.activeSession = next.status?.active_session || null;
      return next;
    });
  }, [user]);

  useEffect(() => {
    if (!authChecked) return undefined;
    refresh();
    const timer = window.setInterval(refresh, 30000);
    return () => window.clearInterval(timer);
  }, [refresh, authChecked]);

  const appState = useMemo(() => ({ ...state, refresh }), [state, refresh]);

  useEffect(() => {
    document.title = `${state.dashboardTitle || 'Bore.Project'} | Rig Dashboard`;
  }, [state.dashboardTitle]);
  const isPrivilegedAdminUser = isPrivilegedAdmin(user);
  const effectivePage = !user
    ? 'overview'
    : (user.role === 'viewer' && VIEWER_HIDDEN_PAGES.has(activePage)
      ? 'overview'
      : (activePage === 'assistantadmin' && !isPrivilegedAdminUser ? 'overview' : activePage));

  const handlePageChange = useCallback((page) => {
    if (!user && page !== 'overview') {
      setShowLogin(true);
      return;
    }
    if (user?.role === 'viewer' && VIEWER_HIDDEN_PAGES.has(page)) return;
    if (page === 'assistantadmin' && !isPrivilegedAdminUser) return;
    setActivePage(page);
  }, [user, isPrivilegedAdminUser]);

  const logout = async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch {
      // Local logout still clears the session token.
    }
    clearAuthToken();
    setActivePage('overview');
    setUser(null);
    setState((current) => ({
      ...current,
      wells: [],
      status: null,
      activeSession: null,
    }));
  };

  if (!authChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-dark-surface p-4 font-body text-dark-on-surface">
        <div className="w-full max-w-md">
          <LoadingState label="Loading secure session…" />
        </div>
      </div>
    );
  }

  const pageContent = (() => {
    if (effectivePage === 'overview') {
      return (
        <OverviewPage
          appState={appState}
          live={live}
          user={user}
          onLogin={() => setShowLogin(true)}
          onPageChange={handlePageChange}
        />
      );
    }
    if (effectivePage === 'trends') {
      return (
        <Suspense fallback={<LoadingState label="Loading trends module…" />}>
          <TrendsPage appState={appState} live={live} user={user} onLogin={() => setShowLogin(true)} />
        </Suspense>
      );
    }
    if (effectivePage === 'assistant') {
      return (
        <Suspense fallback={<LoadingState label="Loading Rig AI Assistant…" />}>
          <ManualAssistantPage user={user} />
        </Suspense>
      );
    }
    if (effectivePage === 'assistantadmin' && isPrivilegedAdminUser) {
      return (
        <Suspense fallback={<LoadingState label="Loading Rig AI Assistant admin…" />}>
          <ManualAdminPage user={user} />
        </Suspense>
      );
    }
    if (effectivePage === 'setup') {
      return <SetupChangeLogPage user={user} onLogin={() => setShowLogin(true)} />;
    }
    if (effectivePage === 'camera') {
      return <CameraPage user={user} />;
    }
    if (effectivePage === 'serverhealth') {
      return <ProjectServerHealthPage appState={appState} live={live} />;
    }
    if (effectivePage === 'network') {
      return <NetworkHealthPage />;
    }
    if (effectivePage === 'operations') {
      return <OperationsPage user={user} />;
    }
    if (effectivePage === 'energy') {
      return <EnergyDashboardPage />;
    }
    if (['cms', 'alarms'].includes(effectivePage)) {
      return <MonitoringModulePage page={effectivePage} />;
    }
    if (effectivePage === 'runhours') {
      return <RunHoursPage live={live} />;
    }
    if (effectivePage === 'sequence') {
      return <SequenceTroubleshootingPage live={live} />;
    }
    if (effectivePage === 'drilling') {
      return <EngineeringModulePage page={effectivePage} />;
    }
    if (effectivePage === 'modbus') {
      return <ModbusIngestPage />;
    }
    if (effectivePage === 'outflow') {
      return <ModbusWitsmlEgressPage />;
    }
    if (effectivePage === 'sensorfinder') {
      return (
        <Suspense fallback={<LoadingState label="Loading 3D Sensor Finder…" />}>
          <SensorFinderPage user={user} />
        </Suspense>
      );
    }
    if (effectivePage === 'hydraulics') {
      return (
        <Suspense fallback={<LoadingState label="Loading hydraulics module…" />}>
          <HydraulicsPage live={live} />
        </Suspense>
      );
    }
    if (effectivePage === 'well') {
      return <WellSessionPage appState={appState} user={user} />;
    }
    if (effectivePage === 'bugreports') {
      return <BugReportsPage user={user} />;
    }
    if (effectivePage === 'profile' && user) {
      return (
        <ProfilePage
          appState={appState}
          user={user}
          onUserChange={setUser}
          onLogout={logout}
          onDashboardTitleChange={(title) => setState((current) => ({ ...current, dashboardTitle: title }))}
        />
      );
    }
    return (
      <OverviewPage
        appState={appState}
        live={live}
        user={user}
        onLogin={() => setShowLogin(true)}
        onPageChange={handlePageChange}
      />
    );
  })();

  return (
    <>
      <Shell
        page={effectivePage}
        onPageChange={handlePageChange}
        user={user}
        onLogin={() => setShowLogin(true)}
        live={live}
        appState={appState}
      >
        {pageContent}
      </Shell>
      {showLogin && (
        <LoginModal
          onClose={() => setShowLogin(false)}
          onAuthenticated={(authenticated) => {
            setUser(authenticated);
            setShowLogin(false);
            setActivePage('overview');
          }}
        />
      )}
    </>
  );
}

export default App;
