import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from './Button';

export interface ErrorBoundaryProps {
  scope: string;
  resetKey?: string | number | null;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    if (import.meta.env.DEV) {
      console.error(`[ErrorBoundary:${this.props.scope}]`, error, info.componentStack);
    }
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  private handleReset = () => {
    this.setState({ error: null });
  };

  render(): ReactNode {
    const { error } = this.state;
    if (!error) {
      return this.props.children;
    }

    const { scope, secondaryActionLabel, onSecondaryAction } = this.props;

    return (
      <div
        role="alert"
        className="flex h-full min-h-[160px] flex-col items-center justify-center gap-3 p-6 text-center"
      >
        <div className="flex h-10 w-10 items-center justify-center rounded-[8px] border border-[var(--status-err)]/40 bg-[var(--bg-surface)] text-[var(--status-err)]">
          <AlertTriangle className="h-5 w-5" strokeWidth={1.75} />
        </div>
        <div className="max-w-md space-y-1">
          <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
            {scope} encountered an error
          </h3>
          <p className="text-[12px] text-[var(--text-secondary)] break-words">
            {error.message || 'An unexpected rendering issue occurred.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button variant="primary" size="sm" onClick={this.handleReset}>
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </Button>
          {secondaryActionLabel && onSecondaryAction ? (
            <Button variant="secondary" size="sm" onClick={onSecondaryAction}>
              {secondaryActionLabel}
            </Button>
          ) : null}
        </div>
      </div>
    );
  }
}
