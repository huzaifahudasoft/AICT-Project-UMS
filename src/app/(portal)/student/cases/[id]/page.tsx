import { CasesPage } from '@/components/portal/cases/page';
export default async function Page({ params }: PageProps<'/student/cases/[id]'>) {
  return <CasesPage role="STUDENT" id={(await params).id} />;
}
