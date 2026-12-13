export type QaSummaryDto =
  | Readonly<{ suppressed: true }>
  | Readonly<{ suppressed: false; count: number; means: Readonly<Record<string, string>> }>;
