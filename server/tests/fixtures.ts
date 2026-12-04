/* Genuine sample files built without dependencies (shared with the demo scripts). */
interface Samples {
  pdf(title: string, lines: string[]): Buffer;
  png(width?: number, height?: number): Buffer;
  docx(title: string, paragraphs: string[]): Buffer;
  xlsx(rows: (string | number)[][]): Buffer;
  pptx(title: string): Buffer;
  zip(entries: { name: string; data: string | Buffer }[]): Buffer;
  exe(): Buffer;
}
// eslint-disable-next-line @typescript-eslint/no-require-imports
export const samples = require('../../scripts/lib/samples.cjs') as Samples;
