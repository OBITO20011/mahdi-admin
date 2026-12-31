import {useScreenLeaveGuard} from '../../hooks/useScreenLeaveGuard';
import {posStockShortageCopy,POS_STOCK_CHANGED_COPY} from '../../utils/posStockCopy';
/**
 * Nawasrah Business Manager - POS (Point of Sale) View
 */

import {operatorErrorMessage,operatorPosRejectionMessage} from '../../utils/operatorError';
import {WarehouseChoice} from '../../components/ui/WarehouseChoice';
import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  shallowEqual,
  useAppStoreActions,
  useAppStoreSelector,
} from '../../stores/useAppStore';
import { Invoice, Product, PaymentMethod } from '../../types';
import {supabase} from '../../lib/supabase';
import {runPosV2Attempt, readPosV2Recovery, inspectOrCancelPosV2Attempt} from '../../services/supabase/posV2Recovery';
import type {CreatePosSaleV2Input, PosV2ConfigurableParcelLine} from '../../services/supabase/posV2.service';
import {PosParcelBuilder, type PosParcelOption} from './PosParcelBuilder';
import {posCartLines, posStockDemand, posWarehouseAvailable, posV2Invoice, receiptBaseUnitNames, type PosCartItem} from './posV2Cart';
import {readChangedCartPrices} from './cartPriceCheck';
import {posSaleModeForProduct,posCartSaleMethodConflict,type PosSingleProductMode} from './saleMethods';
import {PosProductCard} from './PosProductCard';
import {singleSaleUnitLabel,packageSaleUnitLabel,unsafeLiteParcelPrice,PARCEL_DEFINITION_MESSAGE} from '../../../customer-web/src/utils/saleUnitLabels';
import {shouldRestorePosSearchFocus,type PosAdditionSource} from './posSearchFocus';
import {initialPaymentText216,partialPayment216} from './partialPayment216';
import {jodToMinorUnits} from '../../utils/receivingCalculations';
import { Card, PageHeader, StatusBadge, MoneyText, SearchField, FilterChips, SegmentedControl, UiButton, StickyActionBar, ResponsiveCartPanel, formatItemCount } from '../../components/ui';
import {SaleReceiptDialog} from '../receipts/SaleReceiptDialog';
import {invoiceReceipt} from '../receipts/saleReceipt';
import { Modal } from '../../components/common/Modal';
import {useAuthStore} from '../../stores/useAuthStore';
import {ChequeRegistrationForm} from '../cheques/ChequeRegistrationForm';
import {
  AddCustomerModalContent,
  CreatedCustomer,
} from '../crm/AddCustomerModalContent';
import {
  fetchOpenPosShiftFromSupabase,
  fetchPosCustomersFromSupabase,
  getOrCreatePublicPosReceiptUrlFromSupabase,
  OpenPosShift,
  PosCustomer,
} from '../../services/supabase/pos.service';
import {
  Search,
  Camera,
  ShoppingBag,
  Plus,
  Minus,
  Trash2,
  Receipt,
  Loader2,
  UserPlus,
  CircleAlert,
} from 'lucide-react';
import { CURRENCY } from '../../constants';
import {
  calculateAvailableSalePackages,
  calculatePosSummary,
  canSetPosQuantity,
} from '../../utils/posCalculations';
import {
  buildReceiptShareText,
} from '../../utils/receipt';
import {
  isPosSellableProduct,
  resolvePosProductCode,
  type PosProductLookupResult,
} from '../../utils/productIdentifiers';
import type {OperatingMode} from '../../services/supabase/operatingMode.service';
import {readPosAvailability} from './salesOnlyPos';
import {fetchOptionalQuantityShortages,type OptionalQuantityShortage} from '../../services/supabase/optionalQuantity.service';
import {fetchManualAvailability} from '../../services/supabase/manualAvailability.service';
import { searchAdminProducts, fetchAdminProductById } from '../../services/supabase/products.service';

const BarcodeScannerModal = lazy(() =>
  import('./BarcodeScannerModal').then((module) => ({
    default: module.BarcodeScannerModal,
  })),
);

/** Reads the priced parcel options, or the older reader where the newer one is not installed. */
async function readFullParcelOptions(client:NonNullable<typeof supabase>,args:{p_warehouse_id:string}){
  const result=await client.rpc('get_pos_parcel_options225',args);
  return result.data==null&&result.status===404&&result.error?.code==='PGRST202'&&result.error.message?.includes('get_pos_parcel_options225')
    ?client.rpc('get_pos_configurable_parcel_options_v1',args):result;
}

export const PosView: React.FC<{operatingMode?:OperatingMode;modeVerified?:boolean}> = ({operatingMode='full',modeVerified=true}) => {
  const salesOnly=operatingMode==='sales-only';
  const [manualAvailability,setManualAvailability]=useState<Record<string,boolean>>({});
  const [preparingSale,setPreparingSale]=useState(false);
  const preparingSaleRef=useRef(false);
  const [unavailableSale,setUnavailableSale]=useState<{request:CreatePosSaleV2Input;ids:string[];names:string[];shortages?:OptionalQuantityShortage[]}|null>(null);
  const {roles:chequeRoles}=useAuthStore();
  const canReceiveCheque=chequeRoles.some(role=>['owner','admin','manager','accountant','cashier','sales'].includes(role));
  const [isChequeOpen,setIsChequeOpen]=useState(false);
  const {
    categories,
    activeBranch,
    productDataRevision,
    warehouses,
    branches,
    currentUser,
  } = useAppStoreSelector(
    (state) => ({
      categories: state.categories,
      activeBranch: state.activeBranch,
      productDataRevision: state.productDataRevision,
      warehouses: state.warehouses,
      branches: state.branches,
      currentUser: state.currentUser,
    }),
    shallowEqual
  );
  const {
    refreshProductsFromSupabase,
    refreshOrdersFromSupabase,
    refreshInventoryMovementsFromSupabase,
    refreshStockNotificationsFromSupabase,
    cacheProductPage,
    setToast,
    setActiveTab,
  } = useAppStoreActions();

  const [isCartOpen, setIsCartOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [posProducts, setPosProducts] = useState<Product[]>([]);
  const [isProductsLoading, setIsProductsLoading] = useState(true);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [cartItems, setCartItems] = useState<PosCartItem[]>([]);
  const [selectedWarehouseId, setSelectedWarehouseId] = useState('');
  const branchWarehouses = warehouses.filter(w => w.branchId === activeBranch.id);
  const warehouseId = branchWarehouses.find(w => w.id === selectedWarehouseId)?.id
    || (branchWarehouses.length === 1 ? branchWarehouses[0].id : '');
  const [parcelOptions, setParcelOptions] = useState<PosParcelOption[]>([]);
  const [parcelOption, setParcelOption] = useState<PosParcelOption | null>(null);
  const [editingParcelId, setEditingParcelId] = useState<string | null>(null);
  const [recoveryStatus, setRecoveryStatus] = useState<string | null>(null);
  const [absenceState, setAbsenceState] = useState<'ABSENT' | 'EXISTS' | 'CANCELLED_UNCOMMITTED' | null>(null);
  const [cancelConfirmed, setCancelConfirmed] = useState(false);
  const recoveryBlocked = recoveryStatus !== null && !['SUCCEEDED', 'DEFINITIVELY_REJECTED', 'CANCELLED_UNCOMMITTED'].includes(recoveryStatus);
  const [posCustomers, setPosCustomers] = useState<PosCustomer[]>([]);
  const [customerSearch, setCustomerSearch] = useState('');
  const [isCustomerSearchOpen, setIsCustomerSearchOpen] = useState(false);
  const [posCustomerPage, setPosCustomerPage] = useState(1);
  const [posCustomerTotal, setPosCustomerTotal] = useState(0);
  const [posCustomersHaveMore, setPosCustomersHaveMore] = useState(false);
  const [isPosCustomersLoading, setIsPosCustomersLoading] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [discountAmount, setDiscountAmount] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [cashReceived, setCashReceived] = useState<number>(0);
  const [initialPaidText,setInitialPaidText]=useState('');
  const [initialPaidMethod,setInitialPaidMethod]=useState<'cash'|'cliq'>('cash');
  const [initialPaidReference,setInitialPaidReference]=useState('');
  const [showReceiptModal, setShowReceiptModal] = useState<boolean>(false);
  const [lastInvoice, setLastInvoice] = useState<
    (Invoice & { changeDue: number }) | null
  >(null);
  useEffect(() => { if (showReceiptModal) setIsCartOpen(false); }, [showReceiptModal]);
  const [isBarcodeScannerOpen, setIsBarcodeScannerOpen] = useState<boolean>(false);
  const [isAddCustomerOpen, setIsAddCustomerOpen] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [openPosShift, setOpenPosShift] = useState<OpenPosShift | null>(null);
  const [isShiftStatusLoading, setIsShiftStatusLoading] = useState(true);
  useScreenLeaveGuard('pos', () => {
    if (isSubmitting || preparingSaleRef.current) {setToast('البيع قيد الإرسال. انتظر النتيجة قبل الرجوع.', 'info'); return false;}
    if (recoveryBlocked) {setToast(operatorErrorMessage('saleUnknown'), 'error'); return false;}
    return cartItems.length === 0 || window.confirm('السلة غير محفوظة. هل تريد مغادرة نقطة البيع وإفراغ السلة؟');
  });
  const knownProductsRef = useRef<Map<string, Product>>(new Map());
  const parcelAddContext=useRef({cartItems,warehouseId,salesOnly,modeVerified,recoveryBlocked,isSubmitting,preparingSale,parcelOption,editingParcelId});
  parcelAddContext.current={cartItems,warehouseId,salesOnly,modeVerified,recoveryBlocked,isSubmitting,preparingSale,parcelOption,editingParcelId};
  const cartWarehouseRef = useRef<string>('');
  const searchInputRef = useRef<HTMLInputElement>(null);

  const refreshRecovery = () => {
    setAbsenceState(null); setCancelConfirmed(false);
    try {setRecoveryStatus(readPosV2Recovery(currentUser.id)?.status || null);}
    catch {setRecoveryStatus('UNPROVEN');}
  };
  useEffect(() => {
    const refresh = () => {
      setAbsenceState(null); setCancelConfirmed(false);
      try {setRecoveryStatus(readPosV2Recovery(currentUser.id)?.status || null);}
      catch {setRecoveryStatus('UNPROVEN');}
    };
    refresh(); window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, [currentUser.id]);
  useEffect(()=>{setParcelOptions([]);setParcelOption(null);},[warehouseId,salesOnly]);
  useEffect(() => {
    let active = true;
    const client=supabase;
    const loadOptions=async()=>{
      if(!client)throw Error('POS_PARCEL_OPTIONS_UNAVAILABLE');
      const args={p_warehouse_id:warehouseId};
      if(salesOnly)return client.rpc('lite1_pos_options2',args);
      return readFullParcelOptions(client,args);
    };
    if (warehouseId && client && modeVerified) void loadOptions()
      .then(({data, error}) => {
        if (!active) return;
        if (error || !data || !Array.isArray(data.options)) {setToast('تعذر قراءة إعداد طرود الكاشير.', 'error'); return;}
        const options = data.options as PosParcelOption[];
        if (options.some(o => !o.familyProductId || !o.parcelConfigurationId || !Number.isSafeInteger(o.configurationRevision)
          || o.configurationRevision < 1 || !Number.isSafeInteger(o.unitsPerParcel) || o.unitsPerParcel < 1
          || !Number.isSafeInteger(o.parcelPriceInMinorUnits) || o.parcelPriceInMinorUnits < 1 || !Array.isArray(o.components)
          || !o.components.length || new Set(o.components.map(c => c.productId)).size !== o.components.length
          || o.components.some(c => !c.productId || typeof c.nameAr !== 'string'
            || (salesOnly ? o.quantityTracked!==false || typeof c.manualAvailable!=='boolean'
              : !Number.isSafeInteger(c.availableQuantity) || Number(c.availableQuantity) < 0)))) {
          setToast('بيانات الطرود غير مكتملة؛ أعد تحميلها.', 'error'); return;
        }
        setParcelOptions(options);
      }).catch(() => {if (active) setToast('تعذر تحميل طرود الكاشير. تحقق من الاتصال.', 'error');});
    return () => {active = false;};
  }, [warehouseId, productDataRevision, setToast,salesOnly,modeVerified]);

  const cartFits = (next: PosCartItem[]) => [...posStockDemand(next)].every(([id, quantity]) => {
    const product = knownProductsRef.current.get(id);
    const component = parcelOptions.flatMap(p => p.components).find(c => c.productId === id);
    const available = product ? posWarehouseAvailable(product, warehouseId) : component?.availableQuantity;
    return Number.isSafeInteger(quantity) && quantity > 0 && (salesOnly || available !== undefined && quantity <= available);
  });
  const stockRejectionCopy = (next: PosCartItem[]) => {
    for(const [id,quantity] of posStockDemand(next)){
      const product=knownProductsRef.current.get(id);
      const component=parcelOptions.flatMap(p=>p.components).find(c=>c.productId===id);
      const available=product?posWarehouseAvailable(product,warehouseId):component?.availableQuantity;
      if(available!==undefined&&Number.isFinite(available)&&Number.isSafeInteger(quantity)&&quantity>available)
        return posStockShortageCopy(product?.nameAr??component?.nameAr??'الصنف',product?.unit,available,quantity);
    }
    return POS_STOCK_CHANGED_COPY;
  };

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      setIsProductsLoading(true);
      setProductsError(null);
      searchAdminProducts({
        search: searchQuery,
        limit: 40,
        categoryId: selectedCategory === 'all' ? undefined : selectedCategory,
        purpose: 'sellable',
        posPricing:modeVerified&&!salesOnly,
      })
        .then((result) => {
          if (!active) return;
          const sellableProducts = result.filter(isPosSellableProduct);
          sellableProducts.forEach((product) =>
            knownProductsRef.current.set(product.id, product),
          );
          setPosProducts(sellableProducts);
          cacheProductPage(sellableProducts);
        })
        .catch(() => {
          if (!active) return;
          setProductsError(
            operatorErrorMessage('products'),
          );
          setPosProducts([]);
        })
        .finally(() => {
          if (active) setIsProductsLoading(false);
        });
    }, searchQuery.trim() ? 250 : 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [cacheProductPage, productDataRevision, searchQuery, selectedCategory,modeVerified,salesOnly]);

  useEffect(()=>{
    let active=true;
    if(!salesOnly||!modeVerified||!posProducts.length)return;
    void fetchManualAvailability(posProducts.map(p=>p.id)).then(result=>{
      if(active&&!result.fullAccounting)setManualAvailability(Object.fromEntries(result.products.map(p=>[p.productId,p.effectiveAvailable])));
    }).catch(()=>{if(active)setManualAvailability({});});
    return ()=>{active=false;};
  },[salesOnly,modeVerified,posProducts,productDataRevision]);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      setIsPosCustomersLoading(true);
      fetchPosCustomersFromSupabase({
        page: 1,
        pageSize: 25,
        search: customerSearch,
      })
        .then((result) => {
          if (!active) return;
          setPosCustomers((currentCustomers) => {
            const selected = currentCustomers.find(
              (customer) => customer.id === selectedCustomerId
            );
            if (
              selected &&
              !result.customers.some((customer) => customer.id === selected.id)
            ) {
              return [selected, ...result.customers];
            }
            return result.customers;
          });
          setPosCustomerPage(result.page);
          setPosCustomerTotal(result.totalCount);
          setPosCustomersHaveMore(result.hasMore);
        })
        .catch((error) => {
          if (!active) return;
          console.error('Unable to load POS customers:', error);
          setPosCustomers((currentCustomers) =>
            currentCustomers.filter(
              (customer) => customer.id === selectedCustomerId
            )
          );
          setPosCustomerTotal(0);
          setPosCustomersHaveMore(false);
        })
        .finally(() => {
          if (active) setIsPosCustomersLoading(false);
        });
    }, customerSearch.trim() ? 250 : 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [customerSearch, selectedCustomerId]);

  useEffect(() => {
    if (!activeBranch.id) return;
    let isMounted = true;
    setIsShiftStatusLoading(true);
    fetchOpenPosShiftFromSupabase(activeBranch.id)
      .then((shift) => {
        if (isMounted) setOpenPosShift(shift);
      })
      .catch((error) => {
        console.error('Unable to load POS shift status:', error);
        if (isMounted) setOpenPosShift(null);
      })
      .finally(() => {
        if (isMounted) setIsShiftStatusLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [activeBranch.id]);

  const filteredProducts = posProducts;

  const resolveScannedProductCode = async (
    code: string,
  ): Promise<PosProductLookupResult> => {
    const matches = await searchAdminProducts({
      search: code,
      limit: 3,
      purpose: 'any',
      posPricing:modeVerified&&!salesOnly,
    });
    matches.forEach((product) => knownProductsRef.current.set(product.id, product));
    return resolvePosProductCode(matches, code);
  };

  const restoreSearchFocus=(source:PosAdditionSource)=>{
    if(shouldRestorePosSearchFocus(source,{coarse:window.matchMedia('(pointer: coarse)').matches,
      touchPoints:navigator.maxTouchPoints??0,width:window.innerWidth}))searchInputRef.current?.focus({preventScroll: true});
    else searchInputRef.current?.blur();
  };
  const addToCart = (prod: Product,preferred:PosSingleProductMode='legacy_single_sku_parcel',source:PosAdditionSource='pointer') => {
    const productSaleMode=posSaleModeForProduct(prod,preferred);
    if(!salesOnly&&prod.parcelSaleEnabled===false&&productSaleMode!=='base_unit'){
      setToast('بيع الطرد موقوف مؤقتاً لهذا الصنف.','error');return;
    }
    if(productSaleMode!=='base_unit'&&unsafeLiteParcelPrice(salesOnly,prod.unitsPerSalePackage??1,prod.salePackagePrice,prod.retailPrice)){setToast(PARCEL_DEFINITION_MESSAGE,'error');return;}
    if (isSubmitting || preparingSale || !modeVerified || recoveryBlocked || !warehouseId) {setToast('حدد المستودع واسترجع أي محاولة معلقة قبل البيع.', 'error'); return;}
    if (cartItems.length && cartWarehouseRef.current !== warehouseId) {setToast('تغير مستودع البيع؛ أفرغ السلة ثم أعد تركيبها.', 'error'); return;}
    cartWarehouseRef.current = warehouseId;
    knownProductsRef.current.set(prod.id, prod);
    const unitsPerSalePackage = productSaleMode === 'base_unit' ? 1 : Math.max(
      1,
      Math.floor(prod.unitsPerSalePackage || 1)
    );
    const availableSalePackages = calculateAvailableSalePackages(
      posWarehouseAvailable(prod, warehouseId),
      unitsPerSalePackage
    );
    const existingIndex = cartItems.findIndex((item) => item.productId === prod.id && item.v2Line.commercial_line_kind === productSaleMode);
    const currentQuantity =
      existingIndex >= 0 ? cartItems[existingIndex].quantity : 0;
    if (!salesOnly && !canSetPosQuantity(currentQuantity + 1, availableSalePackages)) {
      setToast(posStockShortageCopy(prod.nameAr,productSaleMode==='base_unit'?singleSaleUnitLabel(prod.unit,true):packageSaleUnitLabel(prod.salePackage,prod.purchasePackage,true,prod.unit),availableSalePackages,currentQuantity+1), 'error');
      return;
    }

    if (existingIndex >= 0) {
      const updated = cartItems.map(item => ({...item}));
      updated[existingIndex].quantity += 1;
      updated[existingIndex].baseQuantity = updated[existingIndex].quantity * unitsPerSalePackage;
      updated[existingIndex].totalPrice = updated[existingIndex].quantity * updated[existingIndex].unitPrice;
      if (!cartFits(updated)) {setToast(stockRejectionCopy(updated), 'error'); return;}
      setCartItems(updated);
    } else {
      const unitPrice = productSaleMode === 'base_unit' ? prod.retailPrice : prod.salePackagePrice;
      if (typeof unitPrice !== 'number' || !Number.isFinite(unitPrice) || unitPrice < 0) {setToast('سعر البيع غير متوفر.', 'error'); return;}
      const newItem: PosCartItem = {
        v2Line: productSaleMode === 'base_unit' ? {commercial_line_kind: productSaleMode, product_id: prod.id, base_quantity: 1}
          : {commercial_line_kind: productSaleMode, product_id: prod.id, parcel_quantity: 1, units_per_parcel: unitsPerSalePackage},
        id: `cart-${Date.now()}-${Math.random()}`,
        productId: prod.id,
        productName: prod.nameAr,
        productImage: prod.imageUrl,
        sku: prod.sku,
        unit: productSaleMode === 'base_unit' || salesOnly ? prod.unit : 'طرد',
        unitPrice,
        costPrice: salesOnly ? null : prod.costPrice,
        ...(salesOnly?{accountingTracked:false}:{}),
        quantity: 1,
        baseQuantity: unitsPerSalePackage,
        unitsPerSalePackage,
        salePackage: prod.salePackage || 'طرد',
        discount: 0,
        totalPrice: unitPrice,
      };
      if (!cartFits([...cartItems, newItem])) {setToast(stockRejectionCopy([...cartItems,newItem]), 'error'); return;}
      setCartItems([...cartItems, newItem]);
    }
    restoreSearchFocus(source);
  };

  const updateQuantity = (itemId: string, delta: number) => {
    if (isSubmitting || preparingSale || !modeVerified || recoveryBlocked) return;
    const updated = cartItems
      .map((item) => {
        if (item.id === itemId) {
          const newQty = item.quantity + delta;
          if (newQty <= 0) return null;
          if (item.v2Line.commercial_line_kind === 'configurable_parcel') return item;
          const product = knownProductsRef.current.get(item.productId);
          const availableSalePackages = product
            ? calculateAvailableSalePackages(
                posWarehouseAvailable(product, warehouseId),
                item.unitsPerSalePackage || 1
              )
            : 0;
          if (
            !salesOnly && product &&
            !canSetPosQuantity(newQty, availableSalePackages)
          ) {
            setToast(
              posStockShortageCopy(product.nameAr,item.v2Line.commercial_line_kind==='base_unit'?singleSaleUnitLabel(product.unit,true):packageSaleUnitLabel(product.salePackage,product.purchasePackage,true,product.unit),availableSalePackages,newQty),
              'error'
            );
            return item;
          }
          return {
            ...item,
            quantity: newQty,
            baseQuantity:
              newQty * (item.unitsPerSalePackage || 1),
            totalPrice: newQty * item.unitPrice,
          };
        }
        return item;
      })
      .filter(Boolean) as PosCartItem[];

    if (!cartFits(updated)) {setToast(stockRejectionCopy(updated), 'error'); return;}
    setCartItems(updated);
  };

  const addParcel = async (line: PosV2ConfigurableParcelLine) => {
    if (!parcelOption || recoveryBlocked || isSubmitting || preparingSale || !modeVerified) return;
    const option = parcelOption;
    if(salesOnly){
      const captured=parcelAddContext.current;
      try{
        const fresh=await fetchAdminProductById(option.familyProductId);
        const current=parcelAddContext.current;
        if(current.cartItems!==captured.cartItems||current.warehouseId!==captured.warehouseId||current.parcelOption!==option||current.editingParcelId!==captured.editingParcelId||!current.salesOnly||!current.modeVerified||current.recoveryBlocked||current.isSubmitting||current.preparingSale){setToast('تغيرت حالة البيع؛ أعد فتح الطرد.','error');return;}
        if(!fresh||fresh.unitsPerSalePackage!==option.unitsPerParcel||unsafeLiteParcelPrice(true,option.unitsPerParcel,option.parcelPriceInMinorUnits/1000,fresh.retailPrice)){
          setToast(PARCEL_DEFINITION_MESSAGE,'error');return;
        }
      }catch{setToast('تعذر التحقق من تعريف الطرد؛ أعد تحميله.','error');return;}
    }
    const item: PosCartItem = {id: crypto.randomUUID(), productId: option.familyProductId,
      productName: option.nameAr + ' — ' + line.parcel_instances[0].components.map(c =>
        `${option.components.find(p => p.productId === c.product_id)?.flavorNameAr || option.components.find(p => p.productId === c.product_id)?.nameAr}: ${c.base_quantity}`).join('، '),
      productImage: '', sku: '', unit: 'طرد مرن', unitPrice: option.parcelPriceInMinorUnits / 1000,
      costPrice: salesOnly ? null : 0, ...(salesOnly?{accountingTracked:false}:{}), quantity: 1, baseQuantity: option.unitsPerParcel, unitsPerSalePackage: option.unitsPerParcel,
      salePackage: 'طرد مرن', discount: 0, totalPrice: option.parcelPriceInMinorUnits / 1000, v2Line: line};
    if (cartItems.length && cartWarehouseRef.current !== warehouseId) {setToast('تغير مستودع البيع؛ أعد تركيب السلة.', 'error'); return;}
    const next = editingParcelId ? cartItems.map(c => c.id === editingParcelId ? {...item, id: c.id} : c) : [...cartItems, item];
    if (!cartFits(next)) {setToast(stockRejectionCopy(next), 'error'); return;}
    cartWarehouseRef.current = warehouseId;
    setCartItems(next); setParcelOption(null); setEditingParcelId(null); restoreSearchFocus('pointer');
  };

  const posSummary = calculatePosSummary(
    cartItems,
    discountAmount,
    cashReceived
  );
  const subtotal = posSummary.subtotal;
  const totalAmount = posSummary.total;
  const changeDue = posSummary.changeDue;

  const handleCompleteSale = async () => {
    if (isSubmitting || preparingSaleRef.current || !modeVerified || recoveryBlocked || !warehouseId) return;
    if (cartItems.length === 0) return;
    const methodConflict=posCartSaleMethodConflict(cartItems,knownProductsRef.current);
    if(methodConflict){setToast(methodConflict,'error');return;}
    if (cartWarehouseRef.current !== warehouseId || !cartFits(cartItems)) {setToast(stockRejectionCopy(cartItems), 'error'); return;}

    if (!openPosShift) {
      setToast('افتح وردية الصندوق أولاً قبل إتمام البيع المباشر.', 'error');
      return;
    }

    if (discountAmount > subtotal) {
      setToast('خصم الفاتورة لا يمكن أن يتجاوز مجموع الأصناف.', 'error');
      return;
    }
    if (
      paymentMethod === 'cash' &&
      cashReceived > 0 &&
      cashReceived < totalAmount
    ) {
      setToast('المبلغ المستلم أقل من إجمالي الفاتورة.', 'error');
      return;
    }
    if (paymentMethod === 'debt' && !selectedCustomerId) {
      setToast(
        'البيع الآجل يتطلب اختيار عميل مسجل حتى يُحفظ الدين على حسابه.',
        'error'
      );
      return;
    }

    const selectedCustomer = posCustomers.find(
      (customer) => customer.id === selectedCustomerId
    );
    let resolvedMethod=paymentMethod;
    let initialPayment:CreatePosSaleV2Input['initialPayment'];
    if(paymentMethod==='debt'){
      try{
        const paid=initialPaymentText216(initialPaidText);
        // Preserve existing fully-discounted/zero-total debt sales. They do
        // not enter the positive partial-payment contract.
        if(jodToMinorUnits(totalAmount)>0){
          const split=partialPayment216(jodToMinorUnits(totalAmount),paid,initialPaidMethod,selectedCustomer?.id??null);
          resolvedMethod=split.paymentMethod;
          if(split.initialPaymentMethod)initialPayment={amountInMinorUnits:split.paidInMinorUnits,method:split.initialPaymentMethod,referenceNumber:initialPaidReference.trim()||undefined};
        }else if(paid!==0)throw new Error('لا يمكن تسجيل دفعة لفاتورة صافيها صفر.');
      }catch(cause){setToast(operatorErrorMessage('partial',cause),'error');return;}
    }
    const request: CreatePosSaleV2Input = {warehouseId, branchId: activeBranch.id,
      customerId: selectedCustomer?.id, customerName: selectedCustomer?.name || 'زبون نقدي', paymentMethod:resolvedMethod,
      lines: posCartLines(cartItems), discountInMinorUnits: jodToMinorUnits(discountAmount),
      amountReceivedInMinorUnits: jodToMinorUnits(resolvedMethod === 'debt' ? 0
        : paymentMethod === 'debt' ? totalAmount : resolvedMethod === 'cash' ? cashReceived || totalAmount : totalAmount),
      ...(initialPayment?{initialPayment}:{}),...(salesOnly?{accountingMode:'sales-only' as const}:{}),idempotencyKey: crypto.randomUUID()};
    if(salesOnly){
      preparingSaleRef.current=true;setPreparingSale(true);
      try{
        const [availability,shortages]=await Promise.all([readPosAvailability(request.lines),fetchOptionalQuantityShortages(request.lines)]);
        const unavailable=availability.filter(p=>!p.effectiveAvailable);
        if(unavailable.length||shortages.length){
          const names=unavailable.map(p=>knownProductsRef.current.get(p.productId)?.nameAr
            ||parcelOptions.flatMap(o=>[{productId:o.familyProductId,nameAr:o.nameAr},...o.components]).find(c=>c.productId===p.productId)?.nameAr||'صنف في السلة');
          setUnavailableSale({request,ids:[...new Set([...unavailable.map(p=>p.productId),...shortages.map(p=>p.productId)])],names,shortages});return;
        }
        await executeSale('START_NEW',request);
      }catch{setToast('تعذر التحقق من التوفر ووضع التشغيل؛ لم نرسل بيعاً. أعد المحاولة بعد التحقق من الاتصال.','error');}
      finally{preparingSaleRef.current=false;setPreparingSale(false);}
      return;
    }
    preparingSaleRef.current=true;setPreparingSale(true);
    try{
      if(resolvedMethod==='debt'&&selectedCustomer){
        const current=await fetchPosCustomersFromSupabase({page:1,pageSize:25,search:selectedCustomer.id});
        if(!current.customers.some(customer=>customer.id===selectedCustomer.id)){
          setToast('هذا العميل محذوف أو موقوف. اختر عميلاً آخر أو غيّر طريقة الدفع.','error');return;
        }
      }
      const changes=await readChangedCartPrices(cartItems,await loadParcelPrices(cartItems));
      if(changes.length){
        const prices=new Map(changes.map(change=>[change.itemId,change.unitPrice]));
        setCartItems(current=>current.map(item=>{
          const unitPrice=prices.get(item.id);
          return unitPrice===undefined?item:{...item,unitPrice,totalPrice:unitPrice*item.quantity};
        }));
        setToast(`تغيّر السعر: ${changes.map(change=>`${change.name} من ${change.previousPrice.toFixed(3)} إلى ${change.unitPrice.toFixed(3)}`).join('، ')}. راجع الإجمالي ثم أكّد البيع.`,'error');
        return;
      }
      await executeSale('START_NEW', request);
    }catch{setToast('تعذر التحقق من الأسعار الحالية؛ لم نرسل البيع. تحقق من الاتصال وحاول مجدداً.','error');}
    finally{preparingSaleRef.current=false;setPreparingSale(false);}
  };
  const loadParcelPrices=async(items:PosCartItem[]):Promise<ReadonlyMap<string,number>>=>{
    if(!supabase||!items.some(item=>item.v2Line.commercial_line_kind==='configurable_parcel'))return new Map();
    const {data,error}=await readFullParcelOptions(supabase,{p_warehouse_id:warehouseId});
    if(error||!Array.isArray(data?.options))throw new Error('POS_PARCEL_OPTIONS_UNAVAILABLE');
    return new Map((data.options as PosParcelOption[]).map(option=>[option.parcelConfigurationId,option.parcelPriceInMinorUnits]));
  };

  const modeRef=useRef({operatingMode,modeVerified});modeRef.current={operatingMode,modeVerified};
  const executeSale = async (intent: 'START_NEW' | 'RECOVER_EXISTING', request?: CreatePosSaleV2Input) => {
    if (!supabase || isSubmitting) return;
    if(intent==='START_NEW'&&(!modeRef.current.modeVerified||(request?.accountingMode??'full')!==modeRef.current.operatingMode)){
      setToast('تغير وضع التشغيل؛ السلة محفوظة. تحقق من الوضع قبل بدء البيع.','error');return;
    }
    setIsSubmitting(true);
    try {
      const result = await runPosV2Attempt(supabase, currentUser.id, intent, request);
      if (result.ok === false) {setToast(result.status === 'unknown' ? operatorErrorMessage('saleUnknown') : operatorPosRejectionMessage(result.errorIdentity), 'error'); return;}
      const meta = await supabase.from('orders').select('created_at,order_items(id,base_unit_name_snapshot)').eq('id', result.data.orderId).single();
      const invoice = posV2Invoice(result.data, currentUser, typeof meta.data?.created_at === 'string' ? meta.data.created_at : '',receiptBaseUnitNames(meta.data));
      try {invoice.publicReceiptUrl = await getOrCreatePublicPosReceiptUrlFromSupabase(result.data.orderId);} catch {/* Committed sale is still recoverable. */}
      setLastInvoice(invoice); setShowReceiptModal(true); setCartItems([]); setDiscountAmount(0);
      setCashReceived(0); setSelectedCustomerId(''); setPaymentMethod('cash');
      setInitialPaidText('');setInitialPaidMethod('cash');setInitialPaidReference('');
      await Promise.allSettled([refreshProductsFromSupabase(), refreshOrdersFromSupabase(),
        ...(result.data.accountingTracked===false?[]:[refreshInventoryMovementsFromSupabase(), refreshStockNotificationsFromSupabase()])]);
      setToast(`تم حفظ البيع: ${result.data.orderNumber}`);
    } catch {setToast(operatorErrorMessage('saleUnknown'), 'error');}
    finally {setIsSubmitting(false); refreshRecovery();}
  };

  const handleCustomerCreated = (customer: CreatedCustomer) => {
    setPosCustomers((currentCustomers) => [
      ...currentCustomers.filter((item) => item.id !== customer.id),
      customer,
    ].sort((first, second) => first.name.localeCompare(second.name, 'ar')));
    setPosCustomerTotal((currentTotal) => currentTotal + 1);
    setSelectedCustomerId(customer.id);
  };

  const loadMorePosCustomers = async () => {
    if (!posCustomersHaveMore || isPosCustomersLoading) return;
    setIsPosCustomersLoading(true);
    try {
      const result = await fetchPosCustomersFromSupabase({
        page: posCustomerPage + 1,
        pageSize: 25,
        search: customerSearch,
      });
      setPosCustomers((currentCustomers) => {
        const existingIds = new Set(
          currentCustomers.map((customer) => customer.id)
        );
        return [
          ...currentCustomers,
          ...result.customers.filter(
            (customer) => !existingIds.has(customer.id)
          ),
        ];
      });
      setPosCustomerPage(result.page);
      setPosCustomerTotal(result.totalCount);
      setPosCustomersHaveMore(result.hasMore);
    } catch (error) {
      console.error('Unable to load more POS customers:', error);
      setToast('تعذر تحميل المزيد من العملاء.', 'error');
    } finally {
      setIsPosCustomersLoading(false);
    }
  };

  const selectedPosCustomer = posCustomers.find(
    (customer) => customer.id === selectedCustomerId
  );
  const receiptBranch = lastInvoice ? branches.find(branch => branch.id === lastInvoice.branchId) : undefined;


  const ensurePublicReceiptUrl = async () => {
    if (!lastInvoice) throw new Error('لا توجد فاتورة لإنشاء الرابط.');
    if (lastInvoice.publicReceiptUrl) return lastInvoice.publicReceiptUrl;

    const publicReceiptUrl =
      await getOrCreatePublicPosReceiptUrlFromSupabase(lastInvoice.id);
    setLastInvoice((current) =>
      current ? { ...current, publicReceiptUrl } : current
    );
    return publicReceiptUrl;
  };

  const handleShareReceipt = async () => {
    if (!lastInvoice) return;

    let publicReceiptUrl: string;
    try {
      publicReceiptUrl = await ensurePublicReceiptUrl();
    } catch {
      setToast(
        operatorErrorMessage('receipt'),
        'error'
      );
      return;
    }

    const text = buildReceiptShareText({actualUnitNames:salesOnly,
      businessName: 'النواصرة لتجارة الجملة والمواد الغذائية',
      branchName: receiptBranch?.name || lastInvoice.branchId,
      invoiceNumber: lastInvoice.invoiceNumber,
      customerName: lastInvoice.customerName,
      createdAt: lastInvoice.createdAt,
      items: lastInvoice.items,
      subtotal: lastInvoice.subtotal,
      discount: lastInvoice.discount,
      totalAmount: lastInvoice.totalAmount,
      paymentMethod: lastInvoice.paymentMethod,
      paidAmount: lastInvoice.paidAmount,
      initialPaymentMethod:lastInvoice.initialPaymentMethod,
      remainingAmount: lastInvoice.remainingAmount,
      changeDue: lastInvoice.changeDue,
      publicReceiptUrl,
    });

    try {
      if (navigator.share) {
        await navigator.share({
          title: `إيصال ${lastInvoice.invoiceNumber}`,
          text,
          url: publicReceiptUrl,
        });
        return;
      }

      window.open(
        `https://api.whatsapp.com/send/?text=${encodeURIComponent(text)}&type=custom_url&app_absent=0`,
        '_blank',
        'noopener,noreferrer'
      );
    } catch (shareError) {
      if (shareError instanceof DOMException && shareError.name === 'AbortError') {
        return;
      }
      setToast('تعذرت مشاركة الإيصال على هذا الجهاز.', 'error');
    }
  };

  const handleCopyReceiptLink = async () => {
    try {
      const publicReceiptUrl = await ensurePublicReceiptUrl();
      await navigator.clipboard.writeText(publicReceiptUrl);
      setToast('تم نسخ رابط الإيصال الإلكتروني.', 'success');
    } catch {
      setToast(
        operatorErrorMessage('receipt'),
        'error'
      );
    }
  };


  const cartMethodConflict=recoveryBlocked?null:posCartSaleMethodConflict(cartItems,knownProductsRef.current);
  const cartBaseUnitTotals=Array.from(cartItems.reduce((totals,item)=>{
    const name=singleSaleUnitLabel(knownProductsRef.current.get(item.productId)?.unit??(item.v2Line.commercial_line_kind==='base_unit'?item.unit:undefined),true);
    totals.set(name,(totals.get(name)??0)+item.baseQuantity);
    return totals;
  },new Map<string,number>()));
  let initialPaidIssue:string|null=null;let initialDue:number|null=null;
  let displayedPaid:number|null=null;
  if(paymentMethod==='debt')try{
    const paid=initialPaymentText216(initialPaidText),due=jodToMinorUnits(totalAmount)-paid;
    if(due<0)throw new Error('المدفوع الآن أكبر من صافي الفاتورة.');initialDue=due/1000;
    displayedPaid=paid/1000;
  }catch(cause){initialPaidIssue=operatorErrorMessage('partial',cause);}
  const paymentControl = <fieldset disabled={isSubmitting||recoveryBlocked}><SegmentedControl touchSize label="طريقة الدفع" value={paymentMethod}
 options={[{value: 'cash' as PaymentMethod, label: 'كاش'}, {value: 'cliq' as PaymentMethod, label: 'CliQ'}, {value: 'debt' as PaymentMethod, label: 'دين / دفع جزئي'}]}
 onChange={value => {setPaymentMethod(value);if(value==='debt')setIsCartOpen(true);}} /></fieldset>;
  const completeSaleButton = (            <UiButton data-testid="pos-complete-sale" variant="accent" size="large"
              onClick={() =>
                openPosShift
                  ? void handleCompleteSale()
                  : setActiveTab('shifts')
              }
              disabled={
                cartItems.length === 0 ||
                isSubmitting || preparingSale || !modeVerified ||
                recoveryBlocked || !warehouseId ||
                isShiftStatusLoading
              }
              className="w-full min-w-0 whitespace-nowrap px-2 text-xs sm:text-sm"
            >
              {isSubmitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Receipt className="w-4 h-4" />
              )}
              <span>
                {isSubmitting
                  ? 'جاري حفظ البيع...'
                  : openPosShift
                  ? 'إتمام البيع · ' + totalAmount.toFixed(3)
                  : 'فتح وردية للمتابعة'}
              </span>
            </UiButton>
);
  const cartTotals = <div className="flex flex-wrap items-center justify-between gap-2">
    <span className="text-xs text-nw-muted">{formatItemCount(cartItems.length)} · <bdi dir="ltr">{cartItems.reduce((sum, item) => sum + item.quantity, 0)}</bdi> وحدات بيع</span>
    <span data-testid="pos-cart-base-units" className="text-xs text-nw-muted">{cartBaseUnitTotals.length?cartBaseUnitTotals.map(([name,quantity],index)=><React.Fragment key={name}>{index>0?'، ':''}<bdi dir="ltr">{quantity}</bdi> {name}</React.Fragment>):'0 باكيت'}</span>
    {paymentMethod==='debt' && cartItems.length>0 && <div className="nw-pos-payment-summary sm:hidden" aria-live="polite">
      <div>الفاتورة<strong><MoneyText amount={totalAmount}/></strong></div>
      <div>المقبوض<strong>{displayedPaid===null?'—':<MoneyText amount={displayedPaid}/>}</strong></div>
      <div>الباقي ديناً<strong>{initialDue===null?'—':<MoneyText amount={initialDue}/>}</strong></div>
    </div>}
    <strong className={'w-full text-2xl '+(paymentMethod==='debt' && cartItems.length>0?'hidden sm:block':'')}><MoneyText amount={totalAmount} currency /></strong>
  </div>;

  return (
    <div dir="rtl" data-testid="pos-workbench" className="min-w-0 bg-nw-bg text-nw-text">
      <PageHeader title="نقطة البيع" actions={<>
        <StatusBadge tone={isShiftStatusLoading ? 'mute' : openPosShift ? 'ok' : 'warn'}>
          {isShiftStatusLoading ? 'جاري التحقق من الوردية' : openPosShift ? 'الوردية مفتوحة' : 'لا توجد وردية مفتوحة'} · {currentUser.name}
        </StatusBadge>
      </>} />
      <div className="space-y-4 p-4 pb-64 sm:p-6 sm:pb-64 lg:pb-6">
        {!isShiftStatusLoading && !openPosShift && <Card role="status" className="flex flex-wrap items-center justify-between gap-3">
          <div><strong className="block text-sm text-nw-warn">البيع المباشر متوقف مؤقتًا</strong><p className="m-0 text-sm text-nw-muted">افتح وردية الصندوق حتى تُربط الفاتورة والحسابات بها تلقائيًا.</p></div>
          <UiButton onClick={() => setActiveTab('shifts')}>فتح وردية</UiButton>
        </Card>}
              {recoveryStatus && recoveryStatus !== 'DEFINITIVELY_REJECTED' && <div className="rounded-xl border border-nw-warn p-3 text-xs" role="status">
        <p>{recoveryStatus === 'CANCELLED_UNCOMMITTED' ? 'ألغيت المحاولة بعد إثبات الخادم عدم تسجيلها. يمكنك بدء بيع جديد.'
          : recoveryBlocked ? operatorErrorMessage('saleUnknown') : 'آخر بيع محفوظ؛ يمكنك استرجاع إيصال العملية نفسها.'}</p>
        {recoveryStatus !== 'CANCELLED_UNCOMMITTED' &&
        <button type="button" disabled={isSubmitting} className="mt-2 min-h-11 rounded-lg bg-nw-warn-bg p-2"
          onClick={() => void executeSale('RECOVER_EXISTING')}>استرجاع محاولة البيع</button>}
        {recoveryBlocked && <button type="button" disabled={isSubmitting || !supabase}
          className="m-2 min-h-11 rounded-lg border border-nw-warn p-2" onClick={async () => {
            if (!supabase) return; setIsSubmitting(true);
            try {setAbsenceState(await inspectOrCancelPosV2Attempt(supabase,currentUser.id));}
            catch {setToast(operatorErrorMessage('inspect'), 'error');}
            finally {setIsSubmitting(false);}
          }}>التحقق من حالة المحاولة</button>}
        {absenceState === 'EXISTS' && <p>العملية مسجلة. استرجاع المحاولة هو الطريق الوحيد.</p>}
        {recoveryBlocked && (absenceState === 'ABSENT' || absenceState === 'CANCELLED_UNCOMMITTED') && <div>
          <p>الخادم لا يجد بيعاً مسجلاً لهذه المحاولة. سيعيد التحقق عند الإلغاء.</p>
          <label className="flex items-center gap-2 p-2"><input type="checkbox" checked={cancelConfirmed}
            disabled={isSubmitting} onChange={e => setCancelConfirmed(e.target.checked)}/>
            أؤكد إلغاء هذه المحاولة غير المسجلة وبدء بيع جديد</label>
          <button type="button" disabled={!cancelConfirmed || isSubmitting || !supabase}
            className="min-h-11 rounded-lg bg-nw-warn-bg text-nw-warn p-2 disabled:opacity-50" onClick={async () => {
              if (!supabase || !cancelConfirmed) return; setIsSubmitting(true);
              try {
                const outcome = await inspectOrCancelPosV2Attempt(supabase,currentUser.id,true);
                if (outcome === 'EXISTS') {setAbsenceState(outcome); return;}
                if (outcome !== 'CANCELLED_UNCOMMITTED') throw new Error('تعذر إثبات الإلغاء؛ السجل محفوظ.');
                refreshRecovery(); setToast('ألغيت المحاولة غير المسجلة؛ يمكنك بدء بيع جديد.', 'success');
              } catch {setToast(operatorErrorMessage('cancel'), 'error');}
              finally {setIsSubmitting(false);}
            }}>إلغاء المحاولة غير المسجلة</button>
        </div>}
      </div>}

        <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
          <section className="nw-pos-picker min-w-0 space-y-4" aria-label="منتجات نقطة البيع">
            <div className="flex min-w-0 items-center gap-2">
              <SearchField emphasis ref={searchInputRef} label="البحث في منتجات نقطة البيع"
                placeholder="ابحث باسم المنتج أو الباركود أو رمز الصنف..." value={searchQuery}
                onKeyDown={event=>{
                  if(event.key!=='Enter'||event.nativeEvent.isComposing)return;
                  event.preventDefault();
                  const lookup=resolvePosProductCode(filteredProducts,searchQuery);
                  if(lookup.status==='found'){addToCart(lookup.product,'legacy_single_sku_parcel','search');setSearchQuery('');}
                  else setToast('انتظر ظهور الصنف المطابق للباركود أو رمز الصنف، أو اختره من البطاقات.','info');
                }}
                onChange={(e) => setSearchQuery(e.target.value)} className="min-w-0 flex-1" />
              <UiButton aria-label="مسح بالباركود (الكاميرا)" onClick={() => setIsBarcodeScannerOpen(true)} className="shrink-0 px-3">
                <Camera className="h-5 w-5" /><span className="hidden sm:inline">مسح الباركود</span>
              </UiButton>
            </div>
            <FilterChips touchSize label="أقسام المنتجات" value={selectedCategory} onChange={value => setSelectedCategory(value)}
              options={[{value: 'all',label: 'جميع الأقسام'},...categories.map(category=>({value:category.id,label:category.nameAr}))]} />
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <label htmlFor="pos-warehouse">مستودع البيع</label>
              <WarehouseChoice options={branchWarehouses} value={warehouseId}>
              <select id="pos-warehouse" value={warehouseId} disabled={cartItems.length > 0 || isSubmitting || recoveryBlocked}
                onChange={e => setSelectedWarehouseId(e.target.value)} className="min-h-11 max-w-full rounded-xl border border-nw-border bg-nw-surface px-3 text-nw-text">
                <option value="">اختر المستودع</option>
                {branchWarehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
              </WarehouseChoice>
            </div>
            <div data-testid="pos-product-list" className="grid min-w-0 gap-3 lg:grid-cols-[repeat(auto-fill,minmax(240px,1fr))]">
              {productsError&&<Card role="alert" className="col-span-full text-nw-bad">{productsError}</Card>}
              {isProductsLoading&&filteredProducts.length===0&&!productsError&&<Card role="status" className="col-span-full text-nw-muted"><Loader2 className="h-5 w-5 animate-spin"/>جارٍ تحميل المنتجات…</Card>}
              {!isProductsLoading&&filteredProducts.length===0&&!productsError&&<Card className="col-span-full text-nw-muted">لا توجد منتجات مطابقة.</Card>}
              {filteredProducts.map(prod=>{
                const own=cartItems.filter(item=>item.productId===prod.id);
                return <PosProductCard key={prod.id} product={prod} stock={posWarehouseAvailable(prod,warehouseId)} quantityTracked={!salesOnly} manualAvailable={manualAvailability[prod.id]}
                  parcelQuantity={own.find(i=>i.v2Line.commercial_line_kind==='legacy_single_sku_parcel')?.quantity??0}
                  unitQuantity={own.find(i=>i.v2Line.commercial_line_kind==='base_unit')?.quantity??0}
                  disabled={isSubmitting||preparingSale||!modeVerified||recoveryBlocked||!warehouseId} onAdd={mode=>addToCart(prod,mode)}
                  onReduce={mode=>{const item=own.find(i=>i.v2Line.commercial_line_kind===mode);if(item)updateQuantity(item.id,-1);}}/>;
              })}
            </div>
            {parcelOptions.length>0&&<section aria-label="الطرود المشكّلة المتاحة" className="mt-3 grid min-w-0 gap-3 lg:grid-cols-[repeat(auto-fill,minmax(240px,1fr))]">
              {parcelOptions.filter(option=>!searchQuery.trim()||option.nameAr.includes(searchQuery.trim())).map(option=><article key={option.parcelConfigurationId} className="space-y-2 rounded-2xl border border-nw-border bg-nw-surface p-3">
                <h3 className="font-bold">{option.nameAr}</h3>
                <UiButton disabled={isSubmitting||preparingSale||!modeVerified||recoveryBlocked||!warehouseId} onClick={()=>{setEditingParcelId(null);setParcelOption(option);}} aria-label={'تركيب طرد: '+option.nameAr} className="w-full justify-start">+ طرد مشكّل <MoneyText amount={option.parcelPriceInMinorUnits/1000}/></UiButton>
                <p className="text-xs text-nw-muted">في السلة: <bdi dir="ltr">{cartItems.filter(i=>i.v2Line.commercial_line_kind==='configurable_parcel'&&i.v2Line.family_product_id===option.familyProductId).reduce((sum,i)=>sum+i.quantity,0)}</bdi> طرد مشكّل</p>
              </article>)}
            </section>}
          </section>
          <ResponsiveCartPanel open={isCartOpen} onClose={() => setIsCartOpen(false)} busy={isSubmitting}
            title={'السلة (' + cartItems.length + ')'}
            action={cartItems.length > 0 && <UiButton variant="danger" disabled={isSubmitting || recoveryBlocked} onClick={() => setCartItems([])} className="px-2 text-xs"><Trash2 className="h-4 w-4" />إفراغ السلة</UiButton>}
            footer={<>{cartTotals}{paymentControl}{completeSaleButton}</>}>
            {cartMethodConflict&&<p role="alert" className="rounded-lg bg-nw-bad-bg p-3 text-sm text-nw-bad">{cartMethodConflict}</p>}
          {/* Customer picker — owner UX batch F: one field, the search opens on demand. */}
          <div data-testid="pos-customer-picker" className="space-y-2 rounded-2xl border border-nw-border bg-nw-bg/35 p-3">
            <div className="flex items-center gap-2">
              <select aria-label="اختيار العميل"
                value={selectedCustomerId}
                onChange={(e) => setSelectedCustomerId(e.target.value)}
                className="min-h-11 min-w-0 flex-1 rounded-xl border border-nw-border bg-nw-surface-2 px-3 py-2 text-sm text-nw-text focus:border-nw-ok focus:outline-none"
              >
                <option value="">زبون نقدي</option>
                {posCustomers.map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {customer.name}
                    {customer.phone ? ` — ${customer.phone}` : ''}
                  </option>
                ))}
              </select>
              <button type="button" aria-label="بحث عن زبون" aria-expanded={isCustomerSearchOpen}
                onClick={() => setIsCustomerSearchOpen((open) => !open)}
                className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl border border-nw-border bg-nw-surface-2 text-nw-text">
                <Search className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setIsAddCustomerOpen(true)}
                className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-nw-ok/30 bg-nw-ok-bg/10 px-2.5 py-1.5 text-xs font-bold text-nw-ok transition hover:bg-nw-ok-bg/20"
              >
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                زبون جديد
              </button>
            </div>
            {isCustomerSearchOpen && <div className="space-y-2">
              <input
                type="search"
                value={customerSearch}
                onChange={(event) => setCustomerSearch(event.target.value)}
                placeholder="اسم الزبون أو هاتفه"
                aria-label="البحث عن عميل للبيع"
                className="min-h-11 w-full rounded-xl border border-nw-border bg-nw-surface-2 px-3 py-2 text-sm text-nw-text placeholder:text-nw-muted focus:border-nw-ok focus:outline-none"
              />
              {(isPosCustomersLoading || posCustomersHaveMore) && <div className="flex items-center justify-between gap-2 text-xs text-nw-muted">
                <span>{isPosCustomersLoading ? 'جاري البحث...' : `${posCustomerTotal} زبون`}</span>
                {posCustomersHaveMore && (
                  <button
                    type="button"
                    onClick={loadMorePosCustomers}
                    disabled={isPosCustomersLoading}
                    className="min-h-11 rounded-lg border border-nw-border bg-nw-surface-2 px-2 py-1 font-bold text-nw-text disabled:opacity-60"
                  >
                    تحميل المزيد
                  </button>
                )}
              </div>}
            </div>}
            {selectedPosCustomer && <div data-testid="pos-customer-debt" className={
              selectedPosCustomer.currentBalance !== undefined && selectedPosCustomer.creditLimit !== undefined
                && selectedPosCustomer.creditLimit > 0 && selectedPosCustomer.currentBalance > selectedPosCustomer.creditLimit
                ? 'flex flex-wrap items-center gap-2 text-xs text-nw-warn' : 'flex flex-wrap items-center gap-2 text-xs text-nw-muted'}>
              <span>{selectedPosCustomer.name}</span>
              {selectedPosCustomer.currentBalance !== undefined && Number.isFinite(selectedPosCustomer.currentBalance)
                ? <span>عليه <MoneyText amount={selectedPosCustomer.currentBalance} /></span> : <span>الدين غير متاح</span>}
              {selectedPosCustomer.creditLimit !== undefined && Number.isFinite(selectedPosCustomer.creditLimit) && selectedPosCustomer.creditLimit > 0 && <>
                <span>حد الدين <MoneyText amount={selectedPosCustomer.creditLimit} /></span>
                {selectedPosCustomer.currentBalance !== undefined && selectedPosCustomer.currentBalance > selectedPosCustomer.creditLimit && <span>تجاوز الحد</span>}
              </>}
            </div>}
            {selectedPosCustomer&&canReceiveCheque&&<UiButton disabled={isSubmitting||recoveryBlocked} onClick={()=>setIsChequeOpen(true)}>استلام شيك من العميل</UiButton>}
            {paymentMethod === 'debt' && !selectedCustomerId && (
              <p className="flex items-start gap-1.5 text-xs leading-5 text-nw-warn">
                <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                البيع بالدين يحتاج اختيار زبون.
              </p>
            )}
          </div>


                    {cartItems.length === 0 ? (
          <div className="py-6 text-center text-nw-muted text-xs">
            اختر وحدة البيع من بطاقة الصنف أعلاه لإضافته إلى الفاتورة
          </div>
        ) : (
          <div className="space-y-3">
            {cartItems.map((item) => {
              const kind=item.v2Line.commercial_line_kind;
              const unitLabel=kind==='base_unit'?singleSaleUnitLabel(item.unit,true):kind==='legacy_single_sku_parcel'?packageSaleUnitLabel(item.salePackage,undefined,true,knownProductsRef.current.get(item.productId)?.unit):'طرد مشكّل';
              return <div key={item.id} data-pos-cart-line className="flex flex-wrap items-center justify-between gap-2 border-b border-nw-border py-3 text-sm">
                <div className="min-w-0 w-full">
                  <div className="flex flex-wrap items-center gap-1"><h5 className="font-bold text-nw-text break-words">{item.productName}</h5><span data-pos-cart-line-kind className="text-xs font-bold">· {item.quantity} {unitLabel}</span></div>
                  <span className="nw-num text-xs text-nw-muted">
                    {item.unitPrice.toFixed(3)} {CURRENCY} / {unitLabel}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {item.v2Line.commercial_line_kind === 'configurable_parcel' && <button type="button"
                    disabled={isSubmitting || recoveryBlocked} className="min-h-11 rounded-lg bg-nw-info-bg text-nw-info p-2"
                    onClick={() => {
                      const line = item.v2Line;
                      if (line.commercial_line_kind !== 'configurable_parcel') return;
                      const option = parcelOptions.find(o => o.parcelConfigurationId === line.parcel_configuration_id
                        && o.configurationRevision === line.configuration_revision);
                      if (!option) {setToast('تغير إعداد الطرد؛ احذف هذا الطرد وأعد تركيبه.', 'error'); return;}
                      setEditingParcelId(item.id); setParcelOption(option);
                    }}>تعديل الطرد</button>}
                  <div className="flex items-center gap-1.5 bg-nw-surface px-2 py-1 rounded-lg border border-nw-border">
                    <button disabled={isSubmitting || recoveryBlocked} aria-label={`تقليل ${item.productName}`} onClick={() => updateQuantity(item.id, -1)} className="flex h-11 w-11 items-center justify-center text-nw-text">
                      <Minus className="w-3 h-3" />
                    </button>
                    <span data-pos-quantity={item.id} className="nw-num font-bold text-nw-text px-1">{item.quantity}</span>
                    <button disabled={isSubmitting || recoveryBlocked || item.v2Line.commercial_line_kind === 'configurable_parcel'} aria-label={`زيادة ${item.productName}`} onClick={() => updateQuantity(item.id, 1)} className="min-h-11 text-nw-muted hover:text-nw-text">
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                  <span className="nw-num whitespace-nowrap font-bold text-nw-text text-left">
                    {item.totalPrice.toFixed(3)} {CURRENCY}
                  </span>
                </div>
              </div>;
            })}
          </div>
        )}


          {paymentMethod==='debt'&&cartItems.length>0&&<fieldset disabled={isSubmitting||recoveryBlocked} className="min-w-0 space-y-3 rounded-xl border border-nw-border bg-nw-surface-2 p-3">
            <legend className="px-1 font-bold">دفعة جزئية والباقي على الحساب</legend>
            <label className="block space-y-2 text-sm" htmlFor="pos-initial-paid"><span className="block">المدفوع الآن</span>
              <input id="pos-initial-paid" type="text" inputMode="decimal" enterKeyHint="done" maxLength={18} value={initialPaidText}
                onChange={event=>setInitialPaidText(event.target.value)} placeholder="0.000" dir="ltr" aria-invalid={Boolean(initialPaidIssue)} aria-describedby="pos-initial-paid-help"
                className="block min-h-11 w-full rounded-xl border border-nw-border bg-nw-surface px-3 py-2 text-base text-nw-text"/>
            </label>
            <SegmentedControl touchSize label="طريقة المدفوع الآن" value={initialPaidMethod} options={[{value:'cash' as const,label:'كاش'},{value:'cliq' as const,label:'CliQ'}]} onChange={setInitialPaidMethod}/>
            {initialPaidMethod==='cliq'&&<label className="block space-y-2 text-sm" htmlFor="pos-initial-reference"><span className="block">مرجع CliQ (اختياري)</span>
              <input id="pos-initial-reference" value={initialPaidReference} maxLength={200} enterKeyHint="done" onChange={event=>setInitialPaidReference(event.target.value)}
                className="block min-h-11 w-full rounded-xl border border-nw-border bg-nw-surface px-3 py-2 text-base text-nw-text"/>
            </label>}
            <p id="pos-initial-paid-help" className={initialPaidIssue?'text-sm text-nw-bad':'text-sm text-nw-muted'} role={initialPaidIssue?'alert':undefined}>
              {initialPaidIssue??<>الباقي على الحساب: <MoneyText amount={initialDue??totalAmount} currency/></>}
            </p>
          </fieldset>}

                      {/* Received Cash Input */}
          {paymentMethod === 'cash' && cartItems.length > 0 && (
            <div className="flex items-center justify-between bg-nw-surface-2/80 p-2.5 rounded-xl border border-nw-border">
              <div>
                <span className="text-[11px] text-nw-text font-bold block">المبلغ المستلم:</span>
                <span className="text-[10px] text-nw-ok">الباقي: {changeDue.toFixed(3)} {CURRENCY}</span>
              </div>
              <input inputMode="decimal" enterKeyHint="done" aria-label="المبلغ المستلم"
                type="number"
                value={cashReceived || ''}
                onChange={(e) => setCashReceived(parseFloat(e.target.value) || 0)}
                placeholder={totalAmount.toFixed(3)}
                className="min-h-11 w-28 bg-nw-surface border border-nw-border rounded-lg px-2 py-1 text-left font-bold text-nw-text text-xs focus:outline-none focus:border-nw-ok"
              />
            </div>
          )}


          </ResponsiveCartPanel>
        </div>
      </div>
      <StickyActionBar tone="hero" hidden={isCartOpen} data-testid="pos-sticky-checkout">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <strong className="text-xl"><MoneyText amount={totalAmount} currency /></strong>
          <UiButton aria-label="مراجعة السلة والعميل" onClick={() => setIsCartOpen(true)} className="px-2 text-xs"><ShoppingBag className="h-4 w-4" />{formatItemCount(cartItems.length)} · السلة</UiButton>
        </div>
        <div className="grid grid-cols-1 items-center gap-2">{paymentControl}{completeSaleButton}</div>
      </StickyActionBar>
      {showReceiptModal&&lastInvoice&&<SaleReceiptDialog completed receipt={invoiceReceipt(lastInvoice,receiptBranch,salesOnly)}
        onClose={()=>setShowReceiptModal(false)} onShare={()=>void handleShareReceipt()} onCopy={()=>void handleCopyReceiptLink()}/>}

      {unavailableSale&&<Modal isOpen title="تأكيد بيع صنف غير متوفر" onClose={()=>setUnavailableSale(null)}>
        <div className="space-y-4 p-4">
          {!!unavailableSale.names.length&&<p>هذه الأصناف معلّمة غير متوفرة: {unavailableSale.names.join('، ')}.</p>}
          {unavailableSale.shortages?.map(row=><p key={row.productId}>الكمية المسجلة لا تكفي: {row.name} — المطلوب {row.required} {row.unitName}، متبقي {row.quantity} {row.unitName}.</p>)}
          <p>هل تريد بيعها؟ يُسجّل تأكيدك مع العملية{unavailableSale.shortages?.length?'، ويتوقف العدّاد عند صفر مع تسجيل النقص':''}.</p>
          <UiButton disabled={isSubmitting||!modeVerified} variant="danger" onClick={()=>{const pending=unavailableSale;setUnavailableSale(null);void executeSale('START_NEW',{...pending.request,unavailableConfirmed:pending.ids});}}>أؤكد بيع الأصناف غير المتوفرة</UiButton>
          <UiButton onClick={()=>setUnavailableSale(null)}>العودة للسلة دون بيع</UiButton></div>
      </Modal>}
      {parcelOption && <PosParcelBuilder option={parcelOption}
        initialComponents={(() => {const line = cartItems.find(i => i.id === editingParcelId)?.v2Line;
          return line?.commercial_line_kind === 'configurable_parcel' ? line.parcel_instances[0].components : undefined;})()}
        onClose={() => {setParcelOption(null); setEditingParcelId(null);}} onAdd={addParcel}/>}
      {/* Live Barcode Camera Scanner Modal */}
      {isBarcodeScannerOpen && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-nw-bg/85 p-4" dir="rtl">
              <div className="flex items-center gap-2 rounded-2xl border border-nw-border bg-nw-surface px-4 py-3 text-xs font-bold text-nw-text shadow-2xl">
                <Loader2 className="h-4 w-4 animate-spin text-nw-ok" />
                <span>جاري فتح قارئ الباركود...</span>
              </div>
            </div>
          }
        >
          <BarcodeScannerModal
            isOpen={isBarcodeScannerOpen}
            onClose={() => setIsBarcodeScannerOpen(false)}
            resolveProductCode={resolveScannedProductCode}
            onProductScanned={(scannedProduct) => addToCart(scannedProduct,'legacy_single_sku_parcel','barcode')}
            setToast={setToast}
          />
        </Suspense>
      )}

      <Modal isOpen={isChequeOpen} onClose={()=>setIsChequeOpen(false)} title="استلام شيك عميل" confirmUnsavedClose>
        {isChequeOpen&&selectedPosCustomer&&<ChequeRegistrationForm direction="incoming" partyId={selectedPosCustomer.id}
          parties={[selectedPosCustomer]} branchId={activeBranch?.id??null} onClose={()=>setIsChequeOpen(false)}
          onSaved={result=>{const balance=result.customerBalanceInMinorUnits;if(balance!==null)setPosCustomers(rows=>rows.map(c=>c.id===result.cheque.customerId
            ?{...c,currentBalance:balance/1000}:c));setIsChequeOpen(false);setToast('تم استلام الشيك دون حركة على الدرج.','success');}} />}
      </Modal>
      <Modal
        isOpen={isAddCustomerOpen}
        onClose={() => setIsAddCustomerOpen(false)}
        title="زبون جديد سريع"
        subtitle="سيُحفظ في العملاء ويُختار لهذه الفاتورة مباشرة"
      >
        <AddCustomerModalContent
          quick
          onClose={() => setIsAddCustomerOpen(false)}
          onCreated={handleCustomerCreated}
        />
      </Modal>
    </div>
  );
};
