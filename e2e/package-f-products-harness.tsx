import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import '@fontsource/ibm-plex-sans-arabic/400.css';
import '@fontsource/ibm-plex-sans-arabic/500.css';
import '@fontsource/ibm-plex-sans-arabic/600.css';
import '@fontsource/ibm-plex-sans-arabic/700.css';
import '../src/index.css';
import {ProductsView} from '../src/features/products/ProductsView';
import {ProductDetailModal} from '../src/features/products/ProductDetailModal';
import {ProductFormModal} from '../src/features/products/ProductFormModal';
import {StockAdjustmentModal} from '../src/features/products/StockAdjustmentModal';
import {ParcelConfigurationModal} from '../src/features/more/ParcelConfigurationModal';
import {Modal} from '../src/components/common/Modal';
import {AllModals} from '../src/components/modals/AllModals';
import {UiButton} from '../src/components/ui';
import {storeEngine,type AppState,useAppStoreSelector} from '../src/stores/useAppStore';
import {authStoreEngine,type AuthState} from '../src/stores/useAuthStore';
import {supabase} from '../src/lib/supabase';
import {mapAdminProductRecord} from '../src/services/supabase/products.service';
import {inventoryProducts} from './package-f-inventory.fixture';

const params=new URLSearchParams(location.search),theme=params.get('theme')==='dark'?'dark':'light';
document.documentElement.classList.toggle('theme-light',theme==='light');
document.documentElement.classList.toggle('theme-dark',theme==='dark');document.documentElement.dataset.theme=theme;
if(!supabase||!['localhost','127.0.0.1','[::1]'].includes(new URL(import.meta.env.VITE_SUPABASE_URL ?? '').hostname))throw Error('Products preview requires loopback');
supabase.auth.getUser=async()=>({data:{user:{id:'88888888-8888-4888-8888-000000000098'}},error:null}) as Awaited<ReturnType<NonNullable<typeof supabase>['auth']['getUser']>>;
if(params.has('sales-only'))supabase.auth.getSession=async()=>({data:{session:{user:{id:'88888888-8888-4888-8888-000000000098'},access_token:'isolated-local-only'}},error:null}) as Awaited<ReturnType<NonNullable<typeof supabase>['auth']['getSession']>>;
const warehouseId='88888888-8888-4888-8888-000000000099',familyId=inventoryProducts[4].id;
const rows=inventoryProducts.slice(0,7).map((p,i)=>({...p,warehouse_id:warehouseId,image_url:'',
 name_ar:i===4?'عائلة شيبس بنكهاته':i===5?'شيبس جبنة':i===6?'شيبس فلفل':p.name_ar,
 is_flavor_master:i===4,flavor_master_product_id:i>4?familyId:null,flavor_name_ar:i===5?'جبنة':i===6?'فلفل':null,
 flavor_sort_order:i>4?i-4:0,on_hand_quantity:i===4?0:p.on_hand_quantity,available_quantity:i===4?0:p.available_quantity}));
const flavorParcelFixture=params.has('flavor-parcel');
const singleFixture=params.has('single-carton')||params.has('single-unit')||flavorParcelFixture||params.has('unit-parcel')||params.has('independent-prices');
const singleName=({BOX:'صندوق',SHRINK:'شرنك',CTN:'كرتونة',PKT:'باكيت'} as Record<string,string>)[params.get('single-unit')??'']??'طرد';
if(singleFixture){
 Object.assign(rows[0],{base_unit:{id:'single-carton',name_ar:singleName,code:'SALE-CARTON'},
   units_per_purchase_unit:1,units_per_sale_unit:1,parcel_only:false,
   default_sale_price_in_minor_units:6000,sale_price_in_minor_units:6000,
   cost_price_in_minor_units:0,default_purchase_price_in_minor_units:0,min_stock_level:0,max_stock_level:null,
   updated_at:'2026-11-12T08:00:00.000001Z'});
}

if(flavorParcelFixture){
 const packet={id:'88888888-8888-4888-8888-000000000121',name_ar:'باكيت',code:'PKT'};
 for(const row of rows.slice(4)){
  Object.assign(row,{category_id:'drinks',base_unit:packet,purchase_unit:packet,sale_unit:packet,
   units_per_purchase_unit:1,units_per_sale_unit:1,parcel_only:false,
   default_sale_price_in_minor_units:1100,sale_price_in_minor_units:1100,
   cost_price_in_minor_units:0,default_purchase_price_in_minor_units:0,min_stock_level:0,max_stock_level:null,
   updated_at:'2026-11-12T08:00:00.000001Z'});
 }
}
if(params.has('unit-parcel')){
 const packet={id:'88888888-8888-4888-8888-000000000121',name_ar:'باكيت',code:'PKT'};
 Object.assign(rows[0],{base_unit:packet,purchase_unit:packet,sale_unit:packet,
  default_sale_price_in_minor_units:850,sale_price_in_minor_units:850});
}
if(params.has('independent-prices')){
 const packet={id:'88888888-8888-4888-8888-000000000121',name_ar:'باكيت',code:'PKT'},parcel={id:'88888888-8888-4888-8888-000000000122',name_ar:'طرد',code:'SALE-CARTON'};
 Object.assign(rows[0],{base_unit:packet,purchase_unit:parcel,sale_unit:parcel,units_per_purchase_unit:20,units_per_sale_unit:20,default_sale_price_in_minor_units:17000,sale_price_in_minor_units:900,wholesale_price_in_minor_units:900,parcel_only:false});
}
const parcelAudit=params.get('parcel-unit-audit');
if(parcelAudit==='same'||parcelAudit==='single'){
 const packet={id:'88888888-8888-4888-8888-000000000121',name_ar:'باكيت',code:'PKT'};
 const count=parcelAudit==='same'?5:1;
 Object.assign(rows[0],{base_unit:packet,purchase_unit:packet,sale_unit:packet,
  units_per_purchase_unit:count,units_per_sale_unit:count,parcel_only:false,
  default_sale_price_in_minor_units:1000*count,sale_price_in_minor_units:1000});
}
const products=rows.map(mapAdminProductRecord);
const auth=authStoreEngine as unknown as {state:AuthState;getState:()=>AuthState;initAuth:()=>Promise<void>};
auth.state={...auth.getState(),user:{id:'88888888-8888-4888-8888-000000000098'} as NonNullable<AuthState['user']>,roleName:params.has('not-owner')?'sales':'owner',roles:params.has('not-owner')?['sales']:['owner'],isAuthenticated:true,isLoading:false};auth.initAuth=async()=>undefined;
const store=storeEngine as unknown as {state:AppState;getState:()=>AppState};
store.state={...store.getState(),products,units:[
 {id:singleFixture?'88888888-8888-4888-8888-000000000121':'packet',nameAr:'باكيت',code:'PKT',conversionFactor:1},
 ...(singleFixture?[{id:'88888888-8888-4888-8888-000000000122',nameAr:'طرد',code:'SALE-CARTON',conversionFactor:1},{id:'88888888-8888-4888-8888-000000000124',nameAr:'صندوق',code:'BOX',conversionFactor:1},{id:'88888888-8888-4888-8888-000000000125',nameAr:'شرنك',code:'SHRINK',conversionFactor:1}]:[]),
 {id:'sack',nameAr:'شوال',code:'SACK',conversionFactor:1},
 {id:'bottle',nameAr:'قنينة',code:'BTL',conversionFactor:1},
 {id:'legacy',nameAr:'قطعة',code:'PCS',conversionFactor:1},
],categories:[{id:'drinks',nameAr:'مشروبات وتسالي'}],
 brands:[],warehouses:[{id:warehouseId,name:'المستودع الرئيسي',branchId:'fixture-branch',location:'الرمثا'}],
 activeBranch:{id:'fixture-branch',name:'فرع الرمثا',address:'وسط البلد',city:'الرمثا',phone:'0790000000'}};
storeEngine.setCurrentUser({id:'fixture-owner',name:'مهدي',role:'Owner',themeMode:theme,avatarUrl:''});
const original=supabase.rpc.bind(supabase);
const client=supabase as unknown as {rpc:(name:string,args?:Record<string,unknown>)=>unknown};
client.rpc=(name,args)=>{
 if(parcelAudit&&name==='get_product_pricing_context225'){
  const id=args?.p_product_id;
  return Promise.resolve({error:null,data:{contractVersion:'on-independent-prices225-v1',mode:'full',
   productId:id,requestedProductId:id,updatedAt:'2026-12-01T15:00:00Z',parcelEnabled:true,
   originalUnitPrice:null,originalParcelPrice:null,currentWacInMinorUnitsExact:'0'}});
 }
 // Existing product-editor cases have never-enabled counters. Counter cases
 // opt into the original transport and explicitly bind their own API fixture.
 if(name==='lite3_counter_context223'&&!params.has('counter-quantity')){
  const parent=rows.find(row=>row.id===args?.p_product_id),leaves=parent?.is_flavor_master?rows.filter(row=>row.flavor_master_product_id===parent.id):parent?[parent]:[];
  return Promise.resolve({data:{contractVersion:'optional-quantity223-v1',fullAccounting:false,productId:args?.p_product_id,isFamily:!!parent?.is_flavor_master,products:leaves.map(row=>({productId:row.id,name:row.name_ar,sku:row.sku,flavorName:row.flavor_name_ar??null,unitId:'88888888-8888-4888-8888-000000000121',unitName:row.base_unit.name_ar,enabled:false,quantity:0,threshold:0,revision:0,everEnabled:false,active:row.is_active,manualAvailable:row.is_active,effectiveAvailable:row.is_active}))},error:null});
 }

 if(singleFixture&&name==='search_admin_products')
  return Promise.resolve({data:args?.p_product_id?rows.filter(row=>row.id===args.p_product_id):rows,error:null});
 // Display reads only: all mutations retain the original isolated transport.
 if(name==='get_admin_product_page'){
  const search=String(args?.p_search??'').toLowerCase(),status=String(args?.p_status??'all');
  const filtered=rows.filter(p=>(p.name_ar+' '+p.sku+' '+p.barcode).toLowerCase().includes(search)
   &&(status==='all'||status==='healthy'&&p.available_quantity>p.min_stock_level||status==='low_stock'&&p.available_quantity>0&&p.available_quantity<=p.min_stock_level||status==='out_of_stock'&&p.available_quantity===0||status==='hidden'&&!p.is_active));
  return Promise.resolve({data:{products:filtered,total_count:filtered.length,metrics:{low_stock:7,out_of_stock:2,inventory_cost_in_minor_units:18642300,potential_profit_in_minor_units:3840000}},error:null});
 }
 if(name==='get_admin_parcel_configuration_context_v1')return Promise.resolve({data:{featureState:'ENABLED',products:[
 {familyProductId:products[0].id,nameAr:products[0].nameAr,sku:products[0].sku,isFlavorMaster:false,unitsPerParcel:24,parcelPriceInMinorUnits:21600,
 configuration:{id:'88888888-8888-4888-8888-000000000090',composition_mode:'single_sku',is_active:true,configuration_revision:2},
 allowedProductIds:[products[0].id],components:[{productId:products[0].id,nameAr:products[0].nameAr,sku:products[0].sku,flavorNameAr:null,packetPriceInMinorUnits:params.has('trialA')?0:900}]},
 {familyProductId:familyId,nameAr:'عائلة شيبس بنكهاته',sku:'MIX-001',isFlavorMaster:true,unitsPerParcel:24,parcelPriceInMinorUnits:24000,
 configuration:{id:'88888888-8888-4888-8888-000000000091',composition_mode:'configurable_mix',is_active:true,configuration_revision:3},
 allowedProductIds:[products[5].id,products[6].id],components:products.slice(5).map(p=>({productId:p.id,nameAr:p.nameAr,sku:p.sku,flavorNameAr:p.flavorNameAr??null,packetPriceInMinorUnits:p.id===products[6].id?0:1000}))}
 ]},error:null});
 return original(name,args);
};

function Harness(){
 const currentModal=useAppStoreSelector(s=>s.currentModal),data=useAppStoreSelector(s=>s.modalData);
 const [view,setView]=useState(params.get('view')??'products');
 const chosen=(params.has('family')?products[4]:products[0]);
 const close=()=>{setView('products');storeEngine.closeModal();};
 const modal=currentModal|| (view==='products'?null:view);
 const target=(data&&'product' in data?data.product:data??chosen) as typeof chosen;
 const form=modal==='form'||modal==='add_product'||modal==='edit_product';
 const detail=modal==='detail'||modal==='view_product',stock=modal==='stock',parcel=modal==='parcel';
 const title=form?'بيانات المنتج':detail?'تفاصيل المنتج':stock?'تعديل المخزون':'الطرد المشكّل (خلط النكهات)';
 return <main dir="rtl" data-testid="products-workbench" className="min-h-[100dvh] bg-nw-bg font-sans text-nw-text">
  <nav aria-label="شاشات المعاينة" className="flex flex-wrap gap-2 p-4">
   {['products','detail','form','stock','parcel'].map((key,i)=><UiButton key={key} onClick={()=>{storeEngine.closeModal();setView(key);}}>{['المنتجات','تفاصيل','نموذج المنتج','تعديل مخزون','إعداد الطرود'][i]}</UiButton>)}
  </nav>
  {params.has('realDialogs') && <UiButton onClick={()=>storeEngine.openModal('view_product',chosen)}>تفاصيل الصنف الفعلية</UiButton>}
  <ProductsView operatingMode={params.has('sales-only')?'sales-only':'full'}/>
  {params.has('realDialogs') ? <AllModals operatingMode={params.has('sales-only')?'sales-only':'full'}/> : <Modal isOpen={Boolean(form||detail||stock||parcel)} onClose={close} title={title} maxWidth="max-w-2xl">
   {form?<ProductFormModal initialProduct={modal==='edit_product'?target:undefined} onClose={close} operatingMode={params.has('sales-only')?'sales-only':'full'} modeVerified={!params.has('unverified')}/>:detail?<ProductDetailModal product={target} onClose={close} operatingMode={params.has('sales-only')?'sales-only':'full'} modeVerified={!params.has('unverified')}/>:stock?<StockAdjustmentModal product={chosen} onClose={close}/>:parcel?<ParcelConfigurationModal/>:null}
  </Modal>}
 </main>;
}
createRoot(document.getElementById('root')!).render(<Harness/>);
