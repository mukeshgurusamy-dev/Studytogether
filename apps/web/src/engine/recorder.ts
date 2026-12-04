import { ROOM_LIMITS } from '@studytogether/shared';

const SEGMENT_MS = 30_000;

function pickSupportedMimeType(): string {
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4',
  ];
  return candidates.find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
}

export class SessionRecorder {
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private chunkIndex = 0;
  private active = false;
  private segmentTimer: number | undefined;
  private maxTimer: number | undefined;

  constructor(
    private roomId: string,
    private onStatusChange: (recording: boolean) => void,
    private onError: (msg: string) => void
  ) {}

  async start() {
    if (this.active) return;
    try {
      this.stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: true,
      });
    } catch {
      this.onError('Recording permission was cancelled or is unsupported.');
      return;
    }

    this.active = true;
    this.chunkIndex = 0;
    this.onStatusChange(true);

    this.stream.getVideoTracks()[0].onended = () => this.stop();
    this.maxTimer = window.setTimeout(
      () => this.stop(),
      ROOM_LIMITS.MAX_RECORDING_MINUTES * 60_000
    );

    this.startSegment();
  }

  private startSegment() {
    if (!this.active || !this.stream) return;
    const mimeType = pickSupportedMimeType();
    const recorder = mimeType
      ? new MediaRecorder(this.stream, { mimeType })
      : new MediaRecorder(this.stream);
    this.recorder = recorder;

    const parts: Blob[] = [];
    const startedAt = Date.now();
    const currentIdx = this.chunkIndex++;

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) parts.push(ev.data);
    };

    recorder.onstop = async () => {
      if (parts.length > 0) {
        const blob = new Blob(parts, { type: mimeType || 'video/webm' });
        await this.uploadSegment(currentIdx, blob, Date.now() - startedAt);
      }
      if (this.active) {
        this.startSegment();
      }
    };

    recorder.start();
    this.segmentTimer = window.setTimeout(() => {
      if (recorder.state === 'recording') recorder.stop();
    }, SEGMENT_MS);
  }

  private async uploadSegment(chunkIndex: number, blob: Blob, durationMs: number) {
    try {
      const upRes = await fetch(
        `/api/rooms/${this.roomId}/media?kind=recording_chunk&filename=part-${chunkIndex}.webm`,
        {
          method: 'PUT',
          credentials: 'include',
          headers: { 'Content-Type': blob.type || 'video/webm' },
          body: blob,
        }
      );
      if (!upRes.ok) return;
      const { r2Key } = await upRes.json();

      await fetch(`/api/rooms/${this.roomId}/recording-chunks`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chunkIndex, r2Key, durationMs }),
      });
    } catch {
      // Keep session running even if one chunk upload fails
    }
  }

  stop() {
    if (!this.active) return;
    this.active = false;
    if (this.segmentTimer) clearTimeout(this.segmentTimer);
    if (this.maxTimer) clearTimeout(this.maxTimer);
    if (this.recorder && this.recorder.state === 'recording') {
      this.recorder.stop();
    }
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.onStatusChange(false);
  }
}
