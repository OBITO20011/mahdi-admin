import {useId,useState} from 'react';
import {Modal} from '../../components/common/Modal';
import {UiButton} from '../../components/ui';
import type {PosV2ConfigurableParcelLine} from '../../services/supabase/posV2.service';

export interface PosParcelOption {
  familyProductId: string; nameAr: string; parcelConfigurationId: string;
  configurationRevision: number; unitsPerParcel: number; parcelPriceInMinorUnits: number;
  quantityTracked?: boolean;
  components: Array<{productId: string; nameAr: string; flavorNameAr?: string; sku: string; availableQuantity?: number; manualAvailable?:boolean}>;
}
export function PosParcelBuilder({option, initialComponents, onClose, onAdd}: {option: PosParcelOption;
  initialComponents?: Array<{product_id: string; base_quantity: number}>;
  onClose: () => void; onAdd: (line: PosV2ConfigurableParcelLine) => void}) {
  const shortagesId = useId();
  const [quantities, setQuantities] = useState<Record<string, number>>(() => Object.fromEntries(
    (initialComponents || []).map(c => [c.product_id, c.base_quantity])));
  const total = Object.keys(quantities).reduce((sum, key) => sum + quantities[key], 0);
  const stockShortages = option.quantityTracked === false ? [] : option.components.filter(c =>
    (quantities[c.productId] || 0) > (c.availableQuantity ?? 0));
  const valid = total === option.unitsPerParcel
    && Object.keys(quantities).every(id => option.components.some(c => c.productId === id)) && option.components.every(c => {
    const q = quantities[c.productId] || 0;
    return Number.isSafeInteger(q) && q >= 0 && q <= (option.quantityTracked===false?option.unitsPerParcel:c.availableQuantity??0);
  });
  return <Modal isOpen onClose={onClose} title={`تركيب طرد: ${option.nameAr}`}>
    <div className="space-y-4 p-4" data-unsaved={total > 0 ? 'true' : undefined}>
      <p role="status">المختار: {total} / {option.unitsPerParcel} باكيت — السعر {(option.parcelPriceInMinorUnits / 1000).toFixed(3)} د.أ</p>
      <p className="nw-parcel-remaining hidden" aria-live="polite">
        {total === option.unitsPerParcel ? 'اكتمل عدد الباكيتات' : total < option.unitsPerParcel
          ? `المتبقي للطرد: ${option.unitsPerParcel - total}` : `الكمية الزائدة: ${total - option.unitsPerParcel}`}
      </p>
      {option.components.map(c => {
        const name = c.flavorNameAr || c.nameAr;
        const qty = quantities[c.productId] || 0;
        const max = option.quantityTracked === false ? option.unitsPerParcel : c.availableQuantity;
        const setQty = (value: number) => setQuantities(q => ({...q, [c.productId]: value}));
        const inputId = `${shortagesId}-${c.productId}`;
        return <div key={c.productId} className="nw-parcel-part flex items-center justify-between gap-3">
          <label htmlFor={inputId}>{name} <small>{option.quantityTracked===false?(c.manualAvailable?'متوفر يدوياً':'غير متوفر — يحتاج تأكيداً'):`المتاح: ${c.availableQuantity}`}</small></label>
          <div className="nw-parcel-controls">
            <button type="button" className="hidden" aria-label={`إنقاص كمية ${name}`}
              disabled={qty <= 0 || !Number.isSafeInteger(qty)} onClick={() => setQty(qty - 1)}>−</button>
            <input id={inputId} inputMode="numeric" enterKeyHint="next" type="number" min={0} max={max} step={1} value={qty}
              aria-label={`كمية ${name}`} className="min-h-11 w-20 rounded-xl border border-nw-border bg-nw-surface-2 p-2 text-nw-text"
              onChange={e => setQty(Number(e.target.value))}/>
            <button type="button" className="hidden" aria-label={`زيادة كمية ${name}`}
              disabled={qty >= (max ?? 0) || total >= option.unitsPerParcel || qty < 0 || !Number.isSafeInteger(qty)}
              onClick={() => setQty(qty + 1)}>+</button>
          </div>
        </div>;
      })}
      {stockShortages.length > 0 && (
        <ul id={shortagesId} aria-live="polite" className="text-sm text-nw-bad">
          {stockShortages.map(c => <li key={c.productId}>المتاح من {c.flavorNameAr || c.nameAr} {c.availableQuantity ?? 0} فقط</li>)}
        </ul>
      )}
      <UiButton type="button" disabled={!valid} variant="primary"
        aria-describedby={stockShortages.length ? shortagesId : undefined}
        onClick={() => onAdd({commercial_line_kind: 'configurable_parcel', family_product_id: option.familyProductId,
          parcel_configuration_id: option.parcelConfigurationId, configuration_revision: option.configurationRevision,
          parcel_instances: [{components: option.components.filter(c => (quantities[c.productId] || 0) > 0)
            .map(c => ({product_id: c.productId, base_quantity: quantities[c.productId]}))}]})}>إضافة الطرد المكتمل</UiButton>
    </div>
  </Modal>;
}
