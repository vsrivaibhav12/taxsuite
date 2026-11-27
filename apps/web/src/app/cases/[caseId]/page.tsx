import { redirect } from 'next/navigation';

/** The canvas is the only case workspace; the bare case URL forwards to it. */
export default async function CaseWorkspacePage({
  params,
}: {
  params: Promise<{ caseId: string }>;
}) {
  const { caseId } = await params;
  redirect(`/cases/${encodeURIComponent(caseId)}/canvas`);
}
