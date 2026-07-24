import React, { Component, ErrorInfo, ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
}

export class PWAErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
    errorInfo: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error, errorInfo: null };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('PWA Error:', error, errorInfo);
    this.setState({ errorInfo });
  }

  private handleReload = () => {
    // Clear service worker cache and reload
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistrations().then((registrations) => {
        registrations.forEach((registration) => {
          registration.unregister();
        });
      });
    }
    // Clear caches
    if ('caches' in window) {
      caches.keys().then((names) => {
        names.forEach((name) => {
          caches.delete(name);
        });
      });
    }
    // Force reload
    window.location.reload();
  };

  private handleClearAndReload = () => {
    // Clear all storage
    localStorage.clear();
    sessionStorage.clear();
    this.handleReload();
  };

  public render() {
    if (this.state.hasError) {
      const isPWA = window.matchMedia('(display-mode: standalone)').matches;
      
      return (
        <div style={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '20px',
          fontFamily: 'system-ui, -apple-system, sans-serif',
          backgroundColor: '#f8fafc',
          color: '#1e293b',
        }}>
          <div style={{
            maxWidth: '400px',
            width: '100%',
            backgroundColor: 'white',
            borderRadius: '12px',
            padding: '24px',
            boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)',
          }}>
            <h2 style={{ 
              margin: '0 0 16px', 
              fontSize: '18px', 
              fontWeight: '600',
              color: '#dc2626',
            }}>
              ⚠️ Có lỗi xảy ra
            </h2>
            
            <p style={{ 
              margin: '0 0 16px', 
              fontSize: '14px',
              color: '#64748b',
            }}>
              {isPWA 
                ? 'Ứng dụng gặp sự cố. Thử làm mới hoặc xóa cache để khắc phục.'
                : 'Trang web gặp sự cố. Vui lòng thử lại.'}
            </p>

            <div style={{
              backgroundColor: '#fef2f2',
              borderRadius: '8px',
              padding: '12px',
              marginBottom: '16px',
              fontSize: '12px',
              fontFamily: 'monospace',
              wordBreak: 'break-word',
              maxHeight: '120px',
              overflow: 'auto',
            }}>
              <strong>Lỗi:</strong> {this.state.error?.message || 'Unknown error'}
              {this.state.error?.stack && (
                <details style={{ marginTop: '8px' }}>
                  <summary style={{ cursor: 'pointer', color: '#dc2626' }}>Chi tiết</summary>
                  <pre style={{ 
                    margin: '8px 0 0', 
                    fontSize: '10px',
                    whiteSpace: 'pre-wrap',
                  }}>
                    {this.state.error.stack}
                  </pre>
                </details>
              )}
            </div>

            <div style={{ display: 'flex', gap: '8px', flexDirection: 'column' }}>
              <button
                onClick={this.handleReload}
                style={{
                  padding: '12px 16px',
                  backgroundColor: '#1e40af',
                  color: 'white',
                  border: 'none',
                  borderRadius: '8px',
                  fontSize: '14px',
                  fontWeight: '500',
                  cursor: 'pointer',
                }}
              >
                🔄 Làm mới & xóa cache
              </button>
              <button
                onClick={this.handleClearAndReload}
                style={{
                  padding: '12px 16px',
                  backgroundColor: '#64748b',
                  color: 'white',
                  border: 'none',
                  borderRadius: '8px',
                  fontSize: '14px',
                  fontWeight: '500',
                  cursor: 'pointer',
                }}
              >
                🗑️ Xóa toàn bộ dữ liệu & đăng nhập lại
              </button>
            </div>

            <p style={{ 
              margin: '16px 0 0', 
              fontSize: '11px',
              color: '#94a3b8',
              textAlign: 'center',
            }}>
              PWA Mode: {isPWA ? 'Yes' : 'No'} | 
              API: {window.location.hostname.startsWith('app.') 
                ? `api.${window.location.hostname.replace('app.', '')}` 
                : 'Not configured'}
            </p>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
