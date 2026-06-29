import { Component } from 'react';

export default class ErrorBoundary extends Component {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    console.error('Unhandled UI error:', error, info);
  }

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <div className="min-h-screen flex items-center justify-center bg-notion-bg px-4">
        <div className="max-w-sm text-center">
          <h1 className="text-lg font-serif font-semibold text-notion-text mb-2">Something went wrong</h1>
          <p className="text-sm text-notion-secondary mb-4">
            An unexpected error occurred. Try reloading the page.
          </p>
          <button onClick={() => window.location.reload()} className="btn-primary">Reload</button>
        </div>
      </div>
    );
  }
}
