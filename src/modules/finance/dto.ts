export type IssuedInvoiceDto = Readonly<{
  id: string;
  voucherNo: string;
  totalMinor: number;
  currency: 'PKR';
}>;
