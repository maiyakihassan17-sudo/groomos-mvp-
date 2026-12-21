import React, { useCallback, useState } from 'react';
import { Check, CloudOff, Info } from 'lucide-react';
import {
  AdCampaign,
  BookingTicket,
  CartItem,
  FaceShape,
  Gender,
  HairGoal,
  MapFilter,
  NavTab,
  ProductItem,
  QueueEntry,
  SavedScanResult,
  SavedTryOnResult,
  ScanSubMode,
  ShopCategory,
  ShopLocation,
  StylistSplitConfig,
  ToastMessage,
} from './types/groomos';
import {
  ABUJA_LOCATIONS,
  INITIAL_AD_CAMPAIGNS,
  INITIAL_QUEUE_ENTRIES,
  INITIAL_STYLIST_SPLITS,
  SHOP_PRODUCTS,
} from './data/seedData';
import { calculateCommissionSplit, formatNaira } from './utils/groomLogic';
import { useLocalStorageState } from './hooks/useLocalStorageState';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { NavigationShell } from './components/NavigationShell';
import { StyleScanView } from './components/StyleScanView';
import { NearbyMapView } from './components/NearbyMapView';
import { BookQueueView } from './components/BookQueueView';
import { ShopView } from './components/ShopView';
import { CartDrawer } from './components/CartDrawer';
import { PortalView } from './components/PortalView';

export default function App() {
  const isOnline = useOnlineStatus();

  const [activeTab, setActiveTab] = useState<NavTab>('scan');
  const [portalSubTab, setPortalSubTab] = useState<'salon' | 'ads'>('salon');

  // Module 1 state
  const [scanSubMode, setScanSubMode] = useState<ScanSubMode>('face-shape');
  const [gender, setGender] = useState<Gender>('women');
  const [faceShape, setFaceShape] = useState<FaceShape>('Oval');
  const [hairGoal, setHairGoal] = useState<HairGoal>('Protective/Long');

  // Module 2 & 3 cross-module discovery/booking selection
  const [selectedShopId, setSelectedShopId] = useState<string>(ABUJA_LOCATIONS[0].id);
  const [mapFilter, setMapFilter] = useState<MapFilter>('All');
  const [mapStyleFilterTag, setMapStyleFilterTag] = useState<string | null>(null);

  // Module 4 Shop state
  const [shopCategory, setShopCategory] = useState<ShopCategory>('All');
  const [shopStyleHint, setShopStyleHint] = useState<string | null>(null);
  const [isCartOpen, setIsCartOpen] = useState(false);

  // Persistent state in localStorage
  const [bookings, setBookings] = useLocalStorageState<BookingTicket[]>('groomos_bookings_v1', []);
  const [cart, setCart] = useLocalStorageState<CartItem[]>('groomos_cart_v1', []);
  const [campaigns, setCampaigns] = useLocalStorageState<AdCampaign[]>(
    'groomos_campaigns_v1',
    INITIAL_AD_CAMPAIGNS
  );
  const [offlineMode, setOfflineMode] = useLocalStorageState<boolean>(
    'groomos_offline_mode_v1',
    false
  );
  const [queue, setQueue] = useLocalStorageState<QueueEntry[]>(
    'groomos_queue_v1',
    INITIAL_QUEUE_ENTRIES
  );
  const [stylistSplits, setStylistSplits] = useLocalStorageState<StylistSplitConfig[]>(
    'groomos_splits_v1',
    INITIAL_STYLIST_SPLITS
  );
  const [savedScan, setSavedScan] = useLocalStorageState<SavedScanResult | null>(
    'groomos_latest_scan_v1',
    null
  );
  const [savedTryOn, setSavedTryOn] = useLocalStorageState<SavedTryOnResult | null>(
    'groomos_latest_tryon_v1',
    null
  );

  const handleSelectTab = useCallback((tab: NavTab) => {
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const handleQuickJumpScanMode = useCallback((subMode: ScanSubMode) => {
    setScanSubMode(subMode);
    setActiveTab('scan');
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const handleQuickJumpPortalMode = useCallback((subTab: 'salon' | 'ads') => {
    setPortalSubTab(subTab);
    setActiveTab('portal');
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  // Toast notifications
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const notify = useCallback(
    (message: string, tone: ToastMessage['tone'] = 'obsidian') => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts([{ id, message, tone }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 2600);
    },
    []
  );

  // Cross-module handlers from AI Style Scan
  const handleFindStylistsFromScan = (styleTag: string) => {
    const normalized = styleTag.toLowerCase();
    const matchedShop = ABUJA_LOCATIONS.find((s) =>
      s.verifiedStyles.some((tag) => tag.toLowerCase().includes(normalized))
    );
    setMapStyleFilterTag(styleTag);
    if (matchedShop) {
      setMapFilter(matchedShop.category === 'men' ? "Men's Barber" : "Women's Hair");
    } else {
      setMapFilter(gender === 'men' ? "Men's Barber" : "Women's Hair");
    }
    handleSelectTab('map');
    notify(`Filtered Abuja studios verified for ${styleTag}`, 'obsidian');
  };

  const handleShopNeedsFromScan = (
    category: Exclude<ShopCategory, 'All'>,
    styleTag: string
  ) => {
    setShopCategory(category);
    setShopStyleHint(styleTag);
    handleSelectTab('shop');
  };

  const handleSponsoredClick = (
    campaignId: string,
    category: Exclude<ShopCategory, 'All'>
  ) => {
    setCampaigns((prev) =>
      prev.map((c) => (c.id === campaignId ? { ...c, clicks: c.clicks + 1 } : c))
    );
    setShopCategory(category);
    setShopStyleHint(null);
    handleSelectTab('shop');
  };

  // Map -> Book & Queue
  const handleBookSlotFromMap = (shop: ShopLocation) => {
    setSelectedShopId(shop.id);
    handleSelectTab('book');
  };

  // Booking Confirmation -> Persist + Push to Salon OS Floor Queue + Toast
  const handleConfirmBooking = (ticket: BookingTicket) => {
    setBookings((prev) => [ticket, ...prev]);
    const studio = ABUJA_LOCATIONS.find((s) => s.id === ticket.shopId);
    const stylistName = studio?.leadStylist ?? 'Amina';

    const newQueueEntry: QueueEntry = {
      id: `q-${Date.now()}`,
      queueCode: ticket.queueCode,
      customerName: ticket.customerName,
      serviceName: ticket.serviceName,
      stylistName,
      amountNgn: ticket.totalNgn,
      depositNgn: ticket.depositPaidNgn,
      status: 'Waiting',
      arrivalTime: new Date(ticket.createdAtIso).toLocaleTimeString('en-NG', {
        hour: '2-digit',
        minute: '2-digit',
      }),
    };
    setQueue((prev) => [newQueueEntry, ...prev]);
    notify(
      `${formatNaira(ticket.depositPaidNgn)} deposit locked · Split scheduled for ${stylistName}`,
      'emerald'
    );
  };

  // Cart Handlers
  const handleAddToCart = (product: ProductItem) => {
    setCart((prev) => {
      const existing = prev.find((item) => item.productId === product.id);
      if (existing) {
        return prev.map((item) =>
          item.productId === product.id ? { ...item, quantity: item.quantity + 1 } : item
        );
      }
      return [...prev, { productId: product.id, quantity: 1 }];
    });
    notify(`Added ${product.name} to bag`, 'obsidian');
  };

  const handleUpdateCartQty = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) =>
          item.productId === productId ? { ...item, quantity: item.quantity + delta } : item
        )
        .filter((item) => item.quantity > 0)
    );
  };

  const handleRemoveCartItem = (productId: string) => {
    setCart((prev) => prev.filter((item) => item.productId !== productId));
  };

  const handleClearCart = () => {
    setCart([]);
  };

  // Salon OS Handlers
  const handleToggleOffline = () => {
    setOfflineMode((prev) => {
      const next = !prev;
      notify(
        next
          ? 'Salon OS switched to Offline Mode (Saved Locally)'
          : 'Salon OS synced with Monnify ledger',
        next ? 'amber' : 'emerald'
      );
      return next;
    });
  };

  const handleAddWalkIn = (entry: Omit<QueueEntry, 'id' | 'queueCode' | 'arrivalTime'>) => {
    const code = `GRM-0${45 + queue.length}`;
    const nextEntry: QueueEntry = {
      ...entry,
      id: `q-${Date.now()}`,
      queueCode: code,
      arrivalTime: new Date().toLocaleTimeString('en-NG', {
        hour: '2-digit',
        minute: '2-digit',
      }),
    };
    setQueue((prev) => [nextEntry, ...prev]);
    notify(`${entry.customerName} added to queue (${code})`, 'obsidian');
  };

  const handleAdvanceQueueStatus = (id: string) => {
    setQueue((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        if (item.status === 'Waiting') {
          notify(`${item.customerName} marked Seated in ${item.stylistName}'s chair`, 'cobalt');
          return { ...item, status: 'Seated' };
        }
        if (item.status === 'Seated') {
          const cfg =
            stylistSplits.find((s) => s.stylistName === item.stylistName) ?? stylistSplits[0];
          const split = calculateCommissionSplit(item.amountNgn, cfg.stylistPct, cfg.platformPct);
          notify(
            `Completed · ${formatNaira(split.stylistNgn)} split settled for ${item.stylistName}`,
            'emerald'
          );
          return { ...item, status: 'Completed' };
        }
        return item;
      })
    );
  };

  const handleUpdateStylistPct = (id: string, stylistPct: number) => {
    setStylistSplits((prev) =>
      prev.map((cfg) => (cfg.id === id ? { ...cfg, stylistPct } : cfg))
    );
  };

  // Brand Ads Manager Handlers
  const handleToggleCampaignActive = (id: string) => {
    setCampaigns((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const nextActive = !c.active;
        notify(
          `${c.brandName} campaign ${nextActive ? 'set Live' : 'Paused'}`,
          nextActive ? 'emerald' : 'obsidian'
        );
        return { ...c, active: nextActive };
      })
    );
  };

  const handleCreateCampaign = (
    campaign: Omit<AdCampaign, 'id' | 'impressions' | 'clicks' | 'attributedSalesNgn'>
  ) => {
    const created: AdCampaign = {
      ...campaign,
      id: `ad-${Date.now()}`,
      impressions: 1200,
      clicks: 85,
      attributedSalesNgn: 42000,
    };
    setCampaigns((prev) => [created, ...prev]);
    notify(`Launched "${created.title}" live across GroomOS`, 'cobalt');
  };

  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-[#09090B] pb-28 md:pb-12">
      <NavigationShell
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        cartCount={cartCount}
        bookingsCount={bookings.length}
        onOpenCart={() => setIsCartOpen(true)}
        onQuickJumpScanMode={handleQuickJumpScanMode}
        onQuickJumpPortalMode={handleQuickJumpPortalMode}
      />

      {!isOnline && (
        <div
          role="status"
          className="border-b border-[#D97706]/30 bg-[#D97706]/10 px-4 py-2 text-center text-xs font-medium text-[#D97706]"
        >
          <span className="inline-flex items-center gap-1.5">
            <CloudOff className="h-3.5 w-3.5" aria-hidden="true" />
            Device offline — GroomOS cached workspace &amp; local Salon OS active.
          </span>
        </div>
      )}

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        {activeTab === 'scan' && (
          <StyleScanView
            subMode={scanSubMode}
            onChangeSubMode={setScanSubMode}
            gender={gender}
            onChangeGender={setGender}
            faceShape={faceShape}
            onChangeFaceShape={setFaceShape}
            hairGoal={hairGoal}
            onChangeHairGoal={setHairGoal}
            savedScan={savedScan}
            onSaveScan={setSavedScan}
            savedTryOn={savedTryOn}
            onSaveTryOn={setSavedTryOn}
            campaigns={campaigns}
            onFindStylists={handleFindStylistsFromScan}
            onShopStyleNeeds={handleShopNeedsFromScan}
            onSponsoredClick={handleSponsoredClick}
            onNotify={notify}
          />
        )}

        {activeTab === 'map' && (
          <NearbyMapView
            locations={ABUJA_LOCATIONS}
            selectedShopId={selectedShopId}
            onSelectShop={setSelectedShopId}
            activeFilter={mapFilter}
            onChangeFilter={setMapFilter}
            styleFilterTag={mapStyleFilterTag}
            onClearStyleFilter={() => setMapStyleFilterTag(null)}
            onBookSlot={handleBookSlotFromMap}
          />
        )}

        {activeTab === 'book' && (
          <BookQueueView
            locations={ABUJA_LOCATIONS}
            selectedShopId={selectedShopId}
            onSelectShop={setSelectedShopId}
            bookings={bookings}
            onConfirmBooking={handleConfirmBooking}
            onNotify={notify}
          />
        )}

        {activeTab === 'shop' && (
          <ShopView
            products={SHOP_PRODUCTS}
            activeCategory={shopCategory}
            onChangeCategory={setShopCategory}
            styleTagHint={shopStyleHint}
            onClearStyleTagHint={() => setShopStyleHint(null)}
            campaigns={campaigns}
            onAddToCart={handleAddToCart}
            onSponsoredClick={handleSponsoredClick}
          />
        )}

        {activeTab === 'portal' && (
          <PortalView
            offlineMode={offlineMode}
            onToggleOffline={handleToggleOffline}
            queue={queue}
            onAddWalkIn={handleAddWalkIn}
            onAdvanceQueueStatus={handleAdvanceQueueStatus}
            stylistSplits={stylistSplits}
            onUpdateStylistPct={handleUpdateStylistPct}
            campaigns={campaigns}
            onToggleCampaignActive={handleToggleCampaignActive}
            onCreateCampaign={handleCreateCampaign}
            subTab={portalSubTab}
            onChangeSubTab={setPortalSubTab}
          />
        )}
      </main>

      <CartDrawer
        isOpen={isCartOpen}
        onClose={() => setIsCartOpen(false)}
        cart={cart}
        products={SHOP_PRODUCTS}
        onUpdateQty={handleUpdateCartQty}
        onRemoveItem={handleRemoveCartItem}
        onClearCart={handleClearCart}
        onNotify={notify}
      />

      {/* Minimalist Toast Notification */}
      <div
        aria-live="polite"
        className="pointer-events-none fixed top-16 left-4 right-4 sm:left-auto sm:top-auto sm:bottom-5 sm:right-5 z-50 flex flex-col items-end gap-2 sm:max-w-sm"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className="pointer-events-auto flex w-full sm:w-auto items-center justify-between gap-2.5 rounded-lg border border-[#E4E4E7] bg-[#09090B] px-3.5 py-2.5 text-xs font-medium text-white shadow-lg"
          >
            <div className="flex items-center gap-2 min-w-0">
              {t.tone === 'emerald' ? (
                <Check className="h-3.5 w-3.5 shrink-0 text-[#059669]" aria-hidden="true" />
              ) : (
                <Info className="h-3.5 w-3.5 shrink-0 text-[#2563EB]" aria-hidden="true" />
              )}
              <span className="truncate">{t.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
              aria-label="Dismiss notification"
              className="shrink-0 text-white/60 hover:text-white px-1"
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
