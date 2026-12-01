import { FirmPartnersWorkspace } from './firm-partners-workspace';

export default async function FirmPartnersPage({
  params,
}: {
  params: Promise<{ caseId: string }>;
}) {
  const { caseId } = await params;
  return <FirmPartnersWorkspace caseId={caseId} />;
}
