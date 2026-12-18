import { BrowserRouter, Outlet, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/layout/AppShell';
import { ErrorState, PageSkeleton } from './components/ui/StateBlock';
import { DatasetProvider, useDataset } from './context/DatasetContext';
import { FiltersProvider } from './context/FiltersContext';
import { DataQualityPage } from './pages/DataQualityPage';
import { ExplorerPage } from './pages/ExplorerPage';
import { ImportPage } from './pages/ImportPage';
import { InsightsPage } from './pages/InsightsPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { OverviewPage } from './pages/OverviewPage';
import { ProductsPage } from './pages/ProductsPage';
import { SalesAnalyticsPage } from './pages/SalesAnalyticsPage';

/**
 * Filtered views share the period/category/product filter state. Keying the
 * provider by dataset version remounts it with fresh defaults whenever the
 * active dataset is imported, sampled or restored.
 */
function FilteredLayout() {
  const { meta, version, loading, error, refresh } = useDataset();
  if (loading && !meta) {
    return (
      <div className="pt-1">
        <PageSkeleton label="Loading workspace" />
      </div>
    );
  }
  if (error && !meta) {
    return (
      <div className="pt-4">
        <ErrorState title="Cannot reach the NEXUS API" message={error} onRetry={refresh} />
      </div>
    );
  }
  if (!meta) {
    return (
      <div className="pt-4">
        <ErrorState
          title="No dataset metadata"
          message="The API responded without dataset metadata. Retry, or check the backend logs."
          onRetry={refresh}
        />
      </div>
    );
  }
  return (
    <FiltersProvider key={version} meta={meta}>
      <Outlet />
    </FiltersProvider>
  );
}

function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route element={<FilteredLayout />}>
          <Route index element={<OverviewPage />} />
          <Route path="analytics" element={<SalesAnalyticsPage />} />
          <Route path="products" element={<ProductsPage />} />
          <Route path="insights" element={<InsightsPage />} />
          <Route path="explorer" element={<ExplorerPage />} />
        </Route>
        <Route path="quality" element={<DataQualityPage />} />
        <Route path="import" element={<ImportPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

function App() {
  return (
    <DatasetProvider>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </DatasetProvider>
  );
}

export default App;
