import { CasesPage } from '@/components/portal/cases/page';
export default async function Page({ params }: PageProps<'/staff/cases/[id]'>) {
  return <CasesPage role="STAFF" id={(await params).id} />;
}
