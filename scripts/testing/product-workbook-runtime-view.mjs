import {sourceBeforeOnUnitDisplay225,onUnitDisplay225Pins} from '../audit/source-before-on-unit-display225.mjs';
import {sourceBeforeOnPrices225,onPrices225Pins} from '../audit/source-before-on-prices225.mjs';
import {sourceBeforeOn225OwnerFixes,on225OwnerFixesPins} from '../audit/source-before-on225-owner-fixes.mjs';
import {sourceBeforeStorefrontSearch,storefrontSearchPins,storefrontSearchBaseline} from '../audit/source-before-storefront-search.mjs';
import {sourceBeforeParcel226,pathsBeforeParcel226,parcel226Pins,parcel226Baseline} from '../audit/source-before-parcel226.mjs';
import {sourceBeforeMessages227,messages227Pins,messages227Baseline} from '../audit/source-before-messages227.mjs';
import {sourceBeforeInventory224,inventory224SourcePins,inventory224SourceBase} from '../audit/source-before-inventory224.mjs';
import {sourceBeforeLatinDigits,latinDigitsSourcePins,latinDigitsSourceBase} from '../audit/source-before-latin-digits.mjs';
import {sourceBeforeFinalCatalog,finalCatalogSourcePins,finalCatalogSourceBase} from '../audit/source-before-final-catalog.mjs';
import {sourceBeforeOptionalQuantity223,quantity223SourcePins,quantity223SourceBase} from '../audit/source-before-optional-quantity223.mjs';
import{sourceBeforeIndependentPrices222}from'../audit/source-before-independent-prices222.mjs';
import{sourceBeforePriceVisibility}from'../audit/source-before-price-visibility.mjs';
import{sourceBeforeSalesOnlyPhase3,pathsBeforeSalesOnlyPhase3,salesOnlyPhase3Pins}from'../audit/source-before-sales-only-phase3.mjs';
import{pathsBeforeD1Kit}from'../audit/source-before-d1-reference-kit.mjs';
// Historical CI fixtures only. Owner tools and every SQL byte stay unmodified.
import assert from'node:assert/strict';import{execFileSync}from'node:child_process';import{mkdtemp,writeFile,readFile,unlink,rm,lstat,readdir,realpath}from'node:fs/promises';import{symlinkSync}from'node:fs';import path from'node:path';import{tmpdir}from'node:os';import{createHash,randomUUID}from'node:crypto';import{pathToFileURL}from'node:url';
export const workbookHistoricalSuites=Object.freeze(['operations-reset','warehouse-management','owner-withdrawals','deferred-cheques','opening-cheques','legacy-product-cost','home-damage201','all-collections202','all-collections203','sales-history204','product-receiving205','navigation-cash206','document-corrections207','supplier-replacement208','parcel209','receipt210','aftercare211','trial212','handover213','handover214','reset214-resume','aftercare215','partial216','owner-telegram217','owner-telegram217-operations','package-f-reads']);
const root=path.resolve(import.meta.dirname,'../..'),baseline='2dafe8433bc4efef68a82fee904590aabf5fc8ad',prefix='nawasrah-workbook-runtime-view-',hash=v=>createHash('sha256').update(v).digest('hex'),git=(args,cwd=root)=>execFileSync('git',args,{cwd,windowsHide:true,maxBuffer:256*1024**2,stdio:['ignore','pipe','pipe']});
const featureHarnessFiles=new Set(['e2e/package-f-pos-harness.tsx','e2e/package-f-product-workbook-harness.tsx','e2e/package-f-product-workbook-harness.html','e2e/package-f-product-workbook.fixture.ts','e2e/package-f-product-workbook.spec.ts','e2e/package-f-screen-history-harness.tsx','e2e/package-f-screen-history-harness.html','e2e/package-f-screen-history.spec.ts','e2e/package-f-record-order-harness.tsx','e2e/package-f-record-order-harness.html','e2e/package-f-record-order.spec.ts','e2e/package-f-iphone-dialogs-harness.tsx','e2e/package-f-iphone-dialogs-harness.html','e2e/package-f-iphone-dialogs.spec.ts']);
const guestSourceFiles=new Set(['supabase/functions/submit-guest-order/index.ts','supabase/functions/submit-guest-order/operatingMode.ts','supabase/functions/submit-guest-order/orderGuard.ts']);
const phase3LegacySources=Object.freeze([
 'src/features/products/ProductsView.tsx',
 'src/components/modals/AllModals.tsx',
 'src/features/more/ParcelConfigurationModal.tsx',
 'src/utils/parcelFamilySearch.ts',
 'src/features/goLive/goLiveImport.ts',
 'src/features/goLive/GoLiveSetupView.tsx',
 'customer-web/src/components/StoreHero.tsx',
 'customer-web/src/App.tsx',
 'customer-web/src/components/ParcelBuilderModal.tsx',
 'customer-web/src/components/ProductCard.tsx',
 'customer-web/src/components/ProductDetailsModal.tsx',
 'customer-web/src/receipts/publicReceipt.ts',
 'customer-web/src/services/receipts.service.ts',
 'customer-web/src/types/catalog.ts',
 'customer-web/src/types/receipt.ts',
 'customer-web/src/utils/cart.ts',
 'src/features/orders/OrderDetailModal.tsx',
 'src/features/receipts/saleReceipt.ts',
 'src/utils/receipt.ts',
 'customer-web/src/receipts/commercialReceipt.ts',
 'customer-web/src/utils/saleUnitLabels.ts',
 'customer-web/src/utils/storefrontUnits.ts',
 'e2e/package-f-products-harness.tsx',
 'e2e/package-f-pos-harness.tsx',
 'src/features/pos/PosProductCard.tsx',
 'src/features/pos/PosView.tsx',
 'src/features/products/ProductFormModal.tsx',
 'src/features/shifts/ShiftsView.tsx',
 'src/services/supabase/crm.service.ts',
 'src/services/supabase/customerDebtAging.service.ts',
 'src/services/supabase/expenses-shifts.service.ts',
 'src/services/supabase/operatingReceivables.ts',
 'src/services/supabase/operatingShiftReversal.ts',
 'src/utils/businessError.ts',
 'supabase/functions/_shared/owner-telegram-format.ts',
]);
// The older Telegram gate reads these sources together with their own test.
const telegramScope=file=>file.startsWith('supabase/functions/')||file==='tests/owner-telegram-dispatch217.test.ts';
const sourceScope=file=>typeof file==='string'&&!file.includes('\\')&&!file.includes(':')&&!file.split('/').some(p=>p==='..'||p==='.'||p==='')&&(file.startsWith('src/')||file.startsWith('customer-web/src/')||featureHarnessFiles.has(file)||guestSourceFiles.has(file));
const noLinks=async folder=>{for(const e of await readdir(folder,{withFileTypes:true})){const p=path.join(folder,e.name),s=await lstat(p);assert.ok(!s.isSymbolicLink(),'HISTORICAL_VIEW_UNEXPECTED_LINK');if(s.isDirectory())await noLinks(p);}};
export function projectWorkbookRuntimeSource(file,raw,pin){assert.ok(sourceScope(file),'HISTORICAL_VIEW_SOURCE_SCOPE');assert.equal(hash(raw.replaceAll('\r\n','\n')),pin.after,'HISTORICAL_VIEW_UNREVIEWED_SOURCE:'+file);if(pin.beforeText===null)return null;assert.equal(hash(pin.beforeText),pin.before,'HISTORICAL_VIEW_BASELINE_CORRUPT');return pin.beforeText;}
export async function cleanupWorkbookRuntimeView(dir){
 const absolute=path.resolve(dir);assert.ok(path.dirname(absolute)===path.resolve(tmpdir())&&path.basename(absolute).startsWith(prefix),'HISTORICAL_VIEW_CLEANUP_SCOPE');const rootStat=await lstat(absolute);assert.ok(rootStat.isDirectory()&&!rootStat.isSymbolicLink(),'HISTORICAL_VIEW_ROOT_LINK');assert.equal(path.dirname(await realpath(absolute)),await realpath(tmpdir()),'HISTORICAL_VIEW_REAL_PARENT');const marker=JSON.parse(await readFile(path.join(absolute,'.workbook-runtime-view.json'),'utf8'));assert.equal(marker.root,absolute);assert.equal(marker.sourceRoot,root);assert.match(marker.nonce,/^[a-f0-9-]{36}$/u);const link=path.join(absolute,'node_modules'),s=await lstat(link).catch(e=>e.code==='ENOENT'?null:Promise.reject(e));if(s){assert.ok(s.isSymbolicLink(),'HISTORICAL_VIEW_EXPECTED_DEPENDENCY_LINK');await unlink(link);}await noLinks(absolute);await rm(absolute,{recursive:true,force:true});
}
const runtimeLayers = Object.freeze({
 'storefront-speed-source-pins.json': ['customer-web/src/components/HeroVideo.tsx','customer-web/src/utils/heroMedia.ts','customer-web/src/App.tsx','customer-web/src/components/StoreHero.tsx','customer-web/src/components/DeferredDialog.tsx','customer-web/src/lib/errorMonitoring.ts','customer-web/src/lib/webVitalsPrivacy.ts'],
 'storefront-images-source-pins.json': ['customer-web/src/App.tsx','customer-web/src/components/CategoryShowcase.tsx','customer-web/src/components/HomeCategoryMosaic.tsx','customer-web/src/components/ProductCard.tsx','customer-web/src/components/ProductDetailsModal.tsx','customer-web/src/components/ProductImage.tsx','customer-web/src/utils/productThumbnail.ts','src/services/supabase/product-images.service.ts','src/utils/productImageThumbnail.ts'],
 'cart-flight-source-pins.json': ['customer-web/src/App.tsx','customer-web/src/components/CargoAddButton.tsx','customer-web/src/components/ProductCard.tsx','customer-web/src/components/StoreHeader.tsx','customer-web/src/components/MobileStoreNav.tsx','customer-web/src/utils/cartAdditionAnimation.ts'],
});
const phase2RuntimeFiles=Object.freeze(["e2e/package-f-pos-harness.tsx","customer-web/src/App.tsx","customer-web/src/components/CartDrawer.tsx","customer-web/src/components/GuidedStoreAssistant.tsx","customer-web/src/components/GuidedStoreAssistantDialog.tsx","customer-web/src/components/MerchandisingSections.tsx","customer-web/src/components/ParcelBuilderModal.tsx","customer-web/src/components/ProductCard.tsx","customer-web/src/components/ProductDetailsModal.tsx","customer-web/src/components/ProductPurchaseControl.tsx","customer-web/src/components/StoreHero.tsx","customer-web/src/services/catalog.service.ts","customer-web/src/services/operatingCatalog.ts","customer-web/src/services/orders.service.ts","customer-web/src/services/receipts.service.ts","customer-web/src/types/catalog.ts","customer-web/src/utils/cart.ts","customer-web/src/utils/catalogView.ts","customer-web/src/utils/operatingRead.ts","customer-web/src/utils/productDetails.ts","customer-web/src/utils/storefrontUnits.ts","e2e/package-f-product-workbook-harness.tsx","src/App.tsx","src/components/common/Header.tsx","src/components/layout/BottomTabs.tsx","src/components/layout/NavigationShell.tsx","src/components/layout/SideNav.tsx","src/components/modals/AllModals.tsx","src/features/cheques/ChequeRegistrationForm.tsx","src/features/cheques/ChequesView.tsx","src/features/dashboard/DashboardHome.tsx","src/features/dashboard/DashboardView.tsx","src/features/dashboard/SalesOnlyDashboardView.tsx","src/features/goLive/GoLiveSetupView.tsx","src/features/goLive/OpeningChequesCard.tsx","src/features/goLive/ProductWorkbookImportPanel.tsx","src/features/goLive/goLiveImport.ts","src/features/goLive/openingChequesImport.ts","src/features/goLive/productWorkbook.ts","src/features/more/MoreMenuView.tsx","src/features/operatingMode/ManualAvailabilityPanel.tsx","src/features/operatingMode/OpeningEpochPanel.tsx","src/features/operatingMode/OperatingModePanel.tsx","src/features/operatingMode/OperatingModeProvider.tsx","src/features/operatingMode/modeReader.ts","src/features/operatingMode/navigationPolicy.ts","src/features/operatingMode/openingEpoch.ts","src/features/operatingMode/operatingModeContext.ts","src/features/orders/AdminAftercarePanel.tsx","src/features/orders/AftercareWizard215.tsx","src/features/orders/OrderDetailModal.tsx","src/features/orders/aftercare215Draft.ts","src/features/pos/PosParcelBuilder.tsx","src/features/pos/PosProductCard.tsx","src/features/pos/PosView.tsx","src/features/pos/posV2Cart.ts","src/features/pos/salesOnlyPos.ts","src/features/products/ProductDetailModal.tsx","src/features/products/ProductFormModal.tsx","src/features/products/ProductsView.tsx","src/features/reports/ReportsCenterView.tsx","src/features/reports/SalesOnlyReportsView.tsx","src/features/shifts/CashFlowSummary.tsx","src/features/shifts/SalesOnlyShiftClosingReportModal.tsx","src/features/shifts/ShiftClosingReportModal.tsx","src/features/shifts/ShiftsView.tsx","src/services/supabase/adminCustomerV2Lifecycle.ts","src/services/supabase/aftercare215.service.ts","src/services/supabase/aftercare215Rpc.ts","src/services/supabase/cashShiftMovements.service.ts","src/services/supabase/customerStatement.service.ts","src/services/supabase/dashboard.service.ts","src/services/supabase/expenses-shifts.service.ts","src/services/supabase/manualAvailability.service.ts","src/services/supabase/openingEpoch.service.ts","src/services/supabase/operatingMode.service.ts","src/services/supabase/operatingModeCommand.ts","src/services/supabase/operatingOrdersPage.ts","src/services/supabase/operatingShiftMovements.ts","src/services/supabase/operatingShiftReport.ts","src/services/supabase/operatingShiftReversal.ts","src/services/supabase/orders.service.ts","src/services/supabase/posV2.service.ts","src/services/supabase/posV2Recovery.ts","src/services/supabase/posV2Validation.ts","src/services/supabase/productWorkbook.service.ts","src/services/supabase/reportingDispatch.service.ts","src/services/supabase/reports.service.ts","src/services/supabase/salesAftercare.service.ts","src/services/supabase/salesOnlyDelivery.ts","src/services/supabase/salesOnlyHome.service.ts","src/services/supabase/salesOnlyOrderContext.ts","src/services/supabase/salesOnlyOrderTransition.ts","src/services/supabase/salesOnlyReport.service.ts","src/services/supabase/salesOnlyShiftReport.ts","src/types/index.ts","src/utils/aftercare215Contracts.ts","src/utils/posKnownRejectionCopy.ts","supabase/functions/submit-guest-order/index.ts","supabase/functions/submit-guest-order/operatingMode.ts"]);
const layerBaselines=Object.freeze({'sales-only-phase2-source-pins.json':'b305421c40bd1e47a5cc4ce313d617762555eb1d','cart-flight-source-pins.json':'f098f0afaa7b54b052b18d8266f3789d67e8de76','storefront-speed-source-pins.json':'d102074583c7369502954eaf8ea70d2595f6a19c','storefront-images-source-pins.json':'1ab2cd880547661390149a972a4794b0b5df29da'});
function historicalText(sha,file){try{return git(['show',sha+':'+file]).toString('utf8').replaceAll('\r\n','\n');}catch{return null;}}
function validateRuntimeLayer(name,layer){assert.ok(Object.hasOwn(runtimeLayers,name)||name==='sales-only-phase2-source-pins.json','HISTORICAL_RUNTIME_UNKNOWN_LAYER');assert.equal(layer.baseline,layerBaselines[name],'HISTORICAL_RUNTIME_LAYER_BASELINE');assert.equal(layer.format,1,'HISTORICAL_RUNTIME_LAYER_FORMAT');}
export function composeWorkbookRuntimeLayer(pins,name,layer,lookup=historicalText){
 validateRuntimeLayer(name,layer);
 for(const[file,pin]of Object.entries(layer.entries)){
  if(!sourceScope(file))continue;
  assert.ok((name==='sales-only-phase2-source-pins.json'?phase2RuntimeFiles:runtimeLayers[name]).includes(file),'HISTORICAL_RUNTIME_LAYER_SCOPE');
  const previous=lookup(layer.baseline,file);assert.equal(previous===null?null:hash(previous),pin.before,'HISTORICAL_RUNTIME_LAYER_MAIN_DRIFT');
  const known=pins.entries[file];let before;
  if(known){assert.equal(known.after,pin.before,'HISTORICAL_RUNTIME_LAYER_INTERMEDIATE_DRIFT');before=known.beforeText;}
  else{before=lookup(baseline,file);assert.equal(before===null?null:hash(before),pin.before,'HISTORICAL_RUNTIME_LAYER_UNACCOUNTED_CHANGE');}
  pins.entries[file]={beforeText:before,before:before===null?null:hash(before),after:pin.after};
 }
 return pins;
}
export function projectWorkbookRuntimeEvidence(raw,pin,layers,lookup=historicalText){
 assert.equal(pin.file,'docs/operations/TABLE_ACCESS_AFTER_219.json','HISTORICAL_VIEW_EVIDENCE_SCOPE');
 let text=raw.replaceAll('\r\n','\n');
 for(const{name,layer}of [...layers].reverse()){validateRuntimeLayer(name,layer);const known=layer.entries[pin.file];if(!known||hash(text)!==known.after)continue;
  const before=lookup(layer.baseline,pin.file);assert.ok(before!==null,'HISTORICAL_VIEW_EVIDENCE_MAIN_MISSING');assert.equal(hash(before),known.before,'HISTORICAL_VIEW_EVIDENCE_MAIN_DRIFT');text=before;
 }
 assert.equal(hash(text),pin.after,'HISTORICAL_VIEW_UNREVIEWED_EVIDENCE');return text;
}
export async function prepareWorkbookRuntimeView({schemaOnly=false}={}){
 const status=git(['status','--porcelain','-z']).toString('utf8').split('\0').filter(Boolean);assert.ok(status.every(line=>['docs/agent/ACTIVE_TASK.json','docs/agent/ACTIVE_TASK_FILES.json'].includes(line.slice(3))),'HISTORICAL_VIEW_REQUIRES_COMMITTED_SOURCES');assert.deepEqual(pathsBeforeD1Kit(pathsBeforeSalesOnlyPhase3(pathsBeforeParcel226(git(['diff','--name-only',baseline,'HEAD','--','supabase']).toString('utf8').trim().split('\n').filter(Boolean),baseline),baseline),baseline),[],'HISTORICAL_VIEW_SQL_CHANGED');
 const head=git(['rev-parse','HEAD']).toString('utf8').trim(),dir=await mkdtemp(path.join(tmpdir(),prefix)),marker={root:path.resolve(dir),sourceRoot:root,head,baseline,nonce:randomUUID()},changed=[];
 const removedOnlyReviewedMigrations=[220,222,223];
 try{
  git(['clone','--shared','--no-checkout',root,dir]);git(['update-ref','--no-deref','HEAD',head],dir);git(['read-tree',head],dir);await writeFile(path.join(dir,'.git/info/exclude'),'\n/node_modules\n/.workbook-runtime-view.json\n',{flag:'a'});assert.equal(git(['rev-parse','HEAD'],dir).toString('utf8').trim(),head);
  // Git materializes raw objects without buffering a full archive or tar filename conversion.
  git(['config','core.autocrlf','false'],dir);git(['checkout-index','--all'],dir);await noLinks(dir);await writeFile(path.join(dir,'.workbook-runtime-view.json'),JSON.stringify(marker));
  const migration227='supabase/migrations/227_owner_message_details.sql';
  for(const [file,pin] of Object.entries(messages227Pins)){
   if(!sourceScope(file)&&!file.startsWith('supabase/functions/')&&file!==migration227)continue;
   const target=path.join(dir,file),raw=await readFile(target,'utf8');
   assert.equal(hash(raw.replaceAll('\r\n','\n')),pin.after,'HISTORICAL_MESSAGES227_UNREVIEWED_SOURCE:'+file);
   const before=sourceBeforeMessages227(file,raw);
   assert.equal(before,historicalText(messages227Baseline,file),'HISTORICAL_MESSAGES227_NOT_EXACT_GIT:'+file);
   if(before===null)await unlink(target);else await writeFile(target,before);
   if(file===migration227){assert.equal(before,null);removedOnlyReviewedMigrations.push(227);}
   changed.push({file,after:pin.after,before:pin.before});
  }
  for (const [file, pin] of Object.entries(storefrontSearchPins)) {
   if (!sourceScope(file) && !telegramScope(file)) continue;
   const target = path.join(dir, file);
   const raw = await readFile(target, 'utf8');
   assert.equal(hash(raw.replaceAll('\r\n', '\n')), pin.after, 'HISTORICAL_STOREFRONT_SEARCH_UNREVIEWED_SOURCE:' + file);
   const before = sourceBeforeStorefrontSearch(file, raw);
   assert.equal(before, historicalText(storefrontSearchBaseline, file), 'HISTORICAL_STOREFRONT_SEARCH_NOT_EXACT_GIT:' + file);
   if (before === null) await unlink(target);
   else await writeFile(target, before);
   changed.push({file, after: pin.after, before: pin.before});
  }
  const migration226='supabase/migrations/226_parcel_price_integrity.sql';
  for(const [file,pin] of Object.entries(parcel226Pins)){
   if(!sourceScope(file)&&file!==migration226)continue;
   const target=path.join(dir,file),raw=await readFile(target,'utf8');
   assert.equal(hash(raw.replaceAll('\r\n','\n')),pin.after,'HISTORICAL_PARCEL226_UNREVIEWED_SOURCE:'+file);
   const before=sourceBeforeParcel226(file,raw);
   assert.equal(before,historicalText(parcel226Baseline,file),'HISTORICAL_PARCEL226_NOT_EXACT_GIT:'+file);
   if(before===null)await unlink(target);else await writeFile(target,before);
   if(file===migration226){assert.equal(before,null);removedOnlyReviewedMigrations.push(226);}
   changed.push({file,after:pin.after,before:pin.before});
  }
  // Rewind the owner ON225 trial UI fixes first; only exact reviewed bytes project.
  for(const[file,pin]of Object.entries(on225OwnerFixesPins)){
   if(!sourceScope(file))continue;
   const target=path.join(dir,file),raw=await readFile(target,'utf8');
   assert.equal(hash(raw.replaceAll('\r\n','\n')),pin.after,'HISTORICAL_OWNER_FIXES225_UNREVIEWED_SOURCE:'+file);
   const before=sourceBeforeOn225OwnerFixes(file,raw);
   assert.notEqual(before,raw,'HISTORICAL_OWNER_FIXES225_UNREVIEWED_SOURCE:'+file);
   assert.equal(before,historicalText('db1f1a13784d35632c1f2b33a91567392ef64271',file),'HISTORICAL_OWNER_FIXES225_NOT_EXACT_GIT:'+file);
   if(before===null)await unlink(target);else await writeFile(target,before);
   changed.push({file,after:pin.after,before:pin.before});
  }
  // Rewind only exact225 sources before the approved display and224 layers.
  const migration225='supabase/migrations/225_on_independent_prices.sql';
  for(const[file,pin]of Object.entries(onPrices225Pins)){
   if(!sourceScope(file)&&file!==migration225)continue;
   const target=path.join(dir,file),raw=await readFile(target,'utf8');
   assert.equal(hash(raw.replaceAll('\r\n','\n')),pin.after,'HISTORICAL_ON_PRICE225_UNREVIEWED_SOURCE:'+file);
   if(pin.before===pin.after)continue;
   const before=sourceBeforeOnPrices225(file,raw);
   assert.notEqual(before,raw,'HISTORICAL_ON_PRICE225_UNREVIEWED_SOURCE:'+file);
   assert.equal(before,historicalText('78f47ccdd7698cf95ee69dc1ae05ba2fd53da301',file),'HISTORICAL_ON_PRICE225_BASELINE_CHANGED:'+file);
   if(before===null)await unlink(target);else await writeFile(target,before);
   if(file===migration225){assert.equal(before,null);removedOnlyReviewedMigrations.push(225);}
   changed.push({file,after:pin.after,before:pin.before});
  }
  // Rewind every exact reviewed display source before older layer allowlists.
  // Newly added files must disappear; unknown bytes and changed baselines fail.
  for(const[file,pin]of Object.entries(onUnitDisplay225Pins)){
   if(!sourceScope(file))continue;
   const target=path.join(dir,file),raw=await readFile(target,'utf8'),before=sourceBeforeOnUnitDisplay225(file,raw);
   assert.notEqual(before,raw,'HISTORICAL_ON_DISPLAY225_UNREVIEWED_SOURCE:'+file);
   assert.equal(before,historicalText('a74070de584367f49cd1095ed8db5e5c2e5b8fba',file),'HISTORICAL_ON_DISPLAY225_NOT_EXACT_GIT:'+file);
   if(before===null)await unlink(target);else await writeFile(target,before);
   changed.push({file,after:pin.after,before:pin.before});
  }
  const reader224='supabase/migrations/224_optional_quantity_inventory_reader.sql';
  for(const[file,pin]of Object.entries(inventory224SourcePins)){
   if(!sourceScope(file)&&file!==reader224)continue;
   const target=path.join(dir,file),raw=await readFile(target,'utf8'),before=sourceBeforeInventory224(file,raw);
   assert.notEqual(before,raw,'HISTORICAL224_UNREVIEWED_SOURCE:'+file);
   assert.equal(before,historicalText(inventory224SourceBase,file),'HISTORICAL224_NOT_EXACT_GIT:'+file);
   if(before===null)await unlink(target);else await writeFile(target,before);
   if(file===reader224)removedOnlyReviewedMigrations.push(224);
   changed.push({file,after:pin.after,before:pin.before});
  }
  // Rewind this exact presentation layer before the existing historical layers.
  // Original hashes/beforeText remain immutable;unknown bytes never project.
  for(const[file]of Object.entries(finalCatalogSourcePins)){
   if(!sourceScope(file))continue;
   const target=path.join(dir,file),raw=await readFile(target,'utf8'),before=sourceBeforeFinalCatalog(file,raw);
   assert.notEqual(before,raw,'HISTORICAL_FINAL_CATALOG_UNREVIEWED_SOURCE:'+file);
   assert.equal(before,historicalText(finalCatalogSourceBase,file),'HISTORICAL_FINAL_CATALOG_NOT_EXACT_GIT:'+file);
   if(before===null)await unlink(target);else await writeFile(target,before);
   changed.push({file,after:hash(raw.replaceAll('\r\n','\n')),before:before===null?null:hash(before)});
  }
  for(const[file]of Object.entries(latinDigitsSourcePins)){
   if(!sourceScope(file))continue;
   const target=path.join(dir,file),raw=await readFile(target,'utf8'),before=sourceBeforeLatinDigits(file,raw);
   assert.notEqual(before,raw,'HISTORICAL_LATIN_UNREVIEWED_SOURCE:'+file);
   assert.equal(before,historicalText(latinDigitsSourceBase,file),'HISTORICAL_LATIN_NOT_EXACT_GIT:'+file);
   if(before===null)await unlink(target);else await writeFile(target,before);
   changed.push({file,after:hash(raw.replaceAll('\r\n','\n')),before:before===null?null:hash(before)});
  }
  // Rewind every reviewed price-card source,including files that did not
  // exist in the222 pin set. SQL/tools/evidence stay outside this source scope.
  // The same complete-file hashes and literal inverse reject unknown bytes.
  const priceLayout=JSON.parse(await readFile(path.join(root,'scripts/audit/price-visibility-source-pin.json'),'utf8'));
  assert.equal(priceLayout.baseline,'0bd3b5b0fd149c9e92d802c6dabb55b236c127cc');
  for(const[file]of Object.entries(priceLayout.files)){
   if(!sourceScope(file))continue;
   const target=path.join(dir,file),raw=await readFile(target,'utf8'),before=sourceBeforePriceVisibility(file,raw);
   assert.notEqual(before,raw,'HISTORICAL_PRICE_UNREVIEWED_SOURCE:'+file);
   assert.equal(before,historicalText(priceLayout.baseline,file),'HISTORICAL_PRICE_NOT_EXACT_GIT:'+file);
   if(before===null)await unlink(target);else await writeFile(target,before);
   changed.push({file,after:hash(raw.replaceAll('\r\n','\n')),before:before===null?null:hash(before)});
  }
  // Rewind only exact approved222 application bytes before composing older views.
  // Current runners/owner tools and SQL001–220 remain untouched;remove only the
  // pinned222 addition from this disposable legacy fixture,never an unknown file.
  for(const [file] of Object.entries(quantity223SourcePins)){
   if(!sourceScope(file)&&file!=='supabase/migrations/223_optional_sales_quantity.sql')continue;
   const target=path.join(dir,file);
   let raw;
   try{raw=await readFile(target,'utf8');}catch(error){
    if(error.code==='ENOENT'&&quantity223SourcePins[file].before===null)continue;
    throw error;
   }
   const before=sourceBeforeOptionalQuantity223(file,raw);
   assert.notEqual(before,raw,'HISTORICAL223_UNREVIEWED_SOURCE:'+file);
   assert.equal(before,historicalText(quantity223SourceBase,file),'HISTORICAL223_NOT_EXACT_GIT:'+file);
   if(before===null)await unlink(target);else await writeFile(target,before);
   changed.push({file,after:hash(raw.replaceAll('\r\n','\n')),before:before===null?null:hash(before)});
  }
  const prices222=JSON.parse(await readFile(path.join(root,'scripts/audit/independent-prices222-source-pins.json'),'utf8'));
  assert.equal(prices222.baseline,'bd4d696af6eef074bfd523ee54906059a0bb668c');
  for(const[file]of Object.entries(prices222.entries)){
   if(!sourceScope(file)&&file!=='supabase/migrations/222_independent_lite_parcel_prices.sql')continue;
   const target=path.join(dir,file),raw=await readFile(target,'utf8'),before=sourceBeforeIndependentPrices222(file,raw);
   assert.notEqual(before,raw,'HISTORICAL222_UNREVIEWED_SOURCE:'+file);
   assert.equal(before,historicalText(prices222.baseline,file),'HISTORICAL222_NOT_EXACT_GIT:'+file);
   if(before===null)await unlink(target);else await writeFile(target,before);
   changed.push({file,after:hash(raw.replaceAll('\r\n','\n')),before:before===null?null:hash(before)});
  }
  // Restore the exact Phase 2 application bytes first. The 219 readiness
  // evidence includes them, so applying only the schema inverse would mix
  // the Phase 3 readers and formatter with the 219 access proof.
  for(const file of phase3LegacySources){
   const pin=salesOnlyPhase3Pins.entries[file],target=path.join(dir,file);
   assert.ok(pin,'LEGACY219_SOURCE_PIN_MISSING:'+file);
   const current=(await readFile(target,'utf8')).replaceAll('\r\n','\n');
   const before=sourceBeforeSalesOnlyPhase3(file,current);
   assert.notEqual(before,current,'LEGACY219_UNREVIEWED_SOURCE:'+file);
   assert.equal(before,historicalText(salesOnlyPhase3Pins.baseline,file),'LEGACY219_NOT_EXACT_PHASE2_GIT:'+file);
   if(before===null)await unlink(target);
   else await writeFile(target,before);
   changed.push({file,after:pin.after,before:pin.before});
  }
  if(!schemaOnly){
  const pins=JSON.parse(await readFile(path.join(root,'scripts/audit/product-workbook-source-pins.json'),'utf8'));assert.equal(pins.baseline,baseline);
  // Compose only exact, new presentation bytes into the existing Git63 view.
  // Keep its old beforeText/hash untouched and prove the intervening main52 byte.
  for(const layer of ['record-order-source-pins.json','iphone-dialog-source-pins.json']){
  const recordOrder=JSON.parse(await readFile(path.join(root,'scripts/audit',layer),'utf8'));
  assert.equal(recordOrder.baseline,'52c9a8b53f9e1d2bad504c88f9c6255547b09e7c');
  for(const[file,pin]of Object.entries(recordOrder.entries)){
    if(!sourceScope(file))continue;
    let previous=null;try{previous=git(['show',recordOrder.baseline+':'+file]).toString('utf8').replaceAll('\r\n','\n');}catch{assert.equal(pin.before,null,'HISTORICAL_RECORD_ORDER_MAIN_SOURCE_MISSING');}
    assert.equal(previous===null?null:hash(previous),pin.before,'HISTORICAL_RECORD_ORDER_MAIN_SOURCE_DRIFT');
    const known=pins.entries[file];let before=null;
    if(known){assert.equal(known.after,pin.before,'HISTORICAL_RECORD_ORDER_INTERMEDIATE_DRIFT');before=known.beforeText;}
    else{try{before=git(['show',baseline+':'+file]).toString('utf8').replaceAll('\r\n','\n');}catch{assert.equal(pin.before,null,'HISTORICAL_RECORD_ORDER_UNKNOWN_BASELINE');}}
    pins.entries[file]={beforeText:before,before:before===null?null:hash(before),after:pin.after};
  }
  }
  const sourceLayers=[];for(const name of Object.keys(runtimeLayers)){let layer;try{layer=JSON.parse(await readFile(path.join(root,'scripts/audit',name),'utf8'));}catch(error){if(error.code==='ENOENT')continue;throw error;}sourceLayers.push({name,layer});composeWorkbookRuntimeLayer(pins,name,layer);}
  // Apply only the exact reviewed phase2 source layer last; old suites still
  // execute CURRENT runners/SQL/owner guards against their original app view.
  const phase2Name='sales-only-phase2-source-pins.json',phase2=JSON.parse(await readFile(path.join(root,'scripts/audit',phase2Name),'utf8'));
  sourceLayers.push({name:phase2Name,layer:phase2});composeWorkbookRuntimeLayer(pins,phase2Name,phase2);
  for(const[file,pin]of Object.entries(pins.entries)){if(!sourceScope(file))continue;const target=path.join(dir,file),raw=await readFile(target,'utf8'),before=projectWorkbookRuntimeSource(file,raw,pin);if(before===null)await unlink(target);else{assert.equal(git(['show',baseline+':'+file]).toString('utf8').replaceAll('\r\n','\n'),before,'HISTORICAL_VIEW_NOT_GIT63');await writeFile(target,before);}changed.push({file,after:pin.after,before:pin.before});}
  const evidencePins=JSON.parse(await readFile(path.join(root,'scripts/testing/product-workbook-runtime-view-pins.json'),'utf8'));assert.equal(evidencePins.baseline,baseline);assert.deepEqual(evidencePins.evidence.map(p=>p.file),['docs/operations/TABLE_ACCESS_AFTER_219.json']);for(const pin of evidencePins.evidence){const target=path.join(dir,pin.file);projectWorkbookRuntimeEvidence(await readFile(target,'utf8'),pin,sourceLayers);const old=git(['show',baseline+':'+pin.file]).toString('utf8').replaceAll('\r\n','\n');assert.equal(hash(old),pin.before,'HISTORICAL_VIEW_EVIDENCE_BASELINE_CORRUPT');await writeFile(target,old);}
  }
  // Exact prior219 metadata/doc and deletion of the hash-pinned220 addition
  // in a disposable legacy fixture;original SQL001-219 and owner tools stay raw.
  const schemaFiles=['docs/agent/project-state.json','docs/generated/DB_FUNCTIONS.md','docs/operations/SERVICE_ACCESS_INVENTORY.json','docs/operations/SERVICE_ACCESS_DIAGNOSTIC.json','docs/operations/TABLE_ACCESS_INVENTORY.json','supabase/migrations/220_sales_only_operating_mode.sql'];
  for(const file of schemaFiles){const raw=await readFile(path.join(root,file),'utf8'),before=sourceBeforeSalesOnlyPhase3(file,raw);assert.notEqual(before,raw,'LEGACY219_SCHEMA_SOURCE_NOT_PINNED:'+file);if(before===null)await unlink(path.join(dir,file));else await writeFile(path.join(dir,file),before);}
  const legacyState=JSON.parse(await readFile(path.join(dir,'docs/agent/project-state.json'),'utf8'));assert.equal(legacyState.migrationCeiling,219);
  // Snapshot only these reviewed application substitutions; every test/script/SQL
  // comes from the CURRENT head,not a historical runner or a modified owner tool.
  const ownerPins=JSON.parse(await readFile(path.join(root,'scripts/testing/rehearsal219-owner-source-pins.json'),'utf8'));for(const[file]of ownerPins.files)assert.deepEqual(await readFile(path.join(root,file)),await readFile(path.join(dir,file)),'HISTORICAL_VIEW_OWNER_TOOL_CHANGED:'+file);
  await writeFile(path.join(dir,'.workbook-runtime-view.json'),JSON.stringify({...marker,changed}));symlinkSync(path.join(root,'node_modules'),path.join(dir,'node_modules'),process.platform==='win32'?'junction':'dir');
  const sourceCheck="import assert from'node:assert/strict';import{readFile}from'node:fs/promises';import{inventory}from'./scripts/audit/table-access-inventory.mjs';import{verifyProbeCoverage}from'./scripts/audit/table-access-probes.mjs';const source=await inventory(),proof=JSON.parse(await readFile('docs/operations/TABLE_ACCESS_AFTER_219.json','utf8'));assert.deepEqual(source.sources,proof.sourceHashes,'HISTORICAL_VIEW_PROOF_SOURCE_MISMATCH');assert.deepEqual(verifyProbeCoverage(source,proof.results),proof.coverage);console.log('HISTORICAL_VIEW_STRICT_SOURCE_AND_ROLE_COVERAGE_OK');";execFileSync(process.execPath,['--input-type=module','-e',sourceCheck],{cwd:dir,windowsHide:true,maxBuffer:1024**2});
  return{...marker,changed,schemaOnly,removedOnlyReviewedMigrations};
 }catch(error){const file=path.join(dir,'.workbook-runtime-view.json');await writeFile(file,JSON.stringify(marker));await cleanupWorkbookRuntimeView(dir);throw error;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 const args=process.argv.slice(2);assert.ok(!args.length||args.length===1&&args[0]==='--cleanup','HISTORICAL_VIEW_FIXED_OPTIONS');
 if(args[0]==='--cleanup'){const dir=process.env.NAWASRAH_WORKBOOK_VIEW_ROOT;assert.ok(dir,'HISTORICAL_VIEW_CONTEXT_REQUIRED');await cleanupWorkbookRuntimeView(dir);console.log(JSON.stringify({ok:true,cleaned:true}));}
 else{assert.ok(workbookHistoricalSuites.includes(process.env.NAWASRAH_WORKBOOK_SUITE),'HISTORICAL_VIEW_SUITE_REQUIRED');const view=await prepareWorkbookRuntimeView();if(process.env.GITHUB_OUTPUT)await writeFile(process.env.GITHUB_OUTPUT,'root='+view.root+'\n',{flag:'a'});console.log(JSON.stringify({ok:true,head:view.head,root:view.root,projectedApplicationFiles:view.changed.length,historicalCeiling:219,removedOnlyReviewedMigrations:view.removedOnlyReviewedMigrations,historicalSql001Through219Changed:false,ownerToolsChanged:false}));}
}
