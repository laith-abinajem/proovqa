// Overall quality score and letter grade — one definition shared by the dashboard, reports, CLI.
// The score measures quality (how much is wrong, weighted by severity); the verdict measures
// go-live readiness (blocking checks). They are shown side by side, never merged.

/** How much each area counts toward the overall score. Areas that were not tested (null) are left out. */
export const AREA_WEIGHTS: Record<string, number> = {
  Functional: 3,
  Security: 2,
  'Mobile & responsive': 2,
  Accessibility: 1.5,
  Performance: 1.5,
  'Arabic / RTL': 1.5,
  SEO: 1,
  Content: 1,
};

export function overallScore(scores: Record<string, number | null> | null | undefined): number | null {
  if (!scores) return null;
  let sum = 0;
  let weight = 0;
  for (const [area, value] of Object.entries(scores)) {
    if (value === null || value === undefined) continue;
    const w = AREA_WEIGHTS[area] ?? 1;
    sum += value * w;
    weight += w;
  }
  return weight ? Math.round(sum / weight) : null;
}

const GRADES: [number, string][] = [
  [97, 'A+'],
  [93, 'A'],
  [90, 'A-'],
  [87, 'B+'],
  [83, 'B'],
  [80, 'B-'],
  [77, 'C+'],
  [73, 'C'],
  [70, 'C-'],
  [67, 'D+'],
  [63, 'D'],
  [60, 'D-'],
];

/** Standard letter scale: 97+ A+, 93 A, 90 A-, 87 B+ … 60 D-, below 60 F. */
export function grade(score: number | null | undefined): string | null {
  if (score === null || score === undefined) return null;
  for (const [min, g] of GRADES) if (score >= min) return g;
  return 'F';
}
