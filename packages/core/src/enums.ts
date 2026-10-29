// Core domain enums for Proov. These are the shared vocabulary every package uses.
// Kept in `core` with no dependencies on any other Proov package.

export const SEVERITIES = ['S1', 'S2', 'S3', 'S4'] as const;
export type Severity = (typeof SEVERITIES)[number];

export const CATEGORIES = [
  'functional',
  'visual',
  'accessibility',
  'performance',
  'security',
  'seo',
  'content',
  'rtl-i18n',
  'responsive',
  'api',
  'compromise',
  'privacy',
] as const;
export type Category = (typeof CATEGORIES)[number];

// FEW HICCUPPS oracles (Bolton). Strength decides what a finding may be published as.
export const ORACLES = [
  'standards', // Statutes/Standards — strong
  'claims', // the site's own words — strong
  'product', // inconsistent with itself — strong
  'history', // regression vs last run — strong
  'purpose', // defeats the feature's purpose — strong when observed deterministically
  'explainability', // unexplained behaviour — medium
  'world', // contradicts known facts — medium
  'familiarity', // resembles a known bug — weak
  'image', // hurts brand image — weak/medium
  'comparable', // competitors differ — weak
  'users-desires', // users would want otherwise — weak
] as const;
export type Oracle = (typeof ORACLES)[number];

export type OracleStrength = 'strong' | 'medium' | 'weak';

export const ORACLE_STRENGTH: Record<Oracle, OracleStrength> = {
  standards: 'strong',
  claims: 'strong',
  product: 'strong',
  history: 'strong',
  purpose: 'strong',
  explainability: 'medium',
  world: 'medium',
  familiarity: 'weak',
  image: 'weak',
  comparable: 'weak',
  'users-desires': 'weak',
};

// What a finding is allowed to be published as.
export const FINDING_TYPES = ['bug', 'observation', 'suggestion', 'needs-review'] as const;
export type FindingType = (typeof FINDING_TYPES)[number];

export const CONFIDENCES = ['high', 'medium', 'low'] as const;
export type Confidence = (typeof CONFIDENCES)[number];

export const FINDING_OWNERS = ['site', 'platform', 'third-party'] as const;
export type FindingOwner = (typeof FINDING_OWNERS)[number];

// History status (vs the previous scan) and the customer's own disposition.
export const HISTORY_STATUSES = ['new', 'existing', 'fixed', 'regressed'] as const;
export type HistoryStatus = (typeof HISTORY_STATUSES)[number];

export const CUSTOMER_STATUSES = ['open', 'disputed', 'accepted-risk', 'wont-fix'] as const;
export type CustomerStatus = (typeof CUSTOMER_STATUSES)[number];

export const ENVIRONMENT_TYPES = ['production', 'test'] as const;
export type EnvironmentType = (typeof ENVIRONMENT_TYPES)[number];

// Go-live / health verdict.
export const VERDICTS = ['ready', 'ready-with-risks', 'not-ready'] as const;
export type Verdict = (typeof VERDICTS)[number];

// Every checklist item resolves to one of these. "not-testable" never counts as a pass.
export const CHECK_STATES = ['passed', 'failed', 'not-testable', 'not-applicable'] as const;
export type CheckState = (typeof CHECK_STATES)[number];

// Minimum fresh-context reproductions required before a candidate may be a `bug`, by severity.
export const MIN_REPRODUCTIONS: Record<Severity, number> = {
  S1: 3,
  S2: 2,
  S3: 2,
  S4: 1,
};
