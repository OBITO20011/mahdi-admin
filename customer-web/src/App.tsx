import {DISPLAY_LOCALE} from './utils/displayLocale';
import {unsafeLiteParcelPrice,PARCEL_DEFINITION_MESSAGE} from './utils/saleUnitLabels';
import {scrollWindowTo} from './utils/scroll';
import {storefrontSaleUnit,storefrontUnitName, remainingStorefrontParcels,remainingStorefrontUnits,capStorefrontQuantity} from './utils/storefrontUnits';
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  Heart,
  ListFilter,
  PackageSearch,
  RefreshCw,
  RotateCcw,
  SearchX,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import { lazy, startTransition, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CATALOG_SEARCH_DEBOUNCE_MS, createCatalogRequestGate } from './utils/catalogRequestGate';
import { FloatingContactActions } from './components/FloatingContactActions';
import { GuidedStoreAssistant } from './components/GuidedStoreAssistant';
import { HomeCategoryMosaic } from './components/HomeCategoryMosaic';
import { MerchandisingSections } from './components/MerchandisingSections';
import { MobileStoreNav } from './components/MobileStoreNav';
import {cartUnitPresentation} from './utils/cartUnitPresentation';
import { ProductCard } from './components/ProductCard';
import { StoreHeader } from './components/StoreHeader';
import { StoreFooter } from './components/StoreFooter';
import { StoreHero } from './components/StoreHero';
import { DEFAULT_STOREFRONT_SETTINGS } from './config/store';
import { SEO_BRAND } from './config/seoBrand';
import {
  fetchPublicCartSnapshot,
  fetchPublicProductLink,
  fetchPublicProductCatalog,
  fetchPublicStorefrontMerchandising,
  fetchPublicConfigurableParcelOptions,
  findPublicProductLink,
  STOREFRONT_CATALOG_PAGE_SIZE,
} from './services/catalog.service';
import { fetchPublicStorefrontOffers } from './services/offers.service';
import { fetchPublicStorefrontSettings } from './services/storefront-settings.service';
import {
  CartItem,
  CatalogCategory,
  CatalogFacet,
  CatalogProduct,
  CatalogSummary,
  PublicCatalogQuery,
  ConfigurableParcelCartItem,
  ParcelInstanceSelection,
  PublicConfigurableParcelOption,
} from './types/catalog';
import { GuestOrderReceipt, LastGuestOrder } from './types/checkout';
import { PublicStorefrontSettings } from './types/storefront';
import { StorefrontOffer } from './types/offers';
import {
  calculateCartPackages,
  formatCartQuantitySummary,
  calculateCartSubtotal,
  createBaseUnitCartItem,
  createCartItem,
  createConfigurableParcelCartItem,
  parcelAvailabilityFields,
  duplicateParcelInstance,
  reconcileCartPage,
  reconcileCartSnapshot,
  removeParcelInstance,
  replaceParcelInstance,
  requiredBaseUnitsByProductId,
  restoreLastOrderFromSnapshot,
} from './utils/cart';
import {
  CatalogAvailabilityFilter,
  CatalogSortOption,
} from './utils/catalogView';
import { buildWhatsAppUrl, readLastGuestOrder } from './utils/checkout';
import {
  changeStoreLocation,
  getCategoryPath,
  getCategorySlug,
  getProductPath,
  getStorePagePath,
  readStoreLocationRoute,
  StorePage,
} from './utils/publicRoutes';
import {useStorefrontSeo} from './utils/storefrontSeo';
import { useCustomerCommerce } from './hooks/useCustomerCommerce';
import { reviewPolicyFor } from './services/commerceStorage';

import { DeferredDialog } from './components/DeferredDialog';
import { CatalogGridPlaceholder } from './components/CatalogGridPlaceholder';

const CategoryDrawer = lazy(() => import('./components/CategoryDrawer').then(module => ({ default: module.CategoryDrawer })));
const CategoryShowcase = lazy(() => import('./components/CategoryShowcase').then(module => ({ default: module.CategoryShowcase })));
const NetworkStatusBanner = lazy(() => import('./components/NetworkStatusBanner').then(module => ({ default: module.NetworkStatusBanner })));
const PromotionOffers = lazy(() => import('./components/PromotionOffers').then(module => ({ default: module.PromotionOffers })));
const CartDrawer = lazy(() => import('./components/CartDrawer').then(module => ({ default: module.CartDrawer })));
const CheckoutModal = lazy(() => import('./components/CheckoutModal').then(module => ({ default: module.CheckoutModal })));
const OrderTrackingModal = lazy(() => import('./components/OrderTrackingModal').then(module => ({ default: module.OrderTrackingModal })));
const PrivacyPolicyModal = lazy(() => import('./components/PrivacyPolicyModal').then(module => ({ default: module.PrivacyPolicyModal })));
const ProductDetailsModal = lazy(() => import('./components/ProductDetailsModal').then(module => ({ default: module.ProductDetailsModal })));
const ParcelBuilderModal = lazy(() => import('./components/ParcelBuilderModal').then(module => ({ default: module.ParcelBuilderModal })));
const PublicPosReceiptPage = lazy(() => import('./components/PublicPosReceiptPage').then(module => ({ default: module.PublicPosReceiptPage })));
const OffersPage = lazy(() => import('./components/OffersPage').then(module => ({ default: module.OffersPage })));
const AboutStorePage = lazy(() => import('./components/AboutStorePage').then(module => ({ default: module.AboutStorePage })));
const storePageLoading = <section role="status" aria-busy="true" className="min-h-[70vh] bg-[#fbf7f0] px-4 py-10 text-center">جارٍ تحميل الصفحة…</section>;

// Decoration is fetched only after the existing successful cart operation.
// Its failure is intentionally independent of cart persistence and messages.
const showCartAddition = (source?: HTMLElement) => {
  void import('./utils/cartAdditionAnimation').then(module => module.animateCartAddition(source)).catch(() => {});
};

interface ToastState {
  message: string;
  type: 'success' | 'error' | 'info';
}

interface ParcelBuilderState {
  familyProduct: CatalogProduct;
  option: PublicConfigurableParcelOption;
  edit?: { lineId: string; instance: ParcelInstanceSelection };
}

const FAVORITES_STORAGE_KEY = 'nawasrah-store-favorites-v1';
const CATALOG_STALE_TIME_MS = 90_000;
const OFFERS_STALE_TIME_MS = 5 * 60_000;
const STOREFRONT_SETTINGS_STALE_TIME_MS = 10 * 60_000;

const EMPTY_CATALOG_SUMMARY: CatalogSummary = {
  availableProducts: 0,
  availableSalePackages: 0,
  lowStockProducts: 0,
};

type StorefrontResource = 'catalog' | 'offers' | 'settings';

interface CartSnapshotResult {
  items: CartItem[];
  quantityUnavailable: boolean;
}

class CartQuantityUnavailableError extends Error {}

function readStoredFavorites(): string[] {
  try {
    const storedValue = localStorage.getItem(FAVORITES_STORAGE_KEY);
    if (!storedValue) return [];
    const parsedValue = JSON.parse(storedValue);
    return Array.isArray(parsedValue)
      ? parsedValue.filter((value): value is string => typeof value === 'string')
      : [];
  } catch {
    return [];
  }
}

export function App() {
  const [locationRoute, setLocationRoute] = useState(() =>
    readStoreLocationRoute(window.location)
  );

  useEffect(() => {
    const syncLocation = () => setLocationRoute(readStoreLocationRoute(window.location));
    window.addEventListener('hashchange', syncLocation);
    window.addEventListener('popstate', syncLocation);
    return () => {
      window.removeEventListener('hashchange', syncLocation);
      window.removeEventListener('popstate', syncLocation);
    };
  }, []);

  useEffect(() => {
    if (!locationRoute.receiptToken) return;
    let robots = document.head.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (!robots) {
      robots = document.createElement('meta');
      robots.name = 'robots';
      document.head.append(robots);
    }
    robots.content = 'noindex, nofollow, noarchive';
  }, [locationRoute.receiptToken]);

  if (locationRoute.receiptToken) return <Suspense fallback={<p role="status">جارٍ تحميل الوصل…</p>}><PublicPosReceiptPage token={locationRoute.receiptToken} /></Suspense>;
  return <StorefrontApp trackingToken={locationRoute.trackingToken} />;
}

function StorefrontApp({ trackingToken }: { trackingToken: string }) {
  const {
    snapshot: commerceSnapshot,
    cartItems,
    cartRecovery: cartStorageRecovery,
    attempt: checkoutAttempt,
    coordinator: checkoutCoordinator,
    setCartItems,
    mutateCart,
    replaceCart,
    resolveCartRecovery,
    refresh: refreshCommerce,
    lastError: commerceStorageError,
  } = useCustomerCommerce();
  const unresolvedCheckoutAttempt = Boolean(
    checkoutAttempt &&
      !['REJECTED', 'ABANDONED'].includes(checkoutAttempt.serverState) &&
      !(checkoutAttempt.serverState === 'SUCCEEDED' && checkoutAttempt.reconciliationState === 'APPLIED')
  );
  const [privacyPolicyOpen, setPrivacyPolicyOpen] = useState(false);
  const [activePage, setActivePage] = useState<StorePage>(
    () => readStoreLocationRoute(window.location).page
  );
  const [initialImageRoute] = useState(() => readStoreLocationRoute(window.location));
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [catalogCategories, setCatalogCategories] = useState<
    CatalogCategory[]
  >([]);
  const [catalogBrands, setCatalogBrands] = useState<CatalogFacet[]>([]);
  const [catalogSummary, setCatalogSummary] = useState<CatalogSummary>(
    EMPTY_CATALOG_SUMMARY
  );
  const [catalogTotal, setCatalogTotal] = useState(0);
  const [catalogOffset, setCatalogOffset] = useState(0);
  const [featuredProducts, setFeaturedProducts] = useState({
    newest: [] as CatalogProduct[],
    bestSellers: [] as CatalogProduct[],
    offers: [] as CatalogProduct[],
    lowStock: [] as CatalogProduct[],
  });
  const [featuredProductsLoading, setFeaturedProductsLoading] = useState(true);
  const [featuredProductsError, setFeaturedProductsError] = useState<string | null>(null);
  const [parcelOptionsByFamily, setParcelOptionsByFamily] = useState(
    () => new Map<string, PublicConfigurableParcelOption>()
  );
  const [parcelOptionLoading, setParcelOptionLoading] = useState(false);
  const [parcelBuilder, setParcelBuilder] = useState<ParcelBuilderState | null>(null);
  const [favoriteProductIds, setFavoriteProductIds] = useState<string[]>(
    readStoredFavorites
  );
  const [storefrontOffers, setStorefrontOffers] = useState<StorefrontOffer[]>([]);
  const [offersLoading, setOffersLoading] = useState(true);
  const [offersLoadError, setOffersLoadError] = useState<string | null>(null);
  const [preferredPromotionCode, setPreferredPromotionCode] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [settledCatalogSearch, setSettledCatalogSearch] = useState('');
  const [displayedCatalogSearch, setDisplayedCatalogSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [availabilityFilter, setAvailabilityFilter] =
    useState<CatalogAvailabilityFilter>('all');
  const [sortOption, setSortOption] =
    useState<CatalogSortOption>('recommended');
  const [selectedBrand, setSelectedBrand] = useState('all');
  const [selectedSaleUnit, setSelectedSaleUnit] = useState('all');
  const [isLoading, setIsLoading] = useState(true);
  const [displayedCatalogCategory, setDisplayedCatalogCategory] = useState<string | undefined>();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [cartOpen, setCartOpen] = useState(false);
  const [isRefreshingCart, setIsRefreshingCart] = useState(false);
  const [isRepeatingLastOrder, setIsRepeatingLastOrder] = useState(false);
  const [cartSnapshotNotice, setCartSnapshotNotice] = useState<string | null>(null);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [trackingOpen, setTrackingOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [searchOpenSignal, setSearchOpenSignal] = useState(0);
  const [lastGuestOrder, setLastGuestOrder] = useState<LastGuestOrder | null>(() => readLastGuestOrder(window.localStorage));
  const [selectedProductId, setSelectedProductId] = useState<string | null>(
    null
  );
  const [selectedProductVariantId, setSelectedProductVariantId] = useState<
    string | null
  >(null);
  const [linkedProduct, setLinkedProduct] = useState<CatalogProduct | null>(
    null
  );
  const [toast, setToast] = useState<ToastState | null>(null);
  const [storefrontSettings, setStorefrontSettings] =
    useState<PublicStorefrontSettings>(DEFAULT_STOREFRONT_SETTINGS);
  const [settingsUnavailable, setSettingsUnavailable] = useState(false);
  const [isLoadingStorefrontSettings, setIsLoadingStorefrontSettings] =
    useState(true);
  const lastLoadedAtRef = useRef<Record<StorefrontResource, number>>({
    catalog: 0,
    offers: 0,
    settings: 0,
  });
  const pendingLoadRef = useRef<Record<Exclude<StorefrontResource, 'catalog'>, Promise<void> | null>>({
    offers: null,
    settings: null,
  });
  const pendingFeaturedProductsRef = useRef<Promise<void> | null>(null);
  const [catalogRequests] = useState(createCatalogRequestGate);
  const wantedCatalogSearch = useRef('');
  const isSearchDebouncing = useRef(false);
  const pendingCartSnapshotRef = useRef<{
    key: string;
    promise: Promise<CartSnapshotResult>;
  } | null>(null);
  const pendingRepeatLastOrderRef = useRef<Promise<void> | null>(null);
  const pendingProductLinkRef = useRef<{
    key: string;
    promise: Promise<void>;
  } | null>(null);
  const resolvedProductLinkKeyRef = useRef<string | null>(null);
  const parcelOptionRequestedRef = useRef(new Set<string>());
  const sellableProducts = useMemo(
    () =>
      products.flatMap((product) =>
        product.variants.length > 0 ? product.variants : [product]
      ),
    [products]
  );

  useEffect(() => {
    if (trackingToken) setTrackingOpen(true);
  }, [trackingToken]);

  const showToast = useCallback(
    (message: string, type: ToastState['type'] = 'success') => {
      setToast({ message, type });
      window.setTimeout(() => setToast(null), 2800);
    },
    []
  );

  useEffect(() => {
    if (!commerceStorageError) return;
    showToast(commerceStorageError, 'error');
  }, [commerceStorageError, showToast]);

  const isStale = useCallback(
    (resource: StorefrontResource, staleTimeMs: number) =>
      Date.now() - lastLoadedAtRef.current[resource] >= staleTimeMs,
    []
  );

  const favoritesActive = activePage === 'favorites';
  const catalogSearch = searchQuery.trim();
  const isSearching = catalogSearch !== settledCatalogSearch || (Boolean(catalogSearch) && isLoading);
  const hasCurrentSearchResults = catalogSearch === displayedCatalogSearch;
  const hasCurrentCategoryResults = selectedCategory === displayedCatalogCategory;

  const updateSearchQuery = useCallback((value: string) => {
    const nextSearch = value.trim();
    if (nextSearch !== wantedCatalogSearch.current) {
      wantedCatalogSearch.current = nextSearch;
      isSearchDebouncing.current = Boolean(nextSearch);
      catalogRequests.cancel();
    }
    setSearchQuery(value);
  }, [catalogRequests]);

  const catalogQuery = useMemo<PublicCatalogQuery>(
    () => ({
      limit: STOREFRONT_CATALOG_PAGE_SIZE,
      offset: catalogOffset,
      categoryId: selectedCategory === 'all' ? undefined : selectedCategory,
      searchQuery: catalogSearch || undefined,
      availability: availabilityFilter,
      sort: sortOption,
      brandId: selectedBrand === 'all' ? undefined : selectedBrand,
      saleUnitId: selectedSaleUnit === 'all' ? undefined : selectedSaleUnit,
      productIds: favoritesActive ? favoriteProductIds : undefined,
    }),
    [
      availabilityFilter,
      catalogOffset,
      favoriteProductIds,
      favoritesActive,
      catalogSearch,
      selectedBrand,
      selectedCategory,
      selectedSaleUnit,
      sortOption,
    ]
  );
  const catalogQueryKey = useMemo(
    () => JSON.stringify(catalogQuery),
    [catalogQuery]
  );

  const loadCatalog = useCallback(
    async (silent = false, force = false) => {
      if (isSearchDebouncing.current || catalogSearch !== wantedCatalogSearch.current) return;
      if (!force && !isStale('catalog', CATALOG_STALE_TIME_MS)) return;

      return catalogRequests.run(catalogQueryKey, async (signal) => {
        if (silent) setIsRefreshing(true);
        else setIsLoading(true);

        const finish = () => {
          setSettledCatalogSearch(catalogSearch);
          setIsLoading(false);
          setIsRefreshing(false);
        };

        try {
          const catalog = await fetchPublicProductCatalog(catalogQuery, signal);
          if (signal.aborted) return;
          const now = new Date();
          lastLoadedAtRef.current.catalog = now.getTime();
          const apply = () => {
            setProducts(catalog.items);
            setCatalogCategories(catalog.categories);
            setCatalogBrands(catalog.brands);
            setCatalogSummary(catalog.summary);
            setCatalogTotal(catalog.total);
            setDisplayedCatalogSearch(catalogSearch);
            setDisplayedCatalogCategory(catalogQuery.categoryId ?? 'all');
            setLoadError(null);
            setLastUpdatedAt(now);
            finish();
          };
          if (catalogSearch) startTransition(apply);
          else apply();
        } catch (error) {
          if (signal.aborted) return;
          setLoadError(
            error instanceof Error ? error.message : 'تعذر تحميل كتالوج الجملة من Supabase.'
          );
          finish();
        }
      });
    },
    [catalogQuery, catalogQueryKey, catalogRequests, catalogSearch, isStale]
  );

  useEffect(() => () => catalogRequests.cancel(), [catalogRequests]);

  const loadFeaturedProducts = useCallback(async () => {
    if (pendingFeaturedProductsRef.current) return pendingFeaturedProductsRef.current;
    const request = (async () => {
      setFeaturedProductsLoading(true);
      setFeaturedProductsError(null);
      try {
        setFeaturedProducts(await fetchPublicStorefrontMerchandising());
      } catch (error) {
        console.error('[Storefront featured products]', error);
        setFeaturedProducts({ newest: [], bestSellers: [], offers: [], lowStock: [] });
        setFeaturedProductsError('تعذر تحميل الاختيارات المميزة حاليًا.');
      } finally {
        setFeaturedProductsLoading(false);
        pendingFeaturedProductsRef.current = null;
      }
    })();
    pendingFeaturedProductsRef.current = request;
    return request;
  }, []);

  const loadCatalogRef = useRef(loadCatalog);
  useEffect(() => {
    loadCatalogRef.current = loadCatalog;
  }, [loadCatalog]);

  const loadStorefrontSettings = useCallback(
    async (force = false) => {
      if (!force && !isStale('settings', STOREFRONT_SETTINGS_STALE_TIME_MS)) return;
      if (pendingLoadRef.current.settings) return pendingLoadRef.current.settings;

      const request = (async () => {
        setIsLoadingStorefrontSettings(true);
        try {
          setStorefrontSettings(await fetchPublicStorefrontSettings());
          setSettingsUnavailable(false);
          lastLoadedAtRef.current.settings = Date.now();
        } catch (error) {
          console.error('[Storefront settings]', error);
          setSettingsUnavailable(true);
        } finally {
          setIsLoadingStorefrontSettings(false);
        }
      })();

      pendingLoadRef.current.settings = request;
      try {
        await request;
      } finally {
        pendingLoadRef.current.settings = null;
      }
    },
    [isStale]
  );

  // Checkout needs the current fee, not the cached one. Null means unreadable.
  const readCurrentStorefrontSettings = useCallback(async () => {
    try {
      const settings = await fetchPublicStorefrontSettings();
      setStorefrontSettings(settings);
      setSettingsUnavailable(false);
      lastLoadedAtRef.current.settings = Date.now();
      return settings;
    } catch (error) {
      console.error('[Storefront settings]', error);
      return null;
    }
  }, []);
  useEffect(() => {
    if (checkoutOpen) void readCurrentStorefrontSettings();
  }, [checkoutOpen, readCurrentStorefrontSettings]);

  const loadStorefrontOffers = useCallback(
    async (force = false) => {
      if (!force && !isStale('offers', OFFERS_STALE_TIME_MS)) return;
      if (pendingLoadRef.current.offers) return pendingLoadRef.current.offers;

      const request = (async () => {
        try {
          setStorefrontOffers(await fetchPublicStorefrontOffers());
          setOffersLoadError(null);
          lastLoadedAtRef.current.offers = Date.now();
        } catch (error) {
          console.error('[Storefront offers]', error);
          setOffersLoadError(
            error instanceof Error ? error.message : 'تعذر تحميل عروض المتجر.'
          );
        } finally {
          setOffersLoading(false);
        }
      })();

      pendingLoadRef.current.offers = request;
      try {
        await request;
      } finally {
        pendingLoadRef.current.offers = null;
      }
    },
    [isStale]
  );

  const activePageRef = useRef(activePage);
  activePageRef.current = activePage;
  useEffect(() => {
    if (activePage === 'home' || activePage === 'offers') void loadStorefrontOffers();
    if (activePage === 'home') void loadFeaturedProducts();
  }, [activePage, loadStorefrontOffers, loadFeaturedProducts]);

  useEffect(() => {
    void loadStorefrontSettings(true);
    const handleFocus = () => {
      if (document.visibilityState !== 'visible') return;
      void loadCatalogRef.current(true);
      if (activePageRef.current === 'home' || activePageRef.current === 'offers') void loadStorefrontOffers();
      void loadStorefrontSettings();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') handleFocus();
    };
    const handleOnline = () => {
      setIsOnline(true);
      void loadCatalogRef.current(true, true);
      void loadStorefrontSettings(true);
      if (activePageRef.current === 'home' || activePageRef.current === 'offers') void loadStorefrontOffers(true);
      if (activePageRef.current === 'home') void loadFeaturedProducts();
    };
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [loadFeaturedProducts, loadStorefrontOffers, loadStorefrontSettings]);

  useEffect(() => {
    const delayMs = isSearchDebouncing.current ? CATALOG_SEARCH_DEBOUNCE_MS : 0;
    const timer = window.setTimeout(() => {
      if (catalogSearch !== wantedCatalogSearch.current) return;
      isSearchDebouncing.current = false;
      void loadCatalog(false, true);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [catalogSearch, loadCatalog]);

  useEffect(() => {
    if (!lastUpdatedAt) return;

    const elapsedMs = Date.now() - lastUpdatedAt.getTime();
    const delayMs = Math.max(250, CATALOG_STALE_TIME_MS - elapsedMs + 50);
    const refreshTimer = window.setTimeout(() => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      void loadCatalog(true);
    }, delayMs);

    return () => window.clearTimeout(refreshTimer);
  }, [lastUpdatedAt, loadCatalog]);

  useEffect(() => {
    if (cartStorageRecovery) return;
    if (unresolvedCheckoutAttempt) return;
    if (sellableProducts.length === 0) return;
    setCartItems((currentItems) =>
      reconcileCartPage(currentItems, sellableProducts)
    );
  }, [cartStorageRecovery, sellableProducts, setCartItems, unresolvedCheckoutAttempt]);

  useEffect(() => {
    localStorage.setItem(
      FAVORITES_STORAGE_KEY,
      JSON.stringify(favoriteProductIds)
    );
  }, [favoriteProductIds]);

  useEffect(() => {
    const syncProductFromLocation = () => {
      const route = readStoreLocationRoute(window.location);
      setActivePage(route.page);
      if (!route.productKey) {
        setSelectedProductId(null);
        setSelectedProductVariantId(null);
        setLinkedProduct(null);
        resolvedProductLinkKeyRef.current = null;
        return;
      }

      const productKey = route.productKey;
      // The initial page may already contain this SKU; do not race a second read.
      if (isLoading && products.length === 0) return;

      const localProductLink = findPublicProductLink(products, productKey);
      if (localProductLink) {
        setLinkedProduct(null);
        setSelectedProductId(localProductLink.family.id);
        setSelectedProductVariantId(
          localProductLink.selectedProductId === localProductLink.family.id
            ? null
            : localProductLink.selectedProductId
        );
        resolvedProductLinkKeyRef.current = productKey;
        return;
      }

      if (!productKey || resolvedProductLinkKeyRef.current === productKey) return;
      if (pendingProductLinkRef.current?.key === productKey) return;

      const expectedLocation = `${window.location.pathname}${window.location.hash}`;
      const request = (async () => {
        try {
          const publicProductLink = await fetchPublicProductLink(productKey);
          if (`${window.location.pathname}${window.location.hash}` !== expectedLocation) return;

          if (!publicProductLink) {
            setSelectedProductId(null);
            setSelectedProductVariantId(null);
            setLinkedProduct(null);
            showToast('هذا المنتج غير موجود أو لم يعد متاحًا للبيع.', 'info');
            return;
          }

          const selectedProduct = [
            publicProductLink.family,
            ...publicProductLink.family.variants,
          ].find((product) => product.id === publicProductLink.selectedProductId);
          if (!selectedProduct?.isAvailable) {
            setSelectedProductId(null);
            setSelectedProductVariantId(null);
            setLinkedProduct(null);
            showToast('هذا المنتج لم يعد متاحًا للبيع حاليًا.', 'info');
            return;
          }

          setLinkedProduct(publicProductLink.family);
          setSelectedProductId(publicProductLink.family.id);
          setSelectedProductVariantId(
            publicProductLink.selectedProductId === publicProductLink.family.id
              ? null
              : publicProductLink.selectedProductId
          );
        } catch {
          if (`${window.location.pathname}${window.location.hash}` === expectedLocation) {
            setSelectedProductId(null);
            setSelectedProductVariantId(null);
            setLinkedProduct(null);
            showToast('تعذر فتح هذا المنتج الآن. حاول مرة أخرى.', 'error');
          }
        }
      })();

      resolvedProductLinkKeyRef.current = productKey;
      pendingProductLinkRef.current = { key: productKey, promise: request };
      void request.finally(() => {
        if (pendingProductLinkRef.current?.promise === request) {
          pendingProductLinkRef.current = null;
        }
      });
    };

    syncProductFromLocation();
    window.addEventListener('hashchange', syncProductFromLocation);
    window.addEventListener('popstate', syncProductFromLocation);

    return () => {
      window.removeEventListener('hashchange', syncProductFromLocation);
      window.removeEventListener('popstate', syncProductFromLocation);
    };
  }, [isLoading, products, showToast]);

  useEffect(() => {
    if (
      selectedCategory !== 'all' &&
      catalogCategories.length > 0 &&
      !catalogCategories.some((category) => category.id === selectedCategory)
    ) {
      setSelectedCategory('all');
    }
  }, [catalogCategories, selectedCategory]);

  useEffect(() => {
    const categorySlug = readStoreLocationRoute(window.location).categorySlug;
    if (!categorySlug || catalogCategories.length === 0) return;
    const category = catalogCategories.find(
      (candidate) => getCategorySlug(candidate) === categorySlug
    );
    setSelectedCategory(category?.id ?? 'all');
  }, [catalogCategories]);

  // Search, category, availability, brand, sale unit and sorting are all
  // applied by the catalog RPC over the complete catalog. The page only owns
  // rendering and the local favourites list.
  const filteredProducts = useMemo(
    () => products,
    [products]
  );

  const cartQuantityByProduct = useMemo(
    () => {
      const quantities = new Map<string, number>();
      for (const item of cartItems) {
        if (item.commercialLineKind !== 'legacy_single_sku_parcel') continue;
        quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.quantity);
      }
      return quantities;
    },
    [cartItems]
  );
  const catalogCartQuantityByProduct = useMemo(
    () =>
      new Map(
        products.map((product) => [
          product.id,
          product.variants.length > 0
            ? product.variants.reduce(
                (sum, variant) =>
                  sum + (cartQuantityByProduct.get(variant.id) || 0),
                0
              )
            : cartQuantityByProduct.get(product.id) || 0,
        ] as const)
      ),
    [cartQuantityByProduct, products]
  );
  const resolvedFavoriteProductIds = useMemo(
    () =>
      new Set(
        products.flatMap((product) => [
          product.id,
          ...product.variants.map((variant) => variant.id),
        ])
      ),
    [products]
  );
  const missingFavoriteProductCount = useMemo(
    () =>
      favoriteProductIds.filter(
        (productId) => !resolvedFavoriteProductIds.has(productId)
      ).length,
    [favoriteProductIds, resolvedFavoriteProductIds]
  );
  const favoriteProducts = useMemo(
    () =>
      products.filter(
        (product) =>
          favoriteProductIds.includes(product.id) ||
          product.variants.some((variant) => favoriteProductIds.includes(variant.id))
      ),
    [favoriteProductIds, products]
  );
  const selectedProduct = useMemo(
    () =>
      products.find((product) => product.id === selectedProductId) ??
      linkedProduct ??
      null,
    [linkedProduct, products, selectedProductId]
  );
  const commerceReview = commerceSnapshot.reviewReason
    ? reviewPolicyFor(commerceSnapshot.reviewReason)
    : checkoutAttempt?.reviewRequired ?? null;
  const lockedLineIds = useMemo(
    () => new Set(
      unresolvedCheckoutAttempt && checkoutAttempt
        ? checkoutAttempt.submittedItems.map((item) => item.localLineId)
        : []
    ),
    [checkoutAttempt, unresolvedCheckoutAttempt]
  );
  const lockedParcelIds = useMemo(
    () => new Set(
      unresolvedCheckoutAttempt && checkoutAttempt
        ? checkoutAttempt.submittedItems.flatMap((item) =>
            item.commercialLineKind === 'configurable_parcel'
              ? item.parcelInstances.map((instance) => instance.localInstanceId)
              : []
          )
        : []
    ),
    [checkoutAttempt, unresolvedCheckoutAttempt]
  );
  const reservedBaseUnits = useMemo(
    () => requiredBaseUnitsByProductId(cartItems),
    [cartItems]
  );

  useEffect(() => {
    if (
      !selectedProduct ||
      parcelOptionsByFamily.has(selectedProduct.id) ||
      parcelOptionRequestedRef.current.has(selectedProduct.id)
    ) return;
    let active = true;
    parcelOptionRequestedRef.current.add(selectedProduct.id);
    setParcelOptionLoading(true);
    void fetchPublicConfigurableParcelOptions([selectedProduct.id])
      .then((response) => {
        if (!active) return;
        const option = response.guestCreationEnabled
          ? response.options.find((candidate) => candidate.familyProductId === selectedProduct.id)
          : undefined;
        if (option) {
          setParcelOptionsByFamily((current) => new Map(current).set(selectedProduct.id, option));
        }
      })
      .catch(() => undefined)
      .finally(() => { if (active) setParcelOptionLoading(false); });
    return () => { active = false; };
  }, [parcelOptionsByFamily, selectedProduct]);
  const relatedProducts = useMemo(() => {
    if (!selectedProduct) return [];
    return products
      .filter(
        (product) =>
          product.id !== selectedProduct.id &&
          product.categoryId === selectedProduct.categoryId
      )
      .slice(0, 4);
  }, [products, selectedProduct]);
  const cartPackages = calculateCartPackages(cartItems);
  const availablePackages = catalogSummary.availableSalePackages;
  const availableProductsCount = catalogSummary.availableProducts;
  const lowStockProductsCount = catalogSummary.lowStockProducts;
  const selectedCategoryDetails = catalogCategories.find(
    (category) => category.id === selectedCategory
  );
  const hasActiveCatalogView =
    Boolean(searchQuery.trim()) ||
    selectedCategory !== 'all' ||
    availabilityFilter !== 'all' ||
    sortOption !== 'recommended' ||
    selectedBrand !== 'all' ||
    selectedSaleUnit !== 'all';

  const brands = catalogBrands;
  const searchSuggestions = useMemo(
    () => (catalogSearch && !isSearching && hasCurrentSearchResults ? products.slice(0, 5) : []),
    [products, catalogSearch, isSearching, hasCurrentSearchResults]
  );
  const newestProducts = featuredProducts.newest;
  const bestSellerProducts = featuredProducts.bestSellers;
  const offerProducts = featuredProducts.offers;
  const lowStockProducts = featuredProducts.lowStock;
  const cartSubtotal = calculateCartSubtotal(cartItems);
  const settingsTrusted = !settingsUnavailable && !isLoadingStorefrontSettings;
  const storeWhatsappUrl = buildWhatsAppUrl(storefrontSettings.whatsappNumber, `مرحبًا ${SEO_BRAND.officialName}، أريد الاستفسار عن أصناف الجملة.`);

  useStorefrontSeo({
    activePage,
    category: selectedCategoryDetails,
    product: selectedProduct,
    offers: storefrontOffers,
    privateState:
      cartOpen ||
      checkoutOpen ||
      trackingOpen ||
      Boolean(trackingToken) ||
      activePage === 'favorites' ||
      activePage === 'categories' ||
      Boolean(searchQuery.trim()),
  });

  useEffect(() => {
    if (!settingsTrusted && checkoutOpen) setCheckoutOpen(false);
  }, [checkoutOpen, settingsTrusted]);

  useEffect(() => {
    if (cartOpen || checkoutOpen || trackingOpen || privacyPolicyOpen) {
      setAssistantOpen(false);
    }
  }, [cartOpen, checkoutOpen, privacyPolicyOpen, trackingOpen]);

  const addQuantityToCart = (
    product: CatalogProduct,
    requestedQuantity = 1,
    source?: HTMLElement
  ) => {
    if (cartStorageRecovery) {
      setCartOpen(true);
      showToast('راجع حالة السلة المحفوظة قبل إضافة أصناف جديدة.', 'info');
      return;
    }
    if (!product.isAvailable) {
      showToast('هذا الصنف غير متوفر حاليًا.', 'error');
      return;
    }

    if(unsafeLiteParcelPrice(product.quantityTracked===false,product.unitsPerSalePackage,product.salePackagePriceInMinorUnits,product.salePriceInMinorUnits)){showToast(PARCEL_DEFINITION_MESSAGE,'error');return;}
    const remainingPackages = remainingStorefrontParcels(product, requiredBaseUnitsByProductId(cartItems).get(product.id) ?? 0);
    if (remainingPackages === 0) {
      showToast('وصلت إلى كامل الكمية المتاحة من هذا الصنف.', 'info');
      return;
    }

    const quantityToAdd = capStorefrontQuantity(Math.max(1,Math.floor(requestedQuantity||1)),remainingPackages);

    let addedQuantity = 0;
    void mutateCart((currentItems) => {
      const actualQuantity = capStorefrontQuantity(quantityToAdd,remainingStorefrontParcels(product, requiredBaseUnitsByProductId(currentItems).get(product.id) ?? 0));
      if (actualQuantity === 0) return currentItems;
      addedQuantity = actualQuantity;
      const currentItem = currentItems.find(
        (item) =>
          item.productId === product.id &&
          item.commercialLineKind === 'legacy_single_sku_parcel' &&
          !lockedLineIds.has(item.localLineId)
      );
      if (!currentItem) {
        return [
          ...currentItems,
          { ...createCartItem(product), quantity: actualQuantity },
        ];
      }
      return currentItems.map((item) =>
        item.localLineId === currentItem.localLineId
          ? { ...item, quantity: item.quantity + actualQuantity }
          : item
      );
    }).then(() => {
      if (addedQuantity > 0) { showToast(`تمت إضافة ${addedQuantity.toLocaleString(DISPLAY_LOCALE)} ${storefrontSaleUnit(product)} من ${product.nameAr}.`); showCartAddition(source); }
      else showToast('وصلت السلة إلى كامل المخزون المتاح من هذا الصنف.', 'info');
    }).catch(() => showToast('تعذر حفظ الإضافة في السلة. راجع حالة السلة وحاول مجددًا.', 'error'));
  };

  const addToCart = (product: CatalogProduct, source?: HTMLElement) => {
    addQuantityToCart(product, 1, source);
  };

  const addBaseUnitToCart = (product: CatalogProduct, requestedQuantity = 1, source?: HTMLElement) => {
    if(product.parcelOnly){showToast('هذا الصنف يُباع بالطرد فقط؛ اختر طرداً.','info');return;}
    if (cartStorageRecovery) {
      setCartOpen(true);
      showToast('راجع حالة السلة المحفوظة قبل إضافة أصناف جديدة.', 'info');
      return;
    }
    if (!product.isAvailable||product.salePriceInMinorUnits <= 0 || (product.quantityTracked!==false&&(product.availableQuantity??0)<1)) {
      showToast('هذا الباكيت غير متاح للبيع مفرداً حاليًا.', 'info');
      return;
    }
    const alreadyRequired = requiredBaseUnitsByProductId(cartItems).get(product.id) ?? 0;
    if (product.quantityTracked!==false&&alreadyRequired >= (product.availableQuantity??0)) {
      showToast('وصلت السلة إلى كامل المخزون المتاح من هذه النكهة.', 'info');
      return;
    }
    const quantityToAdd = capStorefrontQuantity(Math.max(1,Math.floor(requestedQuantity||1)),remainingStorefrontUnits(product,alreadyRequired));
    let addedQuantity = 0;
    void mutateCart((current) => {
      const actualQuantity = capStorefrontQuantity(quantityToAdd,remainingStorefrontUnits(product,requiredBaseUnitsByProductId(current).get(product.id)??0));
      if (actualQuantity === 0) return current;
      addedQuantity = actualQuantity;
      const existing = current.find(
        (item) =>
          item.commercialLineKind === 'base_unit' &&
          item.productId === product.id &&
          !lockedLineIds.has(item.localLineId)
      );
      if (!existing) return [...current, {...createBaseUnitCartItem(product), quantity: actualQuantity}];
      return current.map((item) => item.localLineId === existing.localLineId
        ? { ...item, localRevision: item.localRevision + 1, quantity: item.quantity + actualQuantity }
        : item);
    }).then(() => {
      if (addedQuantity > 0) { showToast(`تمت إضافة ${addedQuantity.toLocaleString(DISPLAY_LOCALE)} ${storefrontUnitName(product.unitNameAr,product.quantityTracked)} من ${product.nameAr}.`); showCartAddition(source); }
      else showToast('وصلت السلة إلى كامل المخزون المتاح من هذا الصنف.', 'info');
    }).catch(() => showToast('تعذر حفظ الإضافة في السلة. راجع حالة السلة وحاول مجددًا.', 'error'));
  };

  const saveParcelBuilder = (instance: ParcelInstanceSelection) => {
    if (!parcelBuilder) return;
    if(unsafeLiteParcelPrice(parcelBuilder.option.quantityTracked===false,parcelBuilder.option.unitsPerParcel,parcelBuilder.option.parcelPriceInMinorUnits,parcelBuilder.familyProduct.salePriceInMinorUnits)){showToast(PARCEL_DEFINITION_MESSAGE,'error');return;}
    if (cartStorageRecovery) {
      setParcelBuilder(null);
      setCartOpen(true);
      showToast('راجع حالة السلة المحفوظة قبل حفظ طرد جديد.', 'info');
      return;
    }
    setCartItems((current) => {
      if (parcelBuilder.edit) {
        return current.map((item) =>
          item.localLineId === parcelBuilder.edit?.lineId && item.commercialLineKind === 'configurable_parcel'
            ? replaceParcelInstance(item, parcelBuilder.edit.instance.localInstanceId, instance)
            : item
        );
      }
      const matchingLine = current.find(
        (item): item is ConfigurableParcelCartItem =>
          item.commercialLineKind === 'configurable_parcel' &&
          item.parcelConfigurationId === parcelBuilder.option.parcelConfigurationId &&
          item.configurationRevision === parcelBuilder.option.configurationRevision &&
          !lockedLineIds.has(item.localLineId)
      );
      if (matchingLine) {
        return current.map((item) => item.localLineId === matchingLine.localLineId
          ? {
              ...matchingLine,
              localRevision: matchingLine.localRevision + 1,
              quantity: matchingLine.parcelInstances.length + 1,
              parcelInstances: [...matchingLine.parcelInstances, instance],
            }
          : item);
      }
      return [...current, createConfigurableParcelCartItem(
        parcelBuilder.familyProduct,
        parcelBuilder.option,
        instance
      )];
    });
    setParcelBuilder(null);
    showToast('تم حفظ الطرد بالنكهات في السلة.');
    if (!parcelBuilder.edit) showCartAddition();
  };

  const editParcelInstance = (lineId: string, instance: ParcelInstanceSelection) => {
    if (lockedParcelIds.has(instance.localInstanceId)) {
      showToast('هذا الطرد مرتبط بطلب غير محسوم ولا يمكن تعديله الآن.', 'info');
      return;
    }
    const line = cartItems.find(
      (item): item is ConfigurableParcelCartItem => item.localLineId === lineId && item.commercialLineKind === 'configurable_parcel'
    );
    const familyProduct = products.find((product) => product.id === line?.familyProductId);
    const option = line ? parcelOptionsByFamily.get(line.familyProductId) : undefined;
    if (!line || !familyProduct || !option) {
      showToast('تعذر تحميل إعداد الطرد الحالي. أعد فتح المنتج.', 'error');
      return;
    }
    setParcelBuilder({ familyProduct, option, edit: { lineId, instance } });
  };

  const duplicateParcel = (lineId: string, instance: ParcelInstanceSelection) => {
    if (cartStorageRecovery) return;
    const line = cartItems.find(
      (item): item is ConfigurableParcelCartItem => item.localLineId === lineId && item.commercialLineKind === 'configurable_parcel'
    );
    if (!line) return;
    const duplicate = duplicateParcelInstance(instance);
    const requirements = requiredBaseUnitsByProductId(cartItems);
    const option = parcelOptionsByFamily.get(line.familyProductId);
    const currentFamily=products.find(product=>product.id===line.familyProductId);
    if(line.quantityTracked===false&&(!currentFamily||!option||unsafeLiteParcelPrice(true,option.unitsPerParcel,option.parcelPriceInMinorUnits,currentFamily.salePriceInMinorUnits))){showToast(PARCEL_DEFINITION_MESSAGE,'error');return;}
    const unavailable = duplicate.components.some((component) => {
      const current=option?.components.find(candidate=>candidate.productId===component.productId);
      if(!current)return true;if(current.quantityTracked===false)return current.manualAvailable!==true;
      return (requirements.get(component.productId)??0)+component.baseQuantity>(current.availableQuantity??0);
    });
    if (unavailable) {
      showToast('لا يكفي المخزون الحالي لتكرار هذا الطرد.', 'info');
      return;
    }
    setCartItems((current) => {
      if (lockedLineIds.has(lineId)) {
        const familyProduct = products.find((product) => product.id === line.familyProductId);
        if (!familyProduct || !option) return current;
        return [...current, createConfigurableParcelCartItem(familyProduct, option, duplicate)];
      }
      return current.map((item) => item.localLineId === lineId && item.commercialLineKind === 'configurable_parcel'
        ? { ...item, localRevision: item.localRevision + 1, quantity: item.parcelInstances.length + 1, parcelInstances: [...item.parcelInstances, duplicate] }
        : item);
    });
  };

  const removeParcel = (lineId: string, instanceId: string) => {
    if (cartStorageRecovery) return;
    if (lockedParcelIds.has(instanceId)) {
      showToast('هذا الطرد مرتبط بطلب غير محسوم ولا يمكن حذفه الآن.', 'info');
      return;
    }
    setCartItems((current) => current.flatMap((item) => {
      if (item.localLineId !== lineId || item.commercialLineKind !== 'configurable_parcel') return [item];
      const next = removeParcelInstance(item, instanceId);
      return next ? [next] : [];
    }));
  };

  const refreshCartSnapshot = useCallback(async (
    itemsToRefresh: CartItem[] = cartItems,
    rejectedAttemptId?: string
  ): Promise<CartSnapshotResult> => {
    if (cartStorageRecovery) {
      throw new Error('السلة المحفوظة تحتاج معالجة قبل تحديث السعر أو المخزون.');
    }
    if (unresolvedCheckoutAttempt && !rejectedAttemptId) {
      throw new Error('يوجد طلب غير محسوم. أكمل استرداده قبل تحديث السلة أو بدء طلب جديد.');
    }
    const expectedCartRevision = commerceSnapshot.cart.envelope?.revision;
    const snapshotProductIds = Array.from(
      new Set(itemsToRefresh
        .filter((item) => item.commercialLineKind !== 'configurable_parcel')
        .map((item) => item.productId)
        .filter(Boolean))
    );
    const parcelFamilyIds = Array.from(new Set(itemsToRefresh.flatMap((item) =>
      item.commercialLineKind === 'configurable_parcel' ? [item.familyProductId] : []
    )));
    if (snapshotProductIds.length === 0 && parcelFamilyIds.length === 0) return { items: [], quantityUnavailable: false };

    const snapshotKey = [rejectedAttemptId, ...[...snapshotProductIds, ...parcelFamilyIds].sort()].join(',');
    if (pendingCartSnapshotRef.current?.key === snapshotKey) {
      return pendingCartSnapshotRef.current.promise;
    }

    const request = (async () => {
      setIsRefreshingCart(true);
      try {
        const [snapshotProducts, parcelResponse] = await Promise.all([
          snapshotProductIds.length > 0 ? fetchPublicCartSnapshot(snapshotProductIds) : Promise.resolve([]),
          parcelFamilyIds.length > 0
            ? fetchPublicConfigurableParcelOptions(parcelFamilyIds)
            : Promise.resolve(null),
        ]);
        const reconciliation = reconcileCartSnapshot(
          itemsToRefresh,
          snapshotProducts,
          snapshotProductIds
        );
        const optionByFamily = new Map(parcelResponse?.options.map((option) => [option.familyProductId, option]) ?? []);
        const parcelItems = reconciliation.items.map((item) => {
          if (item.commercialLineKind !== 'configurable_parcel') return item;
          const option = optionByFamily.get(item.familyProductId);
          if (
            !parcelResponse?.guestCreationEnabled ||
            !option ||
            option.parcelConfigurationId !== item.parcelConfigurationId ||
            option.configurationRevision !== item.configurationRevision ||
            option.unitsPerParcel !== item.capacity
          ) {
            throw new Error('تغيّر إعداد أحد الطرود. افتح المنتج وراجع تكوينه قبل المتابعة.');
          }
          if(option.quantityTracked===false&&item.parcelInstances.some(instance=>instance.components.some(c=>!option.components.some(fresh=>fresh.productId===c.productId&&fresh.manualAvailable===true))))throw new CartQuantityUnavailableError('تغيّر توفر إحدى النكهات؛ راجع الطرد قبل المتابعة.');
          return {
            ...item,
            ...parcelAvailabilityFields(option),
            unitPriceInMinorUnits: option.parcelPriceInMinorUnits,
            saleUnitNameAr: option.saleUnitNameAr,
          };
        });
        const required = requiredBaseUnitsByProductId(parcelItems);
        for (const option of parcelResponse?.options ?? []) {
          for (const component of option.components) {
            if (component.quantityTracked===false?component.manualAvailable!==true:(required.get(component.productId)??0)>(component.availableQuantity??0)) {
              throw new CartQuantityUnavailableError(`الكمية المطلوبة من ${component.flavorNameAr || component.nameAr} لم تعد متاحة.`);
            }
          }
        }
        const requestedById = new Map(itemsToRefresh.map(item => [item.localLineId, item.quantity]));
        const quantityUnavailable = reconciliation.removedUnavailableItems > 0 ||
          reconciliation.items.some(item => item.quantity < (requestedById.get(item.localLineId) ?? 0));
        if (rejectedAttemptId && !quantityUnavailable) return { items: itemsToRefresh, quantityUnavailable };

        let persistedItems: CartItem[];
        try {
          persistedItems = await mutateCart((currentItems) => {
            if (rejectedAttemptId) {
              // Compare inside the existing cart lock. Catalog refreshes can
              // advance the revision even when no cart content has changed.
              const current = checkoutCoordinator.read();
              const attempt = current.attempt.attempt;
              if (attempt?.attemptId !== rejectedAttemptId || attempt.serverState !== 'REJECTED' ||
                current.reviewReason || current.journalPending ||
                JSON.stringify(currentItems) !== JSON.stringify(itemsToRefresh)) {
                throw new Error('تغيّرت السلة. افتحها للتحقق من الكميات.');
              }
            }
            return reconcileCartSnapshot(currentItems, snapshotProducts, snapshotProductIds)
              .items.map((item) => {
                if (item.commercialLineKind !== 'configurable_parcel') return item;
                const option = optionByFamily.get(item.familyProductId);
                return option && option.configurationRevision === item.configurationRevision
                  ? { ...item,...parcelAvailabilityFields(option), unitPriceInMinorUnits: option.parcelPriceInMinorUnits, saleUnitNameAr: option.saleUnitNameAr }
                  : item;
              });
          }, rejectedAttemptId ? undefined : expectedCartRevision);
        } catch (error) {
          if (!rejectedAttemptId) throw error;
          return { items: itemsToRefresh, quantityUnavailable };
        }

        const notices: string[] = [];
        if (reconciliation.priceChanges > 0) {
          notices.push('تم تحديث سعر بعض الأصناف.');
        }
        if (reconciliation.quantityAdjustments > 0) {
          notices.push('تم تعديل الكمية إلى المتاح حاليًا.');
        }
        if (reconciliation.removedUnavailableItems > 0) {
          notices.push('تمت إزالة أصناف لم تعد متاحة للبيع.');
        }
        setCartSnapshotNotice(notices.length > 0 ? notices.join(' ') : null);
        return { items: persistedItems, quantityUnavailable };
      } finally {
        setIsRefreshingCart(false);
      }
    })();

    pendingCartSnapshotRef.current = { key: snapshotKey, promise: request };
    try {
      return await request;
    } finally {
      if (pendingCartSnapshotRef.current?.promise === request) {
        pendingCartSnapshotRef.current = null;
      }
    }
  }, [cartItems, cartStorageRecovery, checkoutCoordinator, commerceSnapshot.cart.envelope?.revision, mutateCart, unresolvedCheckoutAttempt]);

  const openCart = useCallback((itemsToRefresh?: CartItem[]) => {
    setCartOpen(true);
    if (cartStorageRecovery) return;
    void refreshCartSnapshot(itemsToRefresh).catch((error: unknown) => {
      const message = error instanceof Error
        ? error.message
        : 'تعذر التحقق من سعر ومخزون السلة. حاول مرة أخرى.';
      setCartSnapshotNotice(message);
    });
  }, [cartStorageRecovery, refreshCartSnapshot]);

  const refreshAvailabilityAfterRejection = async (attemptId: string): Promise<boolean> => {
    const snapshot = checkoutCoordinator.read();
    const attempt = snapshot.attempt.attempt;
    if (snapshot.reviewReason || snapshot.journalPending || attempt?.attemptId !== attemptId ||
      attempt.serverState !== 'REJECTED' || !snapshot.cart.envelope) return false;
    try {
      // The catalogue can already have reduced the live cart by the time
      // this handler runs. Diagnose the failed quantities from the attempt.
      return (await refreshCartSnapshot(attempt.submittedItems, attemptId)).quantityUnavailable;
    } catch (error) {
      return error instanceof CartQuantityUnavailableError;
    }
  };

  const openProductDetails = useCallback((product: CatalogProduct) => {
    setLinkedProduct(null);
    setSelectedProductId(product.id);
    setSelectedProductVariantId(null);
    const nextPath = getProductPath(product.sku || product.id);
    if (window.location.pathname === nextPath && !window.location.hash) return;
    changeStoreLocation(nextPath, window.location.pathname.startsWith('/product/'));
  }, []);

  const closeProductDetails = useCallback(() => {
    setSelectedProductId(null);
    setSelectedProductVariantId(null);
    setLinkedProduct(null);
    if (readStoreLocationRoute(window.location).productKey) {
      const nextPath = selectedCategoryDetails
        ? getCategoryPath(getCategorySlug(selectedCategoryDetails))
        : getStorePagePath(activePage);
      changeStoreLocation(nextPath, true);
    }
  }, [activePage, selectedCategoryDetails]);

  const updateCartQuantity = (localLineId: string, quantity: number) => {
    if (cartStorageRecovery) return;
    if (lockedLineIds.has(localLineId)) {
      showToast('هذا السطر مرتبط بطلب غير محسوم. أضف كمية جديدة كسطر مستقل.', 'info');
      return;
    }
    if (quantity <= 0) {
      setCartItems((items) =>
        items.filter((item) => item.localLineId !== localLineId)
      );
      return;
    }

    setCartItems((items) =>
      items.map((item) =>
        item.localLineId === localLineId && item.commercialLineKind !== 'configurable_parcel'
          ? {
              ...item,
              localRevision: item.localRevision + 1,
              quantity: capStorefrontQuantity(Math.max(1,Math.floor(quantity)),item.maxAvailablePackages),
            }
          : item
      )
    );
  };

  // Catalogue counters aggregate legacy parcels;the cart writer takes a line ID.
  // Resolve only an editable parcel line,never a base-unit or frozen line.
  const updateCatalogCartQuantity = (productId: string, quantity: number, source?: HTMLElement) => {
    if (cartStorageRecovery) return;
    const currentQuantity = cartQuantityByProduct.get(productId) ?? 0;
    if (quantity > currentQuantity) {
      const product = sellableProducts.find(candidate => candidate.id === productId);
      if (product) addQuantityToCart(product, quantity - currentQuantity, source);
      return;
    }
    if (quantity >= currentQuantity) return;
    const line = cartItems.find(item => item.productId === productId
      && item.commercialLineKind === 'legacy_single_sku_parcel'
      && !lockedLineIds.has(item.localLineId));
    if (!line) {
      showToast('الكمية مرتبطة بطلب غير محسوم ولا يمكن إنقاصها الآن.', 'info');
      return;
    }
    updateCartQuantity(line.localLineId, Math.max(0, line.quantity - (currentQuantity - quantity)));
  };

  const resetCatalogView = () => {
    updateSearchQuery('');
    setSelectedCategory('all');
    setAvailabilityFilter('all');
    setSortOption('recommended');
    setSelectedBrand('all');
    setSelectedSaleUnit('all');
    setCatalogOffset(0);
  };

  const navigateStorePage = useCallback((page: StorePage) => {
    setActivePage(page);
    changeStoreLocation(getStorePagePath(page));
    window.requestAnimationFrame(() => {
      scrollWindowTo({ top: 0, behavior: 'smooth' });
    });
  }, []);

  const scrollToCatalog = () => {
    setActivePage('catalog');
    changeStoreLocation(getStorePagePath('catalog'));
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        document.getElementById('catalog-products')?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      });
    });
  };

  const showAllProducts = () => {
    resetCatalogView();
    scrollToCatalog();
  };

  const openFavorites = () => {
    updateSearchQuery('');
    setSelectedCategory('all');
    setAvailabilityFilter('all');
    setSortOption('recommended');
    setSelectedBrand('all');
    setSelectedSaleUnit('all');
    setCatalogOffset(0);
    navigateStorePage('favorites');
  };

  const toggleProductFavorite = (product: CatalogProduct) => {
    setFavoriteProductIds((current) => {
      const isFavorite = current.includes(product.id);
      showToast(
        isFavorite
          ? `تمت إزالة ${product.nameAr} من المفضلة.`
          : `تمت إضافة ${product.nameAr} إلى المفضلة.`
      );
      return isFavorite
        ? current.filter((productId) => productId !== product.id)
        : [...current, product.id];
    });
  };

  const selectCatalogCategory = useCallback((categoryId: string) => {
    setActivePage('catalog');
    setSelectedCategory(categoryId);
    updateSearchQuery('');
    setAvailabilityFilter('all');
    setCatalogOffset(0);
    setCategoriesOpen(false);
    const category = catalogCategories.find((candidate) => candidate.id === categoryId);
    changeStoreLocation(
      category ? getCategoryPath(getCategorySlug(category)) : getStorePagePath('catalog')
    );
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        document.getElementById('catalog-products')?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      });
    });
  }, [catalogCategories, updateSearchQuery]);

  const openCheckout = async () => {
    if (commerceReview) {
      setCartOpen(true);
      showToast(commerceReview.message, 'error');
      return;
    }
    if (cartStorageRecovery) {
      setCartOpen(true);
      showToast('لا يمكن إتمام الطلب قبل معالجة السلة المحفوظة.', 'error');
      return;
    }
    const previousResolvedAttempt =
      checkoutAttempt?.serverState === 'SUCCEEDED' &&
      checkoutAttempt.reconciliationState === 'APPLIED' &&
      cartItems.length > 0 ? checkoutAttempt : null;
    if (
      !previousResolvedAttempt &&
      checkoutAttempt &&
      (checkoutAttempt.serverState === 'UNKNOWN' ||
        checkoutAttempt.serverState === 'SUCCEEDED' ||
        checkoutAttempt.reviewRequired)
    ) {
      setCartOpen(false);
      setCheckoutOpen(true);
      return;
    }
    let currentCartItems: CartItem[];
    try {
      currentCartItems = (await refreshCartSnapshot()).items;
    } catch (error) {
      showToast(
        error instanceof Error
          ? error.message
          : 'تعذر التحقق من سعر ومخزون السلة. حاول مرة أخرى.',
        'error'
      );
      return;
    }
    if (currentCartItems.length === 0) {
      showToast('السلة فارغة. أضف طردًا أولًا.', 'info');
      return;
    }
    if (!settingsTrusted) {
      showToast(
        settingsUnavailable
          ? 'تعذر التحقق من إعدادات الطلب والتوصيل. أعد المحاولة.'
          : 'جارٍ التحقق من إعدادات الطلب والتوصيل.',
        'info'
      );
      return;
    }
    if (!storefrontSettings.ordersEnabled) {
      showToast('الطلبات متوقفة مؤقتًا من إدارة المتجر. تواصل معنا عبر واتساب.', 'info');
      return;
    }
    const refreshedCartSubtotal = calculateCartSubtotal(currentCartItems);
    if (refreshedCartSubtotal < storefrontSettings.minimumOrderInMinorUnits) {
      showToast(`الحد الأدنى للطلب هو ${(storefrontSettings.minimumOrderInMinorUnits / 1000).toFixed(3)} د.أ.`, 'info');
      return;
    }
    if (previousResolvedAttempt) {
      try {
        await checkoutCoordinator.dismissResolved(previousResolvedAttempt.attemptId);
        const next = checkoutCoordinator.read();
        if (next.attempt.status !== 'ABSENT' || next.reviewReason || next.journalPending) {
          showToast('تعذر بدء طلب جديد بأمان. راجع السلة وحاول مرة أخرى.', 'error');
          return;
        }
        refreshCommerce();
      } catch {
        showToast('تعذر بدء طلب جديد بأمان. راجع السلة وحاول مرة أخرى.', 'error');
        return;
      }
    }
    setCartOpen(false);
    setCheckoutOpen(true);
  };

  const handleCartStorageRecovery = async () => {
    if (!cartStorageRecovery) return;
    try {
      const action = cartStorageRecovery.validItems.length > 0
        ? 'KEEP_VALID_ITEMS'
        : 'RESET_CART';
      await resolveCartRecovery(cartStorageRecovery, action);
      const pendingSuccess = checkoutCoordinator.read().attempt;
      showToast(
        action === 'KEEP_VALID_ITEMS'
          ? 'تم الاحتفاظ بالعناصر السليمة بعد موافقتك، وحُفظت نسخة استرداد محلية.'
          : 'تمت إعادة ضبط السلة بعد موافقتك، وحُفظت نسخة استرداد محلية.'
      );
      if (
        pendingSuccess.status === 'VALID' &&
        pendingSuccess.attempt?.serverState === 'SUCCEEDED'
      ) {
        setCartOpen(false);
        setCheckoutOpen(true);
      }
    } catch (error) {
      showToast(
        error instanceof Error
          ? error.message
          : 'تعذر معالجة السلة بأمان. لم تُحذف البيانات الأصلية.',
        'error'
      );
    }
  };

  const handleOrderCreated = (
    receipt: GuestOrderReceipt,
    submittedItems: CartItem[]
  ) => {
    refreshCommerce();
    setPreferredPromotionCode('');
    setLastGuestOrder({ version: 2, orderNumber: receipt.orderNumber, items: structuredClone(submittedItems), createdAt: Date.now() });
    showToast(`تم تسجيل الطلب ${receipt.orderNumber} بنجاح.`);
    void loadCatalog(true, true);
  };

  const openCreatedOrderTracking = (receipt: GuestOrderReceipt) => {
    if (!receipt.trackingToken) {
      showToast('تعذر تجهيز رابط متابعة هذا الطلب. استخدم رقم الطلب والهاتف من صفحة المتابعة.', 'info');
      return;
    }

    const nextHash = `#track=${encodeURIComponent(receipt.trackingToken)}`;
    window.history.pushState(null, '', nextHash);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  const usePromotionOffer = (offer: StorefrontOffer) => {
    setPreferredPromotionCode(offer.code);
    void navigator.clipboard?.writeText(offer.code).catch(() => undefined);
    showToast(`تم تجهيز رمز ${offer.code}. سيظهر تلقائيًا عند إتمام الطلب.`);
    if (cartItems.length > 0) {
      openCart();
      return;
    }
    showAllProducts();
  };

  const openPromotionOffers = () => navigateStorePage('offers');

  const repeatLastOrder = () => {
    if (cartStorageRecovery) {
      setCartOpen(true);
      showToast('راجع حالة السلة المحفوظة قبل استعادة طلب سابق.', 'info');
      return;
    }
    if (unresolvedCheckoutAttempt) {
      showToast('أكمل استرداد محاولة الطلب الحالية قبل استعادة طلب سابق.', 'info');
      return;
    }
    if (!lastGuestOrder || pendingRepeatLastOrderRef.current) return;

    const request = (async () => {
      setIsRepeatingLastOrder(true);
      try {
        const scalarItems = lastGuestOrder.items.filter(
          (item) => item.commercialLineKind !== 'configurable_parcel'
        );
        const configurableItems = lastGuestOrder.items.filter(
          (item): item is ConfigurableParcelCartItem => item.commercialLineKind === 'configurable_parcel'
        );
        const [snapshotProducts, parcelResponse] = await Promise.all([
          scalarItems.length > 0
            ? fetchPublicCartSnapshot(scalarItems.map((item) => item.productId))
            : Promise.resolve([]),
          configurableItems.length > 0
            ? fetchPublicConfigurableParcelOptions(configurableItems.map((item) => item.familyProductId))
            : Promise.resolve(null),
        ]);
        const restoration = restoreLastOrderFromSnapshot(
          scalarItems,
          snapshotProducts
        );
        const optionByFamily = new Map(parcelResponse?.options.map((option) => [option.familyProductId, option]) ?? []);
        const restoredParcels = configurableItems.flatMap((saved) => {
          const option = optionByFamily.get(saved.familyProductId);
          if (
            !parcelResponse?.guestCreationEnabled ||
            !option ||
            option.parcelConfigurationId !== saved.parcelConfigurationId ||
            option.configurationRevision !== saved.configurationRevision ||
            option.unitsPerParcel !== saved.capacity
          ) return [];
          const availableByProduct = new Map(option.components.map(component=>[component.productId,component]));
          const required = requiredBaseUnitsByProductId([saved]);
          if([...required].some(([productId,quantity])=>{const c=availableByProduct.get(productId);return !c||(c.quantityTracked===false?c.manualAvailable!==true:quantity>(c.availableQuantity??0));}))return[];
          return [{
            ...saved,
            ...parcelAvailabilityFields(option),
            localLineId: crypto.randomUUID(),
            localRevision: 1,
            unitPriceInMinorUnits: option.parcelPriceInMinorUnits,
            parcelInstances: saved.parcelInstances.map(duplicateParcelInstance),
          }];
        });
        restoration.items.push(...restoredParcels);
        restoration.unavailableItems += configurableItems.length - restoredParcels.length;
        const notices: string[] = [];
        if (restoration.unavailableItems > 0) {
          notices.push('بعض أصناف الطلب السابق لم تعد متاحة للبيع ولم تُضف إلى السلة.');
        }
        if (restoration.quantityAdjustments > 0) {
          notices.push('تم تعديل كمية بعض الأصناف إلى المتاح حاليًا.');
        }

        if (restoration.items.length === 0) {
          const notice = notices[0] ?? 'أصناف الطلب السابق لم تعد متاحة للبيع.';
          setCartSnapshotNotice(notice);
          showToast(notice, 'info');
          return;
        }

        const successNotice = `تمت إعادة ${restoration.items.length.toLocaleString(DISPLAY_LOCALE)} أصناف من طلبك السابق بالأسعار الحالية.`;
        const notice = [successNotice, ...notices].join(' ');
        await replaceCart(restoration.items);
        setCartSnapshotNotice(notice);
        setCartOpen(true);
        showToast(notice, notices.length > 0 ? 'info' : 'success');
      } catch {
        const notice = 'تعذر التحقق من أصناف الطلب السابق. حاول مرة أخرى.';
        setCartSnapshotNotice(notice);
        showToast(notice, 'error');
      } finally {
        setIsRepeatingLastOrder(false);
      }
    })();

    pendingRepeatLastOrderRef.current = request;
    void request.finally(() => {
      if (pendingRepeatLastOrderRef.current === request) {
        pendingRepeatLastOrderRef.current = null;
      }
    });
  };

  return (
    <div className="min-h-screen bg-[#fbf7f0] text-slate-900">
      <StoreHeader
        activePage={activePage}
        searchQuery={searchQuery}
        isSearching={isSearching}
        onSearchChange={(value) => {
          updateSearchQuery(value);
          setCatalogOffset(0);
          if (value.trim() && activePage !== 'catalog') {
            setActivePage('catalog');
            changeStoreLocation(getStorePagePath('catalog'));
          }
        }}
        cartPackages={cartPackages}
        cartSummary={formatCartQuantitySummary(cartUnitPresentation(cartItems, products))}
        favoritesCount={favoriteProductIds.length}
        favoritesActive={favoritesActive}
        onCartOpen={() => openCart()}
        onFavoritesOpen={openFavorites}
        onMenuOpen={() => setCategoriesOpen(true)}
        onCategoriesOpen={() => navigateStorePage('categories')}
        onHome={() => navigateStorePage('home')}
        onAllProducts={showAllProducts}
        onOffers={openPromotionOffers}
        onAbout={() => navigateStorePage('about')}
        onTrackOrder={() => setTrackingOpen(true)}
        onRefresh={() => void loadCatalog(true, true)}
        isRefreshing={isRefreshing}
        suggestions={searchSuggestions}
        searchOpenSignal={searchOpenSignal}
        onSuggestionSelect={(product) => { updateSearchQuery(''); openProductDetails(product); }}
      />

      {(!isOnline || (products.length > 0 && loadError)) && <Suspense fallback={null}><NetworkStatusBanner
        isOnline={isOnline}
        refreshError={products.length > 0 ? loadError : null}
        lastUpdatedAt={lastUpdatedAt}
        isRetrying={isRefreshing}
        onRetry={() => void loadCatalog(true, true)}
      /></Suspense>}

      {!settingsTrusted && !settingsUnavailable && (
        <p role="status" className="sr-only">جارٍ التحقق من إعدادات الطلب والتوصيل.</p>
      )}
      {!settingsTrusted && settingsUnavailable && (
        <section
          role="alert"
          aria-live="polite"
          className="border-b border-amber-200 bg-amber-50 px-4 py-3 text-center text-xs font-black text-amber-900"
        >
          <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-center gap-3">
            <span>
              تعذر تحميل إعدادات الطلب والتوصيل. لن نعرض رسومًا أو حدًا أدنى غير موثوقين.
            </span>
            <button
                type="button"
                onClick={() => void loadStorefrontSettings(true)}
                className="rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-[11px] font-black text-amber-900"
              >
                إعادة المحاولة
            </button>
          </div>
        </section>
      )}

      {settingsTrusted && !storefrontSettings.ordersEnabled && (
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-3 text-center text-xs font-black text-amber-800">
          الطلبات متوقفة مؤقتًا، لكن يمكنك تصفح الأصناف والتواصل معنا عبر واتساب.
        </div>
      )}

      <main>
        {activePage === 'home' && (
          <>
        <StoreHero
          productsCount={catalogTotal}
          categoriesCount={catalogCategories.length}
          availablePackages={availablePackages}
          onBrowseProducts={showAllProducts}
          announcementText={
            settingsTrusted
              ? storefrontSettings.announcementText
              : 'تصفح أصناف الجملة المتوفرة حاليًا'
          }
        />

        {settingsTrusted && storefrontSettings.showOffers && storefrontOffers.length > 0 && (
          <Suspense fallback={null}>
          <PromotionOffers
            offers={storefrontOffers}
            onUseOffer={usePromotionOffer}
          />
          </Suspense>
        )}

        <HomeCategoryMosaic
          categories={catalogCategories}
          products={products}
          onSelect={selectCatalogCategory}
          onShowAll={() => navigateStorePage('categories')}
        />

        <MerchandisingSections
          newest={settingsTrusted && storefrontSettings.showNewestProducts ? newestProducts : []}
          bestSellers={settingsTrusted && storefrontSettings.showBestSellers ? bestSellerProducts : []}
          offers={settingsTrusted && storefrontSettings.showOffers ? offerProducts : []}
          lowStock={settingsTrusted && storefrontSettings.showLowStock ? lowStockProducts : []}
          isLoading={featuredProductsLoading}
          error={featuredProductsError}
          onRetry={() => void loadFeaturedProducts()}
          onOpenProduct={openProductDetails}
          onShowAll={showAllProducts}
        />
          </>
        )}

        {activePage === 'categories' && (
          <section id="categories-page" className="min-h-[70vh] bg-gradient-to-b from-blue-50/50 to-[#fbf7f0] py-10 sm:py-14">
            <div className="mx-auto max-w-7xl px-4 lg:px-8">
              <Suspense fallback={storePageLoading}><CategoryShowcase
                categories={catalogCategories}
                products={products}
                selectedCategory={selectedCategory}
                totalProducts={products.length}
                onSelect={selectCatalogCategory}
              /></Suspense>
            </div>
          </section>
        )}

        {activePage === 'offers' && (
          <Suspense fallback={storePageLoading}>
          <OffersPage
            offers={settingsTrusted && storefrontSettings.showOffers ? storefrontOffers : []}
            isLoading={offersLoading}
            error={offersLoadError}
            onRetry={() => {
              setOffersLoading(true);
              void loadStorefrontOffers(true);
            }}
            onBrowseProducts={showAllProducts}
            onUseOffer={usePromotionOffer}
          />
          </Suspense>
        )}

        {activePage === 'about' && (
          <Suspense fallback={storePageLoading}>
          <AboutStorePage
            onBrowseProducts={showAllProducts}
            whatsappUrl={storeWhatsappUrl}
            onTrackOrder={() => setTrackingOpen(true)}
            settings={settingsTrusted ? storefrontSettings : null}
          />
          </Suspense>
        )}

        {activePage === 'catalog' && (
        <section id="catalog" className="relative z-10 min-h-[70vh] py-8 pb-24 sm:py-12">
          <div className="mx-auto max-w-7xl px-4 lg:px-8">
            <div className="rounded-[2rem] border border-white/70 bg-white/95 p-4 shadow-xl shadow-slate-900/5 backdrop-blur sm:p-6">
              <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
                <div>
                  <div className="inline-flex items-center gap-2 text-blue-700">
                    <Boxes className="h-5 w-5" />
                    <span className="text-xs font-black">الكتالوج المباشر</span>
                  </div>
                  <h2 className="mt-2 text-2xl font-black text-slate-950">
                    أصناف الجملة المتوفرة
                  </h2>
                  <p className="mt-2 text-xs leading-6 text-slate-500">
                    كل كمية هنا محسوبة بوحدة البيع الموضّحة للصنف ومحتواها.
                  </p>
                </div>

                <div className="flex flex-col items-start gap-2 text-[10px] font-bold text-slate-600 sm:items-end">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 ${
                      isOnline && !loadError
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-amber-50 text-amber-700'
                    }`}
                  >
                    {isOnline && !loadError ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5" />
                    )}
                    {isOnline && !loadError
                      ? 'متصل بـSupabase'
                      : isOnline
                        ? 'آخر تحديث لم يكتمل'
                        : 'بدون اتصال'}
                  </span>
                  <div className="min-h-[1lh]">
                  {lastUpdatedAt && (
                    <span>
                      آخر تحديث:{' '}
                      {lastUpdatedAt.toLocaleTimeString(DISPLAY_LOCALE, {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  )}
                  </div>
                </div>
              </div>

              <div className="mt-4 grid gap-3 border-t border-slate-100 pt-4 lg:grid-cols-[1fr_auto] lg:items-end">
                <div className="flex flex-wrap gap-2">
                {(
                    [
                      {
                        value: 'all',
                        label: `كل الحالات (${catalogTotal.toLocaleString(
                          DISPLAY_LOCALE
                        )})`,
                      },
                      {
                        value: 'available',
                        label: `متوفر (${availableProductsCount.toLocaleString(
                          DISPLAY_LOCALE
                        )})`,
                      },
                      {
                        value: 'low_stock',
                        label: `قارب على النفاد (${lowStockProductsCount.toLocaleString(
                          DISPLAY_LOCALE
                        )})`,
                      },
                    ] as const
                  ).filter(filter=>catalogSummary.quantityTracked!==false||filter.value!=='low_stock').map((filter) => (
                    <button
                      type="button"
                      key={filter.value}
                      onClick={() => {
                        setCatalogOffset(0);
                        setAvailabilityFilter(filter.value);
                      }}
                      className={`rounded-2xl px-3.5 py-2 text-[10px] font-black transition sm:text-xs ${
                        availabilityFilter === filter.value
                          ? 'bg-emerald-800 text-white shadow-md shadow-emerald-900/15'
                          : 'border border-slate-200 bg-slate-50 text-slate-600 hover:border-emerald-200'
                      }`}
                    >
                      {filter.label}
                    </button>
                  ))}
                </div>

                <label className="flex min-w-52 items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2">
                  <ListFilter className="h-4 w-4 shrink-0 text-blue-700" />
                  <span className="text-[10px] font-black text-slate-500">
                    ترتيب:
                  </span>
                  <select
                    value={sortOption}
                    onChange={(event) => {
                      setCatalogOffset(0);
                      setSortOption(event.target.value as CatalogSortOption);
                    }}
                    className="min-w-0 flex-1 bg-transparent text-xs font-black text-slate-800 outline-none"
                  >
                    <option value="recommended">المقترح</option>
                    <option value="name_asc">الاسم</option>
                    <option value="price_asc">السعر: الأقل أولًا</option>
                    <option value="price_desc">السعر: الأعلى أولًا</option>
                    {catalogSummary.quantityTracked!==false&&<option value="stock_desc">الأكثر توفرًا</option>}
                  </select>
                </label>
              </div>

              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <label className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-[10px] font-black text-slate-500">الماركة<select value={selectedBrand} onChange={(event) => { setCatalogOffset(0); setSelectedBrand(event.target.value); }} className="min-w-0 flex-1 bg-transparent text-xs font-black text-slate-800 outline-none"><option value="all">جميع الماركات</option>{brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.nameAr}</option>)}</select></label>
              </div>

              {lastGuestOrder && <button type="button" onClick={repeatLastOrder} disabled={isRepeatingLastOrder} className="mt-3 w-full rounded-2xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs font-black text-blue-800 disabled:cursor-wait disabled:opacity-60">{isRepeatingLastOrder ? 'جارٍ التحقق من أصناف الطلب...' : `إعادة آخر طلب (${lastGuestOrder.orderNumber})`}</button>}

              <div className="mt-3 flex min-h-[1lh] flex-wrap items-center justify-between gap-2 px-1 text-[10px]">
                {!isSearching && hasCurrentSearchResults && hasCurrentCategoryResults && (
                  <p className="text-[10px] font-bold text-slate-600">
                    عرض {filteredProducts.length.toLocaleString(DISPLAY_LOCALE)} من{' '}
                    {catalogTotal.toLocaleString(DISPLAY_LOCALE)} صنف
                  </p>
                )}
                {hasActiveCatalogView && (
                  <button
                    type="button"
                    onClick={resetCatalogView}
                    className="inline-flex items-center gap-1.5 text-[10px] font-black text-blue-700 transition hover:text-blue-900"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    إعادة ضبط العرض
                  </button>
                )}
              </div>
            </div>

            <div id="catalog-products" className="catalog-results scroll-mt-40" aria-busy={isSearching || isLoading || (!hasCurrentCategoryResults && !loadError)}>
            {isSearching ? (
              <CatalogGridPlaceholder searching />
            ) : isLoading || (!hasCurrentCategoryResults && !loadError) ? (
              <CatalogGridPlaceholder />
            ) : loadError && (!hasCurrentCategoryResults || !hasCurrentSearchResults || products.length === 0) ? (
              <div className="mt-6 rounded-[2rem] border border-rose-200 bg-white p-10 text-center">
                <AlertTriangle className="mx-auto h-10 w-10 text-rose-500" />
                <h3 className="mt-4 text-lg font-black text-slate-900">
                  تعذر فتح كتالوج الجملة
                </h3>
                <p className="mx-auto mt-2 max-w-xl text-xs leading-6 text-slate-500">
                  {loadError}
                </p>
                <button
                  type="button"
                  onClick={() => void loadCatalog(false, true)}
                  className="mt-5 inline-flex items-center gap-2 rounded-2xl bg-blue-700 px-5 py-3 text-xs font-black text-white"
                >
                  <RefreshCw className="h-4 w-4" />
                  إعادة المحاولة
                </button>
              </div>
            ) : filteredProducts.length === 0 ? (
              <div className="mt-6 rounded-[2rem] border border-slate-200 bg-white p-10 text-center">
                {searchQuery ? (
                  <SearchX className="mx-auto h-10 w-10 text-slate-400" />
                ) : (
                  <PackageSearch className="mx-auto h-10 w-10 text-slate-400" />
                )}
                <h3 className="mt-4 font-black text-slate-900">
                  {searchQuery
                    ? 'لا توجد نتيجة مطابقة'
                    : selectedCategoryDetails
                      ? `لا توجد أصناف داخل ${selectedCategoryDetails.nameAr} حاليًا`
                    : 'لا توجد أصناف جملة جاهزة للعرض'}
                </h3>
                <p className="mt-2 text-xs leading-6 text-slate-500">
                  {searchQuery
                    ? 'جرّب اسمًا أو SKU مختلفًا.'
                    : selectedCategoryDetails
                      ? 'عند إسناد صنف لهذا القسم من تطبيق الإدارة سيظهر هنا تلقائيًا.'
                    : 'عند إضافة صنف مكتمل من تطبيق الإدارة سيظهر هنا تلقائيًا.'}
                </p>
              </div>
            ) : (
              <div data-testid="catalog-products-grid" className="catalog-card-grid">
                {filteredProducts.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    cartQuantity={catalogCartQuantityByProduct.get(product.id) || 0}
                    reservedQuantity={reservedBaseUnits.get(product.id) ?? 0}
                    isFavorite={favoriteProductIds.includes(product.id)}
                    onAdd={addToCart}
                    onAddBaseUnit={(item,source)=>addBaseUnitToCart(item,1,source)}
                    onQuantityChange={updateCatalogCartQuantity}
                    onOpenDetails={openProductDetails}
                    onToggleFavorite={toggleProductFavorite}
                  />
                ))}
              </div>
            )}
            {!isSearching && !isLoading && !loadError && catalogTotal > STOREFRONT_CATALOG_PAGE_SIZE && (
              <nav className="mt-8 flex items-center justify-center gap-3" aria-label="صفحات الكتالوج">
                <button
                  type="button"
                  onClick={() => {
                    setCatalogOffset((current) => Math.max(0, current - STOREFRONT_CATALOG_PAGE_SIZE));
                    document.getElementById('catalog-products')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                  disabled={catalogOffset === 0}
                  className="rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-black text-slate-700 transition enabled:hover:border-blue-300 enabled:hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  السابق
                </button>
                <span className="text-xs font-black text-slate-500">
                  صفحة {Math.floor(catalogOffset / STOREFRONT_CATALOG_PAGE_SIZE) + 1} من {Math.max(1, Math.ceil(catalogTotal / STOREFRONT_CATALOG_PAGE_SIZE))}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setCatalogOffset((current) => current + STOREFRONT_CATALOG_PAGE_SIZE);
                    document.getElementById('catalog-products')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                  disabled={catalogOffset + STOREFRONT_CATALOG_PAGE_SIZE >= catalogTotal}
                  className="rounded-2xl bg-blue-700 px-4 py-2.5 text-xs font-black text-white transition enabled:hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  التالي
                </button>
              </nav>
            )}
            </div>
          </div>
        </section>
        )}

        {activePage === 'favorites' && (
          <section
            id="favorites"
            data-testid="favorites-page"
            className="relative z-10 min-h-[70vh] py-8 pb-24 sm:py-12"
          >
            <div className="mx-auto max-w-7xl px-4 lg:px-8">
              <div className="rounded-[2rem] border border-rose-100 bg-white/95 p-5 shadow-xl shadow-slate-900/5 backdrop-blur sm:p-7">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="inline-flex items-center gap-2 text-rose-600">
                      <Heart className="h-5 w-5 fill-current" />
                      <span className="text-xs font-black">قائمة خاصة بك</span>
                    </div>
                    <h2 className="mt-2 text-2xl font-black text-slate-950">
                      المنتجات المفضلة
                    </h2>
                    <p className="mt-2 text-xs leading-6 text-slate-500">
                      احتفظنا باختياراتك على هذا الجهاز لتعود إليها بسهولة.
                    </p>
                  </div>
                  {favoriteProductIds.length > 0 && (
                    <span className="inline-flex w-fit items-center rounded-full bg-rose-50 px-3 py-1.5 text-xs font-black text-rose-700">
                      {favoriteProductIds.length.toLocaleString(DISPLAY_LOCALE)} منتجات محفوظة
                    </span>
                  )}
                </div>

                {favoriteProductIds.length === 0 ? (
                  <div
                    data-testid="favorites-empty-state"
                    className="mt-7 rounded-[1.75rem] border border-dashed border-rose-200 bg-rose-50/50 px-5 py-12 text-center"
                  >
                    <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-white text-rose-500 shadow-sm">
                      <Heart className="h-6 w-6" />
                    </div>
                    <h3 className="mt-5 text-lg font-black text-slate-900">
                      مفضلتك فارغة حاليًا
                    </h3>
                    <p className="mx-auto mt-2 max-w-md text-xs leading-6 text-slate-500">
                      أضف المنتجات التي تهمك عبر رمز القلب لتجدها هنا بسرعة.
                    </p>
                    <button
                      type="button"
                      onClick={showAllProducts}
                      className="mt-6 inline-flex min-h-11 items-center justify-center rounded-2xl bg-blue-700 px-5 py-3 text-xs font-black text-white transition hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
                    >
                      تصفح المنتجات
                    </button>
                  </div>
                ) : isLoading ? (
                  <div className="mt-7 grid grid-cols-2 gap-3 min-[380px]:grid-cols-3 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4">
                    {Array.from({ length: Math.min(4, favoriteProductIds.length) }).map((_, index) => (
                      <div
                        key={index}
                        className="h-[430px] animate-pulse rounded-[1.75rem] border border-slate-200 bg-slate-50 p-4"
                      >
                        <div className="h-52 rounded-3xl bg-slate-100" />
                        <div className="mt-5 h-4 w-2/3 rounded bg-slate-100" />
                        <div className="mt-3 h-3 w-1/3 rounded bg-slate-100" />
                      </div>
                    ))}
                  </div>
                ) : loadError && favoriteProducts.length === 0 ? (
                  <div className="mt-7 rounded-[1.75rem] border border-rose-200 bg-rose-50/50 p-8 text-center">
                    <AlertTriangle className="mx-auto h-9 w-9 text-rose-500" />
                    <h3 className="mt-4 text-base font-black text-slate-900">
                      تعذر تحديث المفضلة الآن
                    </h3>
                    <p className="mx-auto mt-2 max-w-md text-xs leading-6 text-slate-500">
                      لم نعرض معلومات قديمة عن السعر أو التوفر. حاول مرة أخرى.
                    </p>
                    <button
                      type="button"
                      onClick={() => void loadCatalog(false, true)}
                      className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-2xl bg-blue-700 px-5 py-3 text-xs font-black text-white"
                    >
                      <RefreshCw className="h-4 w-4" />
                      إعادة المحاولة
                    </button>
                  </div>
                ) : favoriteProducts.length === 0 ? (
                  <div className="mt-7 rounded-[1.75rem] border border-amber-200 bg-amber-50/60 p-8 text-center">
                    <AlertTriangle className="mx-auto h-9 w-9 text-amber-600" />
                    <h3 className="mt-4 text-base font-black text-slate-900">
                      لا توجد منتجات مفضلة قابلة للعرض الآن
                    </h3>
                    <p className="mx-auto mt-2 max-w-md text-xs leading-6 text-slate-600">
                      قد تكون بعض المنتجات قد حُذفت أو لم تعد متاحة للبيع. أبقينا قائمتك محفوظة كما هي.
                    </p>
                    <button
                      type="button"
                      onClick={showAllProducts}
                      className="mt-5 inline-flex min-h-11 items-center justify-center rounded-2xl bg-blue-700 px-5 py-3 text-xs font-black text-white"
                    >
                      تصفح المنتجات
                    </button>
                  </div>
                ) : (
                  <>
                    {missingFavoriteProductCount > 0 && (
                      <div className="mt-6 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-6 text-amber-900">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                        <p>
                          بعض العناصر المحفوظة لم تعد متاحة للعرض حاليًا. أبقيناها في قائمتك ولم نحذفها تلقائيًا.
                        </p>
                      </div>
                    )}
                    <div
                      data-testid="favorites-products-grid"
                      className="mt-7 grid grid-cols-2 gap-3 min-[380px]:grid-cols-3 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4"
                    >
                      {favoriteProducts.map((product) => (
                        <ProductCard
                          key={product.id}
                          product={product}
                          cartQuantity={catalogCartQuantityByProduct.get(product.id) || 0}
                          reservedQuantity={reservedBaseUnits.get(product.id) ?? 0}
                          isFavorite={favoriteProductIds.includes(product.id)}
                          onAdd={addToCart}
                          onAddBaseUnit={(item,source)=>addBaseUnitToCart(item,1,source)}
                          onQuantityChange={updateCatalogCartQuantity}
                          onOpenDetails={openProductDetails}
                          onToggleFavorite={toggleProductFavorite}
                        />
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          </section>
        )}

        {activePage === 'home' && (
          <>
        <section className="border-y border-slate-200 bg-white py-12">
          <div className="mx-auto grid max-w-7xl gap-4 px-4 sm:grid-cols-3 lg:px-8">
            {[
              {
                icon: ShieldCheck,
                title: 'أسعار آمنة',
                text: 'الموقع يعرض سعر البيع فقط ولا يكشف تكلفة الشراء.',
              },
              {
                icon: Boxes,
                title: 'طرد أو باكيت',
                text: 'اختر الطرد أو الباكيت؛ أساس الكمية والسعر واضح بجانب كل زر.',
              },
              {
                icon: Truck,
                title: 'مخزون موحّد',
                text: 'إضافة المنتج وتعديل سعره من الإدارة ينعكسان على الكتالوج.',
              },
            ].map((benefit) => {
              const Icon = benefit.icon;
              return (
                <div
                  key={benefit.title}
                  className="flex items-start gap-3 rounded-3xl bg-slate-50 p-5"
                >
                  <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-blue-100 text-blue-700">
                    <Icon className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-slate-900">
                      {benefit.title}
                    </h3>
                    <p className="mt-1 text-[11px] leading-5 text-slate-500">
                      {benefit.text}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
          </>
        )}
      </main>

      <DeferredDialog open={categoriesOpen}><CategoryDrawer
        isOpen={categoriesOpen}
        categories={catalogCategories}
        selectedCategory={selectedCategory}
                totalProducts={catalogTotal}
        onClose={() => setCategoriesOpen(false)}
        onSelect={selectCatalogCategory}
      /></DeferredDialog>

      <StoreFooter
        whatsappUrl={storeWhatsappUrl}
        onNavigate={navigateStorePage}
        onTrackOrder={() => setTrackingOpen(true)}
        onOpenPrivacy={() => setPrivacyPolicyOpen(true)}
      />

      {selectedProduct && (
        <Suspense fallback={<p role="status">جارٍ تحميل النافذة…</p>}>
        <ProductDetailsModal
          product={selectedProduct}
          imagePriority={Boolean(initialImageRoute.productKey)}
          initialVariantId={selectedProductVariantId ?? undefined}
          cartQuantityByProduct={cartQuantityByProduct}
          reservedBaseUnits={reservedBaseUnits}
          relatedProducts={relatedProducts}
          onClose={closeProductDetails}
          onAddQuantity={addQuantityToCart}
          onAddBaseUnit={addBaseUnitToCart}
          parcelOption={parcelOptionsByFamily.get(selectedProduct.id)}
          parcelOptionLoading={parcelOptionLoading}
          onOpenParcelBuilder={(familyProduct, option) =>
            setParcelBuilder({ familyProduct, option })
          }
          onOpenProduct={openProductDetails}
          storeWhatsAppNumber={storefrontSettings.whatsappNumber}
          isFavorite={favoriteProductIds.includes(selectedProduct.id)}
          onToggleFavorite={toggleProductFavorite}
          onOpenAssistant={() => setAssistantOpen(true)}
        />
        </Suspense>
      )}

      <GuidedStoreAssistant
        isOpen={assistantOpen}
        showFloatingButton={
          !selectedProduct &&
          !cartOpen &&
          !checkoutOpen &&
          !trackingOpen &&
          !privacyPolicyOpen
        }
        settings={settingsTrusted ? storefrontSettings : null}
        whatsappUrl={storeWhatsappUrl}
        onOpen={() => setAssistantOpen(true)}
        onClose={() => setAssistantOpen(false)}
        onBrowseProducts={showAllProducts}
        onOpenOffers={openPromotionOffers}
        onTrackOrder={() => setTrackingOpen(true)}
        hasCartItems={cartPackages > 0}
      />

      <DeferredDialog open={cartOpen}>
      <CartDrawer
        isOpen={cartOpen}
        items={cartItems}
        presentationProducts={products}
        onClose={() => setCartOpen(false)}
        onQuantityChange={updateCartQuantity}
        onRemove={(localLineId) =>
          !cartStorageRecovery &&
          !lockedLineIds.has(localLineId) &&
          setCartItems((items) =>
            items.filter((item) => item.localLineId !== localLineId)
          )
        }
        onEditParcel={editParcelInstance}
        onDuplicateParcel={duplicateParcel}
        onRemoveParcel={removeParcel}
        lockedParcelInstanceIds={lockedParcelIds}
        lockedLineIds={lockedLineIds}
        cartStorageRecovery={cartStorageRecovery}
        hasUnresolvedCheckoutAttempt={unresolvedCheckoutAttempt}
        onResolveCartRecovery={handleCartStorageRecovery}
        onClear={() => {
          if (cartStorageRecovery) {
            showToast('استخدم إجراء معالجة السلة بدل الحذف التلقائي.', 'info');
            return;
          }
          if (lockedLineIds.size > 0 || lockedParcelIds.size > 0) {
            showToast('لا يمكن إفراغ السلة قبل حسم محاولة الطلب الحالية.', 'info');
            return;
          }
          setCartItems([]);
        }}
        onCheckout={openCheckout}
        isRefreshingSnapshot={isRefreshingCart}
        snapshotNotice={cartSnapshotNotice}
        checkoutDisabled={!settingsTrusted || Boolean(cartStorageRecovery) || Boolean(commerceReview)}
        checkoutBlockedMessage={
          commerceReview
            ? commerceReview.message
            : cartStorageRecovery
            ? 'السلة المحفوظة تحتاج معالجة صريحة قبل إتمام الطلب.'
            : settingsUnavailable
            ? 'تعذر التحقق من إعدادات الطلب والتوصيل. لن نعرض رسومًا أو حدًا أدنى غير موثوقين.'
            : 'جارٍ التحقق من إعدادات الطلب والتوصيل.'
        }
        onRetryCheckoutSettings={
          settingsUnavailable
            ? () => void loadStorefrontSettings(true)
            : undefined
        }
      />
      </DeferredDialog>

      <DeferredDialog open={checkoutOpen}>
      <CheckoutModal
        isOpen={checkoutOpen}
        items={cartItems}
        presentationProducts={products}
        storeWhatsAppNumber={storefrontSettings.whatsappNumber}
        storefrontSettings={storefrontSettings}
        settingsUnavailable={settingsUnavailable}
        initialPromotionCode={preferredPromotionCode}
        promotionOffers={storefrontOffers}
        onRefreshAvailability={refreshAvailabilityAfterRejection}
        coordinator={checkoutCoordinator}
        onClose={() => setCheckoutOpen(false)}
        onReadCurrentSettings={readCurrentStorefrontSettings}
        onRetryStorefrontSettings={() => void loadStorefrontSettings(true)}
        onOpenPrivacyPolicy={() => setPrivacyPolicyOpen(true)}
        onOrderCreated={handleOrderCreated}
        onTrackOrder={openCreatedOrderTracking}
      />
      </DeferredDialog>

      {parcelBuilder && (
        <Suspense fallback={<p role="status">جارٍ تحميل النافذة…</p>}>
        <ParcelBuilderModal
          option={parcelBuilder.option}
          initialInstance={parcelBuilder.edit?.instance}
          reservedByProductId={reservedBaseUnits}
          onClose={() => setParcelBuilder(null)}
          onSave={saveParcelBuilder}
        />
        </Suspense>
      )}

      <DeferredDialog open={trackingOpen}>
      <OrderTrackingModal
        isOpen={trackingOpen}
        trackingToken={trackingToken}
        onClose={() => {
          setTrackingOpen(false);
          if (trackingToken) {
            window.history.replaceState(null, '', '/');
            window.dispatchEvent(new PopStateEvent('popstate'));
          }
        }}
      />
      </DeferredDialog>

      <DeferredDialog open={privacyPolicyOpen}>
      <PrivacyPolicyModal
        isOpen={privacyPolicyOpen}
        onClose={() => setPrivacyPolicyOpen(false)}
        storeName={SEO_BRAND.officialName}
        whatsappNumber={storefrontSettings.whatsappNumber}
      />
      </DeferredDialog>

      <MobileStoreNav cartPackages={cartPackages} cartSummary={formatCartQuantitySummary(cartUnitPresentation(cartItems, products))} cartTotal={cartSubtotal} whatsappUrl={storeWhatsappUrl} onHome={() => navigateStorePage('home')} onCategories={() => navigateStorePage('categories')} onSearch={() => { setActivePage('catalog'); changeStoreLocation(getStorePagePath('catalog')); setSearchOpenSignal((value) => value + 1); }} onCart={() => openCart()} />

      <FloatingContactActions whatsappUrl={storeWhatsappUrl} />

      {toast && (
        <div role="status" aria-live="polite"
          className={`fixed bottom-5 left-1/2 z-[70] flex -translate-x-1/2 items-center gap-2 rounded-2xl px-4 py-3 text-xs font-extrabold text-white shadow-2xl ${
            toast.type === 'error'
              ? 'bg-rose-600'
              : toast.type === 'info'
              ? 'bg-slate-800'
              : 'bg-emerald-600'
          }`}
        >
          {toast.type === 'error' ? (
            <AlertTriangle className="h-4 w-4" />
          ) : (
            <CheckCircle2 className="h-4 w-4" />
          )}
          {toast.message}
        </div>
      )}
    </div>
  );
}
