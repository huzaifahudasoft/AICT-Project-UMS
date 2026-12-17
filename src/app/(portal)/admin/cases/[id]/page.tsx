import { CasesPage } from '@/components/portal/cases/page';
export default async function Page({ params }: PageProps<'/admin/cases/[id]'>) {
  return <CasesPage role="ADMIN" id={(await params).id} />;
}
