/// <reference types="node" />
export function zip(entries: { name: string; data: string | Buffer }[]): Buffer;
export function docx(title: string, paragraphs: string[]): Buffer;
export function xlsx(rows: (string | number)[][]): Buffer;
export function pptx(title: string): Buffer;
export function pdf(title: string, lines: string[]): Buffer;
export function png(width?: number, height?: number): Buffer;
export function exe(): Buffer;
export function crc32(buf: Buffer): number;
