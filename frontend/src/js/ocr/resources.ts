import type { Lang, WorkerOptions } from 'tesseract.js';

/** Resource transport only. Recognition, parsing and review are shared by every build. */
export type OcrResources = {
 languages: string | Lang[];
 options: Partial<WorkerOptions>;
 release: () => void;
};
export async function acquireOcrResources(): Promise<OcrResources> {
 const base=new URL('/ocr/',document.baseURI).href;
 return {languages:'spa',options:{workerPath:base+'worker.min.js',langPath:base,corePath:base},release:()=>{}};
}
