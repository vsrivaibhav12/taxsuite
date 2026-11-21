import { ReviewWorkspace } from './review-workspace';

export default async function ReviewPage({ params }: { params: Promise<{ documentId: string }> }) {
  const { documentId } = await params;
  return <ReviewWorkspace documentId={documentId} />;
}
