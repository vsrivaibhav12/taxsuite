import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { SessionBar } from './session-bar';
import './globals.css';

export const metadata: Metadata = {
  title: 'SVMD TaxSuite',
  description: 'Internal income-tax preparation and filing workspace for SVMD & Associates.',
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <a className="skip-link" href="#main-content">
          Skip to main content
        </a>
        <SessionBar />
        {children}
      </body>
    </html>
  );
}
