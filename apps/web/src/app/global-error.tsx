'use client';

import { useEffect } from 'react';
import en from '../messages/en.json';

/**
 * Last-resort boundary when the localized layout itself fails. Renders its
 * own document; copy comes from the English message catalogue.
 */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    console.error('fatal render digest', error.digest ?? 'none');
  }, [error.digest]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'grid',
          placeItems: 'center',
          background: '#F6F1E7',
          color: '#1B1F1A',
          fontFamily: 'Georgia, serif',
          padding: '2rem',
        }}
      >
        <main style={{ maxWidth: '32rem', textAlign: 'center' }}>
          <p style={{ fontFamily: 'ui-monospace, monospace', fontSize: '0.75rem', letterSpacing: '0.12em', textTransform: 'uppercase', color: '#6B675B' }}>
            500
          </p>
          <h1 style={{ fontSize: '2.25rem', margin: '0.5rem 0' }}>{en.common.errorTitle}</h1>
          <p style={{ color: '#6B675B', fontSize: '1.125rem' }}>{en.common.errorBody}</p>
          {error.digest ? (
            <p style={{ fontFamily: 'ui-monospace, monospace', fontSize: '0.75rem', color: '#6B675B', marginTop: '1rem' }}>
              {en.common.errorReference}: {error.digest}
            </p>
          ) : null}
          <p style={{ marginTop: '2rem' }}>
            <a href="/" style={{ color: '#1F4D3A', fontWeight: 600 }}>
              {en.common.goHome}
            </a>
          </p>
        </main>
      </body>
    </html>
  );
}
