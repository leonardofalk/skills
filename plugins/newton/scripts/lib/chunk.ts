export interface Chunk {
  startLine: number;
  endLine: number;
  text: string;
}

export function chunkText(text: string, chunkLines: number, chunkOverlap: number): Chunk[] {
  if (text.length === 0) return [];
  const lines = text.split('\n');
  const step = Math.max(1, chunkLines - chunkOverlap);
  const chunks: Chunk[] = [];
  for (let start = 0; start < lines.length; start += step) {
    const end = Math.min(start + chunkLines, lines.length);
    chunks.push({ startLine: start + 1, endLine: end, text: lines.slice(start, end).join('\n') });
    if (end >= lines.length) break;
  }
  return chunks;
}
