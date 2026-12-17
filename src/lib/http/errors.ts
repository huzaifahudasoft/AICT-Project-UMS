const problems = {
  BAD_REQUEST: [400, 'Malformed request.'],
  EXPORT_TOO_LARGE: [413, 'Export exceeds the synchronous row limit.'],
  UNAUTHENTICATED: [401, 'Sign in to continue.'],
  FORBIDDEN: [403, 'Access denied.'],
  NOT_FOUND: [404, 'Record not found.'],
  VALIDATION_FAILED: [422, 'Check the highlighted fields.'],
  CONFLICT: [409, 'The operation conflicts with the current state.'],
  PRECONDITION_REQUIRED: [428, 'Supply the current record version.'],
  STALE_VERSION: [412, 'The record changed. Refresh before editing.'],
  WINDOW_CLOSED: [409, 'The registration window is closed.'],
  CAPACITY_REACHED: [409, 'No seats remain.'],
  SCHEDULE_CONFLICT: [409, 'The proposed time conflicts with the schedule.'],
  TERM_LOCKED: [409, 'This term is locked.'],
  DUPLICATE: [409, 'The record already exists.'],
  OVERPAYMENT: [409, 'The payment exceeds the remaining balance.'],
  INCOMPLETE_MARKS: [409, 'Complete all marks before publishing.'],
  IDEMPOTENCY_KEY_REUSED: [409, 'This key was used for a different request.'],
  RATE_LIMITED: [429, 'Too many requests. Try again later.'],
  INTERNAL_ERROR: [500, 'An unexpected error occurred.'],
  SERVICE_UNAVAILABLE: [503, 'The service is temporarily unavailable.'],
} as const;

export type ErrorCode = keyof typeof problems;

export class AppError extends Error {
  readonly status: number;
  readonly fields?: Readonly<Record<string, string>>;

  constructor(
    readonly code: ErrorCode,
    message?: string,
    fields?: Readonly<Record<string, string>>,
  ) {
    const [status, fallback] = problems[code];
    super(status >= 500 ? fallback : (message ?? fallback));
    this.name = 'AppError';
    this.status = status;
    if (fields && status < 500) this.fields = fields;
  }
}

export class DependencyConflict extends AppError {
  constructor(
    message: string,
    readonly dependentCounts: Readonly<Record<string, number>>,
  ) {
    super('CONFLICT', message);
  }
}

export class IncompleteMarks extends AppError {
  constructor(readonly incompleteCount: number) {
    super('INCOMPLETE_MARKS');
  }
}
