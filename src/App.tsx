import React, { useCallback, useEffect, useState } from 'react';
import { Check, CloudOff, Info } from 'lucide-react';
import {
  AdCampaign,
  BookingTicket,
  CartItem,
  CustomerPreferencesRecord,
  CustomerProfileRecord,
  FaceShape,
  Gender,
  HairGoal,
  MapFilter,
  NavTab,
  OnboardingStatus,
  OnboardingTrack,
  PaymentMode,
  ProductItem,
  QueueEntry,
  SalonPartnerDraft,
  SavedLookItem,
  SavedScanResult,
  SavedTryOnResult,
  ScanSubMode,
  ShopCategory,
  ShopLocation,
  StylistSplitConfig,
  ToastMessage,
  TouchUpReminder,
  UserLocationContext,
} from './types/groomos';
import {
  ALL_PILOT_LOCATIONS,
  INITIAL_AD_CAMPAIGNS,
  INITIAL_QUEUE_ENTRIES,
  INITIAL_STYLIST_SPLITS,
  SHOP_PRODUCTS,
} from './data/seedData';
import { calculateCommissionSplit, formatNaira } from './utils/groomLogic';
import { DEFAULT_USER_LOCATION } from './utils/locationLogic';
import {
  DISTRICT_COORDS,
  serializePartnerToShopLocation,
} from './utils/validationSchemas';
import { useLocalStorageState } from './hooks/useLocalStorageState';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { apiFetch, ensureSessionToken, resetSessionToken } from './utils/apiClient';
import {
  CUSTOMER_DRAFT_KEY,
  ONBOARDING_STATUS_KEY,
  SALON_DRAFT_KEY,
  clearGuestLocalState,
  getOrCreateGuestId,
  shouldShowFirstTimeGate,
} from './utils/guestOnboarding';
import { installWebVitalsObserver, trackEvent } from './utils/telemetry';
import { NavigationShell } from './components/NavigationShell';
import { RouteErrorBoundary } from './components/RouteErrorBoundary';
import { StyleScanView } from './components/StyleScanView';
import { NearbyMapView } from './components/NearbyMapView';
import { BookQueueView } from './components/BookQueueView';
import { ShopView } from './components/ShopView';
import { CartDrawer } from './components/CartDrawer';
import { PortalView } from './components/PortalView';
import { OnboardingModal } from './components/OnboardingModal';
import { StudioReviewsModal } from './components/StudioReviewsModal';
import { WelcomeGate } from './components/WelcomeGate';

export default function App() {
  const isOnline = useOnlineStatus();

  const [activeTab, setActiveTab] = useState<NavTab>('scan');
  const [portalSubTab, setPortalSubTab] = useState<'salon' | 'ads' | 'admin'>('salon');
  const [slotVersions, setSlotVersions] = useState<Record<string, number>>({});
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('sandbox');
  const [reviewModalShop, setReviewModalShop] = useState<ShopLocation | null>(null);
  const [ratingOverrides, setRatingOverrides] = useState<
    Record<string, { rating: number; reviewCount: number }>
  >({});

  // Module 1 state
  const [scanSubMode, setScanSubMode] = useState<ScanSubMode>('verified-looks');
  const [gender, setGender] = useState<Gender>('women');
  const [faceShape, setFaceShape] = useState<FaceShape>('Oval');
  const [hairGoal, setHairGoal] = useState<HairGoal>('Protective/Long');

  // Module 2 & 3 cross-module discovery/booking selection
  const [selectedShopId, setSelectedShopId] = useState<string>(ALL_PILOT_LOCATIONS[0].id);
  const [preselectedServiceId, setPreselectedServiceId] = useState<string | null>(null);
  const [mapFilter, setMapFilter] = useState<MapFilter>('All');
  const [mapStyleFilterTag, setMapStyleFilterTag] = useState<string | null>(null);
  const [userLocation, setUserLocation] = useLocalStorageState<UserLocationContext>(
    'groomos_user_location_v1',
    DEFAULT_USER_LOCATION
  );

  // Module 4 Shop state
  const [shopCategory, setShopCategory] = useState<ShopCategory>('All');
  const [shopStyleHint, setShopStyleHint] = useState<string | null>(null);
  const [isCartOpen, setIsCartOpen] = useState(false);

  // Persistent state in localStorage (session tokens are NEVER stored here)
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
  const [savedLooks, setSavedLooks] = useLocalStorageState<SavedLookItem[]>(
    'groomos_saved_looks_v1',
    []
  );
  const [reminders, setReminders] = useLocalStorageState<TouchUpReminder[]>(
    'groomos_touchup_reminders_v1',
    []
  );
  const [customerRecord, setCustomerRecord] = useLocalStorageState<{
    profile: CustomerProfileRecord;
    preferences: CustomerPreferencesRecord;
  } | null>('groomos_customer_profile_v1', null);
  const [partnerDraft, setPartnerDraft] = useLocalStorageState<SalonPartnerDraft | null>(
    'groomos_partner_draft_v1',
    null
  );
  const [onboardingStatus, setOnboardingStatus] = useLocalStorageState<OnboardingStatus>(
    ONBOARDING_STATUS_KEY,
    'unset'
  );
  const [guestId, setGuestId] = useState<string>(() => getOrCreateGuestId());
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [onboardingTrack, setOnboardingTrack] = useState<OnboardingTrack>('customer');
  const [preselectedChairId, setPreselectedChairId] = useState<string | null>(null);

  const partnerShopLocation = partnerDraft ? serializePartnerToShopLocation(partnerDraft) : null;
  const baseLocations: ShopLocation[] = partnerShopLocation
    ? [...ALL_PILOT_LOCATIONS, partnerShopLocation]
    : ALL_PILOT_LOCATIONS;
  const allLocations: ShopLocation[] = baseLocations.map((loc) => {
    const ov = ratingOverrides[loc.id];
    return ov ? { ...loc, rating: ov.rating, reviewCount: ov.reviewCount } : loc;
  });

  const handleOpenOnboarding = useCallback((track: OnboardingTrack) => {
    setOnboardingTrack(track);
    setOnboardingOpen(true);
  }, []);

  const handleAccountLinked = useCallback(
    (profile: CustomerProfileRecord, preferences: CustomerPreferencesRecord) => {
      setCustomerRecord({ profile, preferences });
    },
    [setCustomerRecord]
  );

  const handleCustomerCompleted = useCallback(
    (profile: CustomerProfileRecord, preferences: CustomerPreferencesRecord) => {
      setCustomerRecord({ profile, preferences });
      setOnboardingStatus('completed');
      if (preferences.hairContext === 'men' || preferences.hairContext === 'women') {
        setGender(preferences.hairContext);
      }
      const cityName = preferences.city || 'Abuja';
      const coords =
        preferences.locationConsent &&
        typeof preferences.lat === 'number' &&
        typeof preferences.lng === 'number'
          ? { lat: preferences.lat, lng: preferences.lng, source: 'gps' as const }
          : { ...(DISTRICT_COORDS[preferences.district] ?? DISTRICT_COORDS['Wuse II']), source: 'area' as const };
      setUserLocation({
        label: `${preferences.district}, ${cityName}`,
        city: cityName === 'Lagos' || cityName === 'Port Harcourt' ? cityName : 'Abuja',
        source: coords.source,
        lat: coords.lat,
        lng: coords.lng,
        district: preferences.district,
      });
      setActiveTab('scan');
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [setCustomerRecord, setOnboardingStatus, setUserLocation]
  );

  const handlePartnerSaved = useCallback(
    (partner: SalonPartnerDraft, shopLocation: ShopLocation | null) => {
      setPartnerDraft(partner);
      setOnboardingStatus('completed');
      if (shopLocation) {
        setSelectedShopId(shopLocation.id);
      }
      if (partner.verificationStatus === 'pending_review') {
        setPortalSubTab('salon');
        setActiveTab('portal');
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    },
    [setOnboardingStatus, setPartnerDraft]
  );

  const handlePartnerStatusChanged = useCallback(
    (updated: SalonPartnerDraft) => {
      if (partnerDraft?.id && updated.id === partnerDraft.id) {
        setPartnerDraft(updated);
      }
    },
    [partnerDraft?.id, setPartnerDraft]
  );

  const handleReviewSummaryUpdated = useCallback(
    (shopId: string, rating: number, reviewCount: number) => {
      setRatingOverrides((prev) => ({
        ...prev,
        [shopId]: { rating, reviewCount },
      }));
    },
    []
  );

  // Bootstrap in-memory session, Web Vitals telemetry, catalog config, and session bookings
  useEffect(() => {
    installWebVitalsObserver();
    void ensureSessionToken().then(async (token) => {
      if (!token) return;
      try {
        const res = await fetch('/api/bookings', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const data = (await res.json()) as { bookings?: BookingTicket[] };
        if (Array.isArray(data.bookings) && data.bookings.length > 0) {
          setBookings((prev) => {
            const seen = new Set(data.bookings!.map((b) => b.id));
            return [...data.bookings!, ...prev.filter((b) => !seen.has(b.id))];
          });
        }
      } catch {
        // Offline / slow network fallback keeps local bookings active
      }
    });
    fetch('/api/catalog')
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as {
          slotVersions?: Record<string, number>;
          paymentMode?: PaymentMode;
        };
        if (data.slotVersions && typeof data.slotVersions === 'object') {
          setSlotVersions(data.slotVersions);
        }
        if (data.paymentMode === 'live' || data.paymentMode === 'sandbox') {
          setPaymentMode(data.paymentMode);
        }
      })
      .catch(() => {
        // Offline / slow network fallback keeps local catalog active
      });
  }, []);

  const handleSlotVersionUpdate = useCallback((slotKey: string, version: number) => {
    setSlotVersions((prev) => ({ ...prev, [slotKey]: version }));
  }, []);

  // Scroll-to-top fires STRICTLY on primary tab/route changes
  const handleSelectTab = useCallback((tab: NavTab) => {
    setActiveTab((prev) => {
      if (prev !== tab) {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
      return tab;
    });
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

  const handleSignOut = useCallback(async () => {
    try {
      await apiFetch('/api/auth/sign-out', { method: 'POST' });
    } catch {
      // Clear local identity even when offline
    }
    resetSessionToken();
    clearGuestLocalState();
    setGuestId(getOrCreateGuestId());
    setCustomerRecord(null);
    setPartnerDraft(null);
    setOnboardingOpen(false);
    setOnboardingStatus('unset');
    setActiveTab('scan');
    notify('Signed out · device draft cleared', 'obsidian');
  }, [notify, setCustomerRecord, setOnboardingStatus, setPartnerDraft]);

  // Cross-module handlers from AI Style Scan
  const handleFindStylistsFromScan = (styleTag: string) => {
    const normalized = styleTag.toLowerCase();
    const matchedShop = allLocations.find((s) =>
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
    setPreselectedServiceId(null);
    handleSelectTab('book');
  };

  // Scan / Try-On / Profile 1-tap "Book This Style Here" -> Pre-fill exact studio + service (+ optional chair)
  const handleBookStyleHere = useCallback(
    (shopId: string, serviceId: string, styleName: string, chairId?: string) => {
      setSelectedShopId(shopId);
      setPreselectedServiceId(serviceId);
      setPreselectedChairId(chairId ?? null);
      handleSelectTab('book');
      const studio = allLocations.find((s) => s.id === shopId);
      notify(
        `Pre-filled ${styleName} at ${studio?.name ?? 'selected studio'}`,
        'obsidian'
      );
    },
    [allLocations, handleSelectTab, notify]
  );

  // Booking Confirmation -> Persist + Push to Salon OS Floor Queue + Toast
  const handleConfirmBooking = (ticket: BookingTicket) => {
    setBookings((prev) => {
      if (prev.some((b) => b.id === ticket.id)) return prev;
      return [ticket, ...prev];
    });
    const studio = allLocations.find((s) => s.id === ticket.shopId);
    const stylistName = studio?.leadStylist ?? 'Amina';

    const newQueueEntry: QueueEntry = {
      id: `q-${ticket.id}`,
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
    setQueue((prev) => {
      if (prev.some((q) => q.id === newQueueEntry.id)) return prev;
      return [newQueueEntry, ...prev];
    });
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
    trackEvent('bag_added', product.priceNgn, { productId: product.id, category: product.category });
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

  const handleToggleSaveLook = useCallback(
    (look: SavedLookItem) => {
      setSavedLooks((prev) => {
        const exists = prev.some((item) => item.name.toLowerCase() === look.name.toLowerCase());
        if (exists) {
          notify(`Removed ${look.name} from Saved Looks`, 'obsidian');
          return prev.filter((item) => item.name.toLowerCase() !== look.name.toLowerCase());
        }
        notify(`Saved ${look.name} to your Profile`, 'emerald');
        return [look, ...prev].slice(0, 12);
      });
    },
    [notify, setSavedLooks]
  );

  const handleAddReminder = useCallback(
    (reminder: TouchUpReminder) => {
      setReminders((prev) => {
        const filtered = prev.filter((r) => r.id !== reminder.id);
        return [reminder, ...filtered].slice(0, 8);
      });
      notify(`Reminder set · ${reminder.cadenceLabel} (${reminder.dueDateLabel})`, 'emerald');
    },
    [notify, setReminders]
  );

  const handleDeleteReminder = useCallback(
    (id: string) => {
      setReminders((prev) => prev.filter((r) => r.id !== id));
      notify('Touch-up reminder removed', 'obsidian');
    },
    [notify, setReminders]
  );

  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const showWelcomeGate = shouldShowFirstTimeGate({
    onboardingStatus,
    hasCustomerProfile: Boolean(customerRecord?.profile),
    hasPartnerDraft: Boolean(partnerDraft),
  });
  const hasSavedOnboardingDraft = (() => {
    if (typeof window === 'undefined') return false;
    try {
      return Boolean(
        window.localStorage.getItem(CUSTOMER_DRAFT_KEY) ||
          window.localStorage.getItem(SALON_DRAFT_KEY)
      );
    } catch {
      return false;
    }
  })();

  if (showWelcomeGate) {
    return (
      <>
        <WelcomeGate
          hasSavedDraft={hasSavedOnboardingDraft}
          onSelectTrack={(track) => {
            setOnboardingStatus('browsing');
            handleOpenOnboarding(track);
          }}
          onBrowseFirst={() => {
            setOnboardingStatus('browsing');
            notify('Browsing as guest — tap Finish Sign-Up anytime', 'obsidian');
          }}
        />
        <OnboardingModal
          isOpen={onboardingOpen}
          initialTrack={onboardingTrack}
          guestId={guestId}
          firstRunMode
          onClose={() => setOnboardingOpen(false)}
          existingCustomer={customerRecord}
          existingPartner={partnerDraft}
          onAccountLinked={handleAccountLinked}
          onCustomerCompleted={handleCustomerCompleted}
          onPartnerSaved={handlePartnerSaved}
          onNotify={notify}
        />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-[#09090B] pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-12">
      <NavigationShell
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        cartCount={cartCount}
        bookingsCount={bookings.length}
        onOpenCart={() => setIsCartOpen(true)}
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

      <main className="mx-auto max-w-7xl px-4 py-5 sm:px-6 sm:py-8 lg:px-8">
        {activeTab === 'scan' && (
          <RouteErrorBoundary routeName="Style Scan">
            <StyleScanView
              subMode={scanSubMode}
              onChangeSubMode={setScanSubMode}
              gender={gender}
              onChangeGender={setGender}
              faceShape={faceShape}
              onChangeFaceShape={setFaceShape}
              hairGoal={hairGoal}
              onChangeHairGoal={setHairGoal}
              locations={allLocations}
              userLocation={userLocation}
              onChangeLocation={setUserLocation}
              savedScan={savedScan}
              onSaveScan={setSavedScan}
              savedTryOn={savedTryOn}
              onSaveTryOn={setSavedTryOn}
              savedLooks={savedLooks}
              onToggleSaveLook={handleToggleSaveLook}
              reminders={reminders}
              onAddReminder={handleAddReminder}
              campaigns={campaigns}
              onFindStylists={handleFindStylistsFromScan}
              onBookStyleHere={handleBookStyleHere}
              onShopStyleNeeds={handleShopNeedsFromScan}
              onSponsoredClick={handleSponsoredClick}
              onNotify={notify}
            />
          </RouteErrorBoundary>
        )}

        {activeTab === 'map' && (
          <RouteErrorBoundary routeName="Nearby Map">
            <NearbyMapView
              locations={allLocations}
              selectedShopId={selectedShopId}
              onSelectShop={setSelectedShopId}
              activeFilter={mapFilter}
              onChangeFilter={setMapFilter}
              styleFilterTag={mapStyleFilterTag}
              onClearStyleFilter={() => setMapStyleFilterTag(null)}
              userLocation={userLocation}
              onChangeLocation={setUserLocation}
              onBookSlot={handleBookSlotFromMap}
              onOpenReviews={(shop) => setReviewModalShop(shop)}
            />
          </RouteErrorBoundary>
        )}

        {activeTab === 'book' && (
          <RouteErrorBoundary routeName="Book & Queue">
            <BookQueueView
              locations={allLocations}
              selectedShopId={selectedShopId}
              onSelectShop={setSelectedShopId}
              preselectedServiceId={preselectedServiceId}
              onClearPreselectedService={() => setPreselectedServiceId(null)}
              preselectedChairId={preselectedChairId}
              onClearPreselectedChair={() => setPreselectedChairId(null)}
              partnerChairs={
                partnerShopLocation && selectedShopId === partnerShopLocation.id
                  ? partnerDraft?.chairs ?? []
                  : []
              }
              customerProfile={customerRecord?.profile ?? null}
              onOpenOnboarding={handleOpenOnboarding}
              userLocation={userLocation}
              bookings={bookings}
              reminders={reminders}
              onAddReminder={handleAddReminder}
              slotVersions={slotVersions}
              onSlotVersionUpdate={handleSlotVersionUpdate}
              onConfirmBooking={handleConfirmBooking}
              onNotify={notify}
              paymentMode={paymentMode}
              onOpenReviews={(shop) => setReviewModalShop(shop)}
            />
          </RouteErrorBoundary>
        )}

        {activeTab === 'shop' && (
          <RouteErrorBoundary routeName="Shop">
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
          </RouteErrorBoundary>
        )}

        {activeTab === 'portal' && (
          <RouteErrorBoundary routeName="Profile">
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
              bookings={bookings}
              savedScan={savedScan}
              savedLooks={savedLooks}
              onToggleSaveLook={handleToggleSaveLook}
              reminders={reminders}
              onDeleteReminder={handleDeleteReminder}
              onBookStyleHere={handleBookStyleHere}
              onOpenScan={() => handleSelectTab('scan')}
              onOpenBook={() => handleSelectTab('book')}
              subTab={portalSubTab}
              onChangeSubTab={setPortalSubTab}
              customerProfile={customerRecord?.profile ?? null}
              customerPreferences={customerRecord?.preferences ?? null}
              partnerDraft={partnerDraft}
              onboardingStatus={onboardingStatus}
              onOpenOnboarding={handleOpenOnboarding}
              onSignOut={() => void handleSignOut()}
              onPartnerStatusChanged={handlePartnerStatusChanged}
              onNotify={notify}
            />
          </RouteErrorBoundary>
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

      <OnboardingModal
        isOpen={onboardingOpen}
        initialTrack={onboardingTrack}
        guestId={guestId}
        firstRunMode={onboardingStatus !== 'completed'}
        onClose={() => setOnboardingOpen(false)}
        existingCustomer={customerRecord}
        existingPartner={partnerDraft}
        onAccountLinked={handleAccountLinked}
        onCustomerCompleted={handleCustomerCompleted}
        onPartnerSaved={handlePartnerSaved}
        onNotify={notify}
      />

      <StudioReviewsModal
        shop={reviewModalShop}
        defaultAuthorName={customerRecord?.profile.fullName || ''}
        onClose={() => setReviewModalShop(null)}
        onSummaryUpdated={handleReviewSummaryUpdated}
        onNotify={notify}
      />

      {/* Minimalist Toast Notification */}
      <div
        aria-live="polite"
        className="pointer-events-none fixed bottom-[calc(env(safe-area-inset-bottom)+4.75rem)] md:bottom-5 left-4 right-4 md:left-auto md:right-5 z-50 flex flex-col items-end gap-2 md:max-w-sm"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className="pointer-events-auto flex w-full md:w-auto items-center justify-between gap-2.5 rounded-xl border border-[#27272A] bg-[#09090B] px-3.5 py-2.5 text-xs font-medium text-white shadow-lg"
          >
            <div className="flex items-center gap-2 min-w-0">
              {t.tone === 'emerald' ? (
                <Check className="h-3.5 w-3.5 shrink-0 text-[#059669]" aria-hidden="true" />
              ) : (
                <Info className="h-3.5 w-3.5 shrink-0 text-[#2563EB]" aria-hidden="true" />
              )}
              <span className="leading-snug">{t.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
              aria-label="Dismiss notification"
              className="shrink-0 text-white/60 hover:text-white min-w-[28px] min-h-[28px] flex items-center justify-center"
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
