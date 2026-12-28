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
  GroomingLane,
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
import { sanitizeCreatorRef } from './utils/monetizationAndTiming';
import { calculateCommissionSplit, formatNaira } from './utils/groomLogic';
import { DEFAULT_USER_LOCATION } from './utils/locationLogic';
import { AskFriendVoteOverlay } from './components/AskFriendVoteOverlay';
import {
  DISTRICT_COORDS,
  serializePartnerToShopLocation,
} from './utils/validationSchemas';
import { useLocalStorageState } from './hooks/useLocalStorageState';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { apiFetch, ensureSessionToken, readJsonSafely, resetSessionToken } from './utils/apiClient';
import {
  clearGuestFaceShapeDraft,
  loadGuestFaceShapeDraft,
  mergeFaceShapeIntoPreferences,
} from './utils/faceShapeStore';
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
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  // Module 1 state
  const [scanSubMode, setScanSubMode] = useState<ScanSubMode>('verified-looks');
  const [groomingLane, setGroomingLane] = useLocalStorageState<GroomingLane>(
    'groomos_grooming_lane_v1',
    'unisex'
  );
  const [groomingLaneExplicit, setGroomingLaneExplicit] = useLocalStorageState<boolean>(
    'groomos_grooming_lane_explicit_v1',
    false
  );
  const [gender, setGender] = useState<Gender>(() =>
    groomingLane === 'feminine' ? 'women' : 'men'
  );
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
  const [creatorRef] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      return sanitizeCreatorRef(new URLSearchParams(window.location.search).get('ref'));
    } catch {
      return null;
    }
  });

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
      const linkedLane: GroomingLane =
        preferences.groomingLane ??
        (preferences.hairContext === 'men'
          ? 'masculine'
          : preferences.hairContext === 'women'
          ? 'feminine'
          : 'unisex');
      setGroomingLane(linkedLane);
      setGender(linkedLane === 'feminine' ? 'women' : 'men');
    },
    [setCustomerRecord, setGroomingLane]
  );

  const handleRegisterFaceShape = useCallback(
    (update: {
      faceShape: FaceShape;
      confidenceRatio: number;
      source: 'gemini' | 'manual';
      lastScannedAt: string;
      gender: Gender;
      groomingLane?: GroomingLane;
    }) => {
      setCustomerRecord((prev) => {
        const mergedPrefs = mergeFaceShapeIntoPreferences(prev?.preferences, {
          faceShape: update.faceShape,
          confidenceRatio: update.confidenceRatio,
          source: update.source,
          lastScannedAt: update.lastScannedAt,
          hairContext: update.gender,
          groomingLane: update.groomingLane,
          defaultCity: userLocation.city ?? 'Abuja',
          defaultDistrict: userLocation.district ?? 'Wuse II',
        });
        const profile: CustomerProfileRecord = prev?.profile ?? {
          id: `guest-${guestId}`,
          role: 'customer',
          fullName: 'Guest User',
          displayHandle: 'guest',
        };
        return { profile, preferences: mergedPrefs };
      });
      void apiFetch('/api/customer/face-shape', {
        method: 'POST',
        body: JSON.stringify({
          faceShape: update.faceShape,
          confidenceRatio: update.confidenceRatio,
          source: update.source,
          lastScannedAt: update.lastScannedAt,
          groomingLane: update.groomingLane,
          gender: update.gender,
        }),
      })
        .then((res) => readJsonSafely(res))
        .catch(() => null);
    },
    [guestId, setCustomerRecord, userLocation.city, userLocation.district]
  );

  // Restore saved guest face-shape draft from IndexedDB when no scan is currently loaded
  useEffect(() => {
    let active = true;
    void loadGuestFaceShapeDraft().then((draft) => {
      if (!active || !draft) return;
      setFaceShape((curr) => (customerRecord?.preferences?.faceShape ? curr : draft.faceShape));
      setCustomerRecord((prev) => {
        if (prev?.preferences?.faceShape) return prev;
        const mergedPrefs = mergeFaceShapeIntoPreferences(prev?.preferences, {
          faceShape: draft.faceShape,
          confidenceRatio: draft.confidenceRatio,
          source: draft.source,
          lastScannedAt: draft.lastScannedAt,
          hairContext: draft.gender,
        });
        const profile: CustomerProfileRecord = prev?.profile ?? {
          id: `guest-${guestId}`,
          role: 'customer',
          fullName: 'Guest User',
          displayHandle: 'guest',
        };
        return { profile, preferences: mergedPrefs };
      });
    });
    return () => {
      active = false;
    };
  }, [guestId, setCustomerRecord]);

  const handleCustomerCompleted = useCallback(
    (profile: CustomerProfileRecord, preferences: CustomerPreferencesRecord) => {
      setCustomerRecord({ profile, preferences });
      setOnboardingStatus('completed');
      const completedLane: GroomingLane =
        preferences.groomingLane ??
        (preferences.hairContext === 'men'
          ? 'masculine'
          : preferences.hairContext === 'women'
          ? 'feminine'
          : 'unisex');
      setGroomingLane(completedLane);
      setGroomingLaneExplicit(true);
      setGender(completedLane === 'feminine' ? 'women' : 'men');
      setMapFilter(
        completedLane === 'masculine'
          ? "Men's Barber"
          : completedLane === 'feminine'
          ? "Women's Hair"
          : 'All'
      );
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

  const handleChangeGroomingLane = useCallback(
    (nextLane: GroomingLane) => {
      const nextGender: Gender = nextLane === 'feminine' ? 'women' : 'men';
      const nextHairContext =
        nextLane === 'masculine' ? 'men' : nextLane === 'feminine' ? 'women' : 'unisex';
      setGroomingLane(nextLane);
      setGroomingLaneExplicit(true);
      setGender(nextGender);
      setMapFilter(
        nextLane === 'masculine'
          ? "Men's Barber"
          : nextLane === 'feminine'
          ? "Women's Hair"
          : 'All'
      );
      const updatedIso = new Date().toISOString();
      // Only mutate customerRecord if a real/onboarding profile already exists (never fabricate Guest User @guest)
      setCustomerRecord((prev) => {
        if (!prev) return prev;
        return {
          profile: prev.profile,
          preferences: {
            ...prev.preferences,
            groomingLane: nextLane,
            hairContext: nextHairContext,
          },
        };
      });
      if (faceShape) {
        void apiFetch('/api/customer/face-shape', {
          method: 'POST',
          body: JSON.stringify({
            faceShape,
            confidenceRatio: customerRecord?.preferences?.faceConfidence ?? 0.8,
            source: customerRecord?.preferences?.faceShapeSource ?? 'manual',
            lastScannedAt: updatedIso,
            groomingLane: nextLane,
            gender: nextGender,
          }),
        })
          .then((res) => readJsonSafely(res))
          .catch(() => null);
      }
      notify(
        `Grooming lane set to ${nextLane === 'masculine' ? 'Masculine' : nextLane === 'feminine' ? 'Feminine' : 'Unisex'}.`,
        'emerald'
      );
    },
    [
      customerRecord?.preferences?.faceConfidence,
      customerRecord?.preferences?.faceShapeSource,
      faceShape,
      notify,
      setCustomerRecord,
      setGroomingLane,
      setGroomingLaneExplicit,
    ]
  );

  const handleSignOut = useCallback(async () => {
    try {
      await apiFetch('/api/auth/sign-out', { method: 'POST' });
    } catch {
      // Clear local identity even when offline
    }
    resetSessionToken();
    clearGuestLocalState();
    void clearGuestFaceShapeDraft();
    setGuestId(getOrCreateGuestId());
    setCustomerRecord(null);
    setPartnerDraft(null);
    setGroomingLane('unisex');
    setGroomingLaneExplicit(false);
    setMapFilter('All');
    setOnboardingOpen(false);
    setOnboardingStatus('unset');
    setActiveTab('scan');
    notify('Signed out · device draft cleared', 'obsidian');
  }, [
    notify,
    setCustomerRecord,
    setGroomingLane,
    setGroomingLaneExplicit,
    setOnboardingStatus,
    setPartnerDraft,
  ]);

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
          googleMapsQuotaExceeded={gmpQuotaExceeded}
        />
        <AskFriendVoteOverlay
          onNotify={notify}
          onBookStyle={(styleTag, styleName) => {
            setOnboardingStatus('browsing');
            handleFindStylistsFromScan(styleTag);
            notify(`Ready to book ${styleName}`, 'emerald');
          }}
        />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-[#F5F2EC] text-[#181512] pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-12">
      {gmpQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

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
              groomingLane={groomingLane}
              groomingLaneExplicit={groomingLaneExplicit}
              onChangeGroomingLane={handleChangeGroomingLane}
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
              registeredPreferences={customerRecord?.preferences ?? null}
              onRegisterFaceShape={handleRegisterFaceShape}
              onFindStylists={handleFindStylistsFromScan}
              onBookStyleHere={handleBookStyleHere}
              onShopStyleNeeds={handleShopNeedsFromScan}
              onSponsoredClick={handleSponsoredClick}
              onNotify={notify}
              products={SHOP_PRODUCTS}
              creatorRef={creatorRef}
              onAddToCart={handleAddToCart}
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
              groomingLane={groomingLane}
              onChangeGroomingLane={handleChangeGroomingLane}
              googleMapsQuotaExceeded={gmpQuotaExceeded}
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
              creatorRef={creatorRef}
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
              groomingLane={groomingLane}
              onChangeGroomingLane={handleChangeGroomingLane}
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
        googleMapsQuotaExceeded={gmpQuotaExceeded}
      />

      <RouteErrorBoundary routeName="Studio Reviews">
        <StudioReviewsModal
          shop={reviewModalShop}
          defaultAuthorName={customerRecord?.profile.fullName || ''}
          onClose={() => setReviewModalShop(null)}
          onBookStudio={handleBookSlotFromMap}
          onSummaryUpdated={handleReviewSummaryUpdated}
          onNotify={notify}
        />
      </RouteErrorBoundary>

      {/* Minimalist Toast Notification */}
      <div
        aria-live="polite"
        className="pointer-events-none fixed bottom-[calc(env(safe-area-inset-bottom)+4.75rem)] md:bottom-5 left-4 right-4 md:left-auto md:right-5 z-50 flex flex-col items-end gap-2 md:max-w-sm"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className="pointer-events-auto flex w-full md:w-auto items-center justify-between gap-2.5 rounded-xl border border-[#2A303C] bg-[#181512] px-3.5 py-2.5 text-xs font-medium text-[#F5F2EC] shadow-lg"
          >
            <div className="flex items-center gap-2 min-w-0">
              {t.tone === 'emerald' ? (
                <Check className="h-3.5 w-3.5 shrink-0 text-[#3FA37A]" aria-hidden="true" />
              ) : (
                <Info className="h-3.5 w-3.5 shrink-0 text-[#D4A359]" aria-hidden="true" />
              )}
              <span className="leading-snug">{t.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
              aria-label="Dismiss notification"
              className="shrink-0 text-[#F5F2EC]/65 hover:text-[#F5F2EC] min-w-[28px] min-h-[28px] flex items-center justify-center"
            >
              ×
            </button>
          </div>
        ))}
      </div>

      {/* Shared 24-hour Ask Friends Vote Sheet (opens when URL has ?poll=<token> or ?vote=<token>) */}
      <AskFriendVoteOverlay
        onNotify={notify}
        onBookStyle={(styleTag, styleName) => {
          handleFindStylistsFromScan(styleTag);
          notify(`Ready to book ${styleName}`, 'emerald');
        }}
      />
    </div>
  );
}
