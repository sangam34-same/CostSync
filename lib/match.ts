/**
 * Maps supplier lines to shop SKUs: by code first, then by normalised name.
 * Lines that do not match are returned as unmatched, never guessed.
 */

export type MatchableProduct = { sku: string; name: string };
export type SupplierLine = { code?: string | null; name: string };

export function normalise(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function tokens(s: string): Set<string> {
  return new Set(normalise(s).split(" ").filter(Boolean));
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter);
}

const compact = (s: string) => normalise(s).replace(/ /g, "");

export function matchLine<P extends MatchableProduct>(line: SupplierLine, products: P[]): P | null {
  // 1. Code equals SKU (ignoring case, spaces and dashes)
  if (line.code) {
    const code = compact(line.code);
    if (code) {
      const byCode = products.find((p) => compact(p.sku) === code);
      if (byCode) return byCode;
    }
  }
  // 2. Exact normalised name
  const name = normalise(line.name);
  const exact = products.filter((p) => normalise(p.name) === name);
  if (exact.length === 1) return exact[0];
  // 3. Close token match, only when one product is clearly best
  const lt = tokens(line.name);
  const scored = products
    .map((p) => ({ p, score: jaccard(lt, tokens(p.name)) }))
    .filter((x) => x.score >= 0.8)
    .sort((a, b) => b.score - a.score);
  if (scored.length === 1 || (scored.length > 1 && scored[0].score > scored[1].score)) {
    return scored[0].p;
  }
  return null;
}

export function matchLines<P extends MatchableProduct, L extends SupplierLine>(
  lines: L[],
  products: P[],
): { matched: { line: L; product: P }[]; unmatched: L[] } {
  const matched: { line: L; product: P }[] = [];
  const unmatched: L[] = [];
  for (const line of lines) {
    const product = matchLine(line, products);
    if (product) matched.push({ line, product });
    else unmatched.push(line);
  }
  return { matched, unmatched };
}
