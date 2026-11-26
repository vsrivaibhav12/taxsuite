import { JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import './canvas.css';
import './canvas-chrome.css';
import './rows/rows.css';
import './canvas-extras.css';
import { CanvasWorkspace } from './canvas-workspace';

const sans = Plus_Jakarta_Sans({ subsets: ['latin'], display: 'swap', variable: '--font-jakarta' });
const mono = JetBrains_Mono({ subsets: ['latin'], display: 'swap', variable: '--font-jbmono' });

export default async function CanvasPage({ params }: { params: Promise<{ caseId: string }> }) {
  const { caseId } = await params;
  // next/font self-hosts the families and exposes them as CSS variables used by canvas.css.
  return (
    <div className={`${sans.variable} ${mono.variable}`} data-canvas-fonts>
      <CanvasWorkspace caseId={caseId} />
    </div>
  );
}
