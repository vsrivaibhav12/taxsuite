import { FilingPackReview } from './filing-pack-review';

export default async function FilingPackPage({
  params,
}: {
  params: Promise<{ caseId: string; runId: string }>;
}) {
  const { caseId, runId } = await params;
  return <FilingPackReview caseId={caseId} runId={runId} />;
}
