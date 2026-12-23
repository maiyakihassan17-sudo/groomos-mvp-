import React from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';

interface RouteErrorBoundaryProps {
  routeName: string;
  onResetRoute?: () => void;
  children: React.ReactNode;
}

interface RouteErrorBoundaryState {
  hasError: boolean;
}

export class RouteErrorBoundary extends React.Component<
  RouteErrorBoundaryProps,
  RouteErrorBoundaryState
> {
  constructor(props: RouteErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): RouteErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error): void {
    console.warn(`[GroomOS route boundary: ${this.props.routeName}]`, error.message);
  }

  private handleRetry = () => {
    this.setState({ hasError: false });
    this.props.onResetRoute?.();
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="mx-auto max-w-lg rounded-2xl border border-[#E4E4E7] bg-white p-6 sm:p-8 text-center"
        >
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#F4F4F5] text-[#09090B]">
            <AlertCircle className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-[#09090B]">
            {this.props.routeName} hit an unexpected pause
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-[#71717A]">
            Your saved bookings, bag, and other tabs are safe. Try reloading this section.
          </p>
          <button
            type="button"
            onClick={this.handleRetry}
            className="mt-5 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#09090B] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#27272A] transition-colors"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Reload {this.props.routeName}
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
