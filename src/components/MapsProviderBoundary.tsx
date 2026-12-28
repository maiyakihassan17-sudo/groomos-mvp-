import React from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() || '';

export function isGoogleMapsKeyConfigured(): boolean {
  return MAPS_API_KEY.length > 0;
}

interface BoundaryState {
  failed: boolean;
}

class MapsSdkErrorBoundary extends React.Component<
  { fallback: React.ReactNode; children: React.ReactNode },
  BoundaryState
> {
  state: BoundaryState = { failed: false };

  static getDerivedStateFromError(): BoundaryState {
    return { failed: true };
  }

  componentDidCatch(): void {
    // Graceful degradation to interactive fallback map
  }

  render() {
    if (this.state.failed) return this.props.fallback;
    return this.props.children;
  }
}

interface MapsProviderBoundaryProps {
  quotaExceeded?: boolean;
  fallback: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Wraps child map views in `@vis.gl/react-google-maps` APIProvider when
 * `VITE_GOOGLE_MAPS_API_KEY` is configured and quota has not been exceeded.
 * Otherwise renders the provided interactive fallback map without crashing.
 */
export const MapsProviderBoundary: React.FC<MapsProviderBoundaryProps> = ({
  quotaExceeded = false,
  fallback,
  children,
}) => {
  if (!MAPS_API_KEY || quotaExceeded) {
    return <>{fallback}</>;
  }

  return (
    <MapsSdkErrorBoundary fallback={fallback}>
      <APIProvider
        apiKey={MAPS_API_KEY}
        language="en"
        region="NG"
        onLoad={() => {
          // SDK loaded cleanly
        }}
      >
        {children}
      </APIProvider>
    </MapsSdkErrorBoundary>
  );
};
