import { QaPage } from '@/components/portal/qa/page';
export default async function Page({ params }: PageProps<'/teacher/qa/[id]'>) {
  return <QaPage role="TEACHER" id={(await params).id} />;
}
