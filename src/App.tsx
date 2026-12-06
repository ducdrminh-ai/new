import { AppShell } from '@/components/layout/AppShell';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { AppProvider } from '@/context/AppContext';

export function App() {
  return (
    <ErrorBoundary
      scope="Application"
      secondaryActionLabel="Reload Window"
      onSecondaryAction={() => window.location.reload()}
    >
      <AppProvider>
        <AppShell />
      </AppProvider>
    </ErrorBoundary>
  );
}

export default App;
