import {SegmentedControl,UiButton} from './Controls';
import {useId,useState} from 'react';
export type ReceivingUnitMode='base_unit'|'package';
interface Props {
 unitName:string;mode:ReceivingUnitMode;hasPackage:boolean;quantity:number;
 unitsPerPackage:number;priceJod:number;packageName:string;disabled?:boolean;minimum?:number;maximum?:number;
 onMode:(mode:ReceivingUnitMode)=>void;onQuantity:(value:number)=>void;
 onContents:(value:number)=>void;onPrice:(value:number)=>void;onPackageName:(value:string)=>void;
}
/** Input convenience only. No WAC or inventory business calculation lives here. */
export function ReceivingUnitFields(p:Props){
 const [editingContents,setEditingContents]=useState(false);
 const quantityId=useId();
 const minimum=p.minimum??1;
 const canStep=Number.isSafeInteger(p.quantity)&&!p.disabled;
 const label=p.mode==='base_unit'?p.unitName:'طرد';
 return <div className="min-w-0 space-y-3">
  <SegmentedControl touchSize label="وحدة الاستلام" value={p.mode} disabled={p.disabled}
   options={p.hasPackage?[{value:'base_unit',label:p.unitName},{value:'package',label:'طرد'}]:[{value:'base_unit',label:p.unitName}]}
   onChange={p.onMode}/>
  <div className="nw-receiving-inputs grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
   <div className="min-w-0 space-y-1 text-sm">
    <label htmlFor={quantityId}>كم {label}؟</label>
    <div className="nw-receiving-quantity">
     <button type="button" className="hidden" aria-label={`زيادة كمية ${label}`} disabled={!canStep||p.quantity>=(p.maximum??Number.MAX_SAFE_INTEGER)||p.quantity<minimum-1} onClick={()=>p.onQuantity(p.quantity+1)}>+</button>
     <input id={quantityId} enterKeyHint="next" className="w-full" aria-label={`كم ${label}؟`} type="number" inputMode="numeric" step="1" min={p.minimum??1} max={p.maximum} disabled={p.disabled} value={p.quantity} onChange={e=>p.onQuantity(Number(e.target.value))}/>
     <button type="button" className="hidden" aria-label={`إنقاص كمية ${label}`} disabled={!canStep||p.quantity<=minimum} onClick={()=>p.onQuantity(p.quantity-1)}>−</button>
    </div>
   </div>
   {p.mode==='package'&&<div className="min-w-0 space-y-1 text-sm"><div className="flex flex-wrap items-center gap-2"><span>الطرد فيه {p.unitsPerPackage} {p.unitName}</span><UiButton type="button" variant="plain" disabled={p.disabled} aria-expanded={editingContents} onClick={()=>setEditingContents(value=>!value)}>{editingContents?'تم':'تعديل محتوى الطرد'}</UiButton></div>{editingContents&&<label className="block">كم {p.unitName} بالطرد؟<input enterKeyHint="next" className="w-full" aria-label={`كم ${p.unitName} بالطرد؟`} type="number" inputMode="numeric" min="1" step="1" disabled={p.disabled} value={p.unitsPerPackage} onChange={e=>p.onContents(Number(e.target.value))}/></label>}</div>}
   <label className="min-w-0 space-y-1 text-sm">سعر {label}<input inputMode="decimal" enterKeyHint="next" className="w-full" aria-label={`سعر ${label}`} type="number" min="0" step="0.001" disabled={p.disabled} value={p.priceJod} onChange={e=>p.onPrice(Number(e.target.value))}/></label>
  </div>
  <p role="status" className="m-0 text-sm font-semibold text-nw-info">سيدخل المخزون: <bdi>{p.quantity*(p.mode==='base_unit'?1:p.unitsPerPackage)}</bdi> {p.unitName}</p>
 </div>;
}
