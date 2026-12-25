import { FinancePage } from '@/components/portal/finance/page';
export default async function Page({ params }: PageProps<'/staff/finance/invoices/[id]'>) {
  return <FinancePage role="STAFF" id={(await params).id} />;
}
