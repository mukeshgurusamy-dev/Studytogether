import { useEffect, useRef } from 'react';
import { HelpCircle } from 'lucide-react';

interface VideoSurfaceProps {
  url: string;
  isCreator: boolean;
  syncState?: { isPlaying: boolean; currentTime: number };
  onSyncChange: (isPlaying: boolean, currentTime: number) => void;
  onAskAtTimestamp: (seconds: number) => void;
}

export default function VideoSurface({
  url,
  isCreator,
  syncState,
  onSyncChange,
  onAskAtTimestamp,
}: VideoSurfaceProps) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || isCreator || !syncState) return;
    if (Math.abs(el.currentTime - syncState.currentTime) > 0.75) {
      el.currentTime = syncState.currentTime;
    }
    if (syncState.isPlaying && el.paused) {
      el.play().catch(() => {});
    } else if (!syncState.isPlaying && !el.paused) {
      el.pause();
    }
  }, [syncState, isCreator]);

  return (
    <div className="flex h-full flex-col justify-between bg-[#18181B] p-3 text-white">
      <video
        ref={videoRef}
        src={url}
        controls={isCreator}
        playsInline
        onPlay={(e) => isCreator && onSyncChange(true, e.currentTarget.currentTime)}
        onPause={(e) => isCreator && onSyncChange(false, e.currentTarget.currentTime)}
        onSeeked={(e) => isCreator && onSyncChange(!e.currentTarget.paused, e.currentTarget.currentTime)}
        className="max-h-[420px] w-full rounded bg-black"
      />
      <div className="mt-2.5 flex items-center justify-between text-xs">
        <span className="text-zinc-400">
          {isCreator ? 'You control playback for the room' : 'Synchronized playback (view-only)'}
        </span>
        <button
          onClick={() => onAskAtTimestamp(Math.floor(videoRef.current?.currentTime ?? 0))}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#2563EB] px-3 py-1 font-medium text-white hover:bg-[#1D4ED8]"
        >
          <HelpCircle className="h-3.5 w-3.5" /> Ask at current time
        </button>
      </div>
    </div>
  );
}
