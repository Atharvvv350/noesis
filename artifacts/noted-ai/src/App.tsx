import { Suspense, lazy } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Route, Switch, Router as WouterRouter } from 'wouter';
import { setBaseUrl } from '@workspace/api-client-react';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AppErrorBoundary } from '@/components/error-boundary';
import { ProtectedRoute } from '@/components/protected-route';
import { initAuthFetch } from '@/lib/auth-fetch';
import { initTheme } from '@/lib/preferences';

const Dashboard = lazy(() => import('@/pages/dashboard'));
const Login = lazy(() => import('@/pages/login'));
const NotFound = lazy(() => import('@/pages/not-found'));
const NotebookWorkspace = lazy(() => import('@/pages/notebook'));
const Settings = lazy(() => import('@/pages/settings'));

function RouteLoadingFallback() {
  return (
    <div
      role="status"
      aria-label="Loading page"
      className="min-h-[100dvh] w-full flex items-center justify-center bg-background"
    >
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" aria-hidden="true" />
      <span className="sr-only">Loading page...</span>
    </div>
  );
}

const queryClient = new QueryClient();

setBaseUrl(import.meta.env.VITE_API_BASE_URL ?? null);
initAuthFetch();
initTheme();

function ProtectedDashboard() {
  return (
    <ProtectedRoute>
      <Dashboard />
    </ProtectedRoute>
  );
}

function ProtectedSettings() {
  return (
    <ProtectedRoute>
      <Settings />
    </ProtectedRoute>
  );
}

function ProtectedNotebook() {
  return (
    <ProtectedRoute>
      <NotebookWorkspace />
    </ProtectedRoute>
  );
}

function Router() {
  return (
    <Suspense fallback={<RouteLoadingFallback />}>
      <Switch>
        <Route path="/" component={Login} />
        <Route path="/login" component={Login} />
        <Route path="/dashboard" component={ProtectedDashboard} />
        <Route path="/settings" component={ProtectedSettings} />
        <Route path="/notebook/:notebookId" component={ProtectedNotebook} />
        <Route component={NotFound} />
      </Switch>
    </Suspense>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <AppErrorBoundary>
          <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
            <Router />
          </WouterRouter>
        </AppErrorBoundary>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
