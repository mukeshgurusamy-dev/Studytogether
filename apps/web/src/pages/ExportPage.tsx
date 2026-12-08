import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Archive, Download, FileText, Lock } from 'lucide-react';
import { api } from '../lib/api';
import {
  buildAnnotatedNotesPdf,
  buildFullZipPackage,
  type ExportSnapshot,
} from '../engine/export-builder';

export default function ExportPage() {
  const { roomId = '' } = useParams();
  const [snapshot, setSnapshot] = useState<ExportSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    api.api.rooms[':roomId'].export.$get({ param: { roomId } }).then(async (res: Response) => {
      if (!res.ok) {
        setError('You do not have access to this session export.');
        return;
      }
      setSnapshot((await res.json()) as ExportSnapshot);
    });
  }, [roomId]);

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadPdf = async () => {
    if (!snapshot) return;
    setBusy('pdf');
    try {
      const bytes = await buildAnnotatedNotesPdf(roomId, snapshot);
      triggerDownload(new Blob([bytes as BlobPart], { type: 'application/pdf' }), `${snapshot.roomTitle}-notes.pdf`);
    } finally {
      setBusy(null);
    }
  };

  const handleDownloadZip = async () => {
    if (!snapshot) return;
    setBusy('zip');
    try {
      const zipBlob = await buildFullZipPackage(roomId, snapshot);
      triggerDownload(zipBlob, `${snapshot.roomTitle}-package.zip`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F7F4] p-6 text-[#18181B]">
      <div className="mx-auto max-w-2xl rounded-xl border border-[#E2DFD7] bg-white p-6">
        <div className="flex items-center justify-between border-b border-[#E2DFD7] pb-4">
          <div>
            <p className="text-xs font-medium text-[#15803D]">Session Export Ready</p>
            <h1 className="font-display text-2xl font-bold">
              {snapshot?.roomTitle ?? 'Loading session...'}
            </h1>
          </div>
          <Link to="/hub" className="text-sm font-medium text-[#2563EB] hover:underline">
            Back to Hub
          </Link>
        </div>

        {error && <p className="mt-4 text-sm text-[#B91C1C]">{error}</p>}

        {snapshot && (
          <div className="mt-6 space-y-4">
            <div className="rounded-lg bg-[#F1EFEA] p-3.5 text-xs text-[#52525B]">
              Snapshot captured at sequence <strong>#{snapshot.snapshotSeq}</strong>. Download All
              packages everything cleanly: readable <strong>00-START-HERE.html</strong>, annotated
              PDFs &amp; whiteboard, {snapshot.documents.length} shared file(s)/images/videos,{' '}
              {snapshot.recordingChunks.length} screen-share recording segment(s) with audio,{' '}
              {snapshot.questions.length} Q&amp;A thread(s) with file attachments, and your private
              My Notes. Retained for 7 days.
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <button
                onClick={handleDownloadPdf}
                disabled={busy !== null}
                className="flex items-center justify-center gap-2 rounded-md border border-[#E2DFD7] bg-white py-3 text-sm font-semibold hover:bg-[#F8F7F4]"
              >
                <FileText className="h-4 w-4 text-[#2563EB]" />
                {busy === 'pdf' ? 'Building PDF...' : 'Download Annotated PDF + Q&A'}
              </button>

              <button
                onClick={handleDownloadZip}
                disabled={busy !== null}
                className="flex items-center justify-center gap-2 rounded-md bg-[#2563EB] py-3 text-sm font-semibold text-white hover:bg-[#1D4ED8]"
              >
                <Archive className="h-4 w-4" />
                {busy === 'zip' ? 'Packaging ZIP...' : 'Download All (ZIP)'}
              </button>
            </div>

            {snapshot.recordingChunks.length > 0 && (
              <div className="rounded-lg border border-[#E2DFD7] p-4">
                <h2 className="text-sm font-semibold flex items-center gap-2">
                  <Download className="h-4 w-4 text-[#2563EB]" />
                  Session Recording ({snapshot.recordingChunks.length} segment(s))
                </h2>
                <div className="mt-2 flex flex-wrap gap-2">
                  {snapshot.recordingChunks.map((c) => (
                    <a
                      key={c.chunk_index}
                      href={`/api/rooms/${roomId}/media?key=${encodeURIComponent(c.r2_key)}`}
                      download={`recording-part-${c.chunk_index + 1}.webm`}
                      className="rounded border border-[#E2DFD7] px-3 py-1 text-xs font-medium hover:bg-[#F1EFEA]"
                    >
                      Part {c.chunk_index + 1}
                    </a>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center gap-2 text-xs text-[#52525B]">
              <Lock className="h-3.5 w-3.5" />
              Anonymous questions remain anonymous; other participants&apos; private notes are excluded.
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
