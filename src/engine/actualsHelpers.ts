import { parseQuarter } from './calculations';

export const DEFAULT_DISTI_MARGIN = 0.03;

/**
 * Formats an annual period label reflecting the selected quarter range.
 * Full 4-quarter year -> "FY2027"
 * Partial year -> "FY2027 (Q2-Q4)" or "FY2027 (Q2)"
 */
export function formatQuarterPeriodLabel(year: number, quartersInYear: string[]): string {
  const qs = Array.from(
    new Set(
      quartersInYear
        .map((q) => parseQuarter(q))
        .filter((pq): pq is { year: number; quarter: number; period: string } => pq !== null && pq.year === year)
        .map((pq) => pq.quarter),
    ),
  ).sort((a, b) => a - b);

  if (qs.length === 0 || qs.length === 4) {
    return `FY${year}`;
  }
  if (qs.length === 1) {
    return `FY${year} (Q${qs[0]})`;
  }
  // Check if contiguous range
  let contiguous = true;
  for (let i = 1; i < qs.length; i++) {
    if (qs[i] !== qs[i - 1] + 1) {
      contiguous = false;
      break;
    }
  }
  if (contiguous) {
    return `FY${year} (Q${qs[0]}-Q${qs[qs.length - 1]})`;
  }
  return `FY${year} (${qs.map((q) => `Q${q}`).join(',')})`;
}
