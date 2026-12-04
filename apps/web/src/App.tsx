import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { useDeferredSwUpdate } from './lib/pwa';
import ExportPage from './pages/ExportPage';
import HomePage from './pages/HomePage';
import HubPage from './pages/HubPage';
import JoinRoomPage from './pages/JoinRoomPage';
import RoomPage from './pages/RoomPage';

export default function App() {
  const { needRefresh, applyUpdate } = useDeferredSwUpdate();

  return (
    <BrowserRouter>
      {needRefresh && (
        <div className="fixed bottom-4 right-4 z-50 flex items-center gap-3 rounded-lg border border-[#E2DFD7] bg-[#18181B] px-4 py-2.5 text-xs text-white shadow-lg">
          <span>A new version of StudyTogether is ready.</span>
          <button
            onClick={applyUpdate}
            className="rounded bg-[#2563EB] px-2.5 py-1 font-semibold text-white"
          >
            Update
          </button>
        </div>
      )}
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/hub" element={<HubPage />} />
        <Route path="/join/:roomId" element={<JoinRoomPage />} />
        <Route path="/room/:roomId" element={<RoomPage />} />
        <Route path="/export/:roomId" element={<ExportPage />} />
      </Routes>
    </BrowserRouter>
  );
}
