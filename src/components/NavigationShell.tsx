import React, { useState } from 'react';
import {
  CalendarCheck,
  Download,
  MapPin,
  ScanFace,
  ShoppingBag,
  User,
  X,
} from 'lucide-react';
import { NavTab } from '../types/groomos';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { formatBadgeCount } from '../utils/formatters';

interface NavigationShellProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  cartCount: number;
  bookingsCount?: number;
  onOpenCart: () => void;
}

const NAV_ITEMS: {
  id: NavTab;
  label: string;
  headerTitle: string;
  icon: React.FC<{ className?: string; strokeWidth?: number }>;
}[] = [
  { id: 'scan', label: 'Scan', headerTitle: 'Style Scan', icon: ScanFace },
  { id: 'map', label: 'Map', headerTitle: 'Nearby Map', icon: MapPin },
  { id: 'book', label: 'Book', headerTitle: 'Book & Queue', icon: CalendarCheck },
  { id: 'shop', label: 'Shop', headerTitle: 'Shop', icon: ShoppingBag },
  { id: 'portal', label: 'Profile', headerTitle: 'Profile', icon: User },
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
        className="hidden md:inline-flex items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white px-3 py-2 text-xs font-medium text-[#09090B] hover:bg-[#F4F4F5] transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
      >
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Install</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="hidden md:inline-flex items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white px-3 py-2 text-xs font-medium text-[#09090B] hover:bg-[#F4F4F5] transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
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
            <div className="w-full max-w-sm rounded-2xl border border-[#E4E4E7] bg-white p-6 shadow-lg">
              <div className="flex items-start justify-between gap-4">
                <h3 id="ios-install-title" className="text-base font-semibold text-[#09090B]">
                  Install GroomOS on iPhone
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close install guide"
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#71717A] hover:bg-[#F4F4F5] hover:text-[#09090B]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-[#71717A]">
                1. Tap the <strong className="text-[#09090B]">Share</strong> button in Safari.
                <br />
                2. Select <strong className="text-[#09090B]">Add to Home Screen</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full min-h-[44px] rounded-xl bg-[#09090B] py-2.5 text-sm font-medium text-white hover:bg-[#27272A] transition-colors"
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
}) => {
  const activeNav = NAV_ITEMS.find((item) => item.id === activeTab) ?? NAV_ITEMS[0];
  const bagBadge = formatBadgeCount(cartCount);

  return (
    <>
      {/* Single Clean Contextual Top Header (52px mobile, 64px desktop) */}
      <header className="sticky top-0 z-40 border-b border-[#E4E4E7]/90 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-[52px] md:h-16 max-w-7xl items-center justify-between gap-3 md:gap-8 px-4 sm:px-6 lg:px-8">
          {/* Brand Wordmark + Contextual Mobile Title */}
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => onSelectTab('scan')}
              className="text-base md:text-lg font-bold tracking-tight text-[#09090B] whitespace-nowrap shrink-0 min-h-[44px] flex items-center focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#09090B]"
            >
              GroomOS
            </button>
            <span aria-hidden="true" className="md:hidden text-[#D4D4D8] text-sm select-none">
              /
            </span>
            <span className="md:hidden text-sm font-medium text-[#71717A] truncate">
              {activeNav.headerTitle}
            </span>
          </div>

          {/* Desktop 5-Item Clean Typography Navigation */}
          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-7">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              const badge =
                item.id === 'shop'
                  ? formatBadgeCount(cartCount)
                  : item.id === 'book'
                  ? formatBadgeCount(bookingsCount)
                  : '';

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative inline-flex items-center gap-1.5 py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#09090B] ${
                    active ? 'text-[#09090B]' : 'text-[#71717A] hover:text-[#09090B]'
                  }`}
                >
                  <span>{item.label}</span>
                  {badge && (
                    <span className="text-[11px] font-semibold tabular-nums text-[#059669]">
                      {badge}
                    </span>
                  )}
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

          {/* Single Contextual Action: Bag only shown when count > 0 */}
          <div className="flex items-center gap-2 shrink-0 min-h-[44px]">
            <PWAInstallButton />
            {cartCount > 0 && (
              <button
                type="button"
                onClick={onOpenCart}
                aria-label={`Open bag with ${cartCount} item${cartCount === 1 ? '' : 's'}`}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#09090B] px-3 py-2 text-xs font-semibold text-white hover:bg-[#27272A] active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
              >
                <ShoppingBag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Bag</span>
                <span className="tabular-nums text-white/90">{bagBadge}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Sole Mobile Primary Navigation: 5-Tab Bottom Bar with Safe Area Inset */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-[#E4E4E7]/90 bg-white/95 backdrop-blur-md shadow-[0_-6px_24px_rgba(9,9,11,0.06)] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid h-16 grid-cols-5 items-center px-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const badgeText =
              item.id === 'shop'
                ? formatBadgeCount(cartCount)
                : item.id === 'book'
                ? formatBadgeCount(bookingsCount)
                : '';

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className="relative flex h-full min-h-[48px] flex-col items-center justify-center gap-1 px-1 transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#09090B]"
              >
                <span className="relative inline-flex items-center justify-center">
                  <Icon
                    className={`h-[21px] w-[21px] transition-colors ${
                      active ? 'text-[#09090B]' : 'text-[#71717A]'
                    }`}
                    strokeWidth={active ? 2.25 : 1.75}
                    aria-hidden="true"
                  />
                  {badgeText && (
                    <span
                      className={`absolute -top-1.5 -right-2.5 min-w-[16px] h-[16px] rounded-full px-1 flex items-center justify-center text-[10px] font-semibold leading-none tabular-nums text-white ${
                        item.id === 'book' ? 'bg-[#059669]' : 'bg-[#09090B]'
                      }`}
                    >
                      {badgeText}
                    </span>
                  )}
                </span>
                <span
                  className={`text-[11px] leading-none tracking-tight whitespace-nowrap ${
                    active ? 'font-semibold text-[#09090B]' : 'font-medium text-[#71717A]'
                  }`}
                >
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
};
