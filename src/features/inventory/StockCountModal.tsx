import {ProductPicker} from '../../components/ui/ProductPicker';
import {productPickerOption} from '../../components/ui/productPickerModel';
/**
 * Nawasrah Business Manager - Stock Count / Audit Modal
 */

import {WarehouseChoice} from '../../components/ui/WarehouseChoice';
import React, { useEffect, useRef, useState } from 'react';
import { useAppStore, useAppStoreActions } from '../../stores/useAppStore';
import { formatProductInventory } from '../../utils/inventoryFormatter';
import {
  fetchAdminProductById,
  searchAdminProducts,
} from '../../services/supabase/products.service';
import { Product } from '../../types';
import {
  ClipboardCheck,
  Check,
  AlertTriangle,
  ChevronLeft,
  Loader2,
} from 'lucide-react';

interface StockCountModalProps {
  productId?: string;
  onClose: () => void;
}

export const StockCountModal: React.FC<StockCountModalProps> = ({
  productId: initialProductId,
  onClose,
}) => {
  const { warehouses, activeBranch, executeStockCount, setToast } = useAppStore();
  const { cacheProductPage } = useAppStoreActions();
  const [stockableProducts, setStockableProducts] = useState<Product[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [isProductsLoading, setIsProductsLoading] = useState(true);
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const selectedProductRef = useRef<Product | null>(null);

  const selectedProduct = stockableProducts.find((p) => p.id === selectedProductId);

  const [actualQty, setActualQty] = useState<number | ''>('');
  const [warehouseId, setWarehouseId] = useState<string>(
    selectedProduct?.warehouseId || warehouses[0]?.id || ''
  );
  const [reason, setReason] = useState<string>('جرد مخزني دوري وتسوية الفروقات');
  const [adjustmentType, setAdjustmentType] = useState<
    'stock_count' | 'damage' | 'expired' | 'manual'
  >('stock_count');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      setIsProductsLoading(true);
      Promise.all([
        searchAdminProducts({
          search: productSearch,
          limit: 30,
          purpose: 'stockable',
        }),
        initialProductId
          ? fetchAdminProductById(initialProductId, 'stockable')
          : Promise.resolve(null),
      ])
        .then(([results, initialProduct]) => {
          if (!active) return;
          let merged = initialProduct && !results.some((item) => item.id === initialProduct.id)
            ? [initialProduct, ...results]
            : results;
          const retainedProduct = selectedProductRef.current;
          if (retainedProduct && !merged.some((item) => item.id === retainedProduct.id)) {
            merged = [retainedProduct, ...merged];
          }
          setStockableProducts(merged);
          cacheProductPage(merged);
          setSelectedProductId((current) => {
            if (current) return current;
            const nextProduct = initialProduct || merged[0];
            if (nextProduct) {
              selectedProductRef.current = nextProduct;
              if (nextProduct.warehouseId) setWarehouseId(nextProduct.warehouseId);
            }
            return nextProduct?.id || '';
          });
        })
        .catch((error) => {
          console.error('Unable to search stock count products:', error);
          if (active) setStockableProducts([]);
        })
        .finally(() => {
          if (active) setIsProductsLoading(false);
        });
    }, productSearch.trim() ? 250 : 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [cacheProductPage, initialProductId, productSearch]);

  // Handle product change
  const handleProductChange = (id: string) => {
    setSelectedProductId(id);
    const prod = stockableProducts.find((p) => p.id === id);
    if (prod) {
      selectedProductRef.current = prod;
      if (id !== selectedProductId) setActualQty('');
      if (prod.warehouseId) setWarehouseId(prod.warehouseId);
    }
  };

  const systemQty = selectedProduct?.onHandQuantity || 0;
  const counted = actualQty !== '' && Number.isSafeInteger(actualQty) && actualQty >= 0;
  const difference = counted && selectedProduct ? actualQty - systemQty : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!selectedProduct) {
      setToast('يرجى اختيار المنتج', 'error');
      return;
    }

    if (!counted) {
      setToast('يرجى إدخال كمية فعلية لا تقل عن صفر', 'error');
      return;
    }

    if (!reason.trim()) {
      setToast('سبب الجرد أو التسوية مطلوب.', 'error');
      return;
    }

    if (!warehouseId) {
      setToast('يرجى اختيار المستودع.', 'error');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await executeStockCount({
        productId: selectedProduct.id,
        actualQuantity: actualQty,
        warehouseId,
        reason: reason.trim(),
        adjustmentType,
      });


      if (result?.success) onClose();

    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} aria-busy={isSubmitting} className="space-y-4 text-xs">
      {/* The sheet header already gives this guidance on phones. */}
      <div className="bg-nw-info-bg border border-nw-info p-3 rounded-2xl hidden sm:flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-nw-info-bg text-nw-info flex items-center justify-center shrink-0">
          <ClipboardCheck className="w-5 h-5" />
        </div>
        <div>
          <h4 className="font-extrabold text-nw-info text-xs">جرد صنف</h4>
          <p className="text-[10px] text-nw-info opacity-80">
            أدخل ما على الرف. يُحفظ الفرق عند اعتماد الجرد.
          </p>
        </div>
      </div>

      <ProductPicker label="اختر الصنف المراد جرده" search={productSearch} onSearch={setProductSearch}
        options={stockableProducts.map(product=>productPickerOption(product))} value={selectedProductId}
        loading={isProductsLoading} disabled={isSubmitting} onChoose={handleProductChange}/>

      {/* Selected Product Card */}
      {selectedProduct && (
        <div className="bg-nw-bg p-3 rounded-2xl border border-nw-border flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <img
              src={selectedProduct.imageUrl}
              alt=""
              className="w-10 h-10 rounded-lg object-cover border border-nw-border"
            />
            <div>
              <h5 className="font-bold text-nw-text text-xs">{selectedProduct.nameAr}</h5>
              <p className="text-[10px] text-nw-muted">
                {selectedProduct.unit}
              </p>
            </div>
          </div>
          <div className="text-left">
            <span className="text-[10px] text-nw-muted block">الكمية بالنظام</span>
            <strong className="text-nw-info text-xs font-extrabold block">
              {formatProductInventory(selectedProduct).fullFormatted}
            </strong>
          </div>
        </div>
      )}

      {/* Actual Count Input */}
      <div className="space-y-1">
        <label htmlFor="stock-count-actual" className="text-[11px] font-bold text-nw-text block">
          الجرد الفعلي الحالي على الرف ({selectedProduct?.unit || 'قطعة'}) *
        </label>
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="إنقاص العدّ"
            disabled={!counted || !actualQty || isSubmitting}
            onClick={() => setActualQty((prev) => Math.max(0, Number(prev) - 1))}
            className="w-10 h-10 bg-nw-surface border border-nw-border hover:bg-nw-surface-2 rounded-xl font-bold text-nw-text text-base"
          >
            -
          </button>
          <input id="stock-count-actual" inputMode="numeric" enterKeyHint="next"
            placeholder="أدخل العدد" disabled={!selectedProduct || isSubmitting}
            type="number"
            min="0"
            required
            value={actualQty}
            onChange={(e) => setActualQty(e.currentTarget.value === '' ? '' : e.currentTarget.valueAsNumber)}
            className="flex-1 bg-nw-bg border border-nw-border rounded-xl px-3 py-2.5 text-center text-sm font-extrabold text-nw-info focus:outline-none focus:border-nw-info"
          />
          <button
            type="button"
            aria-label="زيادة العدّ"
            disabled={!selectedProduct || isSubmitting || (actualQty !== '' && !counted)}
            onClick={() => setActualQty((prev) => Number(prev) + 1)}
            className="w-10 h-10 bg-nw-surface border border-nw-border hover:bg-nw-surface-2 rounded-xl font-bold text-nw-text text-base"
          >
            +
          </button>
        </div>
      </div>

      {/* Stock Variance Summary Box */}
      {difference === null ? (
        <p role="status" className="rounded-2xl border border-nw-border bg-nw-bg p-3 text-sm text-nw-text">
          {actualQty === '' ? 'بانتظار العدّ. أدخل صفرًا إذا كان الرف فارغًا.' : 'أدخل عددًا صحيحًا لا يقل عن صفر.'}
        </p>
      ) : <div role="status" className={`p-3 rounded-2xl border flex items-center justify-between text-xs ${
        difference === 0
          ? 'bg-nw-ok-bg border-nw-ok/80 text-nw-ok'
          : difference > 0
          ? 'bg-nw-info-bg border-nw-info/80 text-nw-info'
          : 'bg-nw-bad-bg border-nw-bad/80 text-nw-bad'
      }`}>
        <div className="flex items-center gap-2">
          {difference !== 0 && <AlertTriangle className="w-4 h-4 shrink-0" />}
          <div>
            <span className="font-bold block">
              {difference === 0
                ? 'المخزون الفعلي مطابق للمخزون بالنظام تماماً'
                : difference > 0
                ? `فائض في الجرد المخزني (+${difference} ${selectedProduct?.unit})`
                : `عجز / نقص في الجرد المخزني (${difference} ${selectedProduct?.unit})`}
            </span>
            <span className="text-[10px] opacity-80">
              عند الحفظ تُسجّل تسوية الجرد باسمك.
            </span>
          </div>
        </div>
        <strong className="text-sm font-black" dir="ltr">
          {difference > 0 ? `+${difference}` : difference}
        </strong>
      </div>}

      <details className="group rounded-2xl border border-nw-border bg-nw-bg p-3">
        <summary className="flex cursor-pointer list-none items-center justify-between text-[11px] font-bold text-nw-muted marker:hidden">
          تفاصيل التسوية (المستودع والسبب)
          <ChevronLeft className="h-3.5 w-3.5 transition group-open:-rotate-90" />
        </summary>
        <div className="mt-3 space-y-3">
      {/* Warehouse Selector */}
      <div className="space-y-1">
        <label className="text-[11px] font-bold text-nw-text block">المستودع الذي تم فيه الجرد:</label>
        <WarehouseChoice options={warehouses} branchId={activeBranch?.id} value={warehouseId} onSingle={setWarehouseId}>
        <select
          value={warehouseId}
          onChange={(e) => { setWarehouseId(e.target.value); setActualQty(''); }}
          className="w-full bg-nw-bg border border-nw-border rounded-xl px-3 py-2 text-nw-text text-xs focus:outline-none"
        >
          {warehouses.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </select>
        </WarehouseChoice>
      </div>

      {/* Reason / Notes */}
      <div className="space-y-1">
        <label className="text-[11px] font-bold text-nw-text block">
          نوع التسوية:
        </label>
        <select
          value={adjustmentType}
          onChange={(event) =>
            setAdjustmentType(
              event.target.value as
                | 'stock_count'
                | 'damage'
                | 'expired'
                | 'manual'
            )
          }
          className="w-full bg-nw-bg border border-nw-border rounded-xl px-3 py-2 text-nw-text text-xs focus:outline-none focus:border-nw-info"
        >
          {isProductsLoading && <option value="">جارٍ تحميل المنتجات…</option>}
          <option value="stock_count">جرد فعلي</option>
          <option value="damage">بضاعة تالفة</option>
          <option value="expired">بضاعة منتهية الصلاحية</option>
          <option value="manual">تصحيح يدوي</option>
        </select>
      </div>

      <div className="space-y-1">
        <label className="text-[11px] font-bold text-nw-text block">سبب التعديل والتسوية:</label>
        <input
          type="text"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="مثال: جرد نهاية الشهر، تسوية عجز رفي..."
          className="w-full bg-nw-bg border border-nw-border rounded-xl px-3 py-2 text-nw-text text-xs focus:outline-none focus:border-nw-info"
        />
      </div>
        </div>
      </details>

      {/* Actions */}
      <div className="flex gap-2 pt-3 border-t border-nw-border">
        <button
          type="submit"
          disabled={isSubmitting || difference === null}
          className="flex-1 bg-nw-primary hover:bg-nw-primary disabled:opacity-50 text-nw-on-primary font-bold py-3 rounded-xl text-xs transition active:scale-95 flex items-center justify-center gap-1.5 shadow-lg shadow-nw-info/20"
        >
          {isSubmitting ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Check className="w-4 h-4" />
          )}
          <span>{isSubmitting ? 'جاري الحفظ...' : 'اعتماد وتسوية الجرد'}</span>
        </button>

        <button
          type="button"
          onClick={onClose}
          className="px-4 bg-nw-surface-2 hover:bg-nw-track text-nw-text font-bold py-3 rounded-xl text-xs transition"
        >
          إلغاء
        </button>
      </div>
    </form>
  );
};
