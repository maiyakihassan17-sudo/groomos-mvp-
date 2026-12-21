import React, { useEffect, useState } from 'react';
import {
  CalendarCheck,
  ChevronDown,
  ChevronRight,
  Download,
  LayoutDashboard,
  MapPin,
  Megaphone,
  ScanFace,
  Scissors,
  ShoppingBag,
  Sparkles,
  X,
} from 'lucide-react';
import { NavTab, ScanSubMode } from '../types/groomos';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface NavigationShellProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  cartCount: number;
  bookingsCount?: number;
  onOpenCart: () => void;
  onQuickJumpScanMode?: (subMode: ScanSubMode) => void;
  onQuickJumpPortalMode?: (subTab: 'salon' | 'ads') => void;
}

const NAV_ITEMS: {
  id: NavTab;
  label: string;
  mobileLabel: string;
  description: string;
  icon: React.FC<{ className?: string; strokeWidth?: number }>;
}[] = [
  {
    id: 'scan',
    label: 'AI Style Scan',
    mobileLabel: 'Scan',
    description: 'Face-shape & virtual hair try-on',
    icon: ScanFace,
  },
  {
    id: 'map',
    label: 'Nearby Map',
    mobileLabel: 'Map',
    description: 'Live Abuja wait times & distance',
    icon: MapPin,
  },
  {
    id: 'book',
    label: 'Book & Queue',
    mobileLabel: 'Book',
    description: 'Lock slots with 25% deposit',
    icon: CalendarCheck,
  },
  {
    id: 'shop',
    label: 'Shop',
    mobileLabel: 'Shop',
    description: 'Wigs, braids & grooming gear',
    icon: ShoppingBag,
  },
  {
    id: 'portal',
    label: 'Portal',
    mobileLabel: 'Portal',
    description: 'Offline Salon OS & Brand Ads',
    icon: LayoutDashboard,
  },
];

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white px-2.5 sm:px-3 py-2 text-xs font-medium text-[#09090B] hover:bg-[#F4F4F5] transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
      >
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="hidden sm:inline">Install App</span>
        <span className="sm:hidden">Install</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white px-2.5 sm:px-3 py-2 text-xs font-medium text-[#09090B] hover:bg-[#F4F4F5] transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Install</span>
        </button>

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          >
            <div className="w-full max-w-sm rounded-xl border border-[#E4E4E7] bg-white p-6 shadow-lg">
              <div className="flex items-start justify-between gap-4">
                <h3 id="ios-install-title" className="text-base font-semibold text-[#09090B]">
                  Install GroomOS on iPhone
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close install guide"
                  className="rounded-lg p-1.5 text-[#71717A] hover:bg-[#F4F4F5] hover:text-[#09090B] min-h-[40px] min-w-[40px] inline-flex items-center justify-center"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-[#71717A]">
                1. Tap the <strong className="text-[#09090B]">Share</strong> button in your Safari toolbar.
                <br />
                2. Scroll down and select <strong className="text-[#09090B]">Add to Home Screen</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full rounded-lg bg-[#09090B] py-2.5 text-sm font-medium text-white hover:bg-[#27272A] transition-colors min-h-[44px]"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const NavigationShell: React.FC<NavigationShellProps> = ({
  activeTab,
  onSelectTab,
  cartCount,
  bookingsCount = 0,
  onOpenCart,
  onQuickJumpScanMode,
  onQuickJumpPortalMode,
}) => {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  const activeNavItem = NAV_ITEMS.find((item) => item.id === activeTab) ?? NAV_ITEMS[0];

  useEffect(() => {
    if (!isMobileMenuOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsMobileMenuOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMobileMenuOpen]);

  const handleMobileSelectTab = (tab: NavTab) => {
    onSelectTab(tab);
    setIsMobileMenuOpen(false);
  };

  return (
    <>
      {/* Desktop & Mobile Top Header (52px on mobile, 64px on desktop) */}
      <header className="sticky top-0 z-40 border-b border-[#E4E4E7] bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-[52px] md:h-16 max-w-7xl items-center justify-between gap-2 md:gap-8 px-3.5 sm:px-6 lg:px-8">
          {/* Zone 1: Single-element Brand Wordmark */}
          <button
            type="button"
            onClick={() => onSelectTab('scan')}
            className="text-lg font-bold tracking-tight text-[#09090B] whitespace-nowrap shrink-0 min-h-[40px] flex items-center focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#09090B]"
          >
            GroomOS
          </button>

          {/* Mobile Quick Page Switcher (opens Thumb-Zone Navigation Sheet) */}
          <button
            type="button"
            onClick={() => setIsMobileMenuOpen(true)}
            aria-expanded={isMobileMenuOpen}
            aria-controls="mobile-nav-sheet"
            aria-label={`Current screen: ${activeNavItem.label}. Open quick navigation menu`}
            className="md:hidden inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5 text-xs font-semibold text-[#09090B] hover:bg-[#F4F4F5] active:scale-[0.98] transition-all whitespace-nowrap min-h-[40px] max-w-[156px]"
          >
            <span className="truncate">{activeNavItem.label}</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#71717A]" aria-hidden="true" />
          </button>

          {/* Zone 2: Desktop Concise Single-Line Nav Links */}
          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-6">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#09090B] ${
                    active ? 'text-[#09090B]' : 'text-[#71717A] hover:text-[#09090B]'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#09090B]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Action Cluster */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={onOpenCart}
              aria-label={`Open shopping bag (${cartCount} items)`}
              className="inline-flex items-center gap-1.5 sm:gap-2 rounded-lg bg-[#09090B] px-3 sm:px-3.5 py-2 text-xs font-medium text-white hover:bg-[#27272A] transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
            >
              <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Bag</span>
              <span className="tabular-nums text-white/80">({cartCount})</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Fixed Bottom Thumb Tab Bar (64px height; combined with 52px header = 116px <= 15% of 844px) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-[#E4E4E7] bg-white/95 backdrop-blur-md shadow-[0_-6px_20px_rgba(9,9,11,0.06)] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid h-16 grid-cols-5 items-center px-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const badgeCount =
              item.id === 'shop' ? cartCount : item.id === 'book' ? bookingsCount : 0;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className="relative flex h-full min-h-[48px] flex-col items-center justify-center px-1 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#09090B]"
              >
                {/* Top active edge marker */}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 left-1/2 -translate-x-1/2 h-[2.5px] w-7 rounded-b-full bg-[#09090B]"
                  />
                )}

                <span
                  className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl px-2.5 py-1 transition-colors ${
                    active ? 'bg-[#F4F4F5] text-[#09090B]' : 'text-[#71717A] active:bg-[#F4F4F5]'
                  }`}
                >
                  <Icon
                    className="h-[19px] w-[19px]"
                    strokeWidth={active ? 2.25 : 1.75}
                    aria-hidden="true"
                  />
                  {badgeCount > 0 && (
                    <span
                      className={`absolute -top-0.5 right-0.5 min-w-[16px] h-[16px] rounded-full px-1 flex items-center justify-center text-[10px] font-semibold leading-none tabular-nums text-white ${
                        item.id === 'book' ? 'bg-[#059669]' : 'bg-[#09090B]'
                      }`}
                    >
                      {badgeCount > 9 ? '9+' : badgeCount}
                    </span>
                  )}
                  <span
                    className={`text-[11px] leading-tight tracking-tight whitespace-nowrap ${
                      active ? 'font-semibold text-[#09090B]' : 'font-medium text-[#71717A]'
                    }`}
                  >
                    {item.mobileLabel}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Mobile Thumb-Zone Navigation Sheet */}
      {isMobileMenuOpen && (
        <div
          id="mobile-nav-sheet"
          role="dialog"
          aria-modal="true"
          aria-label="Quick phone navigation"
          className="md:hidden fixed inset-0 z-50 flex items-end bg-black/40 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsMobileMenuOpen(false);
          }}
        >
          <div className="w-full rounded-t-3xl border-t border-[#E4E4E7] bg-white px-4 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl">
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#D4D4D8]" aria-hidden="true" />

            <div className="flex items-center justify-between pb-3 border-b border-[#E4E4E7]">
              <div>
                <h2 className="text-base font-bold text-[#09090B]">Navigate GroomOS</h2>
                <p className="text-xs text-[#71717A]">Tap any screen or shortcut below</p>
              </div>
              <button
                type="button"
                onClick={() => setIsMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] text-[#09090B] hover:bg-[#F4F4F5]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-3 space-y-1.5">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleMobileSelectTab(item.id)}
                    className={`flex w-full min-h-[56px] items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                      active
                        ? 'border-[#09090B] bg-[#09090B] text-white'
                        : 'border-[#E4E4E7] bg-white text-[#09090B] hover:bg-[#FAFAFA]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                          active ? 'bg-white/15 text-white' : 'bg-[#F4F4F5] text-[#09090B]'
                        }`}
                      >
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold truncate">{item.label}</p>
                        <p
                          className={`text-xs truncate ${
                            active ? 'text-white/75' : 'text-[#71717A]'
                          }`}
                        >
                          {item.description}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {item.id === 'shop' && cartCount > 0 && (
                        <span
                          className={`text-xs font-semibold tabular-nums ${
                            active ? 'text-white' : 'text-[#09090B]'
                          }`}
                        >
                          {cartCount} in bag
                        </span>
                      )}
                      {item.id === 'book' && bookingsCount > 0 && (
                        <span
                          className={`text-xs font-semibold tabular-nums ${
                            active ? 'text-white' : 'text-[#059669]'
                          }`}
                        >
                          {bookingsCount} active
                        </span>
                      )}
                      <ChevronRight
                        className={`h-4 w-4 ${active ? 'text-white/80' : 'text-[#71717A]'}`}
                        aria-hidden="true"
                      />
                    </div>
                  </button>
                );
              })}
            </div>

            {/* 1-Tap Quick Shortcuts to Popular Sub-Views */}
            <div className="mt-4 border-t border-[#E4E4E7] pt-3">
              <p className="mb-2 text-xs font-medium text-[#71717A]">Quick shortcuts</p>
              <div className="grid grid-cols-2 gap-2">
                {onQuickJumpScanMode && (
                  <button
                    type="button"
                    onClick={() => {
                      onQuickJumpScanMode('virtual-tryon');
                      setIsMobileMenuOpen(false);
                    }}
                    className="flex min-h-[44px] items-center gap-2 rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-2 text-xs font-semibold text-[#09090B] hover:bg-[#F4F4F5] whitespace-nowrap"
                  >
                    <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">Try On Style</span>
                  </button>
                )}
                {onQuickJumpPortalMode && (
                  <button
                    type="button"
                    onClick={() => {
                      onQuickJumpPortalMode('salon');
                      setIsMobileMenuOpen(false);
                    }}
                    className="flex min-h-[44px] items-center gap-2 rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-2 text-xs font-semibold text-[#09090B] hover:bg-[#F4F4F5] whitespace-nowrap"
                  >
                    <Scissors className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">Salon OS</span>
                  </button>
                )}
                {onQuickJumpPortalMode && (
                  <button
                    type="button"
                    onClick={() => {
                      onQuickJumpPortalMode('ads');
                      setIsMobileMenuOpen(false);
                    }}
                    className="flex min-h-[44px] items-center gap-2 rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-2 text-xs font-semibold text-[#09090B] hover:bg-[#F4F4F5] whitespace-nowrap"
                  >
                    <Megaphone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">Brand Ads</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileMenuOpen(false);
                    onOpenCart();
                  }}
                  className="flex min-h-[44px] items-center gap-2 rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-2 text-xs font-semibold text-[#09090B] hover:bg-[#F4F4F5] whitespace-nowrap"
                >
                  <ShoppingBag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate tabular-nums">Open Bag ({cartCount})</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
