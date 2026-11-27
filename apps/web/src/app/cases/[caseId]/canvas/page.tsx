import './canvas.css';
import './canvas-chrome.css';
import './rows/rows.css';
import './canvas-extras.css';
import { CanvasWorkspace } from './canvas-workspace';

export default async function CanvasPage({ params }: { params: Promise<{ caseId: string }> }) {
  const { caseId } = await params;
  return <CanvasWorkspace caseId={caseId} />;
}
