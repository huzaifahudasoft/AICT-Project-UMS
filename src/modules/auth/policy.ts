// Server-computed hash only. Check expiry, account status and authVersion before resolving a viewer.
export type SessionLookup = Readonly<{
  tokenHash: string;
}>;
