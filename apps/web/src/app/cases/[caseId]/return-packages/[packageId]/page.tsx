import { ReturnPackageReview } from './return-package-review';

export default async function ReturnPackagePage({
  params,
}: {
  params: Promise<{ caseId: string; packageId: string }>;
}) {
  const { caseId, packageId } = await params;
  return <ReturnPackageReview caseId={caseId} packageId={packageId} />;
}
