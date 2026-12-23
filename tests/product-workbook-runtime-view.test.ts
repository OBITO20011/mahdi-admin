import {sourceBeforeLatinDigits} from '../scripts/audit/source-before-latin-digits.mjs';
import{sourceBeforeCartFlight}from'../scripts/audit/source-before-cart-flight.mjs';
import{sourceBeforeStorefrontSpeed}from'../scripts/audit/source-before-storefront-speed.mjs';
import{sourceBeforeStorefrontImages}from'../scripts/audit/source-before-storefront-images.mjs';
import{composeWorkbookRuntimeLayer,projectWorkbookRuntimeEvidence}from'../scripts/testing/product-workbook-runtime-view.mjs';
import{mkdtemp,mkdir,writeFile,readFile,unlink,rm,lstat}from'node:fs/promises';import{symlinkSync}from'node:fs';import path from'node:path';import{tmpdir}from'node:os';import{randomUUID}from'node:crypto';import{cleanupWorkbookRuntimeView}from'../scripts/testing/product-workbook-runtime-view.mjs';
import test from'node:test';import assert from'node:assert/strict';import{readFileSync}from'node:fs';import{execFileSync}from'node:child_process';import{createHash}from'node:crypto';import{workbookHistoricalSuites,projectWorkbookRuntimeSource}from'../scripts/testing/product-workbook-runtime-view.mjs';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
test('historical runtime view admits only exact reviewed source bytes,never unknown code or SQL',()=>{const before='original',after='reviewed workbook',pin={beforeText:before,before:hash(before),after:hash(after)};assert.equal(projectWorkbookRuntimeSource('src/fixture.ts',after,pin),before);assert.equal(projectWorkbookRuntimeSource('src/fixture.ts',after,{...pin,beforeText:null}),null);assert.throws(()=>projectWorkbookRuntimeSource('src/fixture.ts',after+'unapproved',pin),/UNREVIEWED_SOURCE/u);assert.throws(()=>projectWorkbookRuntimeSource('src/fixture.ts',after,{...pin,before:'bad'}),/BASELINE_CORRUPT/u);assert.throws(()=>projectWorkbookRuntimeSource('supabase/migrations/219.sql',after,pin),/SOURCE_SCOPE/u);assert.throws(()=>projectWorkbookRuntimeSource('src/../../outside.ts',after,pin),/SOURCE_SCOPE/u);assert.equal(projectWorkbookRuntimeSource('e2e/package-f-product-workbook-harness.html',after,{...pin,beforeText:null}),null);assert.throws(()=>projectWorkbookRuntimeSource('e2e/other.spec.ts',after,pin),/SOURCE_SCOPE/u);for(const scope of ['home219-operations','home-performance219','product-workbook','bulk-product-images','prelaunch-trial'])assert.equal(workbookHistoricalSuites.includes(scope),false,scope);});
test('CI keeps every prior command,condition,limit and assertion;only historical cwd and bounded lifecycle added',()=>{const original=execFileSync('git',['show','5cd13426:.github/workflows/quality.yml'],{encoding:'utf8'}).replaceAll('\r\n','\n'),current=sourceBeforeCartFlight('.github/workflows/quality.yml',readFileSync('.github/workflows/quality.yml','utf8'))!.replaceAll('\r\n','\n');const stripped=current.replace(/^ {6}- name: Stage exact reviewed application view for historical schemas only\n[\s\S]*?(?=^ {6}- name:)/mu,'').replace(/^ {6}- name: Clean historical application view without following dependency links\n[\s\S]*$/mu,'').replace(/^ {8}working-directory: \$\{\{ steps.workbook-historical-view.outputs.root \|\| github.workspace \}\}\n/gmu,'');assert.equal(stripped.trimEnd(),original.trimEnd());const declared=JSON.parse(current.match(/if: contains\(fromJSON\('([^']+)'\), matrix.suite\)/u)![1]);assert.deepEqual(declared,workbookHistoricalSuites);for(const block of current.split(/^ {6}- name:/mu)){if(/if: matrix.suite == '(?:home219-operations|home-performance219|product-workbook)'\s*$/mu.test(block))assert.doesNotMatch(block,/working-directory/u);}assert.match(current,/if: always\(\) && steps.workbook-historical-view.outputs.root != ''/u);});

test('historical role evidence fixture is fixed to Git63 while current219 gates keep the real181 probes',()=>{const p=JSON.parse(readFileSync('scripts/testing/product-workbook-runtime-view-pins.json','utf8'));assert.equal(p.baseline,'2dafe8433bc4efef68a82fee904590aabf5fc8ad');assert.deepEqual(p.evidence.map((x:{file:string})=>x.file),['docs/operations/TABLE_ACCESS_AFTER_219.json']);for(const pin of p.evidence){assert.equal(hash(sourceBeforeStorefrontSpeed(pin.file,sourceBeforeStorefrontImages(pin.file,readFileSync(pin.file,'utf8')))!.replaceAll('\r\n','\n')),pin.after);assert.equal(hash(execFileSync('git',['show',p.baseline+':'+pin.file],{encoding:'utf8',maxBuffer:32*1024**2}).replaceAll('\r\n','\n')),pin.before);}assert.equal(JSON.parse(readFileSync('docs/operations/TABLE_ACCESS_AFTER_219.json','utf8')).results.length,181);const code=readFileSync('scripts/testing/product-workbook-runtime-view.mjs','utf8');assert.match(code,/HISTORICAL_VIEW_PROOF_SOURCE_MISMATCH/u);assert.match(code,/HISTORICAL_VIEW_OWNER_TOOL_CHANGED/u);assert.match(code,/node_modules/u);assert.match(code,/noLinks/u);});

test('runtime cleanup refuses a root junction before reading its target and preserves the target bytes',async()=>{const own=await mkdtemp(path.join(tmpdir(),'workbook-cleanup-negative-')),target=path.join(own,'target'),link=path.join(tmpdir(),'nawasrah-workbook-runtime-view-'+randomUUID());await mkdir(target);await writeFile(path.join(target,'keep.txt'),'untouched');try{symlinkSync(target,link,process.platform==='win32'?'junction':'dir');await assert.rejects(()=>cleanupWorkbookRuntimeView(link),/HISTORICAL_VIEW_ROOT_LINK/u);assert.equal(await readFile(path.join(target,'keep.txt'),'utf8'),'untouched');}finally{if((await lstat(link).catch(()=>null))?.isSymbolicLink())await unlink(link);assert.equal(path.dirname(path.resolve(own)),path.resolve(tmpdir()));assert.ok(path.basename(own).startsWith('workbook-cleanup-negative-'));await rm(own,{recursive:true,force:true});}});

test('new runtime layers compose only reviewed source/evidence bytes and reject unknown or corrupt changes',()=>{
 const file='customer-web/src/App.tsx',name='storefront-speed-source-pins.json',main='same main and Git63',after='reviewed loading',evidence='docs/operations/TABLE_ACCESS_AFTER_219.json',oldProof='original main proof',newProof='fresh source-bound actual proof';
 const layer={format:1,baseline:'d102074583c7369502954eaf8ea70d2595f6a19c',entries:{[file]:{before:hash(main),after:hash(after)},[evidence]:{before:hash(oldProof),after:hash(newProof)}}};
 const lookup=(_sha:string,target:string)=>target===file?main:target===evidence?oldProof:null;
 const pins=composeWorkbookRuntimeLayer({entries:{}},name,layer,lookup);assert.deepEqual(pins.entries[file],{beforeText:main,before:hash(main),after:hash(after)});
 const pin={file:evidence,after:hash(oldProof)};assert.equal(projectWorkbookRuntimeEvidence(newProof,pin,[{name,layer}],lookup),oldProof);
 assert.throws(()=>projectWorkbookRuntimeEvidence(newProof+'unknown',pin,[{name,layer}],lookup),/UNREVIEWED_EVIDENCE/u);
 assert.throws(()=>projectWorkbookRuntimeEvidence(newProof,pin,[],lookup),/UNREVIEWED_EVIDENCE/u);
 assert.throws(()=>composeWorkbookRuntimeLayer({entries:{}},name,{...layer,entries:{'src/features/pos/PosView.tsx':{before:null,after:'unapproved'}}},lookup),/LAYER_SCOPE/u);
 assert.throws(()=>composeWorkbookRuntimeLayer({entries:{}},name,{...layer,baseline:'unapproved'},lookup),/LAYER_BASELINE/u);
 assert.throws(()=>composeWorkbookRuntimeLayer({entries:{}},name,layer,()=>main+'unknown'),/MAIN_DRIFT/u);
 assert.throws(()=>composeWorkbookRuntimeLayer({entries:{[file]:{after:'unknown',beforeText:main}}},name,layer,lookup),/INTERMEDIATE_DRIFT/u);
 assert.throws(()=>projectWorkbookRuntimeEvidence(newProof,pin,[{name,layer}],()=>oldProof+'unknown'),/EVIDENCE_MAIN_DRIFT/u);
});

// Independent PRs compose in their actual delivered order; reverse only when unwinding evidence.
test('speed then image layers retain Git63 sources and unwind current role evidence in reverse order',()=>{
 const file='customer-web/src/App.tsx',evidence='docs/operations/TABLE_ACCESS_AFTER_219.json',base='d102074583c7369502954eaf8ea70d2595f6a19c',a='1ab2cd880547661390149a972a4794b0b5df29da';
 const original='git63',before='git70',speed='approved71',combined='approved71+72',make=(baseline:string,old:string,next:string)=>({format:1,baseline,entries:Object.fromEntries([file,evidence].map(f=>[f,{before:hash(old),after:hash(next)}]))});
 const speedLayer=make(base,before,speed),imageLayer=make(a,speed,combined),lookup=(sha:string)=>sha===base?before:sha===a?speed:original,pins={entries:{[file]:{beforeText:original,before:hash(original),after:hash(before)}}};
 composeWorkbookRuntimeLayer(pins,'storefront-speed-source-pins.json',speedLayer,lookup);composeWorkbookRuntimeLayer(pins,'storefront-images-source-pins.json',imageLayer,lookup);
 assert.equal(projectWorkbookRuntimeSource(file,combined,pins.entries[file]),original);
 const proof={file:evidence,before:hash(original),after:hash(before)},layers=[{name:'storefront-speed-source-pins.json',layer:speedLayer},{name:'storefront-images-source-pins.json',layer:imageLayer}];
 assert.equal(projectWorkbookRuntimeEvidence(combined,proof,layers,lookup),before);
 assert.throws(()=>projectWorkbookRuntimeEvidence(combined+'unknown',proof,layers,lookup),/UNREVIEWED_EVIDENCE/u);
 assert.throws(()=>composeWorkbookRuntimeLayer({entries:{}},'storefront-images-source-pins.json',{...imageLayer,baseline:base},lookup),/LAYER_BASELINE/u);
});

test('historical source scope admits only three reviewed guest TS files, never SQL or another Edge function',()=>{const after='reviewed',pin={after:hash(after),before:null,beforeText:null};for(const file of ['supabase/functions/submit-guest-order/index.ts','supabase/functions/submit-guest-order/operatingMode.ts','supabase/functions/submit-guest-order/orderGuard.ts'])assert.equal(projectWorkbookRuntimeSource(file,after,pin),null);for(const file of ['supabase/functions/send-order-push/index.ts','supabase/functions/submit-guest-order/unreviewed.ts','supabase/migrations/219.sql'])assert.throws(()=>projectWorkbookRuntimeSource(file,after,pin),/SOURCE_SCOPE/);});

test('phase2 composition actually accepts the two reviewed guest sources with exact baseline hashes',()=>{const name='sales-only-phase2-source-pins.json',baseline='b305421c40bd1e47a5cc4ce313d617762555eb1d';for(const file of ['supabase/functions/submit-guest-order/index.ts','supabase/functions/submit-guest-order/operatingMode.ts']){const old=file.endsWith('/index.ts')?'same original219 and Git63':null,after='reviewed new guest routing';const pins={entries:{}},layer={format:1,baseline,entries:{[file]:{before:old===null?null:hash(old),beforeText:old,after:hash(after)}}};composeWorkbookRuntimeLayer(pins,name,layer,()=>old);assert.deepEqual(pins.entries[file as keyof typeof pins.entries],{beforeText:old,before:old===null?null:hash(old),after:hash(after)});}});

test('phase2 POS harness composes exact Git bytes and rejects an unreviewed sibling',()=>{
 const file='e2e/package-f-pos-harness.tsx',name='sales-only-phase2-source-pins.json',layer=JSON.parse(readFileSync('scripts/audit/'+name,'utf8'));
 const text=(sha:string,path:string)=>execFileSync('git',['show',sha+':'+path],{encoding:'utf8'}).replaceAll('\r\n','\n');
 const pin=layer.entries[file],before=text('2dafe8433bc4efef68a82fee904590aabf5fc8ad',file),middle=text(layer.baseline,file);
 assert.equal(hash(middle),pin.before);
 const previous={entries:{[file]:{beforeText:before,before:hash(before),after:hash(middle)}}};
 const result=composeWorkbookRuntimeLayer(previous,name,{...layer,entries:{[file]:pin}},text);
 assert.equal(result.entries[file].beforeText,before);assert.equal(result.entries[file].after,pin.after);
 assert.throws(()=>projectWorkbookRuntimeSource('e2e/unreviewed-pos.tsx','unapproved',pin),/SOURCE_SCOPE/);
});


test('cutover aftercare sources rewind exact phase2 bytes in schema-only219 fixtures;unknown bytes still fail',async()=>{
 const {salesOnlyPhase3Pins,sourceBeforeSalesOnlyPhase3}=await import('../scripts/audit/source-before-sales-only-phase3.mjs');
 const runtime=readFileSync('scripts/testing/product-workbook-runtime-view.mjs','utf8');
 for(const file of ['src/features/goLive/goLiveImport.ts','src/features/goLive/GoLiveSetupView.tsx','customer-web/src/components/StoreHero.tsx']){
  const pin=salesOnlyPhase3Pins.entries[file];assert.ok(pin,'exact outer pin required: '+file);
  const old=execFileSync('git',['show',salesOnlyPhase3Pins.baseline+':'+file],{encoding:'utf8'}).replaceAll('\r\n','\n');
  const raw=readFileSync(file,'utf8').replaceAll('\r\n','\n');
  const current=sourceBeforeLatinDigits(file,raw);assert.ok(current!==null,'historical source must remain present');
  assert.equal(sourceBeforeLatinDigits(file,raw+'UNKNOWN_BYTE'),raw+'UNKNOWN_BYTE');
  assert.equal(pin.beforeText,old);assert.equal(pin.before,hash(old));assert.equal(pin.after,hash(current));
  assert.equal(sourceBeforeSalesOnlyPhase3(file,current),old);
  assert.equal(sourceBeforeSalesOnlyPhase3(file,current+'UNKNOWN_BYTE'),current+'UNKNOWN_BYTE');
  assert.throws(()=>projectWorkbookRuntimeSource(file,current+'UNKNOWN_BYTE',pin),/UNREVIEWED_SOURCE/u);
  assert.ok(runtime.split('const phase3LegacySources=Object.freeze([')[1].split(']);')[0].includes("'"+file+"'"));
 }
});
