import { FinancePage } from '@/components/portal/finance/page';
export default async function Page({ params }: PageProps<'/admin/finance/invoices/[id]'>) {
  return <FinancePage role="ADMIN" id={(await params).id} />;
}
