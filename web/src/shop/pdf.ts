import { readSheet, type Row, type Word } from './sheet.ts';

// opens a pdf in the browser and hands its words to the sheet reader. the file never leaves the device, and the pdf library
// only gets loaded when someone picks a file
const BIGGEST = 25 * 1024 * 1024, PAGES = 30;

export async function readPdf(file: Blob): Promise<Row[]> {
  if (file.size > BIGGEST) throw new Error('That file is over 25 MB. Try one page of it, or type the numbers in.');
  const [pdf, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  pdf.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdf.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    const doc = await task.promise.catch(() => { throw new Error("I couldn't open that file. Is it a PDF without a password?"); });
    const pages: Word[][] = [];
    for (let n = 1; n <= Math.min(PAGES, doc.numPages); n++) {
      const page = await doc.getPage(n), top = page.getViewport({ scale: 1 }).height;
      const { items } = await page.getTextContent();
      pages.push(items.flatMap((item) => ('str' in item ? split(item.str, item.transform[4], top - item.transform[5], item.width) : [])));
      page.cleanup();
    }
    if (!pages.some((p) => p.length)) throw new Error('That PDF is a picture of a page, so there are no numbers to read. Type them in instead.');
    return readSheet(pages);
  } finally { await task.destroy(); }
}

// a pdf can store a whole line as one piece. this cuts it into words and shares the width out by letters
function split(text: string, x: number, y: number, width: number): Word[] {
  const each = width / (text.length || 1);
  return [...text.matchAll(/\S+/g)].map((m) => ({ text: m[0], x0: x + m.index * each, x1: x + (m.index + m[0].length) * each, y }));
}
