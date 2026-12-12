import { getStroke } from 'perfect-freehand';
import { getBookmarksForRoom, getPrivateNotesForRoom } from '../lib/offline-db';
import { getSvgPathFromStroke, type NormalizedPoint } from './ink-utils';
import { resolveDrawableOperations } from './op-resolver';

export interface ExportSnapshot {
  roomTitle: string;
  roomStatus: string;
  snapshotSeq: number;
  documents: Array<{
    id: string;
    kind: string;
    slot_index: number;
    version: number;
    title: string;
    r2_key: string | null;
    page_count: number;
  }>;
  operations: Array<{
    seq: number;
    op_id: string;
    doc_id: string;
    doc_version: number;
    page: number;
    kind: string;
    payload_json: string;
  }>;
  questions: Array<{
    id: string;
    doc_id: string;
    doc_version: number;
    page: number;
    author_display: string;
    is_anonymous: number;
    body: string;
    attachment_r2_key?: string | null;
    resolution_status: string;
    supporter_count: number;
    video_timestamp: number | null;
  }>;
  replies: Array<{
    id: string;
    question_id: string;
    author_display: string;
    body: string;
    attachment_r2_key?: string | null;
  }>;
  recordingChunks: Array<{
    chunk_index: number;
    r2_key: string;
    duration_ms: number;
  }>;
  captions?: Array<{
    seq: number;
    doc_id: string;
    page: number;
    text: string;
    created_at: number;
  }>;
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return [r, g, b];
}

function sanitizePdfText(text: string): string {
  return text
    .replace(/[\u2192\u2794]/g, '->')
    .replace(/[\u2190]/g, '<-')
    .replace(/[\u2014\u2013]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
}

export async function buildAnnotatedNotesPdf(
  roomId: string,
  snapshot: ExportSnapshot
): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const outPdf = await PDFDocument.create();
  const font = await outPdf.embedFont(StandardFonts.Helvetica);
  const boldFont = await outPdf.embedFont(StandardFonts.HelveticaBold);

  // Title / Summary cover page
  const cover = outPdf.addPage([595, 842]);
  cover.drawText(sanitizePdfText(snapshot.roomTitle), { x: 48, y: 770, size: 22, font: boldFont, color: rgb(0.09, 0.09, 0.11) });
  cover.drawText(sanitizePdfText(`StudyTogether Session Notes (Snapshot seq #${snapshot.snapshotSeq})`), {
    x: 48,
    y: 742,
    size: 11,
    font,
    color: rgb(0.32, 0.32, 0.36),
  });

  // Render Whiteboard & PDF documents with baked strokes
  for (const doc of snapshot.documents) {
    let sourcePagesCount = doc.page_count || 1;
    let embeddedSource: Awaited<ReturnType<typeof PDFDocument.load>> | null = null;

    if (doc.kind === 'pdf' && doc.r2_key) {
      try {
        const res = await fetch(`/api/rooms/${roomId}/media?key=${encodeURIComponent(doc.r2_key)}`, {
          credentials: 'include',
        });
        if (res.ok) {
          const bytes = await res.arrayBuffer();
          embeddedSource = await PDFDocument.load(bytes);
          sourcePagesCount = embeddedSource.getPageCount();
        }
      } catch {
        // Fallback to blank summary pages if media unavailable
      }
    }

    for (let p = 1; p <= sourcePagesCount; p++) {
      let page = outPdf.addPage([595, 842]);
      if (embeddedSource) {
        const [copied] = await outPdf.copyPages(embeddedSource, [p - 1]);
        outPdf.removePage(outPdf.getPageCount() - 1);
        page = outPdf.addPage(copied);
      }

      const { width, height } = page.getSize();
      const rawOps = snapshot.operations.filter(
        (o) => o.doc_id === doc.id && o.doc_version === doc.version && o.page === p
      );
      const parsedOps = rawOps.map((o) => {
        let payload: unknown = {};
        try {
          payload = JSON.parse(o.payload_json);
        } catch {
          // ignore malformed op payload
        }
        return {
          seq: o.seq,
          opId: o.op_id,
          authorId: '',
          docId: o.doc_id,
          docVersion: o.doc_version,
          page: o.page,
          kind: o.kind,
          payload,
        };
      });
      const resolvedOps = resolveDrawableOperations(parsedOps);

      for (const op of resolvedOps) {
        if (op.kind === 'stroke' || op.kind === 'highlighter') {
          const payload = op.payload as {
            points: NormalizedPoint[];
            color: string;
            size: number;
          };
          // Top-left coordinates for SVG path; drawSvgPath at (0, height) maps +Y downward
          const pdfPoints = payload.points.map(([nx, ny, pr]) => [
            nx * width,
            ny * height,
            pr,
          ]);
          const outline = getStroke(pdfPoints, {
            size: op.kind === 'highlighter' ? payload.size * 3 : payload.size,
            thinning: op.kind === 'highlighter' ? 0 : 0.45,
          });
          const svgPath = getSvgPathFromStroke(outline);
          if (svgPath) {
            const [r, g, b] = hexToRgbTuple(payload.color);
            page.drawSvgPath(svgPath, {
              x: 0,
              y: height,
              color: rgb(r, g, b),
              opacity: op.kind === 'highlighter' ? 0.32 : 1,
            });
          }
        } else if (op.kind === 'shape') {
          const s = op.payload as {
            shape: 'rect' | 'arrow';
            x1: number;
            y1: number;
            x2: number;
            y2: number;
            color: string;
            size: number;
          };
          const [r, g, b] = hexToRgbTuple(s.color);
          const px1 = s.x1 * width;
          const py1 = (1 - s.y1) * height;
          const px2 = s.x2 * width;
          const py2 = (1 - s.y2) * height;
          if (s.shape === 'rect') {
            page.drawRectangle({
              x: Math.min(px1, px2),
              y: Math.min(py1, py2),
              width: Math.abs(px2 - px1),
              height: Math.abs(py2 - py1),
              borderColor: rgb(r, g, b),
              borderWidth: s.size,
            });
          } else {
            page.drawLine({
              start: { x: px1, y: py1 },
              end: { x: px2, y: py2 },
              color: rgb(r, g, b),
              thickness: s.size,
            });
          }
        } else if (op.kind === 'text') {
          const t = op.payload as {
            x: number;
            y: number;
            text: string;
            color: string;
            fontSize: number;
          };
          const [r, g, b] = hexToRgbTuple(t.color);
          page.drawText(sanitizePdfText(t.text), {
            x: t.x * width,
            y: (1 - t.y) * height,
            size: t.fontSize,
            font: boldFont,
            color: rgb(r, g, b),
          });
        }
      }

      // Append Q&A page if this document page has questions
      const pageQuestions = snapshot.questions.filter(
        (q) => q.doc_id === doc.id && q.doc_version === doc.version && q.page === p
      );
      if (pageQuestions.length > 0) {
        const qaPage = outPdf.addPage([595, 842]);
        let cursorY = 790;
        qaPage.drawText(sanitizePdfText(`${doc.title} (v${doc.version}) - Page ${p} Questions`), {
          x: 48,
          y: cursorY,
          size: 14,
          font: boldFont,
        });
        cursorY -= 28;

        for (const q of pageQuestions) {
          if (cursorY < 80) break;
          qaPage.drawText(
            sanitizePdfText(`[${q.author_display}] (${q.resolution_status}, +${q.supporter_count}): ${q.body.slice(0, 95)}`),
            { x: 48, y: cursorY, size: 10, font: boldFont }
          );
          cursorY -= 16;

          const qReplies = snapshot.replies.filter((r) => r.question_id === q.id);
          for (const rep of qReplies) {
            if (cursorY < 60) break;
            qaPage.drawText(sanitizePdfText(`   -> ${rep.author_display}: ${rep.body.slice(0, 90)}`), {
              x: 56,
              y: cursorY,
              size: 9.5,
              font,
              color: rgb(0.32, 0.32, 0.36),
            });
            cursorY -= 14;
          }
          cursorY -= 10;
        }
      }
    }
  }

  return outPdf.save();
}

function cleanFilename(r2Key: string, fallback: string): string {
  const raw = r2Key.split('/').pop() ?? fallback;
  return raw.replace(/^[0-9a-f-]{36}-/i, '');
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildReadableIndexHtml(snapshot: ExportSnapshot): string {
  const qaHtml = snapshot.questions
    .map((q) => {
      const replies = snapshot.replies
        .filter((r) => r.question_id === q.id)
        .map(
          (r) =>
            `<li><strong>${escapeHtml(r.author_display)}:</strong> ${escapeHtml(r.body)}${
              r.attachment_r2_key
                ? ` <em>(Attachment: 04-qa-attachments/${escapeHtml(cleanFilename(r.attachment_r2_key, 'file'))})</em>`
                : ''
            }</li>`
        )
        .join('');
      return `
        <div class="qa">
          <div class="meta"><strong>${escapeHtml(q.author_display)}</strong> · Page ${q.page} · Status: ${escapeHtml(q.resolution_status)} · +${q.supporter_count}</div>
          <p>${escapeHtml(q.body)}</p>
          ${
            q.attachment_r2_key
              ? `<p class="att">Attachment: <code>04-qa-attachments/${escapeHtml(cleanFilename(q.attachment_r2_key, 'file'))}</code></p>`
              : ''
          }
          ${replies ? `<ul class="answers">${replies}</ul>` : ''}
        </div>`;
    })
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(snapshot.roomTitle)} — StudyTogether Export</title>
<style>
  body { font-family: system-ui, sans-serif; max-width: 820px; margin: 32px auto; padding: 0 18px; color: #18181b; background: #f8f7f4; }
  h1, h2 { margin-bottom: 8px; }
  .card, .qa { background: #fff; border: 1px solid #e2dfd7; border-radius: 10px; padding: 16px; margin-bottom: 14px; }
  .meta { font-size: 12px; color: #52525b; margin-bottom: 6px; }
  .att { font-size: 12px; color: #2563eb; }
  .btn { background: #2563eb; color: #fff; border: none; border-radius: 6px; padding: 8px 14px; font-size: 13px; font-weight: 600; cursor: pointer; }
  .quiz-on .answers { filter: blur(6px); user-select: none; cursor: pointer; transition: filter .2s; }
  .quiz-on .answers.revealed { filter: none; user-select: auto; }
</style>
</head>
<body>
  <h1>${escapeHtml(snapshot.roomTitle)}</h1>
  <p class="meta">StudyTogether Complete Session Package · Snapshot seq #${snapshot.snapshotSeq}</p>
  <div class="card">
    <h2>Folder Guide</h2>
    <ul>
      <li><strong>01-annotated-notes-and-qa.pdf</strong> — Whiteboard, PDFs, ink drawings, shapes, text, and Q&amp;A</li>
      <li><strong>02-images/</strong> — All uploaded session images</li>
      <li><strong>03-videos-and-screenshares/</strong> — Uploaded videos and recorded screen shares (with audio)</li>
      <li><strong>04-qa-attachments/</strong> — Every image, audio, video, or file attached to Q&amp;A &amp; replies</li>
      <li><strong>05-shared-files-others/</strong> — All other files shared in the classroom</li>
      <li><strong>06-my-private-notes-and-bookmarks.md</strong> — Your private notes and saved moments</li>
    </ul>
  </div>
  <div style="display:flex;align-items:center;justify-content:space-between;margin:20px 0 12px;">
    <h2 style="margin:0;">Questions &amp; Answers (${snapshot.questions.length})</h2>
    <button id="quizBtn" class="btn" type="button">Start Offline Self-Test Mode</button>
  </div>
  <p id="quizHint" class="meta" style="display:none;">Self-Test Mode active: answers are blurred. Click any blurred answer to reveal it.</p>
  <div id="qaList">${qaHtml || '<p>No questions recorded in this snapshot.</p>'}</div>
  ${
    snapshot.captions && snapshot.captions.length > 0
      ? `<div class="card"><h2>Live Captions Transcript (${snapshot.captions.length})</h2>${snapshot.captions
          .map((c) => `<p class="meta"><strong>p.${c.page}:</strong> ${escapeHtml(c.text)}</p>`)
          .join('')}</div>`
      : ''
  }
  <script>
    (function(){
      var btn = document.getElementById('quizBtn');
      var list = document.getElementById('qaList');
      var hint = document.getElementById('quizHint');
      var active = false;
      btn.addEventListener('click', function(){
        active = !active;
        list.classList.toggle('quiz-on', active);
        hint.style.display = active ? 'block' : 'none';
        btn.textContent = active ? 'Exit Self-Test Mode' : 'Start Offline Self-Test Mode';
        document.querySelectorAll('.answers').forEach(function(el){ el.classList.remove('revealed'); });
      });
      list.addEventListener('click', function(e){
        if (!active) return;
        var ul = e.target.closest('.answers');
        if (ul) ul.classList.toggle('revealed');
      });
    })();
  </script>
</body>
</html>`;
}

export async function buildFullZipPackage(
  roomId: string,
  snapshot: ExportSnapshot,
  options: { includeLargeMedia?: boolean } = {}
): Promise<Blob> {
  const { includeLargeMedia = false } = options;
  const [{ downloadZip }, pdfBytes, privateNotes, bookmarks] = await Promise.all([
    import('client-zip'),
    buildAnnotatedNotesPdf(roomId, snapshot),
    getPrivateNotesForRoom(roomId),
    getBookmarksForRoom(roomId),
  ]);

  const entries: Array<{ name: string; input: Blob | Uint8Array | string | Response }> = [
    { name: '00-START-HERE.html', input: buildReadableIndexHtml(snapshot) },
    { name: '01-annotated-notes-and-qa.pdf', input: pdfBytes },
  ];

  const fetchMedia = async (r2Key: string): Promise<Response | null> => {
    try {
      const res = await fetch(`/api/rooms/${roomId}/media?key=${encodeURIComponent(r2Key)}`, {
        credentials: 'include',
      });
      return res.ok ? res : null;
    } catch {
      return null;
    }
  };

  // 02-images, 03-videos (desktop only), 05-shared-files-others
  for (const doc of snapshot.documents) {
    if (!doc.r2_key) continue;
    if (doc.kind === 'image') {
      const res = await fetchMedia(doc.r2_key);
      if (res) {
        entries.push({
          name: `02-images/slot-${doc.slot_index}-v${doc.version}-${cleanFilename(doc.r2_key, doc.title)}`,
          input: res,
        });
      }
    } else if (doc.kind === 'video' && includeLargeMedia) {
      const res = await fetchMedia(doc.r2_key);
      if (res) {
        entries.push({
          name: `03-videos-and-screenshares/video-${cleanFilename(doc.r2_key, doc.title)}`,
          input: res,
        });
      }
    } else if (doc.kind === 'other') {
      const res = await fetchMedia(doc.r2_key);
      if (res) {
        entries.push({
          name: `05-shared-files-others/${cleanFilename(doc.r2_key, doc.title)}`,
          input: res,
        });
      }
    }
  }

  // 03-videos-and-screenshares: only bundle into ZIP when explicitly requested on desktop
  if (includeLargeMedia) {
    for (const chunk of snapshot.recordingChunks) {
      const res = await fetchMedia(chunk.r2_key);
      if (res) {
        entries.push({
          name: `03-videos-and-screenshares/screenshare-part-${String(chunk.chunk_index + 1).padStart(3, '0')}.webm`,
          input: res,
        });
      }
    }
  }

  // 04-qa-attachments: every file attached to questions & replies
  const seenKeys = new Set<string>();
  const allAttachmentKeys = [
    ...snapshot.questions.map((q) => q.attachment_r2_key),
    ...snapshot.replies.map((r) => r.attachment_r2_key),
  ].filter((k): k is string => Boolean(k));

  for (const key of allAttachmentKeys) {
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    const res = await fetchMedia(key);
    if (res) {
      entries.push({
        name: `04-qa-attachments/${cleanFilename(key, 'attachment')}`,
        input: res,
      });
    }
  }

  // 06-my-private-notes-and-bookmarks.md
  if (privateNotes.length > 0 || bookmarks.length > 0) {
    const notesMd = privateNotes
      .map((n) => `## ${n.docId} (Page ${n.page})\n\n${n.text}\n`)
      .join('\n---\n\n');
    const bmMd =
      bookmarks.length > 0
        ? `\n\n## Saved Moments (Bookmarks)\n` +
          bookmarks.map((b) => `- **${b.docTitle}** (Page ${b.page}): ${b.label}`).join('\n')
        : '';
    entries.push({
      name: '06-my-private-notes-and-bookmarks.md',
      input: notesMd + bmMd,
    });
  }

  return downloadZip(entries).blob();
}
