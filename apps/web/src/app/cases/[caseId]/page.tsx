import { CaseWorkspace } from './case-workspace';

export default async function CaseWorkspacePage({
  params,
}: {
  params: Promise<{ caseId: string }>;
}) {
  const { caseId } = await params;
  return <CaseWorkspace caseId={caseId} />;
}
