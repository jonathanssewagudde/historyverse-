/**
 * Cut text into pieces a browser's speech engine handles well. Several engines stop silently in
 * the middle of long texts, so each piece is a sentence or a few short ones.
 */
export function speechChunks(paragraphs: string[], max = 220): string[] {
  const chunks: string[] = [];
  for (const paragraph of paragraphs) {
    const text = paragraph.replace(/\s+/g, " ").trim();
    if (!text) continue;
    let current = "";
    // A full stop after a single letter ("c. 1500", "J. Speke") does not end a sentence.
    for (const sentence of text.split(/(?<!\b\p{L}\.)(?<=[.!?]["”’)]?)\s+/u)) {
      if (current && current.length + sentence.length + 1 > max) {
        chunks.push(current);
        current = "";
      }
      current = current ? `${current} ${sentence}` : sentence;
      while (current.length > max) {
        const space = current.lastIndexOf(" ", max);
        const cut = space > 0 ? space : max;
        chunks.push(current.slice(0, cut));
        current = current.slice(cut).trim();
      }
    }
    if (current) chunks.push(current);
  }
  return chunks;
}
