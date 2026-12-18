import type {Product} from '../../types';
import {posStockShortageCopy} from '../../utils/posStockCopy';
import {MoneyText,ProductGlyph,UiButton} from '../../components/ui';
import type {PosSingleProductMode} from './saleMethods';
import {singleSaleUnitLabel,packageSaleUnitLabel,unsafeLiteParcelPrice,PARCEL_DEFINITION_MESSAGE} from '../../../customer-web/src/utils/saleUnitLabels';

export function PosProductCard({product,stock,parcelQuantity,unitQuantity,disabled,onAdd,onReduce,quantityTracked=true,manualAvailable}:{
  product:Product;stock:number;parcelQuantity:number;unitQuantity:number;disabled:boolean;
  quantityTracked?:boolean;manualAvailable?:boolean;
  onAdd:(mode:PosSingleProductMode)=>void;onReduce:(mode:PosSingleProductMode)=>void;
}){
  const unitsPerPackage=product.unitsPerSalePackage??1;
  const parcel=unitsPerPackage>1&&product.parcelSaleEnabled!==false,unit=!product.parcelOnly;
  const packageLabel=packageSaleUnitLabel(product.salePackage,product.purchasePackage,true,product.unit);
  const unsafeParcel=unsafeLiteParcelPrice(!quantityTracked,unitsPerPackage,product.salePackagePrice,product.retailPrice);
  const methods=[...(parcel?[{mode:'legacy_single_sku_parcel' as const,label:packageLabel,price:product.salePackagePrice,quantity:parcelQuantity}]:[]),
    ...(unit?[{mode:'base_unit' as const,label:singleSaleUnitLabel(product.unit,true),price:product.retailPrice,quantity:unitQuantity}]:[])];
  return <article data-pos-product={product.id} data-in-basket={parcelQuantity+unitQuantity>0} className={'min-w-0 space-y-3 rounded-2xl border bg-nw-surface p-3 '+(parcelQuantity+unitQuantity>0?'border-nw-primary ring-1 ring-nw-primary':'border-nw-border')}>
    <div className="flex min-w-0 items-center gap-3">
      <ProductGlyph name={product.nameAr} image={product.imageUrl} className="h-14 w-14 shrink-0"/>
      <div className="min-w-0"><h3 className="break-words text-sm font-bold">{product.nameAr}</h3>
        <bdi dir="ltr" className="block break-all text-xs text-nw-muted">{product.barcode}</bdi>
        {quantityTracked?<p className={'text-xs '+(stock<=product.reorderLevel?'text-nw-warn':'text-nw-muted')}>{stock===0?posStockShortageCopy(product.nameAr,product.unit,0,1):<><bdi dir="ltr">{stock}</bdi> {singleSaleUnitLabel(product.unit,true)} · متوفر</>}</p>
          :<p className={'text-xs '+(manualAvailable===false?'text-nw-warn':'text-nw-muted')}>{manualAvailable===undefined?'جارٍ التحقق من التوفر':manualAvailable?'متوفر يدوياً':'غير متوفر — البيع يحتاج تأكيداً'}</p>}
      </div>
    </div>
    {product.parcelOnly&&<p className="text-xs font-bold text-nw-info">طرد فقط</p>}
    {unsafeParcel&&<p role="status" className="text-xs text-nw-warn">{PARCEL_DEFINITION_MESSAGE}</p>}
    {!quantityTracked&&parcel&&<p className="text-xs text-nw-muted">{packageLabel} ({unitsPerPackage} {singleSaleUnitLabel(product.unit,true)})</p>}
    <div className="space-y-2">
      {methods.map((method,index)=>{
        const priceReady=typeof method.price==='number'&&Number.isFinite(method.price)&&method.price>=0;
        return <div key={method.mode} data-pos-sale-method={method.mode} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2">
          <UiButton data-pos-product-card={index===0?product.id:undefined} data-pos-add-method={method.mode}
            aria-label={`إضافة ${method.label} من ${product.nameAr}`} disabled={disabled||!priceReady||(unsafeParcel&&method.mode!=='base_unit')||(quantityTracked&&stock<(method.mode==='base_unit'?1:product.unitsPerSalePackage??1))}
            onKeyDown={event=>{if(event.key==='Enter'&&event.repeat)event.preventDefault();}}
            onClick={()=>onAdd(method.mode)} className="min-w-0 flex-wrap justify-start px-2 text-xs">
            <span aria-hidden="true">+</span> {method.label} {priceReady?<MoneyText amount={method.price!}/>:<span>السعر غير متاح</span>}
          </UiButton>
          <output data-pos-product-quantity={index===0?product.id:undefined} data-pos-method-quantity={method.mode}
            aria-label={`عدد ${method.label} ${product.nameAr}`} className="nw-num min-w-5 text-center font-bold">{method.quantity}</output>
          <UiButton aria-label={`تقليل ${method.label} من ${product.nameAr}`} disabled={disabled||method.quantity===0}
            className="w-11 px-0" onClick={()=>onReduce(method.mode)}>−</UiButton>
        </div>;
      })}
    </div>
  </article>;
}
