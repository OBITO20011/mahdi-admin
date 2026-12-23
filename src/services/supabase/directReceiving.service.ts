/**
 * Nawasrah Business Manager - Direct Goods Receiving Service
 * Handles direct receiving from suppliers, updating inventory, supplier payments & RPCs
 */

import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import {
  SupplierReceipt,
  SupplierReceiptItem,
  SupplierReceiptPayment,
  DirectReceiptForm,
  ReceivingProduct,
} from '../../types/directReceiving';
import { Supplier, Unit, Warehouse, Branch, Product } from '../../types';
import { searchAdminProducts } from './products.service';
import {directReceiptV2Lines} from '../../utils/receivingV2';
import {parseSupplierCancellationPreview} from '../../utils/supplierCancellationPreview';
import {fetchSupplierReceiptDisplay} from './receivingPurchaseContext.service';
import {receivingSaleQuote} from '../../utils/receivingPurchaseContext';
import {searchSupplierReceiptRows} from './supplierReceiptSearch';

export async function previewSupplierReceiptCancellation(receiptId: string) {
  if (!isSupabaseConfigured || !supabase) throw new Error('الاتصال بقاعدة البيانات غير متاح.');
  const {data, error} = await supabase.rpc('preview_supplier_receipt_cancellation', {p_receipt_id: receiptId});
  if (error) throw new Error(error.message);
  return parseSupplierCancellationPreview(data, receiptId);
}

// Helper: Convert DB row to SupplierReceipt interface
const mapSupplierReceiptRow = (row: any): SupplierReceipt => ({
  id: row.id,
  receiptNumber: row.receipt_number,
  supplierId: row.supplier_id,
  supplierName: row.suppliers?.company_name || 'مورد غير معروف',
  supplierPhone: row.suppliers?.phone || '',
  warehouseId: row.warehouse_id,
  warehouseName: row.warehouses?.name_ar || 'المستودع الرئيسي',
  branchId: row.branch_id,
  branchName: row.branches?.name_ar || '',
  supplierInvoiceNumber: row.supplier_invoice_number,
  supplierInvoiceDate: row.supplier_invoice_date,
  receivedAt: row.received_at,
  receivedBy: row.received_by,
  receivedByName: row.profiles?.full_name || 'موظف الاستلام',
  subtotalInMinorUnits: Number(row.subtotal_in_minor_units) || 0,
  discountInMinorUnits: Number(row.discount_in_minor_units) || 0,
  deliveryFeeInMinorUnits: Number(row.delivery_fee_in_minor_units) || 0,
  taxInMinorUnits: Number(row.tax_in_minor_units) || 0,
  totalInMinorUnits: Number(row.total_in_minor_units) || 0,
  amountPaidInMinorUnits: Number(row.amount_paid_in_minor_units) || 0,
  amountDueInMinorUnits: Number(row.amount_due_in_minor_units) || 0,
  paymentStatus: row.payment_status || 'unpaid',
  paymentMethod: row.payment_method,
  paymentReference: row.payment_reference,
  notes: row.notes,
  internalNotes: row.internal_notes,
  status: row.status || 'completed',
  isArchived: Boolean(row.is_archived),
  items: row.supplier_receipt_items ? row.supplier_receipt_items.map(mapSupplierReceiptItemRow) : [],
  payments: row.supplier_payments ? row.supplier_payments.map(mapSupplierPaymentRow) : [],
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const mapSupplierReceiptItemRow = (item: any): SupplierReceiptItem => ({
  id: item.id,
  supplierReceiptId: item.supplier_receipt_id,
  productId: item.product_id,
  productName: item.products?.name_ar || item.products?.sku || 'منتج',
  productSku: item.products?.sku || '',
  productBarcode: item.products?.barcode || '',
  purchaseUnitId: item.purchase_unit_id,
  baseUnitId: item.base_unit_id,
  purchaseUnitName: item.purchase_unit_name || item.purchase_unit?.name_ar || 'طرد',
  baseUnitName: item.base_unit_name || item.base_unit?.name_ar || 'باكيت',
  packageQuantity: Number(item.package_quantity) || 0,
  unitsPerPackage: Number(item.units_per_package) || 1,
  totalBaseUnits: Number(item.total_base_units) || 0,
  packagePriceInMinorUnits: Number(item.package_price_in_minor_units) || 0,
  baseUnitCostInMinorUnits: Number(item.base_unit_cost_in_minor_units) || 0,
  sellingPriceInMinorUnits: Number(item.selling_price_in_minor_units) || 0,
  discountInMinorUnits: Number(item.discount_in_minor_units) || 0,
  lineTotalInMinorUnits: Number(item.line_total_in_minor_units) || 0,
  batchNumber: item.batch_number,
  productionDate: item.production_date,
  expiryDate: item.expiry_date,
  notes: item.notes,
  createdAt: item.created_at,
});

const mapSupplierPaymentRow = (p: any): SupplierReceiptPayment => ({
  id: p.id,
  supplierReceiptId: p.supplier_receipt_id,
  supplierId: p.supplier_id,
  amountInMinorUnits: Number(p.amount_in_minor_units) || 0,
  paymentMethod: p.payment_method || 'cash',
  referenceNumber: p.reference_number,
  paymentDate: p.payment_date,
  notes: p.notes,
  createdBy: p.created_by,
  isReversed: Boolean(p.is_reversed),
  reversedAt: p.reversed_at,
  reversedBy: p.reversed_by,
  reversalReason: p.reversal_reason,
  createdAt: p.created_at,
});

/**
 * Fetch supplier receipts with filters
 */
export const fetchSupplierReceiptsFromSupabase = async (params?: {
  page?: number;
  pageSize?: number;
  search?: string;
  supplierId?: string;
  warehouseId?: string;
  paymentStatus?: string;
  isArchived?: boolean;
}): Promise<{
  success: boolean;
  data?: SupplierReceipt[];
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  summary: {
    dueInMinorUnits: number;
    todayCount: number;
    todayTotalInMinorUnits: number;
    todayPaidInMinorUnits: number;
    itemCount: number;
  };
  error?: string;
}> => {
  const page = Math.max(1, Math.trunc(params?.page || 1));
  const pageSize = Math.min(100, Math.max(1, Math.trunc(params?.pageSize || 25)));
  const empty = {
    success: false,
    data: [] as SupplierReceipt[],
    page,
    pageSize,
    totalCount: 0,
    totalPages: 1,
    summary: {
      dueInMinorUnits: 0,
      todayCount: 0,
      todayTotalInMinorUnits: 0,
      todayPaidInMinorUnits: 0,
      itemCount: 0,
    },
  };
  if (!isSupabaseConfigured || !supabase) {
    return { ...empty, error: 'الاتصال بقاعدة البيانات غير متاح.' };
  }

  try {
    const search = params?.search?.trim() || '';
    if (search.length > 100) return {...empty, error: 'عبارة البحث طويلة جدًا.'};
    // Financial summary remains the authoritative RPC result for all receipts
    // under the selected filters. Search rows/count are paginated by PostgreSQL.
    const { data, error } = await supabase.rpc('get_supplier_receipts_page', {
      p_page: page,
      p_page_size: pageSize,
      p_search: null,
      p_supplier_id: params?.supplierId || null,
      p_warehouse_id: params?.warehouseId || null,
      p_payment_status: params?.paymentStatus || 'all',
      p_is_archived: params?.isArchived ?? false,
    });

    if (error) {
      console.error('Error fetching supplier receipts:', error);
      return { ...empty, error: error.message };
    }

    // Preserve the existing reader's role/MFA gate before dispatching the SDK search.
    const searched = search ? await searchSupplierReceiptRows(supabase, {...params, page, pageSize, search}) : null;
    if (searched?.error) return {...empty, error: searched.error.message};

    const payload = data && typeof data === 'object' ? data as {
      receipts?: unknown[];
      total_count?: unknown;
      summary?: Record<string, unknown>;
    } : {};
    const summary = payload.summary || {};
    const totalCount = Math.max(0, Number(searched ? searched.count : payload.total_count) || 0);
    const receipts = (searched ? searched.data || [] : Array.isArray(payload.receipts) ? payload.receipts : []).map(mapSupplierReceiptRow);
    const displayReceipts: SupplierReceipt[] = [];
    // Existing205 snapshots describe commercial parcels. Physical item rows
    // alone cannot reconstruct their original count after product-size edits.
    for (let at = 0; at < receipts.length; at += 5) {
      displayReceipts.push(...await Promise.all(receipts.slice(at, at + 5).map(async receipt => {
        try { return {...receipt, displayLines: await fetchSupplierReceiptDisplay(receipt.id)}; }
        catch (cause) { return {...receipt, displayError: cause instanceof Error ? cause.message : 'تعذر عرض كميات السند.'}; }
      })));
    }
    return {
      success: true,
      data: displayReceipts,
      page,
      pageSize,
      totalCount,
      totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
      summary: {
        dueInMinorUnits: Number(summary.due_in_minor_units) || 0,
        todayCount: Number(summary.today_count) || 0,
        todayTotalInMinorUnits: Number(summary.today_total_in_minor_units) || 0,
        todayPaidInMinorUnits: Number(summary.today_paid_in_minor_units) || 0,
        itemCount: Number(summary.item_count) || 0,
      },
    };
  } catch (err: any) {
    return { ...empty, error: err?.message || 'حدث خطأ أثناء جلب سندات الاستلام.' };
  }
};

/**
 * Fetch single supplier receipt by ID
 */
export const fetchSupplierReceiptByIdFromSupabase = async (
  receiptId: string
): Promise<{ success: boolean; data?: SupplierReceipt; error?: string }> => {
  if (!isSupabaseConfigured || !supabase) {
    return { success: false, error: 'الاتصال بقاعدة البيانات غير متاح.' };
  }

  try {
    const { data, error } = await supabase
      .from('supplier_receipts')
      .select(`
        *,
        suppliers ( company_name, phone, contact_person ),
        warehouses ( name_ar ),
        branches ( name_ar ),
        profiles!supplier_receipts_received_by_fkey ( full_name ),
        supplier_receipt_items (
          *,
          products ( name_ar, sku, barcode )
        ),
        supplier_payments ( * )
      `)
      .eq('id', receiptId)
      .single();

    if (error) {
      return { success: false, error: error.message };
    }

    const receipt=mapSupplierReceiptRow(data);
    try { receipt.displayLines=await fetchSupplierReceiptDisplay(receiptId); }
    catch(error:unknown) { receipt.displayError=error instanceof Error?error.message:'تعذر قراءة أساس أسعار الاستلام.'; }
    return { success: true, data: receipt };
  } catch (err: any) {
    return { success: false, error: err?.message || 'حدث خطأ أثناء جلب تفاصيل السند.' };
  }
};

export interface LegacyReceiptReplayResolution {
  found: boolean;
  receiptId?: string;
  receiptNumber?: string;
  receivedAt?: string;
  totalInMinorUnits?: number;
  status?: string;
}

export const LEGACY_RECEIPT_RESOLVER_TIMEOUT_MS = 4_000;

type LegacyReceiptReplayResolver = (
  idempotencyKey: string
) => Promise<LegacyReceiptReplayResolution>;

export interface LegacyReceiptRecoveryOptions {
  resolver?: LegacyReceiptReplayResolver;
  timeoutMs?: number;
}

const resolveLegacySupplierReceiptReplayInSupabase = async (
  idempotencyKey: string
): Promise<LegacyReceiptReplayResolution> => {
  if (!isSupabaseConfigured || !supabase) return { found: false };

  const { data, error } = await supabase.rpc(
    'resolve_legacy_supplier_receipt_replay_v1',
    { p_idempotency_key: idempotencyKey }
  );
  if (error || !data || data.found !== true) return { found: false };

  return {
    found: true,
    receiptId: data.receipt_id,
    receiptNumber: data.receipt_number,
    receivedAt: data.received_at,
    totalInMinorUnits: data.total_in_minor_units,
    status: data.status,
  };
};

export interface LegacyReceiptFailClosedResult {
  success: false;
  sqlState: 'P0001';
  errorCode: 'LEGACY_IDEMPOTENCY_IDENTITY_UNPROVEN';
  error: string;
  recovery: LegacyReceiptReplayResolution;
}

export const buildLegacyReceiptFailClosedResult = async (
  idempotencyKey: string,
  options: LegacyReceiptRecoveryOptions = {}
): Promise<LegacyReceiptFailClosedResult> => {
  const safeFallback: LegacyReceiptFailClosedResult = {
    success: false,
    sqlState: 'P0001',
    errorCode: 'LEGACY_IDEMPOTENCY_IDENTITY_UNPROVEN',
    error: 'تعذر إثبات تطابق الطلب التاريخي. راجع سندات الاستلام قبل إنشاء عملية مستقلة.',
    recovery: { found: false },
  };
  const resolver = options.resolver ?? resolveLegacySupplierReceiptReplayInSupabase;
  const timeoutMs = Math.max(1, options.timeoutMs ?? LEGACY_RECEIPT_RESOLVER_TIMEOUT_MS);
  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

  const resolverOutcome = Promise.resolve()
    .then(() => resolver(idempotencyKey))
    .then(
      (recovery) => ({ kind: 'resolved' as const, recovery }),
      () => ({ kind: 'failed' as const })
    );
  const timeoutOutcome = new Promise<{ kind: 'timeout' }>((resolve) => {
    timeoutHandle = setTimeout(() => resolve({ kind: 'timeout' }), timeoutMs);
  });

  const outcome = await Promise.race([resolverOutcome, timeoutOutcome]);
  if (timeoutHandle) clearTimeout(timeoutHandle);
  if (outcome.kind !== 'resolved') return safeFallback;

  const recovery = outcome.recovery;
  return {
    ...safeFallback,
    error: recovery.found && recovery.receiptNumber
      ? `هذه العملية مرتبطة بسند سابق (${recovery.receiptNumber}). راجع السند الموجود قبل إنشاء عملية مستقلة.`
      : safeFallback.error,
    recovery,
  };
};

/**
 * V2 receiving changes stock, WAC and supplier debt, never product defaults.
 */
export const createDirectSupplierReceiptInSupabase = async (
  inputForm: DirectReceiptForm,
  recoveryOptions: LegacyReceiptRecoveryOptions = {}
): Promise<{
  success: boolean;
  data?: {
    receiptId: string;
    receiptNumber: string;
    total: number;
    paid: number;
    due: number;
    productsCount: number;
    totalInventoryUnitsAdded: number;
  };
  error?: string;
  sqlState?: 'P0001';
  errorCode?: 'LEGACY_IDEMPOTENCY_IDENTITY_UNPROVEN';
  recovery?: LegacyReceiptReplayResolution;
}> => {
  if (!isSupabaseConfigured || !supabase) {
    return { success: false, error: 'الاتصال بقاعدة البيانات غير متاح.' };
  }

  try {
    const form = structuredClone(inputForm);
    const payload = {
      p_supplier_id: form.supplierId,
      p_warehouse_id: form.warehouseId,
      p_branch_id: form.branchId || null,
      p_supplier_invoice_number: form.supplierInvoiceNumber || null,
      p_supplier_invoice_date: form.supplierInvoiceDate || null,
      p_received_at: form.receivedAt || null,
      p_supplier_freight_in_minor_units: form.deliveryFeeInMinorUnits || 0,
      p_header_discount_in_minor_units: form.discountInMinorUnits || 0,
      p_legacy_tax_in_minor_units: form.taxInMinorUnits || 0,
      p_amount_paid_at_receipt_in_minor_units: form.amountPaidInMinorUnits || 0,
      p_payment_method: form.paymentMethod || 'cash',
      p_payment_reference: form.paymentReference || null,
      p_notes: form.notes || null,
      p_internal_notes: form.internalNotes || null,
      p_idempotency_key: form.idempotencyKey || null,
      p_lines: directReceiptV2Lines(form.items),
    };

    const { data, error } = await supabase.rpc('create_direct_supplier_receipt_v2', payload);

    if (error) {
      if (
        error.code === 'P0001'
        && form.idempotencyKey
        && error.message?.includes('LEGACY_IDEMPOTENCY_IDENTITY_UNPROVEN')
      ) {
        return buildLegacyReceiptFailClosedResult(form.idempotencyKey, recoveryOptions);
      }
      console.error('RPC create_direct_supplier_receipt error:', error);
      return { success: false, error: error.message };
    }

    if (data && data.success) {
      return {
        success: true,
        data: {
          receiptId: data.receipt_id,
          receiptNumber: data.receipt_number,
          total: Number(data.supplier_invoice_payable_total_in_minor_units),
          paid: form.amountPaidInMinorUnits,
          due: Number(data.supplier_outstanding_balance_effect_in_minor_units),
          productsCount: new Set(form.items.map(item => item.productId)).size,
          totalInventoryUnitsAdded: form.items.reduce((sum, item) => sum + item.packageQuantity * item.unitsPerPackage, 0),
        },
      };
    }

    return { success: false, error: 'فشلت عملية إنشاء سند الاستلام.' };
  } catch (err: any) {
    return { success: false, error: err?.message || 'حدث خطأ أثناء استلام البضاعة.' };
  }
};

/**
 * Record a payment against an existing supplier receipt
 */
interface SupplierReceiptPaymentResult {
  success?: boolean;
  idempotent?: boolean;
  payment_id?: string;
  total_paid?: number;
  amount_due?: number;
  payment_status?: string;
  message?: string;
}

export const recordSupplierReceiptPaymentInSupabase = async (
  receiptId: string,
  amountInMinorUnits: number,
  paymentMethod: string,
  referenceNumber?: string,
  notes?: string,
  idempotencyKey: string = crypto.randomUUID()
): Promise<{ success: boolean; data?: SupplierReceiptPaymentResult; error?: string }> => {
  if (!isSupabaseConfigured || !supabase) {
    return { success: false, error: 'الاتصال بقاعدة البيانات غير متاح.' };
  }

  try {
    const { data, error } = await supabase.rpc('record_supplier_receipt_payment', {
      p_receipt_id: receiptId,
      p_amount_in_minor_units: amountInMinorUnits,
      // The database accepts cash, bank, cliq and transfer.
      p_payment_method: paymentMethod === 'bank_transfer' ? 'bank' : paymentMethod,
      p_reference_number: referenceNumber || null,
      p_notes: notes || null,
      p_idempotency_key: idempotencyKey,
    });

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true, data: data as SupplierReceiptPaymentResult };
  } catch (err: any) {
    return { success: false, error: err?.message || 'حدث خطأ أثناء تسجيل الدفعة.' };
  }
};

/**
 * Archive / Unarchive supplier receipt
 */
export const archiveSupplierReceiptInSupabase = async (
  receiptId: string,
  isArchived: boolean
): Promise<{ success: boolean; error?: string }> => {
  if (!isSupabaseConfigured || !supabase) {
    return { success: false, error: 'الاتصال بقاعدة البيانات غير متاح.' };
  }

  try {
    const { error } = await supabase.rpc('archive_supplier_receipt', {
      p_receipt_id: receiptId,
      p_is_archived: isArchived,
    });

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'حدث خطأ أثناء أرشفة السند.' };
  }
};

export const cancelSupplierReceiptInSupabase = async (
  receiptId: string,
  reason: string
): Promise<{
  success: boolean;
  data?: {
    receiptId: string;
    receiptNumber: string;
    inventoryUnitsReversed: number;
    paymentsAmountReversed: number;
  };
  error?: string;
}> => {
  if (!isSupabaseConfigured || !supabase) {
    return { success: false, error: 'الاتصال بقاعدة البيانات غير متاح.' };
  }

  try {
    const { data, error } = await supabase.rpc('cancel_supplier_receipt', {
      p_supplier_receipt_id: receiptId,
      p_reason: reason.trim() || 'إلغاء سند استلام البضائع',
    });

    if (error) {
      return { success: false, error: error.message };
    }

    return data?.success
      ? {
          success: true,
          data: {
            receiptId: data.receipt_id,
            receiptNumber: data.receipt_number,
            inventoryUnitsReversed:
              Number(data.inventory_units_reversed) || 0,
            paymentsAmountReversed:
              Number(data.payments_amount_reversed) || 0,
          },
        }
      : { success: false, error: 'لم يؤكد الخادم إلغاء السند.' };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'حدث خطأ أثناء إلغاء سند الاستلام.',
    };
  }
};

/**
 * Helper data fetchers for receiving modal dropdowns
 */
export const fetchSuppliersForReceivingFromSupabase = async (): Promise<Supplier[]> => {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('الاتصال بقاعدة بيانات Supabase غير متاح.');
  }
  const { data, error } = await supabase
    .from('suppliers')
    .select('*')
    .eq('is_active', true)
    .order('company_name');

  if (error) throw error;

  return (data || []).map((s: any) => ({
    id: s.id,
    companyName: s.company_name,
    contactPerson: s.contact_person || '',
    phone: s.phone || '',
    whatsapp: s.whatsapp || '',
    email: s.email || '',
    address: s.address || '',
    currentBalance: (Number(s.current_balance_in_minor_units) || 0) / 1000,
    taxNumber: s.tax_number || '',
    notes: s.notes || '',
    isActive: s.is_active,
  }));
};

const mapProductToReceivingProduct = (product: Product): ReceivingProduct => {
  const unitsPerPackage = Math.max(1, Math.floor(product.unitsPerPackage || 1));
  const costPriceInMinorUnits = Math.round(product.costPrice * 1000);
  return {
    id: product.id,
    nameAr: product.nameAr,
    imageUrl: product.imageUrl,
    sku: product.sku,
    barcode: product.barcode,
    baseUnitId: product.baseUnitId,
    baseUnitName: product.unit || 'باكيت',
    baseUnitCode: product.baseUnitCode,
    purchaseUnitId: product.purchaseUnitId || product.baseUnitId,
    purchaseUnitName: product.purchasePackage || product.unit || 'باكيت',
    purchaseUnitCode: product.purchaseUnitCode || product.baseUnitCode,
    unitsPerPackage,
    defaultPackagePriceInMinorUnits:
      Math.round((product.defaultPurchasePrice || 0) * 1000) ||
      costPriceInMinorUnits * unitsPerPackage,
    costPriceInMinorUnits,
    salePriceInMinorUnits: Math.round(product.retailPrice * 1000),
    saleQuote: receivingSaleQuote(product),
    onHandQuantity: product.onHandQuantity,
    reservedQuantity: product.reservedQuantity,
    availableQuantity: product.availableQuantity,
    minStockLevel: Math.max(0, Math.floor(product.reorderLevel || 0)),
    inventoryBalances: (product.warehouseBalances || []).map((balance) => ({
      warehouseId: balance.warehouseId,
      onHandQuantity: balance.onHandQuantity,
      reservedQuantity: balance.reservedQuantity,
      availableQuantity: balance.availableQuantity,
    })),
  };
};

export const fetchProductsForReceivingFromSupabase = async (input: {
  search?: string;
  limit?: number;
  productId?: string;
} = {}): Promise<ReceivingProduct[]> => {
  const products = await searchAdminProducts({
    search: input.search,
    limit: input.limit || 24,
    purpose: 'receiving',
    productId: input.productId,
  });
  return products.map(mapProductToReceivingProduct);
};

export const fetchUnitsForReceivingFromSupabase = async (): Promise<Unit[]> => {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('الاتصال بقاعدة بيانات Supabase غير متاح.');
  }
  const { data, error } = await supabase.from('units').select('*').order('name_ar');
  if (error) throw error;
  return (data || []).map((u: any) => ({
    id: u.id,
    code: u.code,
    nameAr: u.name_ar,
    conversionFactor: 1,
  }));
};

export const fetchWarehousesForReceivingFromSupabase = async (): Promise<Warehouse[]> => {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('الاتصال بقاعدة بيانات Supabase غير متاح.');
  }
  const { data, error } = await supabase
    .from('warehouses')
    .select('*')
    .eq('is_active', true)
    .order('name_ar');
  if (error) throw error;
  return (data || []).map((w: any) => ({
    id: w.id,
    code: w.code || '',
    name: w.name_ar || w.name || 'مستودع',
    nameAr: w.name_ar || w.name || 'مستودع',
    branchId: w.branch_id || '',
    location: w.location || '',
  }));
};

export const fetchBranchesForReceivingFromSupabase = async (): Promise<Branch[]> => {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('الاتصال بقاعدة بيانات Supabase غير متاح.');
  }
  const { data, error } = await supabase
    .from('branches')
    .select('*')
    .eq('is_active', true)
    .order('name_ar');
  if (error) throw error;
  return (data || []).map((b: any) => ({
    id: b.id,
    name: b.name_ar || b.name || 'فرع',
    nameAr: b.name_ar || b.name || 'فرع',
    address: b.address || '',
    city: b.city || '',
    phone: b.phone || '',
    isMain: Boolean(b.is_main),
  }));
};

/**
 * Realtime subscription listener for direct receiving changes
 */
export const subscribeToSupplierReceiptsRealtime = (callback: () => void) => {
  const client = supabase;
  if (!isSupabaseConfigured || !client) return () => {};

  let refreshTimer: ReturnType<typeof setTimeout> | null = null;
  const scheduleRefresh = () => {
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      callback();
    }, 350);
  };

  const channel = client
    .channel('supplier-receipts-changes')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'supplier_receipts' }, scheduleRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'supplier_receipt_items' }, scheduleRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'supplier_payments' }, scheduleRefresh)
    .subscribe();

  return () => {
    if (refreshTimer) clearTimeout(refreshTimer);
    void client.removeChannel(channel);
  };
};
