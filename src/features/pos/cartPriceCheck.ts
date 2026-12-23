import type {Product} from '../../types';
import {searchAdminProducts} from '../../services/supabase/products.service';
import {jodToMinorUnits} from '../../utils/receivingCalculations';
import type {PosCartItem} from './posV2Cart';

export interface CartPriceChange {itemId: string; name: string; previousPrice: number; unitPrice: number}

type ProductReader = (productId: string) => Promise<Product | null>;
const READ_BATCH = 8;
const readPosProduct: ProductReader = async productId =>
  (await searchAdminProducts({productId, limit: 1, purpose: 'any', posPricing: true})).find(product => product.id === productId) ?? null;

/** Prices that differ from the server now. Unavailable products are left to the sale itself, which rejects them. */
export async function readChangedCartPrices(
  items: PosCartItem[],
  parcelPrices: ReadonlyMap<string, number>,
  readProduct: ProductReader = readPosProduct,
): Promise<CartPriceChange[]> {
  const ids = [...new Set(items.filter(item => item.v2Line.commercial_line_kind !== 'configurable_parcel').map(item => item.productId))];
  const products = new Map<string, Product | null>();
  for (let start = 0; start < ids.length; start += READ_BATCH) {
    const batch = ids.slice(start, start + READ_BATCH);
    (await Promise.all(batch.map(readProduct))).forEach((product, index) => products.set(batch[index], product));
  }
  return items.flatMap(item => {
    const line = item.v2Line;
    const product = products.get(item.productId);
    const price = line.commercial_line_kind === 'configurable_parcel'
      ? parcelPrices.get(line.parcel_configuration_id)
      : product ? jodToMinorUnits((line.commercial_line_kind === 'base_unit' ? product.retailPrice : product.salePackagePrice) ?? 0) : undefined;
    return price === undefined || price <= 0 || price === jodToMinorUnits(item.unitPrice) ? []
      : [{itemId: item.id, name: item.productName, previousPrice: item.unitPrice, unitPrice: price / 1000}];
  });
}
