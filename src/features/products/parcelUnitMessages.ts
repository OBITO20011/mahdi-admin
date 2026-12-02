type NamedUnit = { nameAr: string };

const addParcelUnit = 'أضف وحدة «طرد» أولاً من: المنتجات ← الطرود والوحدات ← إضافة وحدة.';
const distinctParcelUnit = 'اختر للطرد وحدة بيع تختلف عن وحدة المحتوى.';

export function configuredParcelUnitError(
  contentUnit: string,
  saleUnit: string,
  units: readonly NamedUnit[],
): string | null {
  const saleName = saleUnit.trim();
  if (units.length > 0 && !units.some(unit => unit.nameAr === saleName)) {
    return saleName === 'طرد'
      ? addParcelUnit
      : 'تحقق من تعريف وحدة بيع الطرد في المنتجات ← الطرود والوحدات.';
  }
  return saleName === contentUnit.trim() ? distinctParcelUnit : null;
}

export function parcelUnitSaveError(
  contentUnit: string,
  saleUnit: string,
  units: readonly NamedUnit[],
  errors: readonly (string | undefined)[],
): string | null {
  if (!errors.some(value => value?.includes('PRICES225_DISTINCT_PARCEL_UNIT_REQUIRED'))) return null;
  return configuredParcelUnitError(contentUnit, saleUnit, units)
    ?? (saleUnit.trim() === 'طرد' && units.length === 0 ? addParcelUnit : distinctParcelUnit);
}
