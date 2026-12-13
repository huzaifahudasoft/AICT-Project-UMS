// Only Admin may read audit history. Never expose unsanitized payloads.
export type AuditScope = Readonly<{
  adminId: string;
  entity: string;
  entityId: string;
}>;
