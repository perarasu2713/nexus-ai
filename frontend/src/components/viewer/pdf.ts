import { GlobalWorkerOptions } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

// pdf.js parses PDFs in a Web Worker, entirely inside the browser.
GlobalWorkerOptions.workerSrc = workerUrl

export { getDocument, Util } from 'pdfjs-dist'
export type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist'
