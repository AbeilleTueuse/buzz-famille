import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';

const HomePage = lazy(() =>
  import('./pages/HomePage').then((mod) => ({ default: mod.HomePage })),
);
const TvPage = lazy(() => import('./pages/TvPage').then((mod) => ({ default: mod.TvPage })));
const PlayPage = lazy(() =>
  import('./pages/PlayPage').then((mod) => ({ default: mod.PlayPage })),
);
const AdminPage = lazy(() =>
  import('./pages/AdminPage').then((mod) => ({ default: mod.AdminPage })),
);

function RouteLoadingFallback() {
  return (
    <div className="flex h-screen w-screen items-center justify-center bg-buzz-navy text-xl font-black text-buzz-yellow">
      Chargement du plateau…
    </div>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<RouteLoadingFallback />}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/tv" element={<TvPage />} />
          <Route path="/play" element={<PlayPage />} />
          <Route path="/admin" element={<AdminPage />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
