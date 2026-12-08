import { getStroke } from 'perfect-freehand';
import { getBookmarksForRoom, getPrivateNotesForRoom } from '../lib/offline-db';
import { getSvgPathFromStroke, type NormalizedPoint } from './ink-utils';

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
    resolution_status: string;
    supporter_count: number;
    video_timestamp: number | null;
  }>;
  replies: Array<{
    id: string;
    question_id: string;
    author_display: string;
    body: string;
  }>;
  recordingChunks: Array<{
    chunk_index: number;
    r2_key: string;
    duration_ms: number;
  }>;
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return [r, g, b];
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
  cover.drawText(snapshot.roomTitle, { x: 48, y: 770, size: 22, font: boldFont, color: rgb(0.09, 0.09, 0.11) });
  cover.drawText(`StudyTogether Session Notes (Snapshot seq #${snapshot.snapshotSeq})`, {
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
      const ops = snapshot.operations.filter(
        (o) => o.doc_id === doc.id && o.doc_version === doc.version && o.page === p
      );

      for (const op of ops) {
        if (op.kind === 'stroke' || op.kind === 'highlighter') {
          const payload = JSON.parse(op.payload_json) as {
            points: NormalizedPoint[];
            color: string;
            size: number;
          };
          // Invert Y for pdf-lib's bottom-left coordinate origin
          const pdfPoints = payload.points.map(([nx, ny, pr]) => [
            nx * width,
            (1 - ny) * height,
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
          const s = JSON.parse(op.payload_json) as {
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
          const t = JSON.parse(op.payload_json) as {
            x: number;
            y: number;
            text: string;
            color: string;
            fontSize: number;
          };
          const [r, g, b] = hexToRgbTuple(t.color);
          page.drawText(t.text, {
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
        qaPage.drawText(`${doc.title} (v${doc.version}) — Page ${p} Questions`, {
          x: 48,
          y: cursorY,
          size: 14,
          font: boldFont,
        });
        cursorY -= 28;

        for (const q of pageQuestions) {
          if (cursorY < 80) break;
          qaPage.drawText(
            `[${q.author_display}] (${q.resolution_status}, +${q.supporter_count}): ${q.body.slice(0, 95)}`,
            { x: 48, y: cursorY, size: 10, font: boldFont }
          );
          cursorY -= 16;

          const qReplies = snapshot.replies.filter((r) => r.question_id === q.id);
          for (const rep of qReplies) {
            if (cursorY < 60) break;
            qaPage.drawText(`   -> ${rep.author_display}: ${rep.body.slice(0, 90)}`, {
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

export async function buildFullZipPackage(
  roomId: string,
  snapshot: ExportSnapshot
): Promise<Blob> {
  const [{ default: JSZip }, pdfBytes, privateNotes, bookmarks] = await Promise.all([
    import('jszip'),
    buildAnnotatedNotesPdf(roomId, snapshot),
    getPrivateNotesForRoom(roomId),
    getBookmarksForRoom(roomId),
  ]);

  const zip = new JSZip();
  zip.file('session-notes-and-qa.pdf', pdfBytes);
  zip.file('questions-and-answers.json', JSON.stringify(snapshot.questions, null, 2));

  if (privateNotes.length > 0 || bookmarks.length > 0) {
    const notesMd = privateNotes
      .map((n) => `## ${n.docId} (Page ${n.page})\n\n${n.text}\n`)
      .join('\n---\n\n');
    const bmMd =
      bookmarks.length > 0
        ? `\n\n## Saved Moments (Bookmarks)\n` +
          bookmarks.map((b) => `- **${b.docTitle}** (Page ${b.page}): ${b.label}`).join('\n')
        : '';
    zip.file('my-private-notes.md', notesMd + bmMd);
  }

  return zip.generateAsync({ type: 'blob' });
}
