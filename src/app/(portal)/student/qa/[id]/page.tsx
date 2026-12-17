import { QaPage } from '@/components/portal/qa/page';
export default async function Page({ params }: PageProps<'/student/qa/[id]'>) {
  return <QaPage role="STUDENT" id={(await params).id} />;
}
