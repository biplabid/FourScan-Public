import { requireOptionalNativeModule } from 'expo';

export type PdfPageSize = { width: number; height: number };
export type RenderedPage = { uri: string; width: number; height: number };

/** A highlighter stroke in pixels of the upright page image. */
export type HighlightStroke = { color: string; width: number; points: number[] };

type NativePdf = {
  pageSizes(uri: string): Promise<PdfPageSize[]>;
  renderPage(uri: string, index: number, width: number, outUri: string): Promise<RenderedPage>;
  imageSize?(uri: string): Promise<PdfPageSize>;
  drawHighlights?(uri: string, outUri: string, strokes: HighlightStroke[], quality: number): Promise<RenderedPage>;
};

// Missing in Expo Go, on the web, and in builds made before this module existed.
const native = requireOptionalNativeModule<NativePdf>('FourScanPdf');

export const pdfPreviewAvailable = native != null;

const missing = () => Promise.reject(new Error('Previewing PDFs needs the latest FourScan app.'));

/** Page sizes in PDF points, in page order. */
export function pdfPageSizes(uri: string): Promise<PdfPageSize[]> {
  return native ? native.pageSizes(uri) : missing();
}

/** Renders one page (0-based) `width` pixels wide to a JPEG at `outUri`. */
export function renderPdfPage(uri: string, index: number, width: number, outUri: string): Promise<RenderedPage> {
  return native ? native.renderPage(uri, index, width, outUri) : missing();
}

/** Highlighting pages needs the Android module (not in builds made before it, or on iOS yet). */
export const highlightAvailable = typeof native?.drawHighlights === 'function';

/** Width and height of an image as it is displayed (EXIF rotation applied). */
export function imageSize(uri: string): Promise<PdfPageSize> {
  return native?.imageSize ? native.imageSize(uri) : missing();
}

/** Draws highlighter strokes onto a page image and writes a new JPEG to `outUri`. */
export function drawHighlights(uri: string, outUri: string, strokes: HighlightStroke[], quality = 92): Promise<RenderedPage> {
  return native?.drawHighlights ? native.drawHighlights(uri, outUri, strokes, quality) : missing();
}
