// Limits how much stock an anonymous order can reserve. Pure helpers plus two
// bounded public reads; the database remains the authority for the order itself.
export interface GuestOrderLimits {
  parcelsPerLine: number;
  unitsPerLine: number;
  parcelsPerOrder: number;
  openOrders: number;
}

const DEFAULT_LIMITS: GuestOrderLimits = {
  parcelsPerLine: 100,
  unitsPerLine: 500,
  parcelsPerOrder: 300,
  openOrders: 40,
};
/** One order may take half of a product's available stock, or this many parcels when stock is low. */
const STOCK_SHARE_DIVISOR = 2;
const LOW_STOCK_PARCELS = 3;
const CATALOG_BATCH = 40;

export const QUANTITY_LIMIT_MESSAGE =
  'الكمية المطلوبة أكبر من المسموح في طلب واحد من الموقع. قلّل الكمية، أو تواصل معنا عبر واتساب للطلبات الكبيرة.';
export const OPEN_ORDERS_MESSAGE =
  'لدينا طلبات كثيرة قيد المراجعة الآن. حاول بعد قليل أو تواصل معنا عبر واتساب.';

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const positive = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0;

export function guestOrderLimits(getEnv: (name: string) => string | undefined): GuestOrderLimits {
  const openOrders = Number(getEnv('GUEST_ORDER_MAX_OPEN'));
  return {...DEFAULT_LIMITS, openOrders: positive(openOrders) ? openOrders : DEFAULT_LIMITS.openOrders};
}

/** Malformed lines are left to the database contract, which rejects them. */
export function exceedsQuantityLimits(items: unknown[], limits: GuestOrderLimits): boolean {
  let parcels = 0;
  for (const item of items) {
    if (!record(item)) continue;
    if (positive(item.base_quantity) && item.base_quantity > limits.unitsPerLine) return true;
    const lineParcels = Array.isArray(item.parcel_instances)
      ? item.parcel_instances.length
      : positive(item.parcel_quantity) ? item.parcel_quantity : 0;
    if (lineParcels > limits.parcelsPerLine) return true;
    parcels += lineParcels;
  }
  return parcels > limits.parcelsPerOrder;
}

export function guestStockDemand(items: unknown[]): Map<string, number> {
  const demand = new Map<string, number>();
  const add = (id: unknown, quantity: unknown) => {
    if (typeof id === 'string' && positive(quantity)) {
      const key = id.toLowerCase();
      demand.set(key, (demand.get(key) ?? 0) + quantity);
    }
  };
  for (const item of items) {
    if (!record(item)) continue;
    if (item.commercial_line_kind === 'base_unit') add(item.product_id, item.base_quantity);
    else if (item.commercial_line_kind === 'legacy_single_sku_parcel') {
      add(item.product_id, Number(item.parcel_quantity) * Number(item.units_per_parcel));
    } else if (Array.isArray(item.parcel_instances)) {
      for (const parcel of item.parcel_instances) {
        if (!record(parcel) || !Array.isArray(parcel.components)) continue;
        for (const component of parcel.components) {
          if (record(component)) add(component.product_id, component.base_quantity);
        }
      }
    }
  }
  return demand;
}

export function exceedsStockShare(demand: Map<string, number>, products: unknown[]): boolean {
  return products.some((product) => {
    if (!record(product) || typeof product.id !== 'string') return false;
    const wanted = demand.get(product.id.toLowerCase());
    if (!wanted || !Number.isSafeInteger(product.availableQuantity)) return false;
    const unitsPerParcel = positive(product.unitsPerSalePackage) ? product.unitsPerSalePackage : 1;
    return wanted > Math.max(
      Math.ceil(Number(product.availableQuantity) / STOCK_SHARE_DIVISOR),
      LOW_STOCK_PARCELS * unitsPerParcel,
    );
  });
}

export type GuestOrderGuardResult = 'allowed' | 'quantity_limit' | 'too_many_open_orders' | 'unavailable';

/**
 * A committed attempt is always allowed through so its replay returns the saved
 * order. An unreadable check is reported, not enforced: ordering stays available
 * and the fixed quantity limits above still apply.
 */
export async function checkGuestReservation(input: {
  supabaseUrl: string;
  serviceRoleKey: string;
  publicKey: string | undefined;
  idempotencyKey: string;
  items: unknown[];
  limits: GuestOrderLimits;
  fetchImpl: typeof fetch;
  now?: Date;
}): Promise<GuestOrderGuardResult> {
  const {supabaseUrl, serviceRoleKey, publicKey, idempotencyKey, items, limits, fetchImpl} = input;
  const readOrders = async (query: string): Promise<unknown[]> => {
    const response = await fetchImpl(`${supabaseUrl}/rest/v1/orders?select=id&${query}`, {
      headers: {apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}`, Accept: 'application/json'},
    });
    const rows: unknown = response.ok ? await response.json() : null;
    if (!Array.isArray(rows)) throw new Error('GUEST_ORDER_GUARD_UNREADABLE');
    return rows;
  };
  const readProducts = async (ids: string[]): Promise<unknown[]> => {
    if (!publicKey) throw new Error('GUEST_ORDER_GUARD_UNREADABLE');
    // The same public catalog the customer sees; no table privilege is added.
    const response = await fetchImpl(`${supabaseUrl}/rest/v1/rpc/public_storefront_catalog_page225`, {
      method: 'POST',
      headers: {apikey: publicKey, 'Content-Type': 'application/json', Accept: 'application/json'},
      body: JSON.stringify({p_limit: 48, p_product_ids: ids}),
    });
    const page: unknown = response.ok ? await response.json() : null;
    if (!record(page) || !Array.isArray(page.items)) throw new Error('GUEST_ORDER_GUARD_UNREADABLE');
    return page.items;
  };

  try {
    if ((await readOrders(`idempotency_key=eq.${idempotencyKey}&limit=1`)).length > 0) return 'allowed';
  } catch {
    return 'unavailable';
  }
  const demand = guestStockDemand(items);
  const ids = [...demand.keys()];
  const batches = Array.from({length: Math.ceil(ids.length / CATALOG_BATCH)}, (_, index) =>
    ids.slice(index * CATALOG_BATCH, (index + 1) * CATALOG_BATCH));
  const active = encodeURIComponent((input.now ?? new Date()).toISOString());
  const [open, products] = await Promise.allSettled([
    readOrders(`source=eq.website&status=eq.new&reservation_expires_at=gt.${active}&limit=${limits.openOrders}`),
    Promise.all(batches.map(readProducts)),
  ]);
  if (open.status === 'fulfilled' && open.value.length >= limits.openOrders) return 'too_many_open_orders';
  if (products.status === 'fulfilled' && exceedsStockShare(demand, products.value.flat())) return 'quantity_limit';
  return open.status === 'rejected' || products.status === 'rejected' ? 'unavailable' : 'allowed';
}
