export type AuditEntryDto = Readonly<{
  action: string;
  entity: string;
  requestId: string;
  createdAt: string;
}>;
