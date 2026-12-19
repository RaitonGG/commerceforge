import { Component, Suspense, useEffect, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { get, setCsrf } from './lib/api';
import { SessionCtx, type Me } from './lib/session';
import { Shell } from './components/Shell';
import { PageLoading, ErrorState } from './components/ui';
import { AuthPage } from './pages/Auth';
import { page } from './lib/page';

const Dashboard = page(() => import('./pages/Dashboard'));
const Projects = page(() => import('./pages/Projects'));
const ProjectPage = page(() => import('./pages/project/ProjectPage'));
const DiscoverPage = page(() => import('./pages/Discover'));
const Assets = page(() => import('./pages/Assets'));
const Integrations = page(() => import('./pages/Integrations'));
const Settings = page(() => import('./pages/Settings'));
const Billing = page(() => import('./pages/Billing'));

export function App() {
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: () => get<Me>('/api/auth/me') });
  useEffect(() => { if (me.data?.csrf) setCsrf(me.data.csrf); }, [me.data?.csrf]);
  if (me.isLoading) return <div className="content"><PageLoading /></div>;
  if (me.error) return <div className="content"><ErrorState error={me.error} retry={() => me.refetch()} /></div>;
  const refresh = () => { qc.invalidateQueries(); };
  if (!me.data?.user) return <AuthPage setup={!!me.data?.setup} allowSignup={me.data?.allowSignup !== false} onDone={refresh} />;
  return (
    <SessionCtx.Provider value={{ me: me.data, refresh }}>
      <Shell>
        <RouteBoundary>
        <Suspense fallback={<PageLoading />}>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/projects" element={<Projects />} />
            <Route path="/projects/:id" element={<ProjectPage />} />
            <Route path="/projects/:id/:stage" element={<ProjectPage />} />
            <Route path="/discover" element={<DiscoverPage />} />
            <Route path="/assets" element={<Assets />} />
            <Route path="/integrations" element={<Integrations />} />
            <Route path="/integrations/tiktok" element={<Integrations />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/settings/:tab" element={<Settings />} />
            <Route path="/billing" element={<Billing />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
        </RouteBoundary>
      </Shell>
    </SessionCtx.Provider>
  );
}

/** Keeps the shell usable when one page throws, and resets when the user navigates away. */
function RouteBoundary({ children }: { children: ReactNode }) {
  const loc = useLocation();
  return <Boundary key={loc.pathname}>{children}</Boundary>;
}

class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error(error); }
  render() {
    if (this.state.error) return <ErrorState error={new Error('This page hit an unexpected problem. Your data is safe; reload to try again.')} retry={() => window.location.reload()} />;
    return this.props.children;
  }
}
