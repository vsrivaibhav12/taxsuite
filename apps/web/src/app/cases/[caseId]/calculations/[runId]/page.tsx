import { ComputationReview } from './computation-review';

export default async function ComputationReviewPage({
  params,
}: {
  params: Promise<{ caseId: string; runId: string }>;
}) {
  const { caseId, runId } = await params;
  return <ComputationReview caseId={caseId} runId={runId} />;
}
