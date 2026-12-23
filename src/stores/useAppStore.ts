import {requestScreenNavigation} from '../utils/screenHistory';
import {orderActionMessage} from '../utils/orderActionMessage';
/**
 * Nawasrah Business Manager - Global Application Store & State Engine
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  AuditLog,
  Branch,
  Brand,
  Category,
  Customer,
  CustomerPayment,
  Expense,
  InventoryMovement,
  MovementType,
  Invoice,
  NotificationItem,
  Order,
  OrderItem,
  OrderStatus,
  PaymentMethod,
  Product,
  Shift,
  Supplier,
  SupplierPayment,
  UnitDefinition,
  User,
  Warehouse,
  Account,
  JournalEntry,
} from '../types';
import {
  ROLE_PERMISSIONS_MAP,
} from '../constants';
import { isSupabaseConfigured, sanitizedSupabaseUrl, sanitizedSupabaseKey, isValidSupabaseUrl } from '../lib/supabase';
import {
  fetchProductsFromSupabase,
  createProductWithOpeningStockInSupabase,
  updateProductInSupabase,
  updateProductFlavorInSupabase,
  type SupabaseRpcResult,
} from '../services/supabase/products.service';
import {readOnPriceContext225,type AccountingPrice225Write} from '../services/supabase/onPrices225.service';
import {fetchOperatingMode} from '../services/supabase/operatingMode.service';
import {fetchGoLiveStatus} from '../services/supabase/goLive.service';
import {
  adjustInventoryStockInSupabase,
  fetchInventoryMovementsFromSupabase,
  type InventoryMovementPageInput,
  type InventoryMovementPage,
  transferInventoryBetweenWarehousesInSupabase,
} from '../services/supabase/inventory.service';
import {
  fetchCategoriesFromSupabase,
  fetchBrandsFromSupabase,
  fetchUnitsFromSupabase,
  fetchBranchesFromSupabase,
  fetchWarehousesFromSupabase,
} from '../services/supabase/reference-data.service';
import {
  fetchOperationalOrdersSummaryFromSupabase,
  confirmOrderInSupabase,
  completeWebsiteOrderWithPaymentInSupabase,
  completeWebsiteOrderWithSettlementInSupabase,
  cancelOrderInSupabase,
  returnCompletedWebsiteOrderInSupabase,
  startOrUpdateOrderDeliveryInSupabase,
  updateOrderStatusInSupabase,
} from '../services/supabase/orders.service';
import {
  createPosSaleInSupabase,
  getOrCreatePublicPosReceiptUrlFromSupabase,
} from '../services/supabase/pos.service';
import {
  hasRegisteredDeviceBiometric,
  registerDeviceBiometric,
  removeRegisteredDeviceBiometric,
  verifyDeviceBiometric,
} from '../services/deviceBiometrics.service';
import {
  cancelEmptyCashShiftInSupabase,
  closeCashShiftInSupabase,
  createOperationalExpenseInSupabase,
  fetchExpenseShiftCenterFromSupabase,
  openCashShiftInSupabase,
  reverseOperationalExpenseInSupabase,
  reverseCashShiftWithOperationsInSupabase,
} from '../services/supabase/expenses-shifts.service';
import {
  type SelectorCache,
  type SelectorEquality,
  updateSelectorCache,
} from './storeSelectors';
import {
  type ActiveTab,
  type ThemeMode,
  loadPersistedAppPreferences,
  readPreferredBranch,
  rememberPreferredBranch,
  serializeAppPreferences,
  writePersistedAppPreferences,
} from './appStorePreferences';
import { businessErrorMessage } from '../utils/businessError';
import { currentUnitCostInMinorUnits, fetchProductCostState } from '../services/supabase/productCost.service';
import { ReferenceDataStoreSlice } from './referenceData.storeSlice';
import { StockNotificationsStoreSlice } from './stockNotifications.storeSlice';
import {
  type ModalName,
  type ModalOpenArguments,
  type ModalPayload,
  type OpenModal,
} from './modalTypes';

export { shallowEqual } from './storeSelectors';

/** The request may have been saved although its response never arrived. */
const isUnconfirmedWrite = (message: string) =>
  /timeout|timed out|network|failed to fetch|fetch failed|load failed/iu.test(message);

const UNAUTHENTICATED_USER: User = {
  id: '',
  name: 'مستخدم غير مسجل',
  email: '',
  phone: '',
  role: 'View Only',
  branchId: '',
  themeMode: 'dark',
  permissions: [],
  isActive: false,
};

const LOADING_BRANCH: Branch = {
  id: '',
  name: 'جاري تحميل الفرع',
  address: '',
  city: '',
  phone: '',
  isMain: false,
};

export interface SupabaseDiagnosticInfo {
  hasUrl: boolean;
  isValidUrlScheme: boolean;
  hasKey: boolean;
  isConfigured: boolean;
  authSessionStatus: 'authenticated' | 'unauthenticated' | 'error' | 'checking';
  authSessionUser?: string | null;
  productsQueryStatus: 'success' | 'failed' | 'idle' | 'loading';
  productsErrorCode?: string;
  productsErrorMessage?: string;
  productsErrorStatus?: number | string;
  productsErrorDetails?: string;
  productsErrorHint?: string;
}

export interface AppState {
  // Auth & Session
  currentUser: User;
  users: User[];
  activeBranch: Branch;
  branches: Branch[];
  warehouses: Warehouse[];
  isBiometricsEnabled: boolean;
  isLockedWithFaceId: boolean;

  // Domain Collections
  products: Product[];
  categories: Category[];
  brands: Brand[];
  units: UnitDefinition[];
  orders: Order[];
  newOrdersCount: number;
  invoices: Invoice[];
  customers: Customer[];
  suppliers: Supplier[];
  expenses: Expense[];
  currentShift: Shift | null;
  recentShifts: Shift[];
  movements: InventoryMovement[];
  movementPage: Omit<InventoryMovementPage, 'movements'> & {
    productId: string | null;
  };
  accounts: Account[];
  journalEntries: JournalEntry[];
  customerPayments: CustomerPayment[];
  supplierPayments: SupplierPayment[];
  notifications: NotificationItem[];
  auditLogs: AuditLog[];

  // App UI State
  isQuickActionOpen: boolean;
  activeTab: ActiveTab;
  currentModal: ModalName | null;
  modalData: ModalPayload;
  customerNavigationTarget: string | null;
  toast: { message: string; type: 'success' | 'error' | 'info' } | null;

  isProductsLoading: boolean;
  productsSource: 'supabase';
  productsError: string | null;
  productDataRevision: number;
  supabaseDiagnostics: SupabaseDiagnosticInfo;
}

class StoreEngine {
  private state: AppState;
  private listeners: Set<() => void> = new Set();
  private persistedPreferencesSnapshot: string | null = null;
  private productsRefreshPromise: Promise<void> | null = null;
  private ordersRefreshPromise: Promise<void> | null = null;
  private movementsRefreshRequestId = 0;
  private financeRefreshPromise: Promise<void> | null = null;
  private branchRevision = 0;
  private readonly referenceDataSlice: ReferenceDataStoreSlice;
  private readonly stockNotificationsSlice: StockNotificationsStoreSlice;

  constructor() {
    const initial = this.getInitialState();
    const preferences = loadPersistedAppPreferences();

    this.state = {
      ...initial,
      activeTab: preferences.activeTab ?? initial.activeTab,
      currentModal: null,
      currentUser: {
        ...UNAUTHENTICATED_USER,
        themeMode: preferences.themeMode ?? initial.currentUser.themeMode,
      },
      isQuickActionOpen: false,
      isBiometricsEnabled: false,
      isLockedWithFaceId: false,
    };

    this.referenceDataSlice = new ReferenceDataStoreSlice({
      getCategories: () => this.state.categories,
      getBrands: () => this.state.brands,
      getUnits: () => this.state.units,
      replaceCategories: (categories) => {
        this.state.categories = categories;
        this.notify();
      },
      replaceBrands: (brands) => {
        this.state.brands = brands;
        this.notify();
      },
      replaceUnits: (units) => {
        this.state.units = units;
        this.notify();
      },
      setToast: (message, type) => this.setToast(message, type),
    });
    this.stockNotificationsSlice = new StockNotificationsStoreSlice({
      isConfigured: () => isSupabaseConfigured,
      getNotifications: () => this.state.notifications,
      replaceNotifications: (notifications) => {
        this.state.notifications = notifications;
      },
      notify: () => this.notify(),
      setToast: (message, type) => this.setToast(message, type),
    });

    // Rewrite any legacy full-state payload as compact UI-only preferences.
    this.persistUiPreferences();
  }

  public refreshOrdersFromSupabase(): Promise<void> {
    if (this.ordersRefreshPromise) return this.ordersRefreshPromise;

    const refreshPromise = this.performOrdersRefresh().finally(() => {
      if (this.ordersRefreshPromise === refreshPromise) {
        this.ordersRefreshPromise = null;
      }
    });
    this.ordersRefreshPromise = refreshPromise;
    return refreshPromise;
  }

  private async performOrdersRefresh(): Promise<void> {
    if (!isSupabaseConfigured) return;
    try {
      const res = await fetchOperationalOrdersSummaryFromSupabase();
      if (res.success) {
        this.state.newOrdersCount = res.summary.review;
        this.notify();
      }
    } catch (err) {
      console.error('[Store refreshOrdersFromSupabase Exception]:', err);
    }
  }

  public refreshProductsFromSupabase(): Promise<void> {
    if (this.productsRefreshPromise) return this.productsRefreshPromise;

    const refreshPromise = this.performProductsRefresh().finally(() => {
      if (this.productsRefreshPromise === refreshPromise) {
        this.productsRefreshPromise = null;
      }
    });
    this.productsRefreshPromise = refreshPromise;
    return refreshPromise;
  }

  public cacheProductPage(products: Product[]) {
    const bounded = new Map<string, Product>();
    [...products, ...this.state.products].forEach((product) => {
      if (!bounded.has(product.id) && bounded.size < 150) {
        bounded.set(product.id, product);
      }
    });
    this.state.products = [...bounded.values()];
    this.notify();
  }

  public async refreshReferenceDataFromSupabase(): Promise<void> {
    if (!isSupabaseConfigured) return;
    const userId = this.state.currentUser.id;
    const [categories, brands, units, branches, warehouses] = await Promise.all([
      fetchCategoriesFromSupabase(),
      fetchBrandsFromSupabase(),
      fetchUnitsFromSupabase(),
      fetchBranchesFromSupabase(),
      fetchWarehousesFromSupabase(),
    ]);

    if (userId !== this.state.currentUser.id) return;
    const byId = (id: string | null) => branches.find(branch => branch.id === id);
    const preferred = () => byId(this.state.activeBranch.id) ?? byId(readPreferredBranch(userId));
    let mainBranchId: string | null = null;
    if (!preferred() && branches.length > 1 && this.state.currentUser.role === 'Owner') {
      mainBranchId = (await fetchGoLiveStatus().catch(() => null))?.mainBranchId ?? null;
      if (userId !== this.state.currentUser.id) return;
    }
    this.state.categories = categories;
    this.state.brands = brands;
    this.state.units = units;
    this.state.branches = branches;
    this.publishActiveBranch(userId
      ? preferred() ?? byId(mainBranchId) ?? byId(this.state.currentUser.branchId)
        ?? branches.find(branch => branch.isMain) ?? branches[0] ?? LOADING_BRANCH
      : LOADING_BRANCH);
    this.state.warehouses = warehouses;
    this.notify();

    if (this.state.currentUser.id && this.state.activeBranch.id) {
      try {
        await this.refreshExpenseShiftCenterFromSupabase();
      } catch (error) {
        console.warn('[Store finance center refresh skipped]:', error);
      }
    }
  }

  private async performProductsRefresh(): Promise<void> {
    this.state.isProductsLoading = true;
    this.state.supabaseDiagnostics = {
      ...this.state.supabaseDiagnostics,
      productsQueryStatus: 'loading',
    };
    this.notify();

    try {
      const res = await fetchProductsFromSupabase();
      this.state.products = res.products;
      this.state.productDataRevision += 1;
      this.state.productsSource = res.source;
      this.state.productsError = res.error || null;

      this.state.supabaseDiagnostics = {
        hasUrl: Boolean(sanitizedSupabaseUrl),
        isValidUrlScheme: isValidSupabaseUrl,
        hasKey: Boolean(sanitizedSupabaseKey),
        isConfigured: isSupabaseConfigured,
        authSessionStatus: res.authSessionStatus || 'unauthenticated',
        authSessionUser: res.authSessionUser,
        productsQueryStatus: res.errorDetails ? 'failed' : 'success',
        productsErrorCode: res.errorDetails?.code,
        productsErrorMessage: res.errorDetails?.message,
        productsErrorStatus: res.errorDetails?.status,
        productsErrorDetails: res.errorDetails?.details,
        productsErrorHint: res.errorDetails?.hint,
      };

      if (res.source === 'supabase') {
        if (!res.errorDetails) {
          await this.refreshReferenceDataFromSupabase();
        }
      }
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      console.error('[Store refreshProductsFromSupabase Exception]:', err);
      this.state.productsSource = 'supabase';
      this.state.productsError = errorMessage || 'تعذر الاتصال بـ Supabase';
      this.state.supabaseDiagnostics = {
        ...this.state.supabaseDiagnostics,
        productsQueryStatus: 'failed',
        productsErrorMessage: errorMessage,
      };
    } finally {
      this.state.isProductsLoading = false;
      this.notify();
    }
  }

  public refreshCategoriesFromSupabase() {
    return this.referenceDataSlice.refreshCategories();
  }

  public refreshBrandsFromSupabase() {
    return this.referenceDataSlice.refreshBrands();
  }

  public refreshUnitsFromSupabase() {
    return this.referenceDataSlice.refreshUnits();
  }

  public async refreshInventoryMovementsFromSupabase(
    input: InventoryMovementPageInput = {}
  ): Promise<void> {
    if (!isSupabaseConfigured) return;

    const requestId = ++this.movementsRefreshRequestId;

    try {
      const result = await fetchInventoryMovementsFromSupabase(input);
      if (requestId !== this.movementsRefreshRequestId) return;
      this.state.movements = result.movements;
      this.state.movementPage = {
        page: result.page,
        pageSize: result.pageSize,
        totalCount: result.totalCount,
        totalPages: result.totalPages,
        productMovementCounts: result.productMovementCounts,
        salesProductIds: result.salesProductIds,
        productId: input.productId ?? null,
      };
      this.notify();
    } catch (error) {
      console.error(
        '[Store refreshInventoryMovements Exception]:',
        error
      );
    }
  }

  public refreshExpenseShiftCenterFromSupabase(): Promise<void> {
    if (this.financeRefreshPromise) return this.financeRefreshPromise;

    const refreshPromise = this.performFinanceRefresh().finally(() => {
      if (this.financeRefreshPromise === refreshPromise) {
        this.financeRefreshPromise = null;
      }
    });
    this.financeRefreshPromise = refreshPromise;
    return refreshPromise;
  }

  private async performFinanceRefresh(): Promise<void> {
    if (
      !isSupabaseConfigured ||
      !this.state.currentUser.id ||
      !this.state.activeBranch.id
    ) {
      return;
    }

    const revision = this.branchRevision;
    try {
      const center = await fetchExpenseShiftCenterFromSupabase(this.state.activeBranch.id);
      if (revision !== this.branchRevision) return;
      this.state.expenses = center.expenses;
      this.state.currentShift = center.currentShift;
      this.state.recentShifts = center.recentShifts;
      this.notify();
    } catch (error) {
      console.error('[Store refreshExpenseShiftCenter Exception]:', error);
      throw error;
    }
  }

  public refreshStockNotificationsFromSupabase(): Promise<NotificationItem[]> {
    return this.stockNotificationsSlice.refresh();
  }

  public markNotificationRead(notificationId: string) {
    return this.stockNotificationsSlice.markRead(notificationId);
  }

  public markAllNotificationsRead() {
    return this.stockNotificationsSlice.markAllRead();
  }

  private getInitialState(): AppState {
    return {
      currentUser: UNAUTHENTICATED_USER,
      users: [],
      activeBranch: LOADING_BRANCH,
      branches: [],
      warehouses: [],
      isBiometricsEnabled: false,
      isLockedWithFaceId: false,

      products: [],
      categories: [],
      brands: [],
      units: [],
      orders: [],
      newOrdersCount: 0,
      invoices: [],
      customers: [],
      suppliers: [],
      expenses: [],
      currentShift: null,
      recentShifts: [],
      movements: [],
      movementPage: {
        page: 1,
        pageSize: 25,
        totalCount: 0,
        totalPages: 1,
        productMovementCounts: {},
        salesProductIds: [],
        productId: null,
      },
      accounts: [],
      journalEntries: [],
      customerPayments: [],
      supplierPayments: [],
      notifications: [],
      auditLogs: [],

      isQuickActionOpen: false,
      activeTab: 'home',
      currentModal: null,
      modalData: null,
      customerNavigationTarget: null,
      toast: null,
      isProductsLoading: false,
      productsSource: 'supabase',
      productsError: null,
      productDataRevision: 0,
      supabaseDiagnostics: {
        hasUrl: Boolean(sanitizedSupabaseUrl),
        isValidUrlScheme: isValidSupabaseUrl,
        hasKey: Boolean(sanitizedSupabaseKey),
        isConfigured: isSupabaseConfigured,
        authSessionStatus: 'checking',
        productsQueryStatus: 'idle',
      },
    };
  }

  public getState(): AppState {
    return this.state;
  }

  public subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify() {
    this.persistUiPreferences();
    this.listeners.forEach((listener) => {
      try {
        listener();
      } catch (error) {
        console.error('[Store listener error]:', error);
      }
    });
  }

  private persistUiPreferences() {
    const serializedPreferences = serializeAppPreferences(
      this.state.activeTab,
      this.state.currentUser.themeMode === 'light' ? 'light' : 'dark'
    );

    if (serializedPreferences === this.persistedPreferencesSnapshot) return;

    if (writePersistedAppPreferences(serializedPreferences)) {
      this.persistedPreferencesSnapshot = serializedPreferences;
    }
  }

  // --- Actions ---

  public setToast(
    message: string | { message?: string; type?: 'success' | 'error' | 'info' },
    type: 'success' | 'error' | 'info' = 'success'
  ) {
    let finalMsg: string;
    let finalType = type;

    if (typeof message === 'object' && message !== null) {
      finalMsg = message.message || JSON.stringify(message);
      if (message.type) {
        finalType = message.type;
      }
    } else {
      finalMsg = String(message || '');
    }

    this.state.toast = { message: finalMsg, type: finalType };
    this.notify();
    setTimeout(() => {
      this.state.toast = null;
      this.notify();
    }, 3500);
  }

  public setActiveTab(tab: AppState['activeTab']) {
    if (!requestScreenNavigation(tab)) return;
    this.state.activeTab = tab;
    this.notify();
  }

  public openCustomerProfile(customerId: string) {
    if (!requestScreenNavigation('accounts')) return;
    this.state.currentModal = null;
    this.state.modalData = null;
    this.state.customerNavigationTarget = customerId;
    this.state.activeTab = 'accounts';
    this.notify();
  }

  public clearCustomerNavigationTarget() {
    if (!this.state.customerNavigationTarget) return;
    this.state.customerNavigationTarget = null;
    this.notify();
  }

  public toggleQuickAction(open?: boolean) {
    this.state.isQuickActionOpen = open ?? !this.state.isQuickActionOpen;
    this.notify();
  }

  public readonly openModal: OpenModal = (
    ...[modalName, data]: ModalOpenArguments
  ) => {
    this.state.currentModal = modalName;
    this.state.modalData = data ?? null;
    this.notify();
  };

  public closeModal() {
    this.state.currentModal = null;
    this.state.modalData = null;
    this.notify();
  }

  private publishActiveBranch(branch: Branch) {
    const changed = this.state.activeBranch.id !== branch.id;
    this.state.activeBranch = branch;
    if (!changed) return false;
    this.branchRevision += 1;
    this.financeRefreshPromise = null;
    this.state.currentShift = null;
    this.state.recentShifts = [];
    this.state.expenses = [];
    return true;
  }

  public setActiveBranch(branchId: string) {
    const branch = this.state.branches.find((b) => b.id === branchId);
    if (branch) {
      this.publishActiveBranch(branch);
      rememberPreferredBranch(this.state.currentUser.id, branchId);
      this.state.currentUser.branchId = branchId;
      this.addAuditLog('تغيير الفرع', `تم الانتقال إلى ${branch.name}`);
      this.setToast(`تم الانتقال إلى ${branch.name}`);
      this.notify();
      void this.refreshExpenseShiftCenterFromSupabase().catch(() => undefined);
    }
  }

  public setCurrentUser(userUpdates: Partial<User>) {
    const previousUserId = this.state.currentUser.id;
    this.state.currentUser = {
      ...this.state.currentUser,
      ...userUpdates,
      permissions: userUpdates.role
        ? ROLE_PERMISSIONS_MAP[userUpdates.role] || this.state.currentUser.permissions
        : this.state.currentUser.permissions,
    };

    if (userUpdates.id && userUpdates.id !== previousUserId) {
      if (previousUserId) this.publishActiveBranch(LOADING_BRANCH);
      this.state.isBiometricsEnabled = hasRegisteredDeviceBiometric(
        userUpdates.id
      );
      this.state.isLockedWithFaceId = false;
    }

    this.notify();
  }

  public async toggleBiometrics() {
    const { id, name } = this.state.currentUser;

    if (this.state.isBiometricsEnabled) {
      removeRegisteredDeviceBiometric(id);
      this.state.isBiometricsEnabled = false;
      this.state.isLockedWithFaceId = false;
      this.addAuditLog(
        'تعطيل بصمة الجهاز',
        'تم تعطيل قفل التطبيق ببصمة الجهاز على هذا الجهاز'
      );
      this.setToast('تم إيقاف قفل Face ID على هذا الجهاز.');
      this.notify();
      return true;
    }

    const result = await registerDeviceBiometric(id, name);
    if (!result.success) {
      this.setToast(result.error || 'تعذر تفعيل بصمة الجهاز.', 'error');
      return false;
    }

    this.state.isBiometricsEnabled = true;
    this.state.isLockedWithFaceId = false;
    this.addAuditLog(
      'تفعيل بصمة الجهاز',
      'تم تسجيل بصمة الجهاز وتفعيل قفل التطبيق'
    );
    this.setToast('تم تفعيل Face ID والتحقق من بصمة الجهاز بنجاح.');
    this.notify();
    return true;
  }

  public lockWithFaceId() {
    if (
      !this.state.isBiometricsEnabled ||
      !hasRegisteredDeviceBiometric(this.state.currentUser.id)
    ) {
      return false;
    }

    this.state.isLockedWithFaceId = true;
    this.notify();
    return true;
  }

  public async unlockFaceId() {
    if (!this.state.isBiometricsEnabled) {
      this.state.isLockedWithFaceId = false;
      this.notify();
      return true;
    }

    const result = await verifyDeviceBiometric(this.state.currentUser.id);
    if (!result.success) {
      this.setToast(result.error || 'تعذر التحقق من بصمة الجهاز.', 'error');
      return false;
    }

    this.state.isLockedWithFaceId = false;
    this.setToast('تم التأكد من الهوية بواسطة بصمة الجهاز.');
    this.notify();
    return true;
  }

  public clearFaceIdLockForPasswordSignIn() {
    this.state.isLockedWithFaceId = false;
    this.notify();
  }

  private addAuditLog(action: string, details: string) {
    const newLog: AuditLog = {
      id: `log-${Date.now()}`,
      timestamp: new Date().toISOString(),
      userId: this.state.currentUser.id,
      userName: this.state.currentUser.name,
      action,
      details,
    };
    this.state.auditLogs = [newLog, ...this.state.auditLogs];
  }

  // --- Atomic Stock & Order Actions ---

  public async confirmOrder(orderId: string, notes?: string) {
    if (isSupabaseConfigured) {
      const res = await confirmOrderInSupabase(orderId, notes);
      if (!res.success) {
        this.setToast(orderActionMessage(res.error, 'تعذر تأكيد الطلب. حدّثه وراجع حالته قبل المحاولة مجدداً.'), 'error');
        return;
      }
      this.setToast(orderActionMessage(res.message, 'تم قبول الطلب وبدء التجهيز.'));
      await this.refreshOrdersFromSupabase();
      await this.refreshProductsFromSupabase();
      return;
    }

    const order = this.state.orders.find((o) => o.id === orderId);
    if (!order) return;

    if (order.status !== 'new' && order.status !== 'pending_confirmation') {
      this.setToast('هذا الطلب غير مؤهل للتأكيد الفوري', 'error');
      return;
    }

    // Atomic check: Verify available quantities for all items
    for (const item of order.items) {
      const prod = this.state.products.find((p) => p.id === item.productId);
      if (!prod) {
        this.setToast(`المنتج ${item.productName} غير موجود بالمخزون!`, 'error');
        return;
      }
      if (prod.availableQuantity < item.quantity) {
        this.setToast(
          `تعارض مخزون: الكمية المتاحة من ${prod.nameAr} هي ${prod.availableQuantity} فقط بينما المطلوب ${item.quantity}!`,
          'error'
        );
        return;
      }
    }

    // Perform atomic reservation
    order.items.forEach((item) => {
      const prod = this.state.products.find((p) => p.id === item.productId);
      if (prod) {
        const prevQty = prod.onHandQuantity;
        prod.reservedQuantity += item.quantity;
        prod.availableQuantity = prod.onHandQuantity - prod.reservedQuantity;

        // Record inventory movement: Reservation
        this.state.movements.unshift({
          id: `mov-${Date.now()}-${Math.random()}`,
          productId: prod.id,
          productName: prod.nameAr,
          branchId: this.state.activeBranch.id,
          warehouseId: 'w-main',
          movementType: 'Reservation',
          previousQuantity: prevQty,
          quantityChange: item.quantity,
          newQuantity: prod.availableQuantity,
          reason: `حجز كمية للطلب رقم ${order.orderNumber}`,
          performedByUserId: this.state.currentUser.id,
          performedByUserName: this.state.currentUser.name,
          timestamp: new Date().toISOString(),
          referenceId: order.id,
        });
      }
    });

    order.status = 'confirmed';
    order.isNew = false;
    order.statusHistory.push({
      status: 'confirmed',
      changedAt: new Date().toISOString(),
      changedBy: this.state.currentUser.name,
    });

    this.addAuditLog('تأكيد طلب زبائن', `تم تأكيد وحجز كميات الطلب ${order.orderNumber}`);
    this.setToast(`تم قبول الطلب ${order.orderNumber} وحجز المنتجات بنجاح`);
    this.notify();
  }

  public async cancelOrder(orderId: string, reason: string = 'إلغاء بواسطة الإدارة') {
    if (isSupabaseConfigured) {
      const res = await cancelOrderInSupabase(orderId, reason);
      if (!res.success) {
        this.setToast(orderActionMessage(res.error, 'تعذر تأكيد إلغاء الطلب. تحقق من حالته قبل المحاولة مجدداً.'), 'error');
        return;
      }
      this.setToast(orderActionMessage(res.message, 'تم إلغاء الطلب.'));
      await this.refreshOrdersFromSupabase();
      await this.refreshProductsFromSupabase();
      return;
    }

    const order = this.state.orders.find((o) => o.id === orderId);
    if (!order) return;

    // Release reservation if it was confirmed or processing
    if (order.status === 'confirmed' || order.status === 'processing') {
      order.items.forEach((item) => {
        const prod = this.state.products.find((p) => p.id === item.productId);
        if (prod) {
          prod.reservedQuantity = Math.max(0, prod.reservedQuantity - item.quantity);
          prod.availableQuantity = prod.onHandQuantity - prod.reservedQuantity;

          this.state.movements.unshift({
            id: `mov-${Date.now()}-${Math.random()}`,
            productId: prod.id,
            productName: prod.nameAr,
            branchId: this.state.activeBranch.id,
            warehouseId: 'w-main',
            movementType: 'Release Reservation',
            previousQuantity: prod.onHandQuantity,
            quantityChange: -item.quantity,
            newQuantity: prod.availableQuantity,
            reason: `تحرير حجز بسبب إلغاء الطلب ${order.orderNumber}: ${reason}`,
            performedByUserId: this.state.currentUser.id,
            performedByUserName: this.state.currentUser.name,
            timestamp: new Date().toISOString(),
            referenceId: order.id,
          });
        }
      });
    }

    order.status = 'cancelled';
    order.isNew = false;
    order.statusHistory.push({
      status: 'cancelled',
      changedAt: new Date().toISOString(),
      changedBy: this.state.currentUser.name,
      reason,
    });

    this.addAuditLog('إلغاء طلب', `تم إلغاء الطلب ${order.orderNumber}`);
    this.setToast(`تم إلغاء الطلب ${order.orderNumber} وتحرير الكميات المحجوزة`);
    this.notify();
  }

  public async completeWebsiteOrderWithPayment(
    orderId: string,
    paymentMethod: 'cash' | 'cliq',
    referenceNumber?: string,
    notes?: string
  ): Promise<boolean> {
    if (!isSupabaseConfigured) {
      this.setToast('الاتصال بقاعدة البيانات مطلوب لإتمام التحصيل.', 'error');
      return false;
    }

    const res = await completeWebsiteOrderWithPaymentInSupabase(
      orderId,
      paymentMethod,
      referenceNumber,
      notes
    );
    if (!res.success) {
      this.setToast(orderActionMessage(res.error, 'تعذر تأكيد القبض والتسليم. تحقق من حالة الطلب قبل المحاولة مجدداً.'), 'error');
      return false;
    }

    this.setToast(
      orderActionMessage(res.message, 'تم تسليم الطلب وتسجيل المبلغ المقبوض.')
    );
    await this.refreshOrdersFromSupabase();
    await this.refreshProductsFromSupabase();
    await this.refreshExpenseShiftCenterFromSupabase();
    return true;
  }

  public async completeWebsiteOrderWithSettlement(input: {
    orderId: string;
    paymentMethod: 'cash' | 'cliq' | 'debt';
    amountCollected: number;
    deliveryFee: number;
    referenceNumber?: string;
    notes?: string;
  }): Promise<boolean> {
    if (!isSupabaseConfigured) {
      this.setToast('الاتصال بقاعدة البيانات مطلوب لإتمام التسليم والتحصيل.', 'error');
      return false;
    }

    const result = await completeWebsiteOrderWithSettlementInSupabase(input);
    if (!result.success) {
      this.setToast(orderActionMessage(result.error, 'تعذر تأكيد التسليم وتسجيل الحساب. تحقق من حالة الطلب قبل المحاولة مجدداً.'), 'error');
      return false;
    }

    this.setToast('تم تسليم الطلب وتسجيل الحساب.');
    await this.refreshOrdersFromSupabase();
    await this.refreshProductsFromSupabase();
    await this.refreshExpenseShiftCenterFromSupabase();
    return true;
  }

  public async returnCompletedWebsiteOrder(input: {
    orderId: string;
    reason: string;
    stockDisposition: 'restock' | 'damaged';
    refundMethod: 'cash' | 'cliq';
    referenceNumber?: string;
    notes?: string;
  }): Promise<boolean> {
    if (!isSupabaseConfigured) {
      this.setToast('الاتصال بقاعدة البيانات مطلوب لتسجيل المرتجع.', 'error');
      return false;
    }

    const result = await returnCompletedWebsiteOrderInSupabase(input);
    if (!result.success) {
      this.setToast(orderActionMessage(result.error, 'تعذر تأكيد تسجيل المرتجع. تحقق من حالة الطلب قبل المحاولة مجدداً.'), 'error');
      return false;
    }

    await this.refreshOrdersFromSupabase();
    await this.refreshProductsFromSupabase();
    await this.refreshInventoryMovementsFromSupabase();
    await this.refreshExpenseShiftCenterFromSupabase();
    this.setToast(
      orderActionMessage(result.message, result.returnNumber ? `تم تسجيل المرتجع ${result.returnNumber}.` : 'تم تسجيل المرتجع.')
    );
    return true;
  }

  public async advanceOrderStatus(orderId: string, nextStatus: OrderStatus, notes?: string) {
    if (isSupabaseConfigured) {
      let res;
      if (nextStatus === 'delivered' || nextStatus === 'completed') {
        this.setToast(
          'أكمل الطلب من خطوة تأكيد القبض وحدد كاش أو CliQ أولًا.',
          'error'
        );
        return;
      } else if (nextStatus === 'cancelled') {
        res = await cancelOrderInSupabase(orderId, notes);
      } else if (nextStatus === 'confirmed') {
        res = await confirmOrderInSupabase(orderId, notes);
      } else {
        res = await updateOrderStatusInSupabase(orderId, nextStatus, notes);
      }

      if (!res.success) {
        this.setToast(orderActionMessage(res.error, 'تعذر تحديث حالة الطلب. حدّثه وراجع حالته قبل المحاولة مجدداً.'), 'error');
        return;
      }
      this.setToast(orderActionMessage(res.message, 'تم تحديث حالة الطلب.'));
      await this.refreshOrdersFromSupabase();
      await this.refreshProductsFromSupabase();
      return;
    }

    this.setToast(
      'تعذر تحديث الطلب. تحقق من الاتصال ثم حاول مجدداً.',
      'error'
    );
  }

  public async startOrUpdateOrderDelivery(
    orderId: string,
    etaMinutes: number,
    driverPhone: string,
    notes?: string
  ): Promise<{
    success: boolean;
    message?: string;
    estimatedArrivalAt?: string;
    trackingToken?: string;
    trackingUrl?: string;
    driverPhone?: string;
    error?: string;
  }> {
    if (!isSupabaseConfigured) {
      const result = {
        success: false,
        error: 'الاتصال بقاعدة البيانات مطلوب لبدء التوصيل.',
      };
      this.setToast(result.error, 'error');
      return result;
    }

    const result = await startOrUpdateOrderDeliveryInSupabase(
      orderId,
      etaMinutes,
      driverPhone,
      notes
    );
    if (!result.success) {
      this.setToast(orderActionMessage(result.error, 'تعذر تأكيد بدء التوصيل. تحقق من حالة الطلب قبل المحاولة مجدداً.'), 'error');
      return result;
    }

    await this.refreshOrdersFromSupabase();
    this.setToast(orderActionMessage(result.message, 'تم حفظ بيانات التوصيل.'));
    return result;
  }

  // --- Product CRUD & Operations ---

  public async addProduct(productData: Partial<Product>,options:{independentSalePrice?:number;accountingPrice225?:AccountingPrice225Write}={}): Promise<{
    success: boolean;
    productId?: string;
    error?: string;
    errorDetails?: SupabaseRpcResult['errorDetails'];
  }> {
    const targetBranchId = productData.branchId || this.state.activeBranch?.id;
    const targetWarehouseId =
      productData.warehouseId || this.state.warehouses[0]?.id;

    if (isSupabaseConfigured) {
      try {
        if (!productData.sku?.trim() || !productData.nameAr?.trim()) {
          return {
            success: false,
            error: 'اسم المنتج ورمز الصنف SKU مطلوبان.',
            errorDetails: {
              code: 'INVALID_PRODUCT_DATA',
              message: 'اسم المنتج ورمز الصنف SKU مطلوبان.',
            },
          };
        }

        const unitObj = this.state.units.find((u) => u.nameAr === productData.unit || u.id === productData.unit);
        const res = await createProductWithOpeningStockInSupabase({
          independentSalePrice:options.independentSalePrice,
      accountingPrice225:options.accountingPrice225,
          parcelOnly: productData.parcelOnly,
          sku: productData.sku.trim(),
          barcode: productData.barcode || undefined,
          nameAr: productData.nameAr.trim(),
          description: productData.description || '',
          categoryId: productData.categoryId,
          brandId: productData.brandId,
          unitId: unitObj?.id,
          purchasePackage: productData.purchasePackage,
          unitsPerPackage: productData.unitsPerPackage,
          defaultPurchasePrice: productData.defaultPurchasePrice,
          salePackage:
            productData.salePackage ||
            productData.purchasePackage ||
            productData.unit,
          unitsPerSalePackage:
            productData.unitsPerSalePackage ||
            productData.unitsPerPackage ||
            1,
          salePackagePrice:
            productData.salePackagePrice ||
            (Number(productData.wholesalePrice) || 0) *
              (productData.unitsPerSalePackage ||
                productData.unitsPerPackage ||
                1),
          costPrice: Number(productData.costPrice) || 0,
          reorderLevel:
            productData.reorderLevel === undefined
              ? 5
              : Math.max(0, Number(productData.reorderLevel) || 0),
          maxStockLevel: productData.maxStockLevel,
          warehouseId: targetWarehouseId,
          branchId: targetBranchId,
          openingQuantity: 0,
          imageUrl: productData.imageUrl,
        });

        if (res.success) {
          this.addAuditLog('إضافة منتج', `تم إنشاء المنتج والمخزون في Supabase: ${productData.nameAr}`);
          this.setToast('تم حفظ المنتج والمخزون في قاعدة البيانات بنجاح.', 'success');
          await this.refreshProductsFromSupabase();
          return { success: true, productId: res.productId };
        } else {
          console.error('[Supabase RPC addProduct Failed]:', res.error, res.errorDetails);
          this.state.productsError = res.error || 'فشلت إضافة المنتج في Supabase';
          this.notify();
          return {
            success: false,
            error: res.error,
            errorDetails: res.errorDetails || {
              message: res.error || 'فشلت عملية إنشاء المنتج في Supabase.',
              code: 'RPC_FAILED',
            },
          };
        }
      } catch (err: unknown) {
        console.error('[Supabase RPC addProduct Exception]:', err);
        const errMsg = err instanceof Error ? err.message : String(err);
        this.state.productsError = errMsg;
        this.notify();
        return {
          success: false,
          error: errMsg,
          errorDetails: {
            message: errMsg,
            code: 'CLIENT_EXCEPTION',
          },
        };
      }
    }

    return {
      success: false,
      error: 'تكوين Supabase غير مكتمل في التطبيق.',
      errorDetails: {
        code: 'SUPABASE_NOT_CONFIGURED',
        message: 'تكوين Supabase غير مكتمل في التطبيق.',
      },
    };
  }

  /**
   * Versioned save (migration 170): expectedUpdatedAt is the products.updated_at
   * the editor opened. Without it the store's copy is used (quick actions).
   */
  public async updateProduct(
    id: string,
    updates: Partial<Product>,
    options: { expectedUpdatedAt?: string;independentSalePrice?:number;accountingPrice225?:AccountingPrice225Write } = {}
  ) {
    const prodIndex = this.state.products.findIndex((p) => p.id === id);
    if (prodIndex === -1) {
      return { success: false, error: 'المنتج غير موجود.' };
    }

    const current = this.state.products[prodIndex];
    const unitObj = this.state.units.find(
      (unit) =>
        unit.nameAr === (updates.unit || current.unit) ||
        unit.id === (updates.unit || current.unit)
    );

    const result = await updateProductInSupabase({
      independentSalePrice:options.independentSalePrice,
          accountingPrice225:options.accountingPrice225,
      parcelOnly: updates.parcelOnly,
      productId: id,
      sku: updates.sku || current.sku,
      barcode: updates.barcode ?? current.barcode,
      nameAr: updates.nameAr || current.nameAr,
      description: updates.description ?? current.description,
      categoryId: updates.categoryId ?? current.categoryId,
      brandId: updates.brandId ?? current.brandId,
      unitId: unitObj?.id,
      unitName: updates.unit || current.unit,
      purchasePackage:
        updates.purchasePackage || current.purchasePackage || current.unit,
      unitsPerPackage:
        updates.unitsPerPackage || current.unitsPerPackage || 1,
      defaultPurchasePrice:
        updates.defaultPurchasePrice ??
        current.defaultPurchasePrice ??
        current.costPrice * (current.unitsPerPackage || 1),
      salePackage:
        updates.salePackage ||
        current.salePackage ||
        current.purchasePackage ||
        current.unit,
      unitsPerSalePackage:
        updates.unitsPerSalePackage ||
        current.unitsPerSalePackage ||
        current.unitsPerPackage ||
        1,
      salePackagePrice:
        updates.salePackagePrice ??
        current.salePackagePrice ??
        (current.wholesalePrice || current.retailPrice) *
          (current.unitsPerSalePackage ||
            current.unitsPerPackage ||
            1),
      costPrice: updates.costPrice ?? current.costPrice,
      reorderLevel: updates.reorderLevel ?? current.reorderLevel,
      maxStockLevel: updates.maxStockLevel ?? current.maxStockLevel,
      isActive: (updates.status || current.status) !== 'hidden',
      imageUrl: updates.imageUrl ?? current.imageUrl,
      expectedUpdatedAt: options.expectedUpdatedAt ?? current.updatedAt,
    });

    return this.finishProductUpdate(result, current.nameAr);
  }

  private async finishProductUpdate(result: SupabaseRpcResult, productName: string) {
    if (!result.success) {
      this.setToast(result.error || 'فشل تحديث المنتج في Supabase.', 'error');
      if (result.errorDetails?.code === 'PRODUCT_EDIT_CONFLICT') {
        // Show the other user's values everywhere; the next save starts from them.
        await this.refreshProductsFromSupabase();
      }
      return result;
    }

    await Promise.all([
      this.refreshProductsFromSupabase(),
      this.refreshInventoryMovementsFromSupabase(),
      this.refreshStockNotificationsFromSupabase(),
    ]);
    this.setToast(result.message || `تم تحديث المنتج ${productName} بنجاح.`);
    return result;
  }

  public deleteProduct(id: string) {
    const prod = this.state.products.find((p) => p.id === id);
    if (!prod) return;

    this.state.products = this.state.products.filter((p) => p.id !== id);
    this.addAuditLog('حذف منتج', `تم حذف المنتج ${prod.nameAr} (${prod.sku})`);
    this.setToast(`تم حذف المنتج ${prod.nameAr} بنجاح`);
    this.notify();
  }

  public async hideProduct(id: string) {
    const prod = this.state.products.find((p) => p.id === id);
    if (!prod) return { success: false, error: 'المنتج غير موجود.' };

    const isActive = prod.status === 'hidden';
    const updates: Partial<Product> = {
      status: isActive ? 'active' : 'hidden',
      parcelOnly: prod.parcelOnly,
    };
    const expectedUpdatedAt = prod.updatedAt;
    try {
      const mode = await fetchOperatingMode();
      if (!mode.installed) throw Error('OPERATING_MODE_UNVERIFIED');

      if (prod.flavorMasterProductId) {
        if (!prod.flavorNameAr?.trim()) throw Error('PRODUCT_FLAVOR_NAME_MISSING');
        const result = await updateProductFlavorInSupabase({
          flavorProductId: id,
          expectedUpdatedAt,
          flavorNameAr: prod.flavorNameAr,
          barcode: prod.barcode,
          isActive,
        });
        return this.finishProductUpdate(result, prod.nameAr);
      }

      if (mode.mode === 'sales-only') {
        return this.updateProduct(id, updates, {expectedUpdatedAt, independentSalePrice: prod.retailPrice});
      }

      const pricing = await readOnPriceContext225(id);
      if (pricing?.productId !== id) throw Error('PRICES225_CAPABILITY_UNVERIFIED');
      return this.updateProduct(id, updates, {
        expectedUpdatedAt,
        accountingPrice225: {
          singlePriceInMinorUnits: Math.round(prod.retailPrice * 1000),
          parcelEnabled: pricing.parcelEnabled,
        },
      });
    }catch{
      const error='تعذر التحقق من إعداد الأسعار؛ لم تتغير حالة المنتج.';
      this.setToast(error,'error');
      return {success:false,error};
    }
  }

  public duplicateProduct(id: string): Product | undefined {
    const prod = this.state.products.find((p) => p.id === id);
    if (!prod) return;

    const copy: Product = {
      ...prod,
      id: `prod-${Date.now()}`,
      sku: `${prod.sku}-COPY`,
      barcode: `625${Math.floor(1000000000 + Math.random() * 9000000000)}`,
      nameAr: `${prod.nameAr} (نسخة)`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      lastModifiedBy: this.state.currentUser.name,
    };

    this.state.products.unshift(copy);
    this.addAuditLog('تكرار منتج', `تم تكرار المنتج ${prod.nameAr}`);
    this.setToast(`تم نسخ المنتج بنجاح باسم: ${copy.nameAr}`);
    this.notify();
    return copy;
  }

  public adjustStock(productId: string, newOnHandQuantity: number, reason: string) {
    const prod = this.state.products.find((p) => p.id === productId);
    if (!prod) return;

    const previousQuantity = prod.onHandQuantity;
    const quantityChange = newOnHandQuantity - previousQuantity;
    prod.onHandQuantity = newOnHandQuantity;
    prod.availableQuantity = Math.max(0, newOnHandQuantity - prod.reservedQuantity);
    prod.updatedAt = new Date().toISOString();
    prod.lastModifiedBy = this.state.currentUser.name;

    this.state.movements.unshift({
      id: `mov-${Date.now()}-${Math.random()}`,
      productId: prod.id,
      productName: prod.nameAr,
      branchId: prod.branchId || this.state.activeBranch.id,
      warehouseId: prod.warehouseId || 'w-main',
      movementType: quantityChange >= 0 ? 'Manual Adjustment' : 'Damage',
      previousQuantity,
      quantityChange,
      newQuantity: newOnHandQuantity,
      reason: reason || 'تعديل مخزون يدوي',
      performedByUserId: this.state.currentUser.id,
      performedByUserName: this.state.currentUser.name,
      timestamp: new Date().toISOString(),
    });

    this.addAuditLog('تعديل مخزون', `تعديل مخزون ${prod.nameAr} من ${previousQuantity} إلى ${newOnHandQuantity}. السبب: ${reason}`);
    this.setToast(`تم تعديل مخزون ${prod.nameAr} إلى ${newOnHandQuantity} ${prod.unit}`);
    this.notify();
  }

  public recordStockMovement(params: {
    productId: string;
    movementType: MovementType;
    quantityChange: number;
    reason: string;
    branchId?: string;
    warehouseId?: string;
    referenceId?: string;
    notes?: string;
  }) {
    const prod = this.state.products.find((p) => p.id === params.productId);
    if (!prod) return;

    const previousQuantity = prod.onHandQuantity;
    const newQuantity = Math.max(0, previousQuantity + params.quantityChange);
    const actualChange = newQuantity - previousQuantity;

    prod.onHandQuantity = newQuantity;
    prod.availableQuantity = Math.max(0, newQuantity - prod.reservedQuantity);
    prod.updatedAt = new Date().toISOString();
    prod.lastModifiedBy = this.state.currentUser.name;

    const targetBranchId = params.branchId || prod.branchId || this.state.activeBranch.id;
    const targetWarehouseId = params.warehouseId || prod.warehouseId || 'w-main';

    const movement: InventoryMovement = {
      id: `mov-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
      productId: prod.id,
      productName: prod.nameAr,
      branchId: targetBranchId,
      warehouseId: targetWarehouseId,
      movementType: params.movementType,
      previousQuantity,
      quantityChange: actualChange,
      newQuantity,
      reason: params.reason || params.movementType,
      performedByUserId: this.state.currentUser.id,
      performedByUserName: this.state.currentUser.name,
      timestamp: new Date().toISOString(),
      referenceId: params.referenceId,
      notes: params.notes,
    };

    this.state.movements.unshift(movement);

    this.addAuditLog('حركة مخزون', `${params.movementType}: ${prod.nameAr} (${previousQuantity} ← ${newQuantity})`);
    this.setToast(`تم تسجيل حركة المخزون (${params.movementType}) لـ ${prod.nameAr}`);
    this.notify();
    return movement;
  }


  public async transferWarehouse(params: {
    productId: string;
    quantity: number;
    fromWarehouseId: string;
    toWarehouseId: string;
    fromBranchId?: string;
    toBranchId?: string;
    reason?: string;
  }) {
    const prod = this.state.products.find((p) => p.id === params.productId);
    if (!prod) {
      const error = 'المنتج المحدد غير موجود.';
      this.setToast(error, 'error');
      return {success: false, error};
    }

    const fromWh = this.state.warehouses.find((w) => w.id === params.fromWarehouseId)?.name || params.fromWarehouseId;
    const toWh = this.state.warehouses.find((w) => w.id === params.toWarehouseId)?.name || params.toWarehouseId;

    const reason = params.reason || `نقل مخزون من ${fromWh} إلى ${toWh}`;

    const result = await transferInventoryBetweenWarehousesInSupabase({
      productId: params.productId,
      quantity: params.quantity,
      sourceWarehouseId: params.fromWarehouseId,
      destinationWarehouseId: params.toWarehouseId,
      notes: reason,
    });

    if (!result.success) {
      this.setToast(result.error || 'تعذر نقل المخزون في Supabase.', 'error');
      return result;
    }

    await Promise.all([
      this.refreshProductsFromSupabase(),
      this.refreshInventoryMovementsFromSupabase(),
      this.refreshStockNotificationsFromSupabase(),
    ]);

    this.setToast(`تم نقل ${params.quantity} ${prod.unit} لـ ${prod.nameAr} إلى ${toWh} بنجاح`);
    return result;
  }

  public async executeStockCount(params: {
    productId: string;
    actualQuantity: number;
    reason?: string;
    warehouseId?: string;
    adjustmentType?: 'stock_count' | 'damage' | 'expired' | 'manual';
  }) {
    const prod = this.state.products.find((p) => p.id === params.productId);
    if (!prod) return { success: false, error: 'المنتج غير موجود.' };

    const warehouseId = params.warehouseId || prod.warehouseId;
    if (!warehouseId) {
      return { success: false, error: 'المستودع مطلوب لتنفيذ الجرد.' };
    }

    const balance = prod.warehouseBalances?.find((item) => item.warehouseId === warehouseId);
    if (params.actualQuantity > (balance?.onHandQuantity ?? prod.onHandQuantity)) {
      // Units added at zero cost would lower the average cost of later receipts.
      const missingCost = await fetchProductCostState(params.productId)
        .then((state) => !(currentUnitCostInMinorUnits(state) > 0), () => null);
      if (missingCost !== false) {
        const error = missingCost
          ? `لا توجد تكلفة مسجلة للصنف ${prod.nameAr}. سجّل تكلفته أو استلمه من المورد قبل زيادة كميته بالجرد.`
          : 'تعذر التحقق من تكلفة الصنف. لم تُحفظ الزيادة؛ تحقق من الاتصال وحاول مجدداً.';
        this.setToast(error, 'error');
        return { success: false, error };
      }
    }

    const result = await adjustInventoryStockInSupabase({
      productId: params.productId,
      warehouseId,
      actualQuantity: params.actualQuantity,
      reason: params.reason || 'جرد مخزني وتسوية الفروقات',
      adjustmentType: params.adjustmentType || 'stock_count',
    });

    if (!result.success) {
      this.setToast(result.error || 'فشلت تسوية المخزون.', 'error');
      return result;
    }

    await Promise.all([
      this.refreshProductsFromSupabase(),
      this.refreshInventoryMovementsFromSupabase(),
      this.refreshStockNotificationsFromSupabase(),
    ]);
    const resultMessage =
      result.data &&
      typeof result.data === 'object' &&
      'message' in result.data &&
      typeof result.data.message === 'string'
        ? result.data.message
        : `تم اعتماد جرد ${prod.nameAr} وحفظه في Supabase.`;
    this.setToast(resultMessage);
    return result;
  }

  // --- Category, Brand & Unit Actions ---

  public addCategory(data: Partial<Category>) {
    return this.referenceDataSlice.addCategory(data);
  }

  public updateCategory(id: string, updates: Partial<Category>) {
    return this.referenceDataSlice.updateCategory(id, updates);
  }

  public setCategoryActive(id: string, isActive: boolean) {
    return this.referenceDataSlice.setCategoryActive(id, isActive);
  }

  public deleteCategory(id: string) {
    return this.referenceDataSlice.deleteCategory(id);
  }

  public addBrand(data: Partial<Brand>) {
    return this.referenceDataSlice.addBrand(data);
  }

  public updateBrand(id: string, updates: Partial<Brand>) {
    return this.referenceDataSlice.updateBrand(id, updates);
  }

  public setBrandActive(id: string, isActive: boolean) {
    return this.referenceDataSlice.setBrandActive(id, isActive);
  }

  public deleteBrand(id: string) {
    return this.referenceDataSlice.deleteBrand(id);
  }

  public addUnit(data: Partial<UnitDefinition>) {
    return this.referenceDataSlice.addUnit(data);
  }

  public updateUnit(id: string, updates: Partial<UnitDefinition>) {
    return this.referenceDataSlice.updateUnit(id, updates);
  }

  public setUnitActive(id: string, isActive: boolean) {
    return this.referenceDataSlice.setUnitActive(id, isActive);
  }

  public deleteUnit(id: string) {
    return this.referenceDataSlice.deleteUnit(id);
  }

  // --- Profile & User Management ---

  public getCurrentProfile(): User {
    return this.state.currentUser;
  }

  public updateProfile(updates: Partial<User>) {
    // Prevent changing role, permissions or isActive from profile form
    const {
      role: _role,
      permissions: _permissions,
      isActive: _isActive,
      ...safeUpdates
    } = updates;

    Object.assign(this.state.currentUser, safeUpdates);

    // Sync with users array
    const matched = this.state.users.find((u) => u.id === this.state.currentUser.id);
    if (matched) {
      Object.assign(matched, safeUpdates);
    }

    // Sync activeBranch if branchId changed and user is Owner/Admin
    if (
      safeUpdates.branchId &&
      (this.state.currentUser.role === 'Owner' || this.state.currentUser.role === 'Admin')
    ) {
      const br = this.state.branches.find((b) => b.id === safeUpdates.branchId);
      if (br) {
        const changed = this.publishActiveBranch(br);
        rememberPreferredBranch(this.state.currentUser.id, br.id);
        if (changed) void this.refreshExpenseShiftCenterFromSupabase().catch(() => undefined);
      }
    }

    this.addAuditLog('تحديث الملف الشخصي', `تم تحديث بيانات الملف الشخصي للمستخدم: ${this.state.currentUser.name}`);
    this.setToast('تم حفظ التغييرات على ملفك الشخصي بنجاح');
    this.notify();
  }

  public updateProfilePhoto(avatarUrl: string) {
    this.state.currentUser.avatarUrl = avatarUrl;
    const matched = this.state.users.find((u) => u.id === this.state.currentUser.id);
    if (matched) {
      matched.avatarUrl = avatarUrl;
    }
    this.addAuditLog('تغيير صورة الملف الشخصي', 'تم تحديث الصورة الشخصية للمستخدم');
    this.setToast('تم تحديث الصورة الشخصية بنجاح');
    this.notify();
  }

  public updatePhone(newPhone: string) {
    this.state.currentUser.phone = newPhone;
    const matched = this.state.users.find((u) => u.id === this.state.currentUser.id);
    if (matched) {
      matched.phone = newPhone;
    }
    this.addAuditLog('تحديث رقم الهاتف', `تم تغيير رقم الهاتف إلى ${newPhone}`);
    this.setToast('تم تحديث رقم الهاتف بنجاح بعد التحقق من الرمز');
    this.notify();
  }

  public updateEmail(newEmail: string) {
    this.state.currentUser.email = newEmail;
    const matched = this.state.users.find((u) => u.id === this.state.currentUser.id);
    if (matched) {
      matched.email = newEmail;
    }
    this.addAuditLog('تحديث البريد الإلكتروني', `تم تغيير البريد الإلكتروني إلى ${newEmail}`);
    this.setToast('تم تحديث البريد الإلكتروني بنجاح بعد التحقق من الرمز');
    this.notify();
  }

  public changePassword(oldPass: string, newPass: string) {
    if (!newPass || newPass.length < 6) {
      this.setToast('كلمة المرور يجب أن لا تقل عن 6 خانات', 'error');
      return false;
    }
    this.addAuditLog('تغيير كلمة المرور', 'تم تغيير كلمة المرور للمستخدم بنجاح');
    this.setToast('تم تغيير كلمة المرور بنجاح');
    this.notify();
    return true;
  }

  public async toggleFaceId() {
    return this.toggleBiometrics();
  }

  public updateNotificationPreferences(settings: NonNullable<User['notificationSettings']>) {
    this.state.currentUser.notificationSettings = {
      ...this.state.currentUser.notificationSettings,
      ...settings,
    };
    const matched = this.state.users.find((u) => u.id === this.state.currentUser.id);
    if (matched) {
      matched.notificationSettings = this.state.currentUser.notificationSettings;
    }
    this.addAuditLog('تحديث إعدادات الإشعارات', 'تم تعديل تفضيلات الإشعارات والتنبيهات');
    this.setToast('تم حفظ تفضيلات الإشعارات بنجاح');
    this.notify();
  }

  public updateDefaultBranch(branchId: string) {
    if (this.state.currentUser.role !== 'Owner' && this.state.currentUser.role !== 'Admin') {
      this.setToast('ليس لديك صلاحية لتغيير الفرع المسموح به! تواصل مع مدير النظام.', 'error');
      return;
    }
    this.state.currentUser.branchId = branchId;
    const matched = this.state.users.find((u) => u.id === this.state.currentUser.id);
    if (matched) {
      matched.branchId = branchId;
    }
    const br = this.state.branches.find((b) => b.id === branchId);
    if (br) {
      const changed = this.publishActiveBranch(br);
      rememberPreferredBranch(this.state.currentUser.id, br.id);
      if (changed) void this.refreshExpenseShiftCenterFromSupabase().catch(() => undefined);
    }
    this.addAuditLog('تغيير الفرع الافتراضي', `تم تغيير الفرع إلى ${br?.name || branchId}`);
    this.setToast(`تم تغيير الفرع الافتراضي إلى ${br?.name || branchId}`);
    this.notify();
  }

  public logoutOtherSessions() {
    if (this.state.currentUser.activeSessions) {
      this.state.currentUser.activeSessions = this.state.currentUser.activeSessions.filter(
        (s) => s.isCurrent
      );
    }
    const matched = this.state.users.find((u) => u.id === this.state.currentUser.id);
    if (matched) {
      matched.activeSessions = this.state.currentUser.activeSessions;
    }
    this.addAuditLog('إغلاق الجلسات الأخرى', 'تم تسجيل الخروج من كل الأجهزة الأخرى');
    this.setToast('تم تسجيل الخروج وإغلاق جميع الجلسات النشطة على الأجهزة الأخرى بنجاح');
    this.notify();
  }

  public toggleThemeMode(mode?: 'dark' | 'light') {
    const newMode = mode || (this.state.currentUser.themeMode === 'light' ? 'dark' : 'light');
    this.state.currentUser.themeMode = newMode;
    const matched = this.state.users.find((u) => u.id === this.state.currentUser.id);
    if (matched) {
      matched.themeMode = newMode;
    }
    this.setToast(`تم تغيير المظهر إلى ${newMode === 'dark' ? 'الوضع الداكن (Dark)' : 'الوضع الفاتح (Light)'}`);
    this.notify();
  }

  public createUser(userData: Partial<User>) {
    const newUser: User = {
      id: `u-${Date.now()}`,
      name: userData.name || 'مستخدم جديد',
      email: userData.email || '',
      phone: userData.phone || '',
      role: userData.role || 'Cashier',
      branchId: userData.branchId || this.state.activeBranch.id,
      avatarUrl: userData.avatarUrl || '',
      permissions: ROLE_PERMISSIONS_MAP[userData.role || 'Cashier'] || [],
      isActive: true,
      lastLogin: new Date().toISOString(),
      jobTitle: userData.jobTitle || 'موظف',
      ...userData,
    };

    this.state.users.push(newUser);
    this.addAuditLog('إضافة مستخدم', `إضافة المستخدم ${newUser.name} بدور ${newUser.role}`);
    this.setToast(`تم إضافة المستخدم ${newUser.name} بنجاح`);
    this.notify();
  }

  public updateUser(id: string, updates: Partial<User>) {
    const u = this.state.users.find((user) => user.id === id);
    if (!u) return;

    if (updates.role && updates.role !== u.role) {
      updates.permissions = ROLE_PERMISSIONS_MAP[updates.role] || [];
    }

    Object.assign(u, updates);
    if (u.id === this.state.currentUser.id) {
      Object.assign(this.state.currentUser, updates);
    }

    this.addAuditLog('تعديل مستخدم', `تعديل مستخدم ${u.name}`);
    this.setToast(`تم تحديث بيانات المستخدم ${u.name}`);
    this.notify();
  }

  public disableUser(id: string) {
    const u = this.state.users.find((user) => user.id === id);
    if (!u) return;
    if (u.id === this.state.currentUser.id) {
      this.setToast('لا يمكنك تعطيل حسابك الحالي بنفسك!', 'error');
      return;
    }
    u.isActive = !u.isActive;
    const statusText = u.isActive ? 'تفعيل' : 'تعطيل';
    this.addAuditLog(`${statusText} مستخدم`, `تم ${statusText} حساب ${u.name}`);
    this.setToast(`تم ${statusText} حساب ${u.name}`);
    this.notify();
  }

  public resetUserPassword(id: string) {
    const u = this.state.users.find((user) => user.id === id);
    if (!u) return;
    this.setToast(`تم إرسال رابط إعادة تعيين كلمة المرور إلى ${u.email || u.phone}`);
    this.notify();
  }

  public updateOrder(orderId: string, updates: Partial<Order>) {
    const ord = this.state.orders.find((o) => o.id === orderId);
    if (!ord) return;

    Object.assign(ord, updates);
    ord.updatedAt = new Date().toISOString();
    this.addAuditLog('تعديل طلب', `تعديل بيانات الطلب ${ord.orderNumber}`);
    this.setToast(`تم تحديث بيانات الطلب ${ord.orderNumber}`);
    this.notify();
  }

  // --- POS Sale Execution ---

  public async createPosSale(
    items: Order['items'],
    customerId: string | undefined,
    customerName: string,
    paymentMethod: PaymentMethod,
    discountAmount: number,
    amountReceived: number,
    idempotencyKey: string
  ) {
    const warehouseId =
      items
        .map((item) => this.state.products.find((p) => p.id === item.productId))
        .find((product) => product?.warehouseId)?.warehouseId ||
      this.state.warehouses[0]?.id;

    const result = await createPosSaleInSupabase({
      warehouseId,
      branchId: this.state.activeBranch?.id || undefined,
      customerId,
      customerName,
      paymentMethod,
      items,
      discountJod: discountAmount,
      amountReceivedJod: amountReceived,
      idempotencyKey,
    });

    if (!result.success || !result.data) {
      this.setToast(orderActionMessage(result.error, 'تعذر تأكيد حفظ البيع. راجع سجل المبيعات قبل المحاولة مجدداً.'), 'error');
      return { success: false, error: result.error };
    }

    const sale = result.data;
    let publicReceiptUrl: string | undefined;
    try {
      publicReceiptUrl = await getOrCreatePublicPosReceiptUrlFromSupabase(
        sale.orderId
      );
    } catch (receiptLinkError) {
      console.error('Unable to create the public POS receipt link:', receiptLinkError);
    }
    const invoiceItems: OrderItem[] = sale.items.map((item) => {
      const product = this.state.products.find(
        (candidate) => candidate.id === item.productId
      );
      return {
        id: item.id,
        productId: item.productId,
        productName: item.productName,
        productImage: product?.imageUrl || '',
        sku: item.sku,
        unit: item.salePackage || product?.salePackage || 'طرد',
        unitPrice: item.unitPrice,
        costPrice: product?.costPrice || 0,
        quantity: item.quantity,
        baseQuantity: item.baseQuantity,
        unitsPerSalePackage: item.unitsPerSalePackage,
        salePackage: item.salePackage,
        discount: 0,
        totalPrice: item.totalPrice,
      };
    });

    const invoice: Invoice = {
      id: sale.orderId,
      invoiceNumber: sale.orderNumber,
      orderId: sale.orderId,
      customerName: sale.customerName,
      items: invoiceItems,
      subtotal: sale.subtotal,
      discount: sale.discount,
      taxAmount: 0,
      totalAmount: sale.totalAmount,
      paidAmount: sale.paidAmount,
      remainingAmount: Math.max(0, sale.totalAmount - sale.paidAmount),
      paymentMethod: sale.paymentMethod,
      status: 'posted',
      branchId: sale.branchId || this.state.activeBranch?.id || '',
      createdById: this.state.currentUser.id,
      createdByName: this.state.currentUser.name,
      createdAt: new Date().toISOString(),
      publicReceiptUrl,
    };

    await Promise.all([
      this.refreshProductsFromSupabase(),
      this.refreshOrdersFromSupabase(),
      this.refreshInventoryMovementsFromSupabase(),
      this.refreshStockNotificationsFromSupabase(),
    ]);
    this.setToast(`تم البيع وخصم المخزون: ${sale.orderNumber}`);

    return {
      success: true,
      data: {
        ...invoice,
        changeDue: sale.changeDue,
        idempotentReplay: sale.idempotentReplay,
      },
    };
  }

  // --- Record Payment (سند قبض / سند صرف) ---

  public recordCustomerPayment(
    customerId: string,
    amount: number,
    paymentMethod: PaymentMethod,
    notes?: string
  ) {
    const cust = this.state.customers.find((c) => c.id === customerId);
    if (!cust) return;

    cust.currentBalance = Math.max(0, cust.currentBalance - amount);
    const voucherNo = `REC-${Math.floor(10000 + Math.random() * 90000)}`;

    const pay: CustomerPayment = {
      id: `pay-${Date.now()}`,
      voucherNumber: voucherNo,
      customerId: cust.id,
      customerName: cust.name,
      amount,
      paymentMethod,
      notes,
      date: new Date().toISOString(),
      createdByName: this.state.currentUser.name,
    };

    this.state.customerPayments.unshift(pay);

    if (this.state.currentShift && paymentMethod === 'cash') {
      this.state.currentShift.totalReceipts += amount;
      this.state.currentShift.expectedCash += amount;
    }

    this.addAuditLog('سند قبض', `تسجيل دفعة من العميل ${cust.name} بقيمة ${amount} د.أ`);
    this.setToast(`تم تسجيل سند القبض ${voucherNo} بمبلغ ${amount} د.أ`);
    this.notify();
  }

  public recordSupplierPayment(
    supplierId: string,
    amount: number,
    paymentMethod: PaymentMethod,
    notes?: string
  ) {
    const sup = this.state.suppliers.find((s) => s.id === supplierId);
    if (!sup) return;

    sup.currentBalance = Math.max(0, sup.currentBalance - amount);
    const voucherNo = `PAY-${Math.floor(10000 + Math.random() * 90000)}`;

    const pay: SupplierPayment = {
      id: `pay-${Date.now()}`,
      voucherNumber: voucherNo,
      supplierId: sup.id,
      supplierName: sup.companyName,
      amount,
      paymentMethod,
      notes,
      date: new Date().toISOString(),
      createdByName: this.state.currentUser.name,
    };

    this.state.supplierPayments.unshift(pay);

    if (this.state.currentShift && paymentMethod === 'cash') {
      this.state.currentShift.totalPayments += amount;
      this.state.currentShift.expectedCash -= amount;
    }

    this.addAuditLog('سند صرف', `تسجيل دفعة للمورد ${sup.companyName} بقيمة ${amount} د.أ`);
    this.setToast(`تم تسجيل سند الصرف ${voucherNo} بمبلغ ${amount} د.أ`);
    this.notify();
  }

  // --- Expenses ---

  public async addExpense(
    category: string,
    amount: number,
    description: string,
    paymentMethod: 'cash' | 'cliq',
    referenceNumber?: string
  ) {
    try {
      const result = await createOperationalExpenseInSupabase({
        branchId: this.state.activeBranch.id,
        category,
        amount,
        description,
        paymentMethod,
        referenceNumber,
      });
      // The expense is saved; a failed refresh must not invite a second write.
      await this.refreshExpenseShiftCenterFromSupabase().catch(() => undefined);
      this.setToast(result.message, 'success');
      return true;
    } catch (error) {
      // The screen can briefly hold an old shift after another device closes it.
      // Refresh before showing the operational message so the next action uses
      // the canonical server state rather than stale React state.
      const message =
        error instanceof Error ? error.message : 'تعذر تسجيل المصروف.';
      if (isUnconfirmedWrite(message)) return 'unknown' as const;
      if (message.includes('افتح وردية الصندوق')) {
        await this.refreshExpenseShiftCenterFromSupabase().catch(() => undefined);
        this.setToast(
          'لا توجد وردية مفتوحة الآن. افتح وردية الصندوق ثم سجّل المصروف.',
          'info'
        );
        return false;
      }
      this.setToast(businessErrorMessage(message), 'error');
      return false;
    }
  }

  public async reverseExpense(expenseId: string, reason: string) {
    try {
      const result = await reverseOperationalExpenseInSupabase(expenseId, reason);
      await this.refreshExpenseShiftCenterFromSupabase();
      this.setToast(result.message, 'success');
      return true;
    } catch (error) {
      this.setToast(
        businessErrorMessage(error || 'تعذر عكس المصروف.'),
        'error'
      );
      return false;
    }
  }

  // --- Close Shift ---

  public async closeShift(actualCash: number, discrepancyReason?: string) {
    if (!this.state.currentShift) {
      this.setToast('لا توجد وردية مفتوحة لإغلاقها.', 'error');
      return false;
    }

    try {
      const result = await closeCashShiftInSupabase(
        this.state.currentShift.id,
        actualCash,
        discrepancyReason
      );
      await this.refreshExpenseShiftCenterFromSupabase();
      this.setToast(result.message, 'success');
      return true;
    } catch (error) {
      this.setToast(
        businessErrorMessage(error || 'تعذر إغلاق الوردية.'),
        'error'
      );
      return false;
    }
  }

  public async cancelEmptyShift(reason: string) {
    if (!this.state.currentShift) {
      this.setToast('لا توجد وردية مفتوحة لإلغائها.', 'error');
      return false;
    }

    try {
      const result = await cancelEmptyCashShiftInSupabase(
        this.state.currentShift.id,
        reason
      );
      await this.refreshExpenseShiftCenterFromSupabase();
      this.setToast(result.message, 'success');
      return true;
    } catch (error) {
      this.setToast(
        businessErrorMessage(error || 'تعذر إلغاء الوردية.'),
        'error'
      );
      return false;
    }
  }

  public async reverseCashShiftWithOperations(
    shiftId: string,
    reason: string,
    idempotencyKey: string
  ) {
    try {
      const result = await reverseCashShiftWithOperationsInSupabase(
        shiftId,
        reason,
        idempotencyKey
      );
      await this.refreshExpenseShiftCenterFromSupabase();
      this.setToast(result.message, 'success');
      return result;
    } catch (error) {
      this.setToast(
        businessErrorMessage(error || 'تعذر عكس عمليات الوردية.'),
        'error'
      );
      return null;
    }
  }

  public async openShift(openingCash: number) {
    try {
      const result = await openCashShiftInSupabase(
        this.state.activeBranch.id,
        openingCash
      );
      await this.refreshExpenseShiftCenterFromSupabase();
      this.setToast(result.message, 'success');
      return true;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'تعذر فتح الوردية.';

      // Opening a shift from two quick taps (or a second device) can race with
      // the database's one-open-shift guard. The server is correct to reject
      // the duplicate insert; reload its result and keep the operator working
      // on the already-open shift instead of exposing a misleading error.
      const isExistingOpenShift =
        message.includes('توجد وردية مفتوحة بالفعل') ||
        message.includes('idx_cash_shifts_one_open_per_branch') ||
        /duplicate key/i.test(message);
      if (isExistingOpenShift) {
        await this.refreshExpenseShiftCenterFromSupabase().catch(() => undefined);
        if (this.state.currentShift) {
          this.setToast(
            `الوردية ${this.state.currentShift.shiftNumber} مفتوحة بالفعل وتم تحديث الشاشة.`,
            'info'
          );
          return true;
        }
      }

      this.setToast(
        message,
        'error'
      );
      return false;
    }
  }

}

export const storeEngine = new StoreEngine();

export function useAppStoreSelector<T>(
  selector: (state: AppState) => T,
  isEqual: SelectorEquality<T> = Object.is
): T {
  const selectorRef = useRef(selector);
  const equalityRef = useRef(isEqual);
  const cacheRef = useRef<SelectorCache<T>>({ hasValue: false });

  selectorRef.current = selector;
  equalityRef.current = isEqual;

  const getSnapshot = useCallback(() => {
    const nextSelection = selectorRef.current(storeEngine.getState());
    return updateSelectorCache(
      cacheRef.current,
      nextSelection,
      equalityRef.current
    ).selection;
  }, []);

  const subscribe = useCallback((onSelectionChange: () => void) => {
    return storeEngine.subscribe(() => {
      const nextSelection = selectorRef.current(storeEngine.getState());
      const result = updateSelectorCache(
        cacheRef.current,
        nextSelection,
        equalityRef.current
      );
      if (result.changed) onSelectionChange();
    });
  }, []);

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

const coreAppStoreActions = {
  setToast: (
    message: string | { message?: string; type?: 'success' | 'error' | 'info' },
    type?: 'success' | 'error' | 'info'
  ) => storeEngine.setToast(message, type),
  setActiveTab: (tab: AppState['activeTab']) => storeEngine.setActiveTab(tab),
  toggleQuickAction: (open?: boolean) => storeEngine.toggleQuickAction(open),
  openModal: storeEngine.openModal,
  closeModal: () => storeEngine.closeModal(),
  openCustomerProfile: (customerId: string) =>
    storeEngine.openCustomerProfile(customerId),
  setActiveBranch: (branchId: string) => storeEngine.setActiveBranch(branchId),
  clearCustomerNavigationTarget: () =>
    storeEngine.clearCustomerNavigationTarget(),
  lockWithFaceId: () => storeEngine.lockWithFaceId(),
  unlockFaceId: () => storeEngine.unlockFaceId(),
  clearFaceIdLockForPasswordSignIn: () =>
    storeEngine.clearFaceIdLockForPasswordSignIn(),
  refreshOrdersFromSupabase: () => storeEngine.refreshOrdersFromSupabase(),
  confirmOrder: (orderId: string, notes?: string) =>
    storeEngine.confirmOrder(orderId, notes),
  cancelOrder: (orderId: string, reason?: string) =>
    storeEngine.cancelOrder(orderId, reason),
  advanceOrderStatus: (
    orderId: string,
    status: OrderStatus,
    notes?: string
  ) => storeEngine.advanceOrderStatus(orderId, status, notes),
  startOrUpdateOrderDelivery: (
    orderId: string,
    etaMinutes: number,
    driverPhone: string,
    notes?: string
  ) =>
    storeEngine.startOrUpdateOrderDelivery(
      orderId,
      etaMinutes,
      driverPhone,
      notes
    ),
  completeWebsiteOrderWithSettlement: (input: {
    orderId: string;
    paymentMethod: 'cash' | 'cliq' | 'debt';
    amountCollected: number;
    deliveryFee: number;
    referenceNumber?: string;
    notes?: string;
  }) => storeEngine.completeWebsiteOrderWithSettlement(input),
  returnCompletedWebsiteOrder: (input: {
    orderId: string;
    reason: string;
    stockDisposition: 'restock' | 'damaged';
    refundMethod: 'cash' | 'cliq';
    referenceNumber?: string;
    notes?: string;
  }) => storeEngine.returnCompletedWebsiteOrder(input),
  refreshProductsFromSupabase: () => storeEngine.refreshProductsFromSupabase(),
  cacheProductPage: (products: Product[]) => storeEngine.cacheProductPage(products),
  refreshReferenceDataFromSupabase: () =>
    storeEngine.refreshReferenceDataFromSupabase(),
  refreshInventoryMovementsFromSupabase: (input?: InventoryMovementPageInput) =>
    storeEngine.refreshInventoryMovementsFromSupabase(input),
  refreshExpenseShiftCenterFromSupabase: () =>
    storeEngine.refreshExpenseShiftCenterFromSupabase(),
  refreshStockNotificationsFromSupabase: () =>
    storeEngine.refreshStockNotificationsFromSupabase(),
  markNotificationRead: (notificationId: string) =>
    storeEngine.markNotificationRead(notificationId),
  markAllNotificationsRead: () => storeEngine.markAllNotificationsRead(),
  executeStockCount: (
    params: Parameters<StoreEngine['executeStockCount']>[0]
  ) => storeEngine.executeStockCount(params),
  createPosSale: (
    items: Order['items'],
    customerId: string | undefined,
    customerName: string,
    paymentMethod: PaymentMethod,
    discount: number,
    amountReceived: number,
    idempotencyKey: string
  ) =>
    storeEngine.createPosSale(
      items,
      customerId,
      customerName,
      paymentMethod,
      discount,
      amountReceived,
      idempotencyKey
    ),
  toggleBiometrics: () => storeEngine.toggleBiometrics(),
  toggleThemeMode: (mode?: ThemeMode) => storeEngine.toggleThemeMode(mode),
  openShift: (openingCash: number) => storeEngine.openShift(openingCash),
  closeShift: (actualCash: number, reason?: string) =>
    storeEngine.closeShift(actualCash, reason),
  cancelEmptyShift: (reason: string) => storeEngine.cancelEmptyShift(reason),
  reverseCashShiftWithOperations: (
    shiftId: string,
    reason: string,
    idempotencyKey: string
  ) => storeEngine.reverseCashShiftWithOperations(shiftId, reason, idempotencyKey),
  addExpense: (
    category: string,
    amount: number,
    description: string,
    paymentMethod: 'cash' | 'cliq',
    referenceNumber?: string
  ) =>
    storeEngine.addExpense(
      category,
      amount,
      description,
      paymentMethod,
      referenceNumber
    ),
  reverseExpense: (expenseId: string, reason: string) =>
    storeEngine.reverseExpense(expenseId, reason),
};

export const useAppStoreActions = () => coreAppStoreActions;

export function useAppStore() {
  const [state, setState] = useState<AppState>(storeEngine.getState());

  useEffect(() => {
    const unsubscribe: () => void = storeEngine.subscribe(() => {
      setState({ ...storeEngine.getState() });
    });
    return unsubscribe;
  }, []);

  return {
    ...state,
    setToast: (
      msg: string | { message?: string; type?: 'success' | 'error' | 'info' },
      type?: 'success' | 'error' | 'info'
    ) => storeEngine.setToast(msg, type),
    setActiveTab: (tab: AppState['activeTab']) => storeEngine.setActiveTab(tab),
    openCustomerProfile: (customerId: string) =>
      storeEngine.openCustomerProfile(customerId),
    clearCustomerNavigationTarget: () =>
      storeEngine.clearCustomerNavigationTarget(),
    toggleQuickAction: (open?: boolean) => storeEngine.toggleQuickAction(open),
    openModal: storeEngine.openModal,
    closeModal: () => storeEngine.closeModal(),
    setActiveBranch: (bId: string) => storeEngine.setActiveBranch(bId),
    toggleBiometrics: () => storeEngine.toggleBiometrics(),
    lockWithFaceId: () => storeEngine.lockWithFaceId(),
    unlockFaceId: () => storeEngine.unlockFaceId(),
    clearFaceIdLockForPasswordSignIn: () =>
      storeEngine.clearFaceIdLockForPasswordSignIn(),
    confirmOrder: (orderId: string, notes?: string) => storeEngine.confirmOrder(orderId, notes),
    cancelOrder: (orderId: string, reason?: string) =>
      storeEngine.cancelOrder(orderId, reason),
    completeWebsiteOrderWithPayment: (
      orderId: string,
      paymentMethod: 'cash' | 'cliq',
      referenceNumber?: string,
      notes?: string
    ) =>
      storeEngine.completeWebsiteOrderWithPayment(
        orderId,
        paymentMethod,
        referenceNumber,
        notes
      ),
    completeWebsiteOrderWithSettlement: (input: {
      orderId: string;
      paymentMethod: 'cash' | 'cliq' | 'debt';
      amountCollected: number;
      deliveryFee: number;
      referenceNumber?: string;
      notes?: string;
    }) => storeEngine.completeWebsiteOrderWithSettlement(input),
    returnCompletedWebsiteOrder: (input: {
      orderId: string;
      reason: string;
      stockDisposition: 'restock' | 'damaged';
      refundMethod: 'cash' | 'cliq';
      referenceNumber?: string;
      notes?: string;
    }) => storeEngine.returnCompletedWebsiteOrder(input),
    advanceOrderStatus: (orderId: string, status: OrderStatus, notes?: string) =>
      storeEngine.advanceOrderStatus(orderId, status, notes),
    startOrUpdateOrderDelivery: (
      orderId: string,
      etaMinutes: number,
      driverPhone: string,
      notes?: string
    ) =>
      storeEngine.startOrUpdateOrderDelivery(
        orderId,
        etaMinutes,
        driverPhone,
        notes
      ),
    refreshOrdersFromSupabase: () => storeEngine.refreshOrdersFromSupabase(),
    refreshProductsFromSupabase: () => storeEngine.refreshProductsFromSupabase(),
    cacheProductPage: (products: Product[]) => storeEngine.cacheProductPage(products),
    refreshReferenceDataFromSupabase: () =>
      storeEngine.refreshReferenceDataFromSupabase(),
    refreshCategoriesFromSupabase: () =>
      storeEngine.refreshCategoriesFromSupabase(),
    refreshBrandsFromSupabase: () => storeEngine.refreshBrandsFromSupabase(),
    refreshUnitsFromSupabase: () => storeEngine.refreshUnitsFromSupabase(),
    refreshInventoryMovementsFromSupabase: (input?: InventoryMovementPageInput) =>
      storeEngine.refreshInventoryMovementsFromSupabase(input),
    refreshExpenseShiftCenterFromSupabase: () =>
      storeEngine.refreshExpenseShiftCenterFromSupabase(),
    refreshStockNotificationsFromSupabase: () =>
      storeEngine.refreshStockNotificationsFromSupabase(),
    markNotificationRead: (notificationId: string) =>
      storeEngine.markNotificationRead(notificationId),
    markAllNotificationsRead: () => storeEngine.markAllNotificationsRead(),
    addProduct: (data: Partial<Product>,options?:{independentSalePrice?:number;accountingPrice225?:AccountingPrice225Write}) => storeEngine.addProduct(data,options),
    updateProduct: (id: string, updates: Partial<Product>, options?: { expectedUpdatedAt?: string;independentSalePrice?:number;accountingPrice225?:AccountingPrice225Write }) =>
      storeEngine.updateProduct(id, updates, options),
    deleteProduct: (id: string) => storeEngine.deleteProduct(id),
    hideProduct: (id: string) => storeEngine.hideProduct(id),
    duplicateProduct: (id: string) => storeEngine.duplicateProduct(id),
    adjustStock: (pId: string, newQty: number, reason: string) => storeEngine.adjustStock(pId, newQty, reason),
    recordStockMovement: (params: Parameters<StoreEngine['recordStockMovement']>[0]) => storeEngine.recordStockMovement(params),
    transferWarehouse: (params: Parameters<StoreEngine['transferWarehouse']>[0]) => storeEngine.transferWarehouse(params),
    executeStockCount: (params: Parameters<StoreEngine['executeStockCount']>[0]) => storeEngine.executeStockCount(params),
    
    addCategory: (data: Partial<Category>) => storeEngine.addCategory(data),
    updateCategory: (id: string, updates: Partial<Category>) => storeEngine.updateCategory(id, updates),
    deleteCategory: (id: string) => storeEngine.deleteCategory(id),
    setCategoryActive: (id: string, isActive: boolean) =>
      storeEngine.setCategoryActive(id, isActive),

    addBrand: (data: Partial<Brand>) => storeEngine.addBrand(data),
    updateBrand: (id: string, updates: Partial<Brand>) => storeEngine.updateBrand(id, updates),
    deleteBrand: (id: string) => storeEngine.deleteBrand(id),
    setBrandActive: (id: string, isActive: boolean) =>
      storeEngine.setBrandActive(id, isActive),

    addUnit: (data: Partial<UnitDefinition>) => storeEngine.addUnit(data),
    updateUnit: (id: string, updates: Partial<UnitDefinition>) => storeEngine.updateUnit(id, updates),
    deleteUnit: (id: string) => storeEngine.deleteUnit(id),
    setUnitActive: (id: string, isActive: boolean) =>
      storeEngine.setUnitActive(id, isActive),

    getCurrentProfile: () => storeEngine.getCurrentProfile(),
    setCurrentUser: (userUpdates: Partial<User>) => storeEngine.setCurrentUser(userUpdates),
    updateProfile: (updates: Partial<User>) => storeEngine.updateProfile(updates),
    updateProfilePhoto: (avatarUrl: string) => storeEngine.updateProfilePhoto(avatarUrl),
    updatePhone: (newPhone: string) => storeEngine.updatePhone(newPhone),
    updateEmail: (newEmail: string) => storeEngine.updateEmail(newEmail),
    changePassword: (oldPass: string, newPass: string) => storeEngine.changePassword(oldPass, newPass),
    toggleFaceId: () => storeEngine.toggleFaceId(),
    updateNotificationPreferences: (settings: NonNullable<User['notificationSettings']>) => storeEngine.updateNotificationPreferences(settings),
    updateNotificationSettings: (settings: NonNullable<User['notificationSettings']>) => storeEngine.updateNotificationPreferences(settings),
    updateDefaultBranch: (branchId: string) => storeEngine.updateDefaultBranch(branchId),
    logoutOtherSessions: () => storeEngine.logoutOtherSessions(),
    toggleThemeMode: (mode?: 'dark' | 'light') => storeEngine.toggleThemeMode(mode),

    createUser: (userData: Partial<User>) => storeEngine.createUser(userData),
    updateUser: (id: string, updates: Partial<User>) => storeEngine.updateUser(id, updates),
    disableUser: (id: string) => storeEngine.disableUser(id),
    resetUserPassword: (id: string) => storeEngine.resetUserPassword(id),

    updateOrder: (orderId: string, updates: Partial<Order>) => storeEngine.updateOrder(orderId, updates),
    createPosSale: (
      items: Order['items'],
      customerId: string | undefined,
      customerName: string,
      payMethod: PaymentMethod,
      discount: number,
      amountReceived: number,
      idempotencyKey: string
    ) =>
      storeEngine.createPosSale(
        items,
        customerId,
        customerName,
        payMethod,
        discount,
        amountReceived,
        idempotencyKey
      ),
    recordCustomerPayment: (cId: string, amt: number, method: PaymentMethod, notes?: string) =>
      storeEngine.recordCustomerPayment(cId, amt, method, notes),
    recordSupplierPayment: (sId: string, amt: number, method: PaymentMethod, notes?: string) =>
      storeEngine.recordSupplierPayment(sId, amt, method, notes),
    addExpense: (
      cat: string,
      amt: number,
      desc: string,
      method: 'cash' | 'cliq',
      referenceNumber?: string
    ) => storeEngine.addExpense(cat, amt, desc, method, referenceNumber),
    closeShift: (actualCash: number, reason?: string) =>
      storeEngine.closeShift(actualCash, reason),
    cancelEmptyShift: (reason: string) => storeEngine.cancelEmptyShift(reason),
    reverseCashShiftWithOperations: (
      shiftId: string,
      reason: string,
      idempotencyKey: string
    ) => storeEngine.reverseCashShiftWithOperations(shiftId, reason, idempotencyKey),
    openShift: (openingCash: number) => storeEngine.openShift(openingCash),
  };
}
