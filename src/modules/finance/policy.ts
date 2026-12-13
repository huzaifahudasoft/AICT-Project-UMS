// Only an issued invoice belonging to the current student. Balances must come from the ledger.
export type OwnInvoiceScope = Readonly<{
  studentId: string;
  invoiceId: string;
}>;
