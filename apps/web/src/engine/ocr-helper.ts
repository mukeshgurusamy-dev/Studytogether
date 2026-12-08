export async function extractTextFromImageUrl(
  url: string,
  onProgress?: (pct: number) => void
): Promise<string> {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng', 1, {
    logger: (m) => {
      if (m.status === 'recognizing text' && typeof m.progress === 'number') {
        onProgress?.(Math.round(m.progress * 100));
      }
    },
  });
  try {
    const res = await fetch(url, { credentials: 'include' });
    const blob = await res.blob();
    const { data } = await worker.recognize(blob);
    return data.text.trim();
  } finally {
    await worker.terminate();
  }
}
