import {independentParcelPriceError} from '../../utils/independentParcelPrices';
import { configuredParcelUnitError, parcelUnitSaveError } from './parcelUnitMessages';
import {OptionalQuantityPanel} from '../operatingMode/OptionalQuantityPanel';
import type {OperatingMode} from '../../services/supabase/operatingMode.service';
import {useAuthStore} from '../../stores/useAuthStore';
import {FamilyBarcodeRecovery} from './FamilyBarcodeRecovery';
import {completeFamilyBarcodes,pendingFamilyBarcodes,familyBarcodeErrorText} from '../../services/supabase/productFamilyBarcodes.service';
import {Card,FormFields,SwitchTrack,UiButton,formatJod} from '../../components/ui';
import {WarehouseChoice} from '../../components/ui/WarehouseChoice';
import React, { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import {
  AlertTriangle,
  Barcode,
  Boxes,
  Camera,
  CheckCircle2,
  Image,
  Info,
  Package,
  Palette,
  Plus,
  Trash2,
  Upload,
  Warehouse,
  X,
} from 'lucide-react';
import { BarcodeCameraCaptureModal } from '../barcode/BarcodeCameraCaptureModal';
import type { StartBarcodeCamera } from '../barcode/barcodeCamera';
import { CURRENCY } from '../../constants';
import {
  removeUploadedProductImage,
  uploadProductImageToSupabase,
} from '../../services/supabase/product-images.service';
import { createProductFamilyWithFlavorsInSupabase } from '../../services/supabase/products.service';
import {
  compareProductEdits,
  reapplyProductEdits,
  snapshotToEditFields,
  type ProductEditComparisonRow,
  type ProductEditFields,
  type ProductEditSnapshot,
} from '../../utils/productEditConflict';
import { ProductEditConflictPanel } from './ProductEditConflictPanel';
import {ProductFormParcelCapability} from './ProductFormParcelCapability';
import {OffParcelPriceSummary,OffPriceInput} from './OffParcelPriceSummary';
import {PriceLossPrompt225} from './PriceLossPrompt225';
import {readOnPriceCapability225,readOnPriceContext225,type OnPriceContext225,type AccountingPrice225Write,type RestorePrice225,type PriceLossConfirmation225} from '../../services/supabase/onPrices225.service';
import {
  currentUnitCostInMinorUnits,
  fetchProductCostState,
  type ProductCostState,
} from '../../services/supabase/productCost.service';
import { useAppStore } from '../../stores/useAppStore';
import { Product } from '../../types';
import {isContentUnitOption} from '../../utils/unitLabels';
import { validateProductImage } from '../../utils/productImage';
import {
  calculatePackagePrice,
  calculateProductProfit,
  calculateUnitCost,
} from '../../utils/productCalculations';
import {
  generateUniqueProductSku,
  validateProductBarcode,
  validateProductIdentifiers,
} from '../../utils/productIdentifiers';

interface ProductFormModalProps {
  operatingMode?:OperatingMode;
  modeVerified?:boolean;
  initialOnPriceRestore?:RestorePrice225;
  initialProduct?: Product | null;
  onClose: () => void;
  startBarcodeScanner?: StartBarcodeCamera;
}

interface ProductFlavorDraft {
  barcode: string;
  id: string;
  nameAr: string;
  imageFile: File | null;
  imagePreview: string;
}

const createFlavorDraft = (): ProductFlavorDraft => ({
  barcode: '',
  id:
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `flavor-${Date.now()}-${Math.random()}`,
  nameAr: '',
  imageFile: null,
  imagePreview: '',
});

// Marks a picked-but-not-yet-uploaded image in the conflict comparison.
const NEW_IMAGE_SELECTED = '\u0000new-image';

const toSalePackageCount = (
  baseQuantity: number | undefined,
  unitsPerSalePackage: number | undefined
) =>
  Math.ceil(
    Math.max(0, Number(baseQuantity) || 0) /
      Math.max(1, Number(unitsPerSalePackage) || 1)
  );

const inputClass =
  'w-full rounded-xl border border-nw-border bg-nw-surface-2 px-3 py-2.5 text-sm font-semibold text-nw-text outline-none transition placeholder:text-nw-muted focus:border-nw-border focus:ring-2 focus:ring-nw-primary';

const numberInputClass =
  'w-full rounded-xl border border-nw-border bg-nw-surface-2 px-3 py-2.5 text-center text-sm font-extrabold text-nw-text outline-none transition focus:border-nw-border focus:ring-2 focus:ring-nw-primary';

export const ProductFormModal: React.FC<ProductFormModalProps> = ({
  initialProduct,
  onClose,
  startBarcodeScanner,
  operatingMode='full',
  modeVerified=true,
  initialOnPriceRestore,
}) => {
  const salesOnly=operatingMode==='sales-only';
  const modeNow=useRef({operatingMode,modeVerified});modeNow.current={operatingMode,modeVerified};
  const [preservedAccounting,setPreservedAccounting]=useState(()=>({costPrice:initialProduct?.costPrice??0,defaultPurchasePrice:initialProduct?.defaultPurchasePrice??0,reorderLevel:initialProduct?.reorderLevel??0,maxStockLevel:initialProduct?.maxStockLevel}));
  const {user:barcodeActor,roleName,roles}=useAuthStore();
  const [flavorCameraId,setFlavorCameraId]=useState<string|null>(null);
  const [barcodeRecovery,setBarcodeRecovery]=useState(()=>{try{return{ids:barcodeActor?.id?pendingFamilyBarcodes(barcodeActor.id,localStorage):[],error:''};}catch{return{ids:[] as string[],error:'تعذر قراءة سجل باركود النكهات. توقف وراجع المطوّر قبل إنشاء عائلة جديدة (FLV-01).'};}});
  const barcodeRecoveryIds=barcodeRecovery.ids;
  const setBarcodeRecoveryIds=(ids:string[])=>setBarcodeRecovery({ids,error:''});
  const imageUploadInput=useRef<HTMLInputElement>(null),cameraImageInput=useRef<HTMLInputElement>(null);
  const {
    categories,
    units,
    brands,
    products,
    warehouses,
    activeBranch,
    addCategory,
    addProduct,
    updateProduct,
    refreshProductsFromSupabase,
    openModal,
    setToast,
  } = useAppStore();

  const isEditing = Boolean(initialProduct?.id);
  const priceContextKey=initialProduct?.id??'new';
  const [accountingRead,setAccountingRead]=useState<{key:string;enabled:boolean;error:boolean;context:OnPriceContext225|null}|null>(null);
  const [accountingParcelEnabled,setAccountingParcelEnabled]=useState(true);
  const [restoreOriginal225,setRestoreOriginal225]=useState<RestorePrice225|undefined>();
  const [priceLoss225,setPriceLoss225]=useState<PriceLossConfirmation225|null>(null);
  const priceLossReply=useRef<((confirmed:boolean)=>void)|null>(null);
  const accountingReady=salesOnly||accountingRead?.key===priceContextKey&&!accountingRead.error;
  const accounting225=!salesOnly&&accountingRead?.key===priceContextKey&&accountingRead.enabled;
  const accountingContext=accounting225?accountingRead.context:null;
  useEffect(()=>{
    if(salesOnly||!modeVerified)return;
    let active=true;
    const read=async()=>initialProduct?.id
      ?readOnPriceContext225(initialProduct.id).then(context=>({enabled:context?.productId===initialProduct.id,context}))
      :readOnPriceCapability225().then(enabled=>({enabled,context:null}));
    void read().then(({enabled,context})=>{
      if(!active)return;
      setAccountingRead({key:priceContextKey,enabled,error:false,context});
      setAccountingParcelEnabled(context?.parcelEnabled??true);
      if(enabled&&initialOnPriceRestore&&context){
        const remembered=initialOnPriceRestore==='single'?context.originalUnitPrice:context.originalParcelPrice;
        if(remembered!==null){
          if(initialOnPriceRestore==='single'||(initialProduct?.unitsPerSalePackage??1)<=1)setSingleSalePrice(remembered/1000);
          if(initialOnPriceRestore==='parcel'||(initialProduct?.unitsPerSalePackage??1)<=1)setSalePackagePrice(remembered/1000);
          setRestoreOriginal225(initialOnPriceRestore);
        }
      }
    }).catch(()=>{if(active)setAccountingRead({key:priceContextKey,enabled:false,error:true,context:null});});
    return ()=>{active=false;priceLossReply.current?.(false);priceLossReply.current=null;};
  },[salesOnly,modeVerified,priceContextKey,initialProduct?.id,initialProduct?.unitsPerSalePackage,initialOnPriceRestore]);
  const respondToPriceLoss225=(confirmed:boolean)=>{
    priceLossReply.current?.(confirmed);
    priceLossReply.current=null;
    setPriceLoss225(null);
  };
  const [openedAsSingleUnit,setOpenedAsSingleUnit]=useState(
    isEditing && !initialProduct?.flavorMasterProductId && (salesOnly||initialProduct?.unit.trim()==='طرد')
      && initialProduct?.unitsPerPackage===1 && initialProduct?.unitsPerSalePackage===1 && !initialProduct?.parcelOnly
  );
  const [singleContentsCount,setSingleContentsCount]=useState('');
  const [unitConversionConfirmed,setUnitConversionConfirmed]=useState(false);
  const [convertedUnitPrice,setConvertedUnitPrice]=useState<number|''|null>(null);
  const [openedUnitName,setOpenedUnitName]=useState(initialProduct?.unit||'');
  const [openedSinglePrice,setOpenedSinglePrice]=useState(initialProduct?.salePackagePrice??initialProduct?.retailPrice??0);
  const conversionUnitPrice=convertedUnitPrice===null?Math.ceil(Math.round(openedSinglePrice*1000)/Math.max(1,Number(singleContentsCount)||1))/1000:Number(convertedUnitPrice)||0;
  const [unitChangeConfirmed,setUnitChangeConfirmed]=useState(false);
  const [contentUnit,setContentUnit]=useState(units.find(item=>item.code==='PKT'&&!item.isHidden)?.nameAr||'');
  const [counterUnitLock,setCounterUnitLock]=useState({productId:"",locked:false});
  const onCounterUnitLock=useCallback((productId:string,locked:boolean)=>setCounterUnitLock(previous=>previous.productId===productId&&previous.locked===locked?previous:{productId,locked}),[]);
  const baseUnitLocked=salesOnly&&isEditing&&(counterUnitLock.productId!==initialProduct?.id||counterUnitLock.locked);
  const canEditSingleUnit=salesOnly&&modeVerified&&openedAsSingleUnit
    && (roleName==='owner'||roles.includes('owner'));
  const canEditBaseUnit=canEditSingleUnit&&!baseUnitLocked;
  const targetContentUnit=units.find(item=>item.nameAr===contentUnit&&!item.isHidden);
  const activeCategories = useMemo(
    () => categories.filter((category) => !category.isHidden),
    [categories]
  );
  const activeBrands = useMemo(
    () => brands.filter((brand) => !brand.isHidden),
    [brands]
  );

  const [nameAr, setNameAr] = useState(initialProduct?.nameAr || '');
  const [description, setDescription] = useState(
    initialProduct?.description || ''
  );
  const [imageUrl, setImageUrl] = useState(initialProduct?.imageUrl || '');
  const [imageFailed, setImageFailed] = useState(false);
  const [selectedImageFile, setSelectedImageFile] =
    useState<File | null>(null);
  const [selectedImagePreview, setSelectedImagePreview] = useState('');
  const [imageError, setImageError] = useState('');
  const [showImageUrlInput, setShowImageUrlInput] = useState(false);
  const [categoryId, setCategoryId] = useState(
    initialProduct?.categoryId || activeCategories[0]?.id || ''
  );
  const [brandId, setBrandId] = useState(initialProduct?.brandId || '');
  const [showNewCategory, setShowNewCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [isCreatingCategory, setIsCreatingCategory] = useState(false);
  const [categoryError, setCategoryError] = useState('');

  const [barcode, setBarcode] = useState(initialProduct?.barcode || '');
  const [isBarcodeCameraOpen, setIsBarcodeCameraOpen] = useState(false);
  const [sku, setSku] = useState(initialProduct?.sku || '');
  const [purchasePackage, setPurchasePackage] = useState(
    initialProduct?.purchasePackage || 'طرد'
  );
  const [unitsPerPackage, setUnitsPerPackage] = useState<number | ''>(
    initialProduct?.unitsPerPackage ?? 1
  );
  const [defaultPurchasePrice, setDefaultPurchasePrice] = useState<number | ''>(
    initialProduct?.defaultPurchasePrice ??
      (initialProduct
        ? initialProduct.costPrice * (initialProduct.unitsPerPackage || 1)
        : '')
  );
  const [unitPurchasePrice, setUnitPurchasePrice] = useState<number | ''>(
    initialProduct?.defaultPurchasePrice !== undefined
      ? calculateUnitCost(
          initialProduct.defaultPurchasePrice,
          initialProduct.unitsPerPackage || 1
        )
      : initialProduct?.costPrice ?? ''
  );
  const [lastPurchasePriceEdited, setLastPurchasePriceEdited] = useState<
    'package' | 'unit'
  >('package');
  const [salePackage, setSalePackage] = useState(
    initialProduct?.salePackage || 'طرد'
  );
  const [unitsPerSalePackage, setUnitsPerSalePackage] = useState<
    number | ''
  >(
    initialProduct?.unitsPerSalePackage ??
      initialProduct?.unitsPerPackage ??
      1
  );
  const [salePackagePrice, setSalePackagePrice] = useState<number | ''>(
    initialProduct?.salePackagePrice ??
      (initialProduct
        ? (initialProduct.wholesalePrice || initialProduct.retailPrice) *
          (initialProduct.unitsPerSalePackage ||
            initialProduct.unitsPerPackage ||
            1)
        : '')
  );
  const [singleSalePrice,setSingleSalePrice]=useState<number|''>(initialProduct?.retailPrice ?? initialProduct?.wholesalePrice ?? '');
  const [confirmedPrices,setConfirmedPrices]=useState('');
  const [unit, setUnit] = useState(initialProduct?.unit || units.find(item => item.code === 'PKT' && isContentUnitOption(item))?.nameAr || units.find(isContentUnitOption)?.nameAr || 'باكيت');
  const [warehouseId, setWarehouseId] = useState(
    initialProduct?.warehouseId || warehouses[0]?.id || ''
  );
  const initialSalePackageUnits =
    initialProduct?.unitsPerSalePackage ??
    initialProduct?.unitsPerPackage ??
    1;
  const [reorderLevel, setReorderLevel] = useState<number | ''>(
    initialProduct
      ? toSalePackageCount(initialProduct.reorderLevel, initialSalePackageUnits)
      : 5
  );
  const [maxStockLevel, setMaxStockLevel] = useState<number | ''>(
    initialProduct?.maxStockLevel === undefined
      ? ''
      : toSalePackageCount(
          initialProduct.maxStockLevel,
          initialSalePackageUnits
        )
  );
  const [withoutParcel, setWithoutParcel] = useState(Boolean(initialProduct && (initialProduct.unitsPerPackage ?? 1) === 1 && (initialProduct.unitsPerSalePackage ?? initialProduct.unitsPerPackage ?? 1) === 1));
  const [allowSingle,setAllowSingle]=useState(initialProduct?.parcelOnly!==true);
  const [formChanged,setFormChanged]=useState(false);
  const [differentSaleParcel, setDifferentSaleParcel] = useState((initialProduct?.unitsPerSalePackage ?? initialProduct?.unitsPerPackage ?? 1) !== (initialProduct?.unitsPerPackage ?? 1));
  const previousParcelContents = useRef(Math.max(2, initialProduct?.unitsPerPackage ?? 12));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hasFlavors, setHasFlavors] = useState(false);
  const [flavorDrafts, setFlavorDrafts] = useState<ProductFlavorDraft[]>([]);
  const [submitError, setSubmitError] = useState<{
    message: string;
    code?: string;
    details?: string;
    hint?: string;
  } | null>(null);
  // Optimistic concurrency (migration 170): the version and values this form
  // opened, independent of later store refreshes.
  const [openedVersion, setOpenedVersion] = useState(initialProduct?.updatedAt || '');
  const [openedActive, setOpenedActive] = useState(initialProduct?.status !== 'hidden');
  const [openedFields, setOpenedFields] = useState<ProductEditFields | null>(null);
  const [editConflict, setEditConflict] = useState<{
    snapshot: ProductEditSnapshot;
    current: ProductEditFields;
  } | null>(null);
  const [reappliedNotice, setReappliedNotice] = useState(false);
  // Migration 171: once a product has stock history its average cost comes
  // only from receiving (or an owner correction); the form shows it read-only.
  const [costState, setCostState] = useState<ProductCostState | null>(null);
  useEffect(() => {
    if (salesOnly||!initialProduct?.id) return;
    let live = true;
    fetchProductCostState(initialProduct.id)
      .then((state) => { if (live) setCostState(state); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [initialProduct?.id,salesOnly]);
  const costIsFromStock = Boolean(isEditing && costState?.hasCostHistory);
  const currentFlavors = useMemo(
    () =>
      initialProduct?.id
        ? products
            .filter(
              (product) =>
                product.flavorMasterProductId === initialProduct.id
            )
            .sort(
              (first, second) =>
                (first.flavorSortOrder || 0) -
                  (second.flavorSortOrder || 0) ||
                (first.flavorNameAr || '').localeCompare(
                  second.flavorNameAr || '',
                  'ar'
                )
            )
        : [],
    [initialProduct?.id, products]
  );
  const isFlavorMaster = Boolean(
    initialProduct?.isFlavorMaster || (hasFlavors && !isEditing)
  );

  const canDefineFlavorParcel = canEditSingleUnit
    && initialProduct?.retailPrice === openedSinglePrice && openedSinglePrice > 0;
  const [defineFlavorParcel, setDefineFlavorParcel] = useState(false);
  const [flavorParcelUnit, setFlavorParcelUnit] = useState(
    () => units.find(item => !item.isHidden && item.nameAr === 'طرد' && item.nameAr !== openedUnitName)?.nameAr ?? '',
  );
  const [flavorParcelCount, setFlavorParcelCount] = useState('');
  const [flavorParcelConfirmed, setFlavorParcelConfirmed] = useState(false);
  const flavorParcelSize = Number(flavorParcelCount);
  const [flavorParcelManualPrice,setFlavorParcelManualPrice]=useState<number|''|null>(null);
  const flavorParcelPriceFils = flavorParcelManualPrice===null
    ? Math.round(openedSinglePrice * 1000) * flavorParcelSize : Math.round(Number(flavorParcelManualPrice)*1000);
  const flavorParcelReady = canDefineFlavorParcel
    && Number.isInteger(flavorParcelSize) && flavorParcelSize >= 2 && flavorParcelSize <= 2147483647
    && Number.isSafeInteger(flavorParcelPriceFils)
    && !independentParcelPriceError(flavorParcelSize,Math.round(openedSinglePrice*1000),flavorParcelPriceFils)
    && units.some(item => !item.isHidden && item.code !== 'PCS'
      && item.nameAr === flavorParcelUnit && item.nameAr !== openedUnitName);

  const resetFlavorParcel = () => {
    setDefineFlavorParcel(false);
    setFlavorParcelCount('');
    setFlavorParcelManualPrice(null);
    setFlavorParcelConfirmed(false);
  };


  const captureBarcode = useCallback(
    (value: string) => {
      const capturedBarcode = value.trim();
      setBarcode(capturedBarcode);
      setSubmitError(null);

      const validation = validateProductBarcode(products, {
        barcode: capturedBarcode,
        currentProductId: initialProduct?.id,
      });
      if (validation.valid === false) {
        setSubmitError({
          message: validation.message,
          code: validation.code,
        });
        setToast(validation.message, 'error');
        return;
      }

      setToast('تمت قراءة الباركود وتعبئة الحقل.', 'success');
    },
    [initialProduct?.id, products, setToast]
  );

  useEffect(() => {
    if (!selectedImageFile) {
      setSelectedImagePreview('');
      return;
    }

    const objectUrl = URL.createObjectURL(selectedImageFile);
    setSelectedImagePreview(objectUrl);

    return () => URL.revokeObjectURL(objectUrl);
  }, [selectedImageFile]);

  const imagePreviewSource = selectedImagePreview || imageUrl;

  const validUnitsPerPackage = Math.max(
    1,
    Math.floor(Number(unitsPerPackage) || 1)
  );
  const validPackagePrice = Math.max(
    0,
    Number(defaultPurchasePrice) || 0
  );
  const costPerUnit = Math.max(
    0,
    Number(unitPurchasePrice) ||
      calculateUnitCost(validPackagePrice, validUnitsPerPackage)
  );
  const validUnitsPerSalePackage = Math.max(
    1,
    Math.floor(Number(unitsPerSalePackage) || 1)
  );
  // Sale N1 can coexist with a saved purchase parcel. Show the sale method
  // truthfully without rewriting the purchase quantity or its saved price.
  const parcelMethodSelected = !withoutParcel && validUnitsPerSalePackage > 1;
  const parcelMethodSize = parcelMethodSelected ? validUnitsPerSalePackage
    : Math.max(2, validUnitsPerPackage > 1 ? validUnitsPerPackage : previousParcelContents.current);
  const validSalePackagePrice = Math.max(
    0,
    Number(salePackagePrice) || 0
  );
  // The cost a sale books today: the stock average once the product has history.
  const effectiveUnitCost = costIsFromStock && costState
    ? currentUnitCostInMinorUnits(costState) / 1000
    : costPerUnit;
  const salePackageCost = calculatePackagePrice(
    effectiveUnitCost,
    validUnitsPerSalePackage
  );
  const salePackageProfit = calculateProductProfit(
    validSalePackagePrice,
    salePackageCost
  );
  const separatePrices=salesOnly||accounting225;
  const derivedSalePricePerUnit = separatePrices ? Math.max(0,Number(singleSalePrice)||0) : calculateUnitCost(
    validSalePackagePrice,
    validUnitsPerSalePackage
  );
  const pricesKey=[unit,salePackage,validUnitsPerSalePackage,Math.round(derivedSalePricePerUnit*1000),Math.round(validSalePackagePrice*1000)].join(':');
  const SalePriceInput=separatePrices?OffPriceInput:'input';
  const singleFils=Math.round(derivedSalePricePerUnit*1000),parcelFils=Math.round(validSalePackagePrice*1000);
  const saleParcelUnitError = parcelMethodSelected
    ? configuredParcelUnitError(unit, salePackage, units)
    : null;
  const accountingPriceError=accounting225?(
    saleParcelUnitError ?? (
    !Number.isSafeInteger(singleFils)||!Number.isSafeInteger(parcelFils)||singleFils<=0||parcelFils<=0||
      singleFils/1000!==derivedSalePricePerUnit||parcelFils/1000!==validSalePackagePrice
      ?'أدخل السعرين الموجبين بثلاث خانات عشرية كحد أقصى.'
      :!parcelMethodSelected||accountingParcelEnabled?independentParcelPriceError(validUnitsPerSalePackage,singleFils,parcelFils):null)
  ):null;
  const onWac=Number(accountingContext?.currentWacInMinorUnitsExact??costPerUnit*1000);
  const onLossWarning=accounting225&&onWac>0&&(
    allowSingle&&singleFils>0&&singleFils<onWac||
    parcelMethodSelected&&accountingParcelEnabled&&parcelFils>0&&parcelFils<onWac*validUnitsPerSalePackage
  );
  const restoreAccountingPrice=(kind:RestorePrice225)=>{
    const remembered=kind==='single'?accountingContext?.originalUnitPrice:accountingContext?.originalParcelPrice;
    if(remembered==null)return;
    if(kind==='single'||!parcelMethodSelected)setSingleSalePrice(remembered/1000);
    if(kind==='parcel'||!parcelMethodSelected)setSalePackagePrice(remembered/1000);
    setRestoreOriginal225(kind);
  };
  const offParcelPriceError=salesOnly&&parcelMethodSelected
    ? independentParcelPriceError(validUnitsPerSalePackage,Math.round(derivedSalePricePerUnit*1000),Math.round(validSalePackagePrice*1000)) : null;
  const offAddedPriceError=defineFlavorParcel
    ? independentParcelPriceError(flavorParcelSize,Math.round(openedSinglePrice*1000),flavorParcelPriceFils) : null;
  const offSameUnits=salesOnly&&(defineFlavorParcel?unit===flavorParcelUnit:parcelMethodSelected&&unit===salePackage);
  const offUnitConflict=offSameUnits
    ? 'وحدة الطرد نفس وحدة المفرد. خلّي وحدة المفرد «'+(openedUnitName||'باكيت')+'» واختار «طرد» للطرد بس.' : '';
  const offBaseUnitField=salesOnly&&<div className="space-y-1">
    <label className="block space-y-1 text-xs font-bold">{'وحدة البيع المفرد ('+(unit||'باكيت')+')'}
      <select aria-label="الوحدة الأساسية" className={inputClass} value={unit}
        onChange={event=>{setUnit(event.target.value);setUnitChangeConfirmed(false);setSingleContentsCount('');setUnitConversionConfirmed(false);}}
        disabled={isEditing&&!canEditBaseUnit}>
        {Array.from(new Set([unit,...units.filter(item=>!item.isHidden
          && item.nameAr!==(defineFlavorParcel?flavorParcelUnit:parcelMethodSelected?salePackage:'')).map(item=>item.nameAr)]))
          .map(name=><option key={name} value={name}>{name}</option>)}
      </select>
    </label>
    {offUnitConflict&&<p role="alert" className="text-xs font-bold text-nw-bad">{offUnitConflict}</p>}
    {canEditSingleUnit&&unit!==openedUnitName&&<label className="flex min-h-11 items-center gap-2 text-sm font-bold"><input type="checkbox" checked={unitChangeConfirmed} onChange={event=>setUnitChangeConfirmed(event.target.checked)}/>أؤكد تغيير اسم وحدة البيع دون تغيير السعر</label>}
  </div>;
  const currentStockSalePackages = Math.floor(
    Math.max(0, initialProduct?.onHandQuantity || 0) /
      validUnitsPerSalePackage
  );
  const currentStockLooseUnits =
    Math.max(0, initialProduct?.onHandQuantity || 0) %
    validUnitsPerSalePackage;

  const createCategoryInline = async () => {
    const cleanName = newCategoryName.trim();
    if (!cleanName) {
      setCategoryError('اكتب اسم القسم أولاً.');
      return;
    }

    setIsCreatingCategory(true);
    setCategoryError('');
    const result = await addCategory({ nameAr: cleanName });
    setIsCreatingCategory(false);

    if (!result?.success || !result.categoryId) {
      setCategoryError(result?.error || 'تعذر إضافة القسم.');
      return;
    }

    setCategoryId(result.categoryId);
    setNewCategoryName('');
    setShowNewCategory(false);
  };

  const generateSku = () => {
    try {
      setSku(
        generateUniqueProductSku([
          sku,
          ...products.flatMap((product) => [product.sku, product.barcode]),
        ])
      );
    } catch (error) {
      setToast(
        error instanceof Error
          ? error.message
          : 'تعذر توليد رمز صنف فريد. حاول مرة أخرى.',
        'error'
      );
    }
  };

  const changeUnitsPerPackage = (rawValue: string) => {
    const nextValue =
      rawValue === '' ? '' : Number.parseInt(rawValue, 10);
    const nextUnits = Math.max(1, Number(nextValue) || 1);
    setUnitsPerPackage(nextValue);

    if (lastPurchasePriceEdited === 'unit' && unitPurchasePrice !== '') {
      setDefaultPurchasePrice(
        calculatePackagePrice(Number(unitPurchasePrice), nextUnits)
      );
    } else if (defaultPurchasePrice !== '') {
      setUnitPurchasePrice(
        calculateUnitCost(Number(defaultPurchasePrice), nextUnits)
      );
    }
  };

  // Presentation conversions only; the existing save payload and 170/171 guards stay below.
  const changeParcelContents = (rawValue: string) => {
    changeUnitsPerPackage(rawValue);
    if (!differentSaleParcel) {
      const count = Math.max(1, Number(rawValue) || 1);
      setUnitsPerSalePackage(rawValue === '' ? '' : count);
      if(!accounting225||count===1)setSalePackagePrice(salePackagePrice === '' ? '' : calculatePackagePrice(derivedSalePricePerUnit, count));
    }
  };
  const toggleWithoutParcel = (checked: boolean) => {
    if (checked) previousParcelContents.current = validUnitsPerPackage > 1 ? validUnitsPerPackage : previousParcelContents.current;
    const count = checked ? 1 : previousParcelContents.current;
    setWithoutParcel(checked);
    setUnitsPerPackage(count);
    setDefaultPurchasePrice(unitPurchasePrice === '' ? '' : calculatePackagePrice(Number(unitPurchasePrice), count));
    if (!differentSaleParcel || checked) {
      setDifferentSaleParcel(false);
      setUnitsPerSalePackage(count);
      if(!accounting225||count===1)setSalePackagePrice(salePackagePrice === '' ? '' : calculatePackagePrice(derivedSalePricePerUnit, count));
    }
  };
  const selectParcelMethod = (enabled: boolean) => {
    if (!enabled) {toggleWithoutParcel(true);return;}
    const count = parcelMethodSize;
    // A single-unit product (purchase pack = 1) cannot name its new parcel after
    // its own content unit; owner 2026-11-20: the sale parcel is called «طرد».
    const parcelName = units.find(item => item.nameAr.trim() === 'طرد')?.nameAr
      ?? units.find(item => item.code === 'PARCEL')?.nameAr
      ?? units.find(item => item.code === 'CTN')?.nameAr ?? 'طرد';
    const purchaseName = validUnitsPerPackage > 1 ? purchasePackage
      : ['PCS','HABBA','UNIT'].includes(initialProduct?.purchaseUnitCode ?? '') || purchasePackage.trim() === unit.trim()
        ? parcelName
        : purchasePackage;
    setWithoutParcel(false);
    if (validUnitsPerPackage <= 1) {
      setPurchasePackage(purchaseName);setUnitsPerPackage(count);
      setDefaultPurchasePrice(unitPurchasePrice === '' ? '' : calculatePackagePrice(Number(unitPurchasePrice), count));
    }
    setDifferentSaleParcel(false);setSalePackage(purchaseName);
    setUnitsPerSalePackage(count);
    setSalePackagePrice(salePackagePrice === '' ? '' : calculatePackagePrice(derivedSalePricePerUnit, count));
  };
  const purchaseQuoteProfit = calculateProductProfit(validSalePackagePrice, calculatePackagePrice(costPerUnit, validUnitsPerSalePackage));

  const changePackagePurchasePrice = (rawValue: string) => {
    if (rawValue === '') {
      setDefaultPurchasePrice('');
      setUnitPurchasePrice('');
      setLastPurchasePriceEdited('package');
      return;
    }

    const nextPackagePrice = Math.max(0, Number.parseFloat(rawValue) || 0);
    setDefaultPurchasePrice(nextPackagePrice);
    setUnitPurchasePrice(
      calculateUnitCost(nextPackagePrice, validUnitsPerPackage)
    );
    setLastPurchasePriceEdited('package');
  };

  const changeUnitPurchasePrice = (rawValue: string) => {
    if (rawValue === '') {
      setUnitPurchasePrice('');
      setDefaultPurchasePrice('');
      setLastPurchasePriceEdited('unit');
      return;
    }

    const nextUnitPrice = Math.max(0, Number.parseFloat(rawValue) || 0);
    setUnitPurchasePrice(nextUnitPrice);
    setDefaultPurchasePrice(
      calculatePackagePrice(nextUnitPrice, validUnitsPerPackage)
    );
    setLastPurchasePriceEdited('unit');
  };

  const handleImageSelection = (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';

    if (!file) return;

    const validationError = validateProductImage(file);
    if (validationError) {
      setSelectedImageFile(null);
      setImageError(validationError);
      return;
    }

    setSelectedImageFile(file);
    setImageError('');
    setImageFailed(false);
  };

  const toggleFlavorMode = () => {
    setHasFlavors((current) => {
      const next = !current;
      if (next) {
        setBarcode('');
        setIsBarcodeCameraOpen(false);
        setFlavorDrafts((drafts) =>
          drafts.length > 0 ? drafts : [createFlavorDraft()]
        );
      } else {
        flavorDrafts.forEach((draft) => {
          if (draft.imagePreview) URL.revokeObjectURL(draft.imagePreview);
        });
        setFlavorDrafts([]);
      }
      return next;
    });
  };

  const updateFlavorDraft = (
    id: string,
    changes: Partial<ProductFlavorDraft>
  ) => {
    setFlavorDrafts((drafts) =>
      drafts.map((draft) =>
        draft.id === id ? { ...draft, ...changes } : draft
      )
    );
  };

  const selectFlavorImage = (id: string, file?: File | null) => {
    if (!file) return;
    const validationError = validateProductImage(file);
    if (validationError) {
      setToast(validationError, 'error');
      return;
    }

    setFlavorDrafts((drafts) =>
      drafts.map((draft) => {
        if (draft.id !== id) return draft;
        if (draft.imagePreview) URL.revokeObjectURL(draft.imagePreview);
        return {
          ...draft,
          imageFile: file,
          imagePreview: URL.createObjectURL(file),
        };
      })
    );
  };

  const removeFlavorDraft = (id: string) => {
    setFlavorDrafts((drafts) => {
      const removed = drafts.find((draft) => draft.id === id);
      if (removed?.imagePreview) URL.revokeObjectURL(removed.imagePreview);
      return drafts.filter((draft) => draft.id !== id);
    });
  };

  const readFormFields = (): ProductEditFields => ({
    parcelOnly: !allowSingle,
    nameAr: nameAr.trim(),
    description: description.trim(),
    sku: sku.trim().toUpperCase(),
    barcode: isFlavorMaster ? '' : barcode.trim(),
    categoryId,
    brandId,
    imageUrl: selectedImageFile ? NEW_IMAGE_SELECTED : imageUrl.trim(),
    purchasePackage,
    unitsPerPackage: validUnitsPerPackage,
    defaultPurchasePrice: validPackagePrice,
    salePackage,
    unitsPerSalePackage: validUnitsPerSalePackage,
    salePackagePrice: validSalePackagePrice,
    ...(separatePrices?{singleSalePrice:derivedSalePricePerUnit}:{}),
    reorderPackages: Math.max(0, Math.floor(Number(reorderLevel) || 0)),
    maxPackages:
      maxStockLevel === '' ? '' : Math.max(0, Math.floor(Number(maxStockLevel) || 0)),
  });

  // Capture the values exactly as the form initialised them, once.
  useEffect(() => {
    if (isEditing) setOpenedFields(readFormFields());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applyFormFields = (fields: ProductEditFields, currentImageUrl: string) => {
    setAllowSingle(fields.parcelOnly!==true);
    setNameAr(fields.nameAr);
    setDescription(fields.description);
    setSku(fields.sku);
    if (!isFlavorMaster) setBarcode(fields.barcode);
    setCategoryId(fields.categoryId);
    setBrandId(fields.brandId);
    // A newly picked image stays selected and is uploaded again on save.
    setImageUrl(fields.imageUrl === NEW_IMAGE_SELECTED ? currentImageUrl : fields.imageUrl);
    setPurchasePackage(fields.purchasePackage);
    setUnitsPerPackage(fields.unitsPerPackage);
    setWithoutParcel(fields.unitsPerPackage === 1 && fields.unitsPerSalePackage === 1);
    setDifferentSaleParcel(fields.unitsPerSalePackage !== fields.unitsPerPackage);
    setDefaultPurchasePrice(fields.defaultPurchasePrice);
    setUnitPurchasePrice(calculateUnitCost(fields.defaultPurchasePrice, fields.unitsPerPackage));
    setLastPurchasePriceEdited('package');
    setSalePackage(fields.salePackage);
    setUnitsPerSalePackage(fields.unitsPerSalePackage);
    setSalePackagePrice(fields.salePackagePrice);
    setSingleSalePrice(fields.singleSalePrice??calculateUnitCost(fields.salePackagePrice,fields.unitsPerSalePackage));
    setConfirmedPrices('');
    setReorderLevel(fields.reorderPackages);
    setMaxStockLevel(fields.maxPackages);
  };

  const conflictRows = editConflict && openedFields
    ? compareProductEdits(openedFields, readFormFields(), editConflict.current)
    : [];

  const formatConflictValue = (
    row: ProductEditComparisonRow,
    value: ProductEditComparisonRow['mine']
  ) => {
    if(row.field==='parcelOnly')return value===true?'طرد فقط':'المفرد مسموح';
    if (row.field === 'imageUrl') {
      return value === NEW_IMAGE_SELECTED ? 'صورة جديدة مختارة' : value ? 'صورة محفوظة' : 'بدون صورة';
    }
    if (row.field === 'categoryId') {
      return categories.find((category) => category.id === value)?.nameAr || '—';
    }
    if (row.field === 'brandId') {
      return brands.find((brand) => brand.id === value)?.nameAr || 'بدون ماركة';
    }
    if (row.field === 'defaultPurchasePrice' || row.field === 'salePackagePrice' || row.field === 'singleSalePrice') {
      return `${formatJod(Number(value) || 0)} ${CURRENCY}`;
    }
    return value === '' || value === null || value === undefined ? '—' : String(value);
  };

  const reapplyMyEdits = () => {
    if (!editConflict || !openedFields) return;
    const merged = reapplyProductEdits(openedFields, readFormFields(), editConflict.current);
    applyFormFields(merged, editConflict.current.imageUrl);
    const snapshot=editConflict.snapshot;
    setUnit(snapshot.unitName);
    setOpenedAsSingleUnit(!initialProduct?.flavorMasterProductId&&(salesOnly||snapshot.unitName.trim()==='طرد')
      && snapshot.unitsPerPackage===1&&snapshot.unitsPerSalePackage===1&&!snapshot.parcelOnly);
    setOpenedUnitName(snapshot.unitName);
    setOpenedSinglePrice(snapshot.salePackagePriceInMinorUnits/1000);
    setUnitChangeConfirmed(false);
    setSingleContentsCount('');
    setUnitConversionConfirmed(false);
    resetFlavorParcel();
    setOpenedFields(editConflict.current);
    setOpenedVersion(editConflict.snapshot.updatedAt);
    setOpenedActive(editConflict.snapshot.isActive);
    if(salesOnly)setPreservedAccounting({costPrice:editConflict.snapshot.costPriceInMinorUnits/1000,defaultPurchasePrice:editConflict.snapshot.defaultPurchasePriceInMinorUnits/1000,reorderLevel:editConflict.snapshot.minStockLevel,maxStockLevel:editConflict.snapshot.maxStockLevel??undefined});
    setEditConflict(null);
    setReappliedNotice(true);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if(!modeVerified){setToast('تعذر التحقق من وضع التشغيل؛ أعد قراءة الحالة قبل الحفظ. (MODE-02)','error');return;}
    if(!accountingReady||accountingPriceError){
      setSubmitError({message:accountingPriceError||'أعد فتح المنتج بعد التحقق من إعداد الأسعار.'});
      return;
    }
    const pricing225:AccountingPrice225Write|undefined=accounting225?{
      singlePriceInMinorUnits:singleFils,
      parcelEnabled:parcelMethodSelected?accountingParcelEnabled:true,
      restoreOriginal:restoreOriginal225,
      confirmLoss:proof=>new Promise(resolve=>{
        priceLossReply.current=resolve;setPriceLoss225(proof);
      }),
    }:undefined;

    if (defineFlavorParcel && (!flavorParcelReady || !flavorParcelConfirmed || unit !== openedUnitName
      || singleContentsCount !== '' || unitConversionConfirmed
      || Math.round(validSalePackagePrice * 1000) !== Math.round(openedSinglePrice * 1000))) {
      setSubmitError({message:'اختر وحدتين مختلفتين، وأدخل العدد الفعلي وأكّد سعر الطرد. احفظ أي تغيير في سعر المفرد أو وحدته في عملية منفصلة.'});
      return;
    }
    const convertSingleUnit=singleContentsCount!==''||unitConversionConfirmed;
    const contentsCount=Number(singleContentsCount);
    if(convertSingleUnit&&(!canEditBaseUnit||!unitConversionConfirmed||!targetContentUnit||targetContentUnit.nameAr===openedUnitName||unit!==openedUnitName||!Number.isInteger(contentsCount)||contentsCount<2||contentsCount>2147483647)){
      setSubmitError({message:'اختر وحدة المحتوى وأدخل عددها الفعلي (اثنان فأكثر) وأكّد التحويل قبل الحفظ؛ لا تجمعه مع تغيير اسم الوحدة.'});
      return;
    }
    if(salesOnly&&convertSingleUnit){const priceError=independentParcelPriceError(contentsCount,Math.round(conversionUnitPrice*1000),Math.round(openedSinglePrice*1000));if(priceError){setSubmitError({message:priceError});return;}}
    const renameSingleUnit=isEditing&&unit!==openedUnitName;
    if(renameSingleUnit&&(!canEditBaseUnit||!unitChangeConfirmed||!units.some(item=>!item.isHidden&&item.nameAr===unit))){
      setSubmitError({message:'تغيير وحدة البيع المفردة يحتاج المالك في وضع OFF موثّق وتأكيداً صريحاً.'});return;
    }
    if((renameSingleUnit||convertSingleUnit)&&Math.round(validSalePackagePrice*1000)!==Math.round(openedSinglePrice*1000)){
      setSubmitError({message:'تغيير الوحدة لا يغيّر السعر؛ أعد السعر الأصلي، ويمكن تعديله في عملية مستقلة لاحقاً.'});return;
    }
    if(!parcelMethodSelected&&!allowSingle){
      setSubmitError({message:'اختر طريقة بيع واحدة على الأقل: طرد أو باكيت مفرد.'});return;
    }
    if(!allowSingle&&validUnitsPerSalePackage<=1){
      setSubmitError({message:'الطرد فقط يحتاج أكثر من وحدة في طرد البيع.'});return;
    }

    if (!nameAr.trim() || !sku.trim()) {
      setToast('اسم المنتج ورمز الصنف مطلوبان.', 'error');
      return;
    }
    const identifierValidation = validateProductIdentifiers(products, {
      sku,
      barcode: isFlavorMaster ? '' : barcode,
      currentProductId: initialProduct?.id,
    });
    if (identifierValidation.valid === false) {
      setSubmitError({
        message: identifierValidation.message,
        code: identifierValidation.code,
      });
      setToast(identifierValidation.message, 'error');
      return;
    }
    if (!categoryId) {
      setToast('اختر قسم المنتج أو أضف قسمًا جديدًا.', 'error');
      return;
    }
    if (!warehouseId && !isEditing) {
      setToast('اختر المستودع الذي سيحمل الرصيد الافتتاحي.', 'error');
      return;
    }
    if (!salesOnly && validPackagePrice <= 0) {
      setToast('سعر شراء الطرد يجب أن يكون أكبر من صفر.', 'error');
      return;
    }
    if (validSalePackagePrice <= 0) {
      setToast('أدخل سعر بيع طرد الجملة كاملًا.', 'error');
      return;
    }
    if (hasFlavors && !isEditing) {
      if (flavorDrafts.length < 1) {
        setToast('أضف نكهة واحدة على الأقل.', 'error');
        return;
      }
      const seenBarcodes=new Set<string>();
      for(const draft of flavorDrafts){const value=draft.barcode.trim();if(!value)continue;const known=validateProductBarcode(products,{barcode:value});if(!known.valid){setToast(known.message,'error');return;}const normalized=value.toLowerCase();if(seenBarcodes.has(normalized)||normalized===sku.trim().toLowerCase()){setToast('باركود النكهة مكرر في القائمة أو يطابق رمز المنتج الأساسي.','error');return;}seenBarcodes.add(normalized);}
      const normalizedFlavorNames = flavorDrafts.map((draft) =>
        draft.nameAr.trim().toLocaleLowerCase('ar')
      );
      if (normalizedFlavorNames.some((name) => !name)) {
        setToast('اكتب اسمًا لكل نكهة.', 'error');
        return;
      }
      if (new Set(normalizedFlavorNames).size !== normalizedFlavorNames.length) {
        setToast('لا يمكن تكرار اسم النكهة نفسها.', 'error');
        return;
      }
    }

    const minSalePackages = Math.max(
      0,
      Math.floor(Number(reorderLevel) || 0)
    );
    const maxSalePackages =
      maxStockLevel === ''
        ? undefined
        : Math.max(0, Math.floor(Number(maxStockLevel) || 0));
    if (
      !salesOnly && maxSalePackages !== undefined &&
      maxSalePackages < minSalePackages
    ) {
      setToast('سقف المستودع يجب أن يساوي حد التنبيه أو يزيد عنه.', 'error');
      return;
    }
    const minLevel = minSalePackages * validUnitsPerSalePackage;
    const maxLevel =
      maxSalePackages === undefined
        ? undefined
        : maxSalePackages * validUnitsPerSalePackage;

    setIsSubmitting(true);
    setSubmitError(null);
    setReappliedNotice(false);

    const payload: Partial<Product> = {
      parcelOnly: !allowSingle,
      nameAr: nameAr.trim(),
      description: description.trim(),
      imageUrl: imageUrl.trim(),
      categoryId,
      brandId,
      barcode: isFlavorMaster ? '' : barcode.trim(),
      sku: sku.trim().toUpperCase(),
      purchasePackage,
      unitsPerPackage: validUnitsPerPackage,
      defaultPurchasePrice: validPackagePrice,
      salePackage,
      unitsPerSalePackage: validUnitsPerSalePackage,
      salePackagePrice: validSalePackagePrice,
      costPrice: costPerUnit,
      retailPrice: derivedSalePricePerUnit,
      wholesalePrice: derivedSalePricePerUnit,
      profitPerPiece:
        salePackageProfit.profitPerUnit / validUnitsPerSalePackage,
      profitPercentage: salePackageProfit.markupPercentage,
      unit,
      warehouseId,
      onHandQuantity: 0,
      reorderLevel: minLevel,
      maxStockLevel: maxLevel,
      // The form has no visibility control: an edit keeps the visibility it
      // opened with (or the current one after re-applying a conflict).
      status: isEditing && !openedActive ? 'hidden' : 'active',
      ...(salesOnly?preservedAccounting:{}),
      ...(renameSingleUnit?{purchasePackage:unit,salePackage:unit}:{}),
      ...(convertSingleUnit?{
        unit:targetContentUnit!.nameAr,
        purchasePackage:openedUnitName,
        salePackage:openedUnitName,
        unitsPerPackage:contentsCount,
        unitsPerSalePackage:contentsCount,
        parcelOnly:true,
        ...(salesOnly?{retailPrice:conversionUnitPrice,wholesalePrice:conversionUnitPrice}:{}),
      }:{}),
      ...(defineFlavorParcel ? {
        salePackage: flavorParcelUnit,
        unitsPerSalePackage: flavorParcelSize,
        salePackagePrice: flavorParcelPriceFils / 1000,
        retailPrice:openedSinglePrice,wholesalePrice:openedSinglePrice,
        parcelOnly: false,
      } : {}),
    };

    if(salesOnly&&!convertSingleUnit&&!defineFlavorParcel){
      const priceError=independentParcelPriceError(validUnitsPerSalePackage,Math.round(derivedSalePricePerUnit*1000),Math.round(validSalePackagePrice*1000));
      if(priceError){setSubmitError({message:priceError});return;}
      if(parcelMethodSelected&&confirmedPrices!==pricesKey){setSubmitError({message:'أكّد سعر '+(unit||'باكيت')+' وسعر الطرد قبل الحفظ.'});return;}
    }
    const uploadedStoragePaths: string[] = [];
    let productWasPersisted = false;
    const cleanupUploadedImages = async () => {
      await Promise.all(
        uploadedStoragePaths.map((storagePath) =>
          removeUploadedProductImage(storagePath).catch(() => undefined)
        )
      );
    };

    try {
      if (selectedImageFile) {
        const uploadResult =
          await uploadProductImageToSupabase(selectedImageFile);

        if (!uploadResult.success || !uploadResult.publicUrl) {
          setSubmitError({
            message:
              uploadResult.error || 'تعذر رفع صورة المنتج إلى Supabase.',
            code: uploadResult.code || 'PRODUCT_IMAGE_UPLOAD_FAILED',
          });
          return;
        }

        if (uploadResult.storagePath) {
          uploadedStoragePaths.push(uploadResult.storagePath);
        }
        payload.imageUrl = uploadResult.publicUrl;
      }

      let result: Awaited<ReturnType<typeof createProductFamilyWithFlavorsInSupabase>>;
      if (hasFlavors && !isEditing) {
        const uploadedFlavors = [];
        for (const draft of flavorDrafts) {
          let flavorImageUrl = '';
          if (draft.imageFile) {
            const upload = await uploadProductImageToSupabase(draft.imageFile);
            if (!upload.success || !upload.publicUrl) {
              throw new Error(
                upload.error || `تعذر رفع صورة نكهة ${draft.nameAr}.`
              );
            }
            if (upload.storagePath) {
              uploadedStoragePaths.push(upload.storagePath);
            }
            flavorImageUrl = upload.publicUrl;
          }
          uploadedFlavors.push({
            nameAr: draft.nameAr.trim(),
            imageUrl: flavorImageUrl,
          });
        }

        if(modeNow.current.operatingMode!==operatingMode||!modeNow.current.modeVerified)throw Error('تغيّر وضع التشغيل؛ راجع النموذج قبل الحفظ. (MODE-02)');
        result = await createProductFamilyWithFlavorsInSupabase({
          sku: payload.sku || '',
          barcode: payload.barcode,
          nameAr: payload.nameAr || '',
          description: payload.description,
          categoryId: payload.categoryId,
          brandId: payload.brandId,
          unitName: unit,
          purchasePackage,
          unitsPerPackage: validUnitsPerPackage,
          defaultPurchasePrice: salesOnly?0:validPackagePrice,
          salePackage,
          unitsPerSalePackage: validUnitsPerSalePackage,
          salePackagePrice: validSalePackagePrice,
          costPrice: salesOnly?0:costPerUnit,
          reorderLevel: salesOnly?0:minLevel,
          maxStockLevel: salesOnly?undefined:maxLevel,
          warehouseId,
          openingQuantity: 0,
          imageUrl: payload.imageUrl,
          flavors: uploadedFlavors,
          ...(salesOnly?{independentSalePrice:derivedSalePricePerUnit}:{}),
          accountingPrice225:pricing225,
          parcelOnly: !allowSingle,
        });
      } else {
        if(modeNow.current.operatingMode!==operatingMode||!modeNow.current.modeVerified)throw Error('تغيّر وضع التشغيل؛ راجع النموذج قبل الحفظ. (MODE-02)');
        result =
          isEditing && initialProduct?.id
            ? await updateProduct(initialProduct.id, payload, {
                expectedUpdatedAt: openedVersion,
                ...(salesOnly?{independentSalePrice:payload.retailPrice}:{}),
                accountingPrice225:pricing225,
              })
            : await addProduct(payload,salesOnly?{independentSalePrice:payload.retailPrice}:pricing225?{accountingPrice225:pricing225}:undefined);
      }

      if (result?.success) {
        productWasPersisted = true;
        if(hasFlavors&&!isEditing&&flavorDrafts.some(f=>f.barcode.trim())){
          if(!result.productId||!barcodeActor?.id)throw Error('العائلة محفوظة؛ استكمل باركود النكهات من تفاصيل المنتج، ولا تنشئها مرة أخرى (FLV-02).');
          setBarcodeRecoveryIds([result.productId]);
          await completeFamilyBarcodes(barcodeActor.id,result.productId,localStorage,flavorDrafts.map(f=>({name:f.nameAr.trim(),barcode:f.barcode.trim()})));
          setBarcodeRecoveryIds([]);
        }
        if (hasFlavors && !isEditing) {
          await refreshProductsFromSupabase();
          setToast(
            salesOnly?'تم إنشاء المنتج ونكهاته؛ التوفر يُضبط يدوياً.':result.message||'تم إنشاء المنتج وجميع نكهاته ومخزونها بنجاح.',
            'success'
          );
        }
        onClose();
        return;
      }

      await cleanupUploadedImages();

      if (result?.errorDetails?.code === 'PRODUCT_EDIT_CONFLICT' && 'conflict' in result && result.conflict) {
        setEditConflict({
          snapshot: result.conflict,
          current: snapshotToEditFields(result.conflict),
        });
        return;
      }

      const parcelError = parcelUnitSaveError(unit, salePackage, units, [
        result?.error,
        result?.errorDetails?.code,
        result?.errorDetails?.message,
        result?.errorDetails?.details,
      ]);
      if (parcelError) {
        setSubmitError({ message: parcelError });
        return;
      }
      setSubmitError({
        message: result?.error || 'فشل حفظ المنتج في Supabase.',
        code: result?.errorDetails?.code || 'PRODUCT_SAVE_FAILED',
        details: result?.errorDetails?.details,
        hint: result?.errorDetails?.hint,
      });
    } catch (error: any) {
      if (!productWasPersisted) {
        await cleanupUploadedImages();
      }

      setSubmitError({
        message:
          productWasPersisted&&flavorDrafts.some(f=>f.barcode.trim())?familyBarcodeErrorText(error):error?.message || 'حدث خطأ غير متوقع أثناء حفظ المنتج.',
        code: 'CLIENT_EXCEPTION',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if(!isEditing&&barcodeRecovery.error)return <p role="alert">{barcodeRecovery.error}</p>;
  if(!isEditing&&barcodeRecoveryIds.length&&barcodeActor?.id)return <FamilyBarcodeRecovery actor={barcodeActor.id} familyIds={barcodeRecoveryIds} initialItems={flavorDrafts.map(f=>({name:f.nameAr.trim(),barcode:f.barcode.trim()}))} onComplete={async()=>{await refreshProductsFromSupabase();onClose();}}/>;

  return (
    <>
    {salesOnly&&initialProduct?.id&&<OptionalQuantityPanel productId={initialProduct.id} disabled={!modeVerified||isSubmitting||formChanged} onBaseUnitLock={onCounterUnitLock}/>}
    {salesOnly&&!initialProduct?.id&&<p className="mb-3 text-sm text-nw-muted">عدّاد الكمية اختياري ومطفأ عند الإنشاء. احفظ المنتج أولاً ثم فعّله من تعديل المنتج إذا أردت.</p>}
    <FormFields className="nw-products-fields min-w-0"><form onSubmit={handleSubmit} onChangeCapture={()=>setFormChanged(true)} onInvalidCapture={event=>{const details=(event.target as HTMLElement).closest('details');if(details)details.open=true;}} aria-busy={isSubmitting} data-unsaved={hasFlavors} dir="rtl" className="nw-products-fields min-w-0 space-y-4 text-nw-text text-sm">
      {(validUnitsPerSalePackage>1 || isFlavorMaster || initialProduct?.flavorMasterProductId) &&
        (initialProduct?.retailPrice ?? derivedSalePricePerUnit)===0 &&
        <p role="status" className="rounded-lg border border-nw-border p-3 text-nw-warn">
          عبّي سعر {unit}؛ بدونه لا يُحسب خصم ضرر العميل
        </p>}
      <Card padded={false} className="overflow-hidden rounded-2xl border border-nw-border    ">
        <div className="flex items-center justify-between border-b border-nw-border px-3.5 py-3">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-nw-info-bg text-nw-info">
              <Package className="h-4 w-4" />
            </span>
            <div>
              <h4 className="font-black text-nw-text">هوية المنتج</h4>
              <p className="text-xs text-nw-muted">
                الاسم والقسم والوصف الظاهر للفريق
              </p>
            </div>
          </div>
          <span className="rounded-full bg-nw-info-bg px-2 py-1 text-xs font-bold text-nw-info">
            أساسي
          </span>
        </div>

        <div className="space-y-3 p-3.5" data-testid="product-identity-fields">
          <div className="flex min-w-0 items-start gap-3">
            <div className="w-24 shrink-0 space-y-2">
              <UiButton type="button" variant="plain" aria-label="اختيار صورة المنتج" style={{height:96}} onClick={()=>imageUploadInput.current?.click()}
                className="relative h-24 w-24 overflow-hidden rounded-2xl border border-nw-border bg-nw-surface-2 p-0">
                {imagePreviewSource&&!imageFailed?<img src={imagePreviewSource} alt={nameAr?'صورة '+nameAr:'معاينة صورة المنتج'} onError={()=>setImageFailed(true)} className="h-full w-full object-cover"/>:<Image className="h-7 w-7 text-nw-muted"/>}
                <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-nw-surface/90 py-1 text-xs text-nw-text"><Upload className="h-3 w-3"/>{selectedImageFile||imageUrl?'تغيير الصورة':'صورة اختيارية'}</span>
              </UiButton>
              <input ref={imageUploadInput} id="product-image-upload" aria-label="صورة المنتج من الاستديو" type="file" accept="image/*" onChange={handleImageSelection} className="sr-only"/>
              <UiButton type="button" variant="plain" onClick={()=>cameraImageInput.current?.click()} className="w-full gap-1 px-1 text-xs sm:hidden" aria-label="تصوير صورة المنتج بالكاميرا"><Camera className="h-4 w-4"/>الكاميرا</UiButton>
              <input ref={cameraImageInput} id="product-image-camera" aria-label="صورة المنتج بالكاميرا" type="file" accept="image/*" capture="environment" onChange={handleImageSelection} className="sr-only"/>
            </div>
            <div className="min-w-0 flex-1 space-y-3">
              <div className="space-y-1.5">
              <label className="block text-xs font-bold text-nw-text">
                اسم المنتج *
              </label>
              <input aria-label="اسم المنتج"
                required
                value={nameAr}
                onChange={(event) => setNameAr(event.target.value)}
                placeholder="مثال: مياه 330 مل"
                className={inputClass}
              />
              </div>
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-bold text-nw-text">
                القسم *
              </label>
              <UiButton variant="plain"
                type="button"
                onClick={() => {
                  setShowNewCategory((value) => !value);
                  setCategoryError('');
                }}
                className="flex items-center gap-1 text-xs font-bold text-nw-info"
              >
                <Plus className="h-3 w-3" />
                قسم جديد
              </UiButton>
            </div>
            <select aria-label="القسم"
              required
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
              className={inputClass}
            >
              <option value="">اختر القسم</option>
              {activeCategories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.nameAr}
                </option>
              ))}
            </select>

            {showNewCategory && (
              <div className="mt-2 rounded-xl border border-nw-border bg-nw-info-bg p-2">
                <div className="flex gap-2">
                  <input aria-label="اسم القسم الجديد"
                    value={newCategoryName}
                    onChange={(event) => {
                      setNewCategoryName(event.target.value);
                      setCategoryError('');
                    }}
                    placeholder="اسم القسم الجديد"
                    className={inputClass}
                  />
                  <UiButton variant="plain"
                    type="button"
                    onClick={createCategoryInline}
                    disabled={isCreatingCategory}
                    className="shrink-0 rounded-xl bg-nw-primary px-3 font-bold text-nw-on-primary disabled:opacity-50"
                  >
                    {isCreatingCategory ? '...' : 'إضافة'}
                  </UiButton>
                </div>
                {categoryError && (
                  <p className="mt-1.5 text-xs font-bold text-nw-bad">
                    {categoryError}
                  </p>
                )}
              </div>
            )}
          </div>
            </div>
          </div>
          {salesOnly&&<div>
            <label className="mb-1.5 block text-xs font-bold text-nw-text">
              وصف مختصر
            </label>
            <textarea aria-label="وصف المنتج"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="الحجم أو النكهة أو أي وصف يساعد الفريق على تمييز المنتج"
              rows={2}
              className={`${inputClass} resize-none`}
            />
          </div>}
          <p className="text-xs text-nw-muted">الصورة اختيارية · JPG أو PNG أو WebP · بحد أقصى 5 ميجابايت.</p>
            {selectedImageFile && (
              <div className="mt-2 flex items-center justify-between rounded-lg bg-nw-surface px-2.5 py-2">
                <span
                  className="min-w-0 truncate text-xs font-bold text-nw-ok"
                  title={selectedImageFile.name}
                >
                  جاهزة للرفع: {selectedImageFile.name}
                </span>
                <UiButton variant="plain"
                  type="button"
                  onClick={() => {
                    setSelectedImageFile(null);
                    setImageError('');
                    setImageFailed(false);
                  }}
                  className="mr-2 flex shrink-0 items-center gap-1 text-xs font-bold text-nw-muted hover:text-nw-bad"
                >
                  <X className="h-3 w-3" />
                  إلغاء الصورة المختارة
                </UiButton>
              </div>
            )}

            {imageError && (
              <p role="alert" className="mt-2 text-xs font-bold text-nw-bad">
                {imageError}
              </p>
            )}


        </div>
      </Card>

      <Card padded={false} className="rounded-2xl border border-nw-border bg-nw-surface p-3.5">
        <div className="mb-3 flex items-center gap-2">
          <Barcode className="h-4 w-4 text-nw-info" />
          <div>
            <h4 className="font-black text-nw-text">التعريف والتتبع</h4>
            <p className="text-xs text-nw-muted">
              رمز داخلي للصنف، والباركود اختياري
            </p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-bold text-nw-text">
                رمز الصنف *
              </label>
              {!isEditing && (
                <UiButton variant="plain"
                  type="button"
                  onClick={generateSku}
                  className="min-w-11 px-2 text-xs font-bold text-nw-info"
                >
                  توليد
                </UiButton>
              )}
            </div>
            <input aria-label="رمز الصنف"
              required
              value={sku}
              onChange={(event) => setSku(event.target.value)}
              placeholder="NWS-1001"
              className={`${inputClass} font-mono`}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-bold text-nw-text">
              الباركود
            </label>
            <div className="flex gap-1.5">
              <input
                value={isFlavorMaster ? '' : barcode}
                onChange={(event) => setBarcode(event.target.value)}
                inputMode="text"
                aria-label="باركود المنتج"
                placeholder={
                  isFlavorMaster ? 'لا يُستخدم للمنتج الأساسي' : 'اختياري'
                }
                disabled={isFlavorMaster}
                className={`${inputClass} min-w-0 font-mono`}
              />
              <UiButton variant="plain"
                type="button"
                onClick={() => setIsBarcodeCameraOpen(true)}
                disabled={isFlavorMaster}
                aria-label="مسح باركود المنتج بالكاميرا"
                title="مسح الباركود بالكاميرا"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-nw-border bg-nw-info-bg text-nw-info transition hover:bg-nw-info-bg disabled:cursor-not-allowed disabled:border-nw-border disabled:bg-nw-surface-2 disabled:text-nw-muted"
              >
                <Camera className="h-4 w-4" />
              </UiButton>
            </div>
            {isFlavorMaster && (
              <p className="mt-1 text-xs leading-4 text-nw-muted">
                المنتج الأساسي للتجميع فقط؛ أضف الباركود لكل نكهة قابلة للبيع.
              </p>
            )}
          </div>
        </div>
      </Card>

      <Card padded={false} className="space-y-3 rounded-2xl border border-nw-border bg-nw-surface p-3.5">
        <h4 className="font-black">طريقة البيع</h4>
        <fieldset className="grid min-w-0 gap-3 sm:grid-cols-2" aria-label="طريقة البيع">
          {!(salesOnly&&openedAsSingleUnit)&&<div className="min-w-0 space-y-2 rounded-lg border border-nw-border p-3">
            <label className="flex min-h-11 items-center gap-2 font-bold"><input type="checkbox" checked={parcelMethodSelected} onChange={event=>selectParcelMethod(event.target.checked)}/>طرد ({parcelMethodSize} باكيت)</label>
            <label className="block space-y-1 text-xs font-bold">سعر بيع الطرد<SalePriceInput inputMode="decimal" enterKeyHint="next" aria-label="سعر بيع الطرد" type="number" min="0.001" step="0.001" required disabled={!parcelMethodSelected} value={salePackagePrice === '' ? '' : parcelMethodSelected ? salePackagePrice : calculatePackagePrice(derivedSalePricePerUnit,parcelMethodSize)} onChange={event=>{setRestoreOriginal225(undefined);setSalePackagePrice(event.target.value===''?'':Number.parseFloat(event.target.value));}} className={numberInputClass}/></label>
            {(salesOnly||accounting225&&accountingParcelEnabled)&&parcelMethodSelected&&<OffParcelPriceSummary units={validUnitsPerSalePackage} single={Math.round(derivedSalePricePerUnit*1000)} parcel={Math.round(validSalePackagePrice*1000)} unit={unit}/>}
          </div>}
          <div className="min-w-0 space-y-2 rounded-lg border border-nw-border p-3">
            {offBaseUnitField}
            <label className="flex min-h-11 items-center gap-2 font-bold"><input type="checkbox" checked={allowSingle} disabled={salesOnly&&openedAsSingleUnit} onChange={event=>setAllowSingle(event.target.checked)}/>{salesOnly?unit+' مفرد':openedAsSingleUnit?'طرد كوحدة واحدة':'باكيت مفرد'}</label>
            <label className="block space-y-1 text-xs font-bold">{separatePrices?'سعر بيع '+unit:openedAsSingleUnit?'سعر الطرد كوحدة واحدة':'سعر بيع الباكيت'}<input inputMode="decimal" enterKeyHint="next" aria-label={separatePrices?'سعر بيع '+unit:openedAsSingleUnit?'سعر الطرد كوحدة واحدة':'سعر بيع الباكيت'} type="number" min="0" step={separatePrices?'0.001':'0.0001'} required disabled={!allowSingle&&!accounting225} value={separatePrices?singleSalePrice:salePackagePrice===''?'':derivedSalePricePerUnit} onChange={event=>{const value=event.target.value===''?'':Number.parseFloat(event.target.value);if(separatePrices){setRestoreOriginal225(undefined);setSingleSalePrice(value);if(validUnitsPerSalePackage===1)setSalePackagePrice(value);}else setSalePackagePrice(value===''?'':calculatePackagePrice(value||0,validUnitsPerSalePackage));}} className={numberInputClass}/></label>
          </div>
        </fieldset>

        {accounting225&&<div className="space-y-2 rounded-lg border border-nw-border p-3" aria-label="أسعار البيع بالمحاسبة">
          {parcelMethodSelected&&<div className="flex flex-wrap gap-2">
            <label className="flex min-h-11 items-center gap-2 text-sm font-bold">
              <input type="checkbox" checked={!accountingParcelEnabled} disabled={!isEditing||isSubmitting} onChange={event=>setAccountingParcelEnabled(!event.target.checked)}/>
              إيقاف بيع الطرد مؤقتاً
            </label>
            <UiButton type="button" variant="secondary" onClick={()=>{setRestoreOriginal225(undefined);setSalePackagePrice(singleFils*validUnitsPerSalePackage/1000);}}>{'احسب الطرد = العدد × سعر '+(unit||'باكيت')}</UiButton>
          </div>}
          {parcelMethodSelected&&!accountingParcelEnabled&&<p>سعر الطرد محفوظ. أزل علامة الإيقاف لإعادة تفعيله عند الحاجة.</p>}
          {accountingContext?.originalUnitPrice!=null&&<UiButton type="button" onClick={()=>restoreAccountingPrice('single')}>رجّع السعر الأصلي لـ{unit} ({formatJod(accountingContext.originalUnitPrice/1000)})</UiButton>}
          {parcelMethodSelected&&accountingContext?.originalParcelPrice!=null&&<UiButton type="button" onClick={()=>restoreAccountingPrice('parcel')}>رجّع السعر الأصلي لـ{salePackage} ({formatJod(accountingContext.originalParcelPrice/1000)})</UiButton>}
          {restoreOriginal225&&<p role="status">سيُستعاد السعر المحفوظ عند حفظ التعديلات.</p>}
          {onLossWarning&&<p role="status" className="font-bold text-nw-warn">السعر أقل من التكلفة ({formatJod(onWac/1000)}) — ستبيع بخسارة، وسنطلب تأكيدك عند الحفظ.</p>}
          {accountingPriceError&&<p role="alert" className="font-bold text-nw-bad">{accountingPriceError}</p>}
        </div>}
        {!accountingReady&&modeVerified&&<p role="status">{accountingRead?.error?'تعذر التحقق من إعداد الأسعار. أعد فتح النموذج.':'جارٍ التحقق من إعداد الأسعار.'}</p>}
        {salesOnly&&parcelMethodSelected&&!openedAsSingleUnit&&<div className="space-y-2 rounded-lg border border-nw-border p-3">
          <UiButton type="button" variant="secondary" onClick={()=>setSalePackagePrice(Math.round(derivedSalePricePerUnit*1000)*validUnitsPerSalePackage/1000)}>{'احسب الطرد = العدد × سعر '+(unit||'باكيت')}</UiButton>

          <p className="text-sm text-nw-muted">تعديل سعر الوحدة لا يغيّر سعر الطرد تلقائياً.</p>
          <label className="flex min-h-11 items-center gap-2 font-bold"><input type="checkbox" checked={confirmedPrices===pricesKey} onChange={event=>setConfirmedPrices(event.target.checked?pricesKey:'')}/>
            أؤكد سعر {unit||'باكيت'} {formatJod(derivedSalePricePerUnit)} وسعر {salePackage||'طرد'} {formatJod(validSalePackagePrice)}
          </label>
        </div>}
        {canDefineFlavorParcel && <fieldset className="space-y-2 rounded-lg border border-nw-border p-3">
          <legend className="px-1 text-sm font-bold">إضافة طرد مع إبقاء المفرد</legend>
          <label className="flex min-h-11 items-center gap-2 font-bold">
            <input type="checkbox" checked={defineFlavorParcel} onChange={event => {
              setDefineFlavorParcel(event.target.checked);
              setFlavorParcelConfirmed(false);
              setSingleContentsCount('');
              setUnitConversionConfirmed(false);
            }}/>
            {'هذا السعر سعر '+(openedUnitName||'باكيت')+'، وأريد إضافة طرد'}
          </label>
          {defineFlavorParcel && <>
            <label className="block space-y-1 text-sm font-bold">وحدة بيع الطرد المضاف
              <select className={inputClass} value={flavorParcelUnit} onChange={event => {
                setFlavorParcelUnit(event.target.value);
                setFlavorParcelConfirmed(false);
              }}>
                <option value="">اختر الوحدة</option>
                {units.filter(item => !item.isHidden && item.code !== 'PCS' && item.nameAr !== unit)
                  .map(item => <option key={item.id} value={item.nameAr}>{item.nameAr}</option>)}
              </select>
            </label>
            <label className="block space-y-1 text-sm font-bold">{'كم '+(openedUnitName||'باكيت')+' بالطرد المضاف'}
              <input className={numberInputClass} type="number" min="2" max="2147483647" step="1"
                inputMode="numeric" value={flavorParcelCount} onChange={event => {
                  setFlavorParcelCount(event.target.value);
                  setFlavorParcelManualPrice(null);
                  setFlavorParcelConfirmed(false);
                }}/>
            </label>
            {isFlavorMaster && <p className="text-sm text-nw-muted">بعد حفظ تعريف الطرد، اختر النكهات المسموحة من إعداد الطرد المشكّل.</p>}
            <label className="block space-y-1 text-sm font-bold">سعر الطرد المضاف
              <OffPriceInput aria-label="سعر الطرد المضاف" className={numberInputClass} type="number" min="0.001" step="0.001" inputMode="decimal"
                value={flavorParcelManualPrice===null?(Number.isSafeInteger(flavorParcelPriceFils)?flavorParcelPriceFils/1000:''):flavorParcelManualPrice}
                onChange={event=>{setFlavorParcelManualPrice(event.target.value===''?'':Number(event.target.value));setFlavorParcelConfirmed(false);}}/>
            </label>
            <OffParcelPriceSummary units={flavorParcelSize} single={Math.round(openedSinglePrice*1000)} parcel={flavorParcelPriceFils} unit={openedUnitName}/>
            <UiButton type="button" variant="secondary" onClick={()=>{setFlavorParcelManualPrice(null);setFlavorParcelConfirmed(false);}}>{'احسب الطرد = العدد × سعر '+(openedUnitName||'باكيت')}</UiButton>
            <p className="text-sm text-nw-muted">{'يبقى سعر '+(openedUnitName||'باكيت')+' والبيع المفرد كما هما. يمكن تخفيض سعر الطرد دون زيادة على مجموع وحداته.'}</p>

            {flavorParcelReady && <label className="flex min-h-11 items-center gap-2 text-sm font-bold">
              <input type="checkbox" checked={flavorParcelConfirmed} onChange={event => setFlavorParcelConfirmed(event.target.checked)}/>
              أؤكد سعر الطرد {formatJod(flavorParcelPriceFils / 1000)} والإبقاء على سعر {openedUnitName} {formatJod(openedSinglePrice)}
            </label>}
          </>}
        </fieldset>}
        {canEditBaseUnit&&!defineFlavorParcel&&<fieldset className="space-y-2 rounded-lg border border-nw-border p-3">
          <legend className="px-1 text-sm font-bold">تعريف محتوى وحدة البيع</legend>
          <p className="text-sm font-bold">{'هذا السعر سعر '+(openedUnitName||'باكيت')+'، وأريد تحديد محتواه'}</p>
          <p className="text-sm text-nw-muted">حوّل {openedUnitName} إلى عدد حقيقي من وحدات المحتوى. يبقى سعر {openedUnitName} نفسه والبيع بها فقط؛ يمكن تفعيل المفرد لاحقاً. الفواتير السابقة تبقى بوحداتها وأسعارها المسجّلة.</p>
          {singleContentsCount!==''&&Number(singleContentsCount)>=2&&<label className="block space-y-1 text-sm font-bold">سعر {contentUnit||'باكيت'} المرجعي بعد تعريف المحتوى
            <input aria-label="سعر الوحدة المرجعي بعد تعريف المحتوى" className={numberInputClass} type="number" min="0.001" step="0.001" inputMode="decimal" value={convertedUnitPrice===null?conversionUnitPrice:convertedUnitPrice}
              onChange={event=>{setConvertedUnitPrice(event.target.value===''?'':Number(event.target.value));setUnitConversionConfirmed(false);}}/>
            <span className="block text-xs font-normal text-nw-muted">البيع المفرد يبقى مطفأً؛ راجع هذا السعر قبل تفعيله. القيمة المقترحة مقربة إلى الفلس الأعلى، وسعر وحدة البيع القديمة يبقى كما هو.</span>
          </label>}
          <label className="block space-y-1 text-sm font-bold">وحدة المحتوى بعد التحويل<select aria-label="وحدة المحتوى بعد التحويل" className={inputClass} value={contentUnit} onChange={event=>{setContentUnit(event.target.value);setUnitConversionConfirmed(false);}}><option value="">اختر الوحدة</option>{units.filter(item=>!item.isHidden&&item.nameAr!==openedUnitName).map(item=><option key={item.id} value={item.nameAr}>{item.nameAr}</option>)}</select></label>
          <label className="block space-y-1 text-sm font-bold">عدد وحدات المحتوى الفعلي في وحدة البيع
            <input type="number" inputMode="numeric" min="2" max="2147483647" step="1" value={singleContentsCount}
              onChange={event=>{setSingleContentsCount(event.target.value);setUnitConversionConfirmed(false);}} className={numberInputClass}/>
          </label>
          <label className="flex min-h-11 items-center gap-2 text-sm font-bold">
            <input type="checkbox" checked={unitConversionConfirmed} onChange={event=>setUnitConversionConfirmed(event.target.checked)}/>
            أؤكد التحويل والبيع بوحدة {openedUnitName} فقط بالسعر نفسه
          </label>
        </fieldset>}
        {!parcelMethodSelected&&!allowSingle&&<p role="alert" className="text-nw-bad">اختر طريقة بيع واحدة على الأقل.</p>}
        {(isFlavorMaster||hasFlavors)&&<ProductFormParcelCapability salesOnly={salesOnly} familyId={initialProduct?.id} dirty={formChanged} busy={isSubmitting} onOpen={familyProductId=>openModal('parcel_configuration',{familyProductId})}/>}
        <div className="flex flex-wrap items-end gap-2">
          {!withoutParcel && <label className="min-w-0 flex-1 text-xs font-bold">الطرد فيه<input inputMode="numeric" enterKeyHint="next" aria-label={'عدد '+unit+(salesOnly?' في طرد التغليف':' في طرد الشراء')} type="number" min="1" step="1" required value={unitsPerPackage} onChange={event=>changeParcelContents(event.target.value)} className={numberInputClass}/></label>}
          {!salesOnly&&<label className="min-w-0 flex-1 text-xs font-bold">{withoutParcel?'البيع بالوحدة':'محتوى الطرد'}<select aria-label="الوحدة الأساسية" aria-describedby={isEditing&&!canEditBaseUnit?'product-base-unit-locked':undefined} className={inputClass} value={unit} onChange={event=>{setUnit(event.target.value);setUnitChangeConfirmed(false);setSingleContentsCount('');setUnitConversionConfirmed(false);}} disabled={isEditing&&!canEditBaseUnit}>{Array.from(new Set([unit,...units.filter(item=>salesOnly?!item.isHidden:isContentUnitOption(item)).map(item=>item.nameAr)])).map(name=><option key={name} value={name}>{name}</option>)}</select>{isEditing&&!canEditBaseUnit&&<span id="product-base-unit-locked" className="mt-1 block font-normal text-nw-muted">لا يمكن تغيير الوحدة بعد إنشاء الصنف</span>}</label>}
        </div>
        {canEditSingleUnit&&<p className="text-xs text-nw-muted">لإضافة وحدة جديدة: المنتجات ← الطرود والوحدات، ثم ارجع للتعديل. لا يُفترض عدد محتوى تلقائياً.</p>}
        {!salesOnly&&canEditSingleUnit&&unit!==openedUnitName&&<label className="flex min-h-11 items-center gap-2 text-sm font-bold"><input type="checkbox" checked={unitChangeConfirmed} onChange={event=>setUnitChangeConfirmed(event.target.checked)}/>أؤكد تغيير اسم وحدة البيع دون تغيير السعر</label>}
        {!salesOnly&&<>
        <h4 className="border-t border-nw-border pt-3 font-black">سعر الشراء المقترح</h4>
        <div className={"grid min-w-0 items-end gap-2 "+(withoutParcel?"grid-cols-[auto_minmax(0,1fr)]":"grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)]")} role="group" aria-label="أسعار الشراء والبيع">
          <span/>{!withoutParcel&&<span className="text-center text-xs font-bold">الطرد</span>}<span className="text-center text-xs font-bold">{unit}</span>
          <strong className="py-3 text-xs">شراء</strong>
          {!withoutParcel&&<label className="min-w-0 space-y-1 text-xs font-bold">سعر شراء الطرد<input inputMode="decimal" enterKeyHint="next" aria-label={"سعر شراء الطرد"} type="number" min="0.001" step="0.001" required value={defaultPurchasePrice} onChange={event=>changePackagePurchasePrice(event.target.value)} className={numberInputClass}/></label>}
          <label className="min-w-0 space-y-1 text-xs font-bold">{`سعر شراء ${unit}`}<input inputMode="decimal" enterKeyHint="next" aria-label={`سعر شراء ${unit}`} type="number" min="0" step="0.0001" required value={unitPurchasePrice} onChange={event=>changeUnitPurchasePrice(event.target.value)} className={numberInputClass}/></label>
        </div>
        {differentSaleParcel&&<p className="text-xs text-nw-muted">طرد الشراء {validUnitsPerPackage} {unit}؛{parcelMethodSelected?'طرد البيع '+validUnitsPerSalePackage+' '+unit:'البيع بالمفرد' }.</p>}
        <ProfitCard label={!parcelMethodSelected?'ربح '+unit+' التقريبي':'ربح الطرد التقريبي'} profit={purchaseQuoteProfit.profitPerUnit} margin={purchaseQuoteProfit.marginPercentage}/>
        <p className="text-xs text-nw-muted">الربح التقريبي من سعر الشراء المقترح. سعر البيع لا يتغير تلقائياً عند الاستلام.</p>
        {costIsFromStock && costState && (
          <div data-testid="product-average-cost" className="mt-3 rounded-xl border border-nw-border bg-nw-info-bg px-3 py-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-nw-info">متوسط التكلفة الحالي — يتحدّث من الاستلام</span>
              <strong className="text-sm text-nw-text">
                <bdi dir="ltr">{formatJod(currentUnitCostInMinorUnits(costState) / 1000)}</bdi> {CURRENCY} لكل {unit}
              </strong>
            </div>
            <p className="mt-1 text-xs text-nw-muted">
              سعرا الشراء أعلاه افتراضيان لأوامر الشراء فقط، وحفظ المنتج لا يغيّر متوسط التكلفة.
            </p>
          </div>
        )}
        </>}
      </Card>

      <details className="space-y-3 rounded-2xl border border-nw-border bg-nw-surface p-3.5">
        <summary className="min-h-11 cursor-pointer font-bold">{salesOnly?'متقدم: التغليف والعلامة التجارية':'متقدم: التغليف والمخزون والصورة'}</summary>
        {!salesOnly&&<>
        <label className="flex min-h-11 items-center gap-2 font-bold"><input type="checkbox" checked={differentSaleParcel} disabled={withoutParcel} onChange={event=>{setDifferentSaleParcel(event.target.checked);if(!event.target.checked){setUnitsPerSalePackage(validUnitsPerPackage);if(!accounting225||validUnitsPerPackage===1)setSalePackagePrice(calculatePackagePrice(derivedSalePricePerUnit,validUnitsPerPackage));}}}/>طرد بيع مختلف عن طرد الشراء</label>
        {differentSaleParcel&&<label className="block text-xs font-bold">عدد {unit} في طرد البيع<input inputMode="numeric" enterKeyHint="next" aria-label={'عدد '+unit+' في طرد البيع'} type="number" min="1" step="1" required value={unitsPerSalePackage} onChange={event=>setUnitsPerSalePackage(event.target.value===''?'':Number.parseInt(event.target.value,10))} className={numberInputClass}/></label>}
        </>}
          <div>
            <label className="mb-1.5 block text-xs font-bold text-nw-text">
              العلامة التجارية
            </label>
            <select aria-label="العلامة التجارية"
              value={brandId}
              onChange={(event) => setBrandId(event.target.value)}
              className={inputClass}
            >
              <option value="">بدون علامة تجارية</option>
              {activeBrands.map((brand) => (
                <option key={brand.id} value={brand.id}>
                  {brand.nameAr}
                </option>
              ))}
            </select>
          </div>

          {!salesOnly&&<div>
            <label className="mb-1.5 block text-xs font-bold text-nw-text">
              وصف مختصر
            </label>
            <textarea aria-label="وصف المنتج"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="الحجم أو النكهة أو أي وصف يساعد الفريق على تمييز المنتج"
              rows={2}
              className={`${inputClass} resize-none`}
            />
          </div>}

          {!salesOnly&&<div className="space-y-2">
            <UiButton variant="plain"
              type="button"
              onClick={() => setShowImageUrlInput((value) => !value)}
              className="mt-2 text-xs font-bold text-nw-muted hover:text-nw-info"
            >
              {showImageUrlInput
                ? 'إخفاء خيار الرابط'
                : 'أو استخدام رابط صورة مباشر'}
            </UiButton>

            {showImageUrlInput && (
              <input aria-label="رابط صورة المنتج"
                type="url"
                value={imageUrl}
                onChange={(event) => {
                  setImageUrl(event.target.value);
                  setSelectedImageFile(null);
                  setImageError('');
                  setImageFailed(false);
                }}
                placeholder="https://..."
                className={`${inputClass} mt-2`}
              />
            )}
          </div>}

      {!salesOnly&&<>
      <Card padded={false} className="rounded-2xl border border-nw-border bg-nw-surface p-3.5">
        <div className="mb-3 flex items-center gap-2">
          <Warehouse className="h-4 w-4 text-nw-info" />
          <div>
            <h4 className="font-black text-nw-text">ضبط المخزون</h4>
            <p className="text-xs text-nw-muted">
              الرصيد يتحرك لاحقًا من الاستلام والطلبات تلقائيًا
            </p>
          </div>
        </div>

        {!isEditing && (
          <div className="mb-3">
            <label className="mb-1.5 block text-xs font-bold text-nw-text">
              المستودع الافتراضي للصنف *
            </label>
            <WarehouseChoice options={warehouses} branchId={activeBranch?.id} value={warehouseId} onSingle={setWarehouseId}>
            <select aria-label="المستودع"
              required
              value={warehouseId}
              onChange={(event) => setWarehouseId(event.target.value)}
              className={inputClass}
            >
              <option value="">اختر المستودع</option>
              {warehouses.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                  {warehouse.name}
                </option>
              ))}
            </select>
            </WarehouseChoice>
          </div>
        )}

        {!isEditing && (
          <div className="mb-3 flex items-center gap-2 rounded-xl border border-nw-border bg-nw-ok-bg px-3 py-2 text-xs font-bold text-nw-ok">
            <Package className="h-3.5 w-3.5 shrink-0" />
            يُنشأ الصنف برصيد صفر؛ أدخل البضاعة الفعلية من شاشة الاستلام.
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="mb-1.5 block text-xs font-bold text-nw-warn">
              تنبيه عند (طرد)
            </label>
            <input inputMode="numeric" enterKeyHint="next" aria-label="حد الطلب"
              type="number"
              min="0"
              step="1"
              required
              value={reorderLevel}
              onChange={(event) =>
                setReorderLevel(
                  event.target.value === ''
                    ? ''
                    : Number.parseInt(event.target.value, 10)
                )
              }
              className={numberInputClass}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-bold text-nw-muted">
              سقف المستودع (طرد)
            </label>
            <input inputMode="numeric" enterKeyHint="next" aria-label="سقف المستودع"
              type="number"
              min="0"
              step="1"
              value={maxStockLevel}
              onChange={(event) =>
                setMaxStockLevel(
                  event.target.value === ''
                    ? ''
                    : Number.parseInt(event.target.value, 10)
                )
              }
              placeholder="اختياري"
              className={numberInputClass}
            />
            <p className="mt-1 text-xs leading-4 text-nw-muted">
              اختياري: كمية لا تريد تجاوزها عند الشراء، ولا تمنع البيع.
            </p>
          </div>
        </div>

        <div className="mt-3 flex items-start gap-2 rounded-xl border border-nw-border bg-nw-info-bg p-2.5 text-xs leading-5 text-nw-muted">
          <Boxes className="mt-0.5 h-3.5 w-3.5 shrink-0 text-nw-info" />
          كل القيم هنا بعدد الطرود؛ كل طرد ={' '}
          {validUnitsPerSalePackage} {unit}. النظام يحولها تلقائيًا إلى {unit}
          عند الحفظ والحساب.
        </div>

        {isEditing && (
          <div className="mt-3 flex items-center justify-between rounded-xl border border-nw-border bg-nw-surface-2 px-3 py-2">
            <span className="flex items-center gap-1.5 text-xs font-bold text-nw-muted">
              <Boxes className="h-3.5 w-3.5 text-nw-info" />
              الرصيد الحالي لا يُعدل من بطاقة المنتج
            </span>
            <strong className="text-nw-warn">
              {currentStockSalePackages} طرد
              {currentStockLooseUnits > 0
                ? ` + ${currentStockLooseUnits} ${unit}`
                : ''}
            </strong>
          </div>
        )}

        <div className="mt-3 flex items-start gap-2 rounded-xl bg-nw-surface-2 p-2.5 text-xs leading-5 text-nw-muted">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-nw-info" />
          تاريخ الصلاحية ورقم التشغيلة يُسجلان عند استلام شحنة المورد،
          لأن كل شحنة قد تحمل صلاحية مختلفة.
        </div>
      </Card>
      </>}

      {!isEditing && (
        <Card padded={false}
          className={`overflow-hidden rounded-2xl border transition-colors ${
            hasFlavors
              ? 'border-nw-border bg-nw-surface'
              : 'border-nw-border bg-nw-surface'
          }`}
        >
          <div className="flex items-center justify-between gap-3 p-3.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                  hasFlavors
                    ? 'bg-nw-info-bg text-nw-info'
                    : 'bg-nw-mute-bg text-nw-muted'
                }`}
              >
                <Palette className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <h4 className="font-black text-nw-text">
                  هل لهذا المنتج نكهات؟
                </h4>
                <p className="mt-0.5 text-xs leading-4 text-nw-muted">
                  {salesOnly?'السعر والطرد موحّدان، والتوفر يُضبط لكل نكهة يدوياً':'السعر والطرد موحّدان، والمخزون يُتابع لكل نكهة وحدها'}
                </p>
              </div>
            </div>

            <UiButton variant="plain"
              type="button"
              role="switch"
              aria-checked={hasFlavors}
              onClick={toggleFlavorMode}
              className={`flex shrink-0 items-center gap-2 rounded-full border px-2.5 py-1.5 font-black transition ${
                hasFlavors
                  ? 'border-nw-border bg-nw-info-bg text-nw-info'
                  : 'border-nw-border bg-nw-surface-2 text-nw-muted'
              }`}
            >
              <span>{hasFlavors ? 'نعم' : 'لا'}</span>
              <SwitchTrack enabled={hasFlavors} />
            </UiButton>
          </div>

          {hasFlavors && (
            <div className="space-y-3 border-t border-nw-border p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <strong className="text-xs text-nw-info">
                    النكهات الحالية عند الإنشاء
                  </strong>
                  <p className="mt-0.5 text-xs text-nw-muted">
                    مثال: جبنة، حار، ملح وخل
                  </p>
                </div>
                <span className="rounded-full bg-nw-info-bg px-2 py-1 text-xs font-black text-nw-info">
                  {flavorDrafts.length} نكهة
                </span>
              </div>

              <div className="space-y-2.5">
                {flavorDrafts.map((draft, index) => (
                  <div
                    key={draft.id}
                    className="rounded-2xl border border-nw-border bg-nw-surface-2 p-3"
                  >
                    <div className="mb-2.5 flex items-center justify-between">
                      <span className="flex h-6 min-w-6 items-center justify-center rounded-lg bg-nw-info-bg px-1.5 text-xs font-black text-nw-info">
                        {index + 1}
                      </span>
                      {flavorDrafts.length > 1 && (
                        <UiButton variant="plain"
                          type="button"
                          onClick={() => removeFlavorDraft(draft.id)}
                          aria-label={`حذف النكهة ${index + 1}`}
                          className="flex h-7 w-7 items-center justify-center rounded-lg text-nw-muted transition hover:bg-nw-bad-bg hover:text-nw-bad"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </UiButton>
                      )}
                    </div>

                    <div className="grid grid-cols-[minmax(0,1fr)_52px] gap-2 max-[390px]:grid-cols-[minmax(0,1fr)_48px]">
                      <div>
                        <label className="mb-1.5 block text-xs font-bold text-nw-muted">
                          اسم النكهة *
                        </label>
                        <input
                          type="text"
                          required
                          value={draft.nameAr}
                          onChange={(event) =>
                            updateFlavorDraft(draft.id, {
                              nameAr: event.target.value,
                            })
                          }
                          placeholder="مثلاً: جبنة"
                          className={inputClass}
                        />
                      </div>

                      <div>
                        <label className="mb-1.5 block text-center text-xs font-bold text-nw-muted">
                          صورة
                        </label>
                        <label className="flex h-11 cursor-pointer items-center justify-center overflow-hidden rounded-xl border border-dashed border-nw-border bg-nw-surface text-nw-muted transition hover:border-nw-border hover:text-nw-info">
                          {draft.imagePreview ? (
                            <img
                              src={draft.imagePreview}
                              alt={`معاينة ${draft.nameAr || `النكهة ${index + 1}`}`}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <Image className="h-4 w-4" />
                          )}
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            onChange={(event) =>
                              selectFlavorImage(
                                draft.id,
                                event.target.files?.[0] || null
                              )
                            }
                            className="sr-only"
                          />
                        </label>
                      </div>
                    </div>
                      <div className="mt-3 min-w-0">
                        <label className="mb-1.5 block text-xs font-bold">باركود النكهة (اختياري)
                          <input aria-label={`باركود النكهة (اختياري) ${index+1}`} value={draft.barcode} onChange={event=>updateFlavorDraft(draft.id,{barcode:event.target.value})} inputMode="text" className={inputClass}/>
                        </label>
                        <UiButton type="button" variant="plain" aria-label={`مسح باركود النكهة بالكاميرا ${index+1}`} onClick={()=>setFlavorCameraId(draft.id)}><Camera className="h-4 w-4"/>مسح بالكاميرا</UiButton>
                      </div>
                  </div>
                ))}
              </div>

              <UiButton variant="plain"
                type="button"
                disabled={flavorDrafts.length >= 30}
                onClick={() =>
                  setFlavorDrafts((current) => [
                    ...current,
                    createFlavorDraft(),
                  ])
                }
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-nw-border bg-nw-info-bg py-2.5 font-black text-nw-info transition hover:bg-nw-info-bg disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
                إضافة نكهة أخرى
              </UiButton>

              <div className="flex items-start gap-2 rounded-xl border border-nw-border bg-nw-ok-bg p-2.5 text-xs leading-5 text-nw-muted">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-nw-ok" />
                عند الحفظ يُنشأ تعريف المنتج ونكهاته معًا برصيد صفر. تدخل
                {salesOnly?'التوفر لاحقاً من بطاقة المنتج، دون تتبع كميات أو تكلفة.':'البضاعة لاحقًا من الاستلام، ولكل نكهة مخزونها وتكلفتها.'}
              </div>
            </div>
          )}
        </Card>
      )}

      {isEditing &&
        (initialProduct?.isFlavorMaster || currentFlavors.length > 0) && (
          <Card padded={false} className="rounded-2xl border border-nw-border bg-nw-info-bg p-3.5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Palette className="h-4 w-4 shrink-0 text-nw-info" />
                  <h4 className="font-black text-nw-text">
                    النكهات الحالية
                  </h4>
                </div>
                <p className="mt-1 text-xs leading-4 text-nw-muted">
                  {salesOnly?'لكل نكهة رمز صنف مستقل وتوفر يدوي.':'لكل نكهة رمز صنف مستقل ومخزون وتكلفة خاصة بها.'}
                </p>
              </div>
              <UiButton variant="plain"
                type="button"
                onClick={() => {
                  if (!initialProduct) return;
                  openModal('view_product', initialProduct);
                }}
                className="shrink-0 rounded-xl bg-nw-primary px-3 py-2 text-xs font-black text-nw-on-primary"
              >
                إدارة النكهات
              </UiButton>
            </div>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {currentFlavors.map((flavor) => (
                <div
                  key={flavor.id}
                  className="rounded-xl border border-nw-border bg-nw-surface p-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <strong className="truncate text-xs text-nw-text">
                      {flavor.flavorNameAr || flavor.nameAr}
                    </strong>
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-black ${
                        flavor.status === 'hidden'
                          ? 'bg-nw-mute-bg text-nw-text'
                          : 'bg-nw-ok-bg text-nw-ok'
                      }`}
                    >
                      {flavor.status === 'hidden' ? 'متوقفة' : 'نشطة'}
                    </span>
                  </div>
                  <p className="mt-1 truncate font-mono text-xs text-nw-muted">
                    رمز الصنف: {flavor.sku}
                    {flavor.barcode ? ` • ${flavor.barcode}` : ''}
                  </p>
                </div>
              ))}
            </div>
          </Card>
        )}



      </details>

      {editConflict && (
        <ProductEditConflictPanel
          rows={salesOnly?conflictRows.filter(row=>!['defaultPurchasePrice','reorderPackages','maxPackages'].includes(row.field)):conflictRows}
          statusChange={
            editConflict.snapshot.isActive !== openedActive
              ? { mine: openedActive, current: editConflict.snapshot.isActive }
              : undefined
          }
          formatValue={formatConflictValue}
          onReapply={reapplyMyEdits}
        />
      )}

      {reappliedNotice && (
        <p role="status" data-testid="product-edit-reapplied" className="rounded-2xl border border-nw-border bg-nw-info-bg p-3 text-sm font-bold text-nw-info">
          طُبّقت تعديلاتك فوق القيم الحالية. راجعها ثم اضغط «حفظ التعديلات».
        </p>
      )}

      {priceLoss225&&<PriceLossPrompt225 proof={priceLoss225} onRespond={respondToPriceLoss225}/>}
      {submitError && (
        <div className="rounded-2xl border border-nw-border bg-nw-bad-bg p-3 text-nw-bad">
          <div className="flex items-center gap-2 font-black text-nw-bad">
            <AlertTriangle className="h-4 w-4" />
            تعذر حفظ المنتج
          </div>
          <p className="mt-1.5 font-bold">{submitError.message}</p>
          {submitError.code && (
            <p className="mt-1 font-mono text-xs text-nw-bad">
              {submitError.code}
            </p>
          )}
        </div>
      )}

      <div className="sticky bottom-0 z-10 -mx-1 flex gap-2 border-t border-nw-border bg-nw-surface-2 px-1 pt-3 backdrop-blur">
        <UiButton variant="plain"
          type="submit"
          disabled={isSubmitting||!modeVerified||!accountingReady||Boolean(accountingPriceError)||(salesOnly&&Boolean(offParcelPriceError||offAddedPriceError||offUnitConflict))}
          className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-nw-primary py-3 font-black text-nw-on-primary shadow-lg shadow-none transition active:scale-[0.98] disabled:opacity-50"
        >
          <CheckCircle2
            className={`h-4 w-4 ${isSubmitting ? 'animate-spin' : ''}`}
          />
          {isSubmitting
            ? 'جاري الحفظ...'
            : isEditing
              ? 'حفظ التعديلات'
              : hasFlavors
                ? `إنشاء المنتج و${flavorDrafts.length} نكهة`
                : 'إنشاء المنتج'}
        </UiButton>
        <UiButton variant="plain"
          type="button"
          onClick={onClose}
          disabled={isSubmitting}
          className="rounded-xl bg-nw-mute-bg px-5 font-bold text-nw-text"
        >
          إلغاء
        </UiButton>
      </div>

      <BarcodeCameraCaptureModal
        isOpen={(isBarcodeCameraOpen && !isFlavorMaster) || Boolean(flavorCameraId)}
        onClose={() => {setIsBarcodeCameraOpen(false);setFlavorCameraId(null);}}
        onCapture={value=>{if(flavorCameraId){updateFlavorDraft(flavorCameraId,{barcode:value.trim()});setFlavorCameraId(null);}else captureBarcode(value);}}
        startScanner={startBarcodeScanner}
      />
    </form></FormFields>
    </>
  );
};

const ProfitCard: React.FC<{
  label: string;
  profit: number;
  margin: number;
}> = ({ label, profit, margin }) => (
  <div className="rounded-xl border border-nw-border bg-nw-surface-2 p-2.5">
    <span className="text-xs font-bold text-nw-muted">{label}</span>
    <div
      className={`mt-0.5 flex items-end justify-between ${
        profit >= 0 ? 'text-nw-ok' : 'text-nw-bad'
      }`}
    >
      <strong className="text-sm">
        {formatJod(profit)} {CURRENCY}
      </strong>
      <span className="font-mono text-xs">%{margin.toFixed(1)}</span>
    </div>
  </div>
);
