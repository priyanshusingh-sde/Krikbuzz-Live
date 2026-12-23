import { Component } from 'react';

/**
 * Top-level React Error Boundary class component for graceful runtime recovery.
 */
export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected UI error occurred.',
    };
  }

  componentDidCatch(error, info) {
    if (import.meta.env.DEV) {
      console.error('[ErrorBoundary]', error, info);
    }
  }

  handleReload = () => {
    this.setState({ hasError: false, errorMessage: '' });
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-canvas p-6 text-charcoal">
          <div className="max-w-md space-y-4 rounded-[26px] bg-surface p-6 text-center wallet-card-shadow">
            <span className="inline-block rounded-full bg-lavender px-3 py-1 text-xs font-extrabold text-charcoal">
              Something went wrong
            </span>
            <h1 className="text-2xl font-black tracking-tight">Krikbuzz Live hit a snag</h1>
            <p className="text-sm text-charcoal/75">{this.state.errorMessage}</p>
            <button
              type="button"
              onClick={this.handleReload}
              className="rounded-full bg-charcoal px-6 py-2.5 text-sm font-bold text-lemon transition-opacity hover:opacity-90"
            >
              Reload match centre
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
