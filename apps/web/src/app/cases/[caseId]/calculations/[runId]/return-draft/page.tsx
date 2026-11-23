import { ReturnDraftReview } from './return-draft-review';

export default async function ReturnDraftPage({
  params,
}: {
  params: Promise<{ caseId: string; runId: string }>;
}) {
  const { caseId, runId } = await params;
  return <ReturnDraftReview caseId={caseId} runId={runId} />;
}
