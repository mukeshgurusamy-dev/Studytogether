import { useEffect, useRef } from 'react';
import { MonitorOff } from 'lucide-react';

interface ScreenShareSurfaceProps {
  stream: MediaStream | null;
  isCreator: boolean;
  onStopShare?: () => void;
}

export default function ScreenShareSurface({
  stream,
  isCreator,
  onStopShare,
}: ScreenShareSurfaceProps) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (videoRef.current && stream) {
      videoRef.current.srcObject = stream;
    }
  }, [stream]);

  return (
    <div className="relative flex h-full min-h-[320px] flex-col items-center justify-center rounded-xl border border-[#E2DFD7] bg-[#18181B] p-2 text-white">
      <div className="absolute left-3 top-3 z-10 flex items-center gap-2 rounded-full bg-black/70 px-3 py-1 text-[11px] font-semibold">
        <span className="h-2 w-2 rounded-full bg-red-500" />
        LIVE SCREEN SHARE (View-only)
      </div>

      {isCreator && onStopShare && (
        <button
          onClick={onStopShare}
          className="absolute right-3 top-3 z-10 inline-flex items-center gap-1 rounded-md bg-[#B91C1C] px-2.5 py-1 text-xs font-medium text-white hover:bg-red-800"
        >
          <MonitorOff className="h-3.5 w-3.5" /> Stop sharing
        </button>
      )}

      {stream ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          controls={!isCreator}
          muted={isCreator}
          className="max-h-[420px] w-full rounded object-contain"
        />
      ) : (
        <p className="text-xs text-zinc-400">Connecting to presenter&apos;s screen...</p>
      )}
    </div>
  );
}
