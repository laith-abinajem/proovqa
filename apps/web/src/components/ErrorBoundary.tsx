import { Component, type ErrorInfo, type ReactNode } from 'react';
import { tr } from '../i18n.js';

/** A screen that fails to draw shows what failed and a way back, never a blank page (without it,
 *  React removes the whole dashboard and leaves only the background). */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Proov dashboard failed to draw:', error, info.componentStack);
  }

  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 16 }}>
        <div className="panel panel-pad stack" style={{ gap: 12, maxWidth: 560 }} role="alert">
          <b>{tr('This screen could not be shown', 'تعذّر عرض هذه الشاشة')}</b>
          <div className="mono faint" style={{ fontSize: 12, wordBreak: 'break-word' }} dir="ltr">
            {error.message}
          </div>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn primary" onClick={() => window.location.reload()}>
              {tr('Reload', 'إعادة التحميل')}
            </button>
            <a
              className="btn"
              href="#/"
              onClick={() => {
                window.location.hash = '#/';
                window.location.reload();
              }}
            >
              {tr('Back to overview', 'العودة إلى النظرة العامة')}
            </a>
          </div>
        </div>
      </div>
    );
  }
}
