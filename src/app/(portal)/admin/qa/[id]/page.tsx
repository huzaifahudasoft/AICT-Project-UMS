import { QaPage } from '@/components/portal/qa/page';
export default async function Page({ params }: PageProps<'/admin/qa/[id]'>) {
  return <QaPage role="ADMIN" id={(await params).id} />;
}
