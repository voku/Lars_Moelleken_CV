/** Plain BM25, the ranking most keyword and hybrid search backends start from. */

const K1 = 1.2;
const B = 0.75;

function tokens(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9+/]{2,}/g) ?? [];
}

export function bm25Ranking(query: string, documents: readonly { id: string; text: string }[]): { id: string; score: number }[] {
  const bags = documents.map(({ id, text }) => {
    const words = tokens(text);
    const counts = new Map<string, number>();
    for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1);
    return { id, length: words.length, counts };
  });
  const averageLength = bags.reduce((sum, bag) => sum + bag.length, 0) / Math.max(1, bags.length);
  const terms = [...new Set(tokens(query))];
  return bags
    .map((bag) => {
      const score = terms.reduce((sum, term) => {
        const frequency = bag.counts.get(term) ?? 0;
        if (frequency === 0) return sum;
        const containing = bags.filter((other) => other.counts.has(term)).length;
        const idf = Math.log(1 + (bags.length - containing + 0.5) / (containing + 0.5));
        return sum + idf * (frequency * (K1 + 1)) / (frequency + K1 * (1 - B + B * bag.length / averageLength));
      }, 0);
      return { id: bag.id, score: Number(score.toFixed(3)) };
    })
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}
