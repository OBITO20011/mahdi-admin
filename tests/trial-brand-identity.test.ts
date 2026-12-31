import {sourceBeforeOnCutover225} from '../scripts/audit/source-before-on-cutover225.mjs';
import{pathsBeforeSalesOnlyPhase3}from'../scripts/audit/source-before-sales-only-phase3.mjs';
import{historical220Text}from'../scripts/testing/lite220-historical-test-view.mjs';
import{historicalProductWorkbookSource}from'../scripts/audit/source-before-product-workbook.mjs';
import {pathsBeforeHandover213} from '../scripts/audit/source-before-handover213.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {trialHPins,sourceBeforeTrialH} from '../scripts/audit/source-before-trial-brand.mjs';
import {APP_NAME_AR} from '../src/constants';
import {SEO_BRAND} from '../customer-web/src/config/seoBrand';
const official='النواصرة لتجارة الجملة والمواد الغذائية';
const hash=(value:Buffer|string)=>createHash('sha256').update(value).digest('hex');
const read=(p:string)=>historical220Text(p,readFileSync(p,'utf8'));
test('H approved original and every icon derivative have exact provenance and valid dimensions',()=>{
 const proof=JSON.parse(read('docs/assets/TRIAL_BRAND_ASSETS.json'));
 assert.equal(proof.sourceSha256,'10160ee26ebc78fcd2b2d40830fc533b4eee55c9f04d0184cf6dc625936a57c0');
 assert.equal(proof.assets.length,21);
 for(const item of proof.assets){const buffer=readFileSync(item.file);assert.equal(hash(buffer),item.sha256,item.file);
  if(item.original){assert.equal(item.sha256,proof.sourceSha256);continue;}
  if(item.file.endsWith('.png')){assert.equal(buffer.subarray(1,4).toString(),'PNG');assert.equal(buffer.readUInt32BE(16),item.width);assert.equal(buffer.readUInt32BE(20),item.height);}
 }
 assert.equal(hash(readFileSync(proof.archive.file)),proof.archive.sha256);
 for(const app of ['public','customer-web/public']){
  const manifest=JSON.parse(read(app+'/'+(app==='public'?'manifest.webmanifest':'site.webmanifest')));
  assert.ok(manifest.name.includes(official));assert.equal(manifest.short_name,official);
  assert.equal(manifest.icons.filter((i:{purpose:string})=>i.purpose==='maskable').length,1);
  for(const icon of manifest.icons)assert.ok(proof.assets.some((a:{file:string})=>a.file===app+icon.src));
 }
 assert.match(read('customer-web/src/receipts/ReceiptDocument.tsx'),/src="\/nawasrah-receipt-logo\.png"/u);
});
test('H keeps live identity, contacts, historical SQL and media exact except the owner-approved 2026-12-31 hero video',()=>{
 assert.equal(APP_NAME_AR,official);assert.equal(SEO_BRAND.officialName,official);assert.equal(SEO_BRAND.alternateName,official);
 assert.match(read('customer-web/src/config/store.ts'),/DEFAULT_STORE_WHATSAPP_NUMBER = '0772838886'/u);
 const changed=execFileSync('git',['diff','--name-only','6a7d99e48d6fff5299eb2bc4550d67a8b8908bfb','--','supabase/migrations','scripts/audit/*-hunks.json','customer-web/public/*.mp4','customer-web/public/nawasrah-hero-poster.webp'],{encoding:'utf8'}).trim().split('\n').filter(Boolean);
 const approvedMobileVideo='customer-web/public/nawasrah-hero-mobile.mp4';
 const approvedDesktopVideo='customer-web/public/nawasrah-hero-desktop-1080p.mp4';
 if(changed.includes(approvedMobileVideo)){
  const originalMobileVideo=execFileSync('git',['show','6a7d99e48d6fff5299eb2bc4550d67a8b8908bfb:'+approvedMobileVideo],{maxBuffer:4*1024**2});
  assert.equal(hash(originalMobileVideo),'e78f580d0f206560e52077991c5d88680230e676fb7e837218b33b027561333d');
  const previous=execFileSync('git',['show','e5e922892a9f89e2adf526e7c362bccc331395a5:'+approvedMobileVideo],{maxBuffer:4*1024**2});
  assert.equal(hash(previous),'c47271c8b877acd6e2950ee6c8462a968e54846915ec734d3d81ef6fe120be66','Preserve proof of the earlier mobile compression');
  assert.equal(hash(readFileSync(approvedMobileVideo)),'37ed660e14738215346add2e0526a078ae65f32f8d0466a762d4f301035ffb68','Only the exact reviewed mobile video is admitted');
 }
 if(changed.includes(approvedDesktopVideo)){
  const previous=execFileSync('git',['show','6a7d99e48d6fff5299eb2bc4550d67a8b8908bfb:'+approvedDesktopVideo],{maxBuffer:4*1024**2});
  assert.equal(hash(previous),'c2617bc81a6a1e2c8a1fa73da739645225cf9195c26ae0c27d1aa1990d85c74a');
  assert.equal(hash(readFileSync(approvedDesktopVideo)),'e0ad5dbfc7caece179ba238a5f76cf3b104d0c4aff82324763e6ed5e1772c603','Only the exact reviewed desktop video is admitted');
 }
 const approvedPoster='customer-web/public/nawasrah-hero-poster.webp';
 assert.equal(hash(readFileSync(approvedPoster)),'59259bed195d4dd85da8266ef0dec2bab28ece4dfd486b65b9f5aedf905ead27','Only the exact still of the approved video is admitted');
 const approvedR='supabase/migrations/212_trial_readable_cash_product_choices_damage_history.sql';
 assert.deepEqual(pathsBeforeHandover213(pathsBeforeSalesOnlyPhase3(changed)).filter(f=>!['scripts/audit/trial-brand-hunks.json','scripts/audit/trial-owner-w-hunks.json','scripts/audit/trial-owner-r-hunks.json',approvedR,approvedMobileVideo,approvedDesktopVideo,approvedPoster].includes(f)),[]);
 assert.equal(hash(read(approvedR).replaceAll('\r\n','\n')),'6bdbc906b38b4fd29dd4c5115e040cb1954b1bdb5abe0ee3aedaae634b6ce619','Only the exact owner-approved read-only212 is admitted');
 for(const f of ['customer-web/src/App.tsx','customer-web/src/config/seoBrand.ts','customer-web/src/components/StoreHero.tsx'])assert.ok(!read(f).includes('nawasrah-banner-wide.webp'));
 const cutover='docs/operations/GO_LIVE_CUTOVER_AR.md';
 assert.match(sourceBeforeOnCutover225(cutover,read(cutover))!,/962785857700/u);
});
test('H exact outer inverse preserves delivered211 sources and rejects any unapproved mutation',()=>{
 const base='6a7d99e48d6fff5299eb2bc4550d67a8b8908bfb';
 for(const [file,pin] of Object.entries(trialHPins) as [string,{added?:boolean}][]){
  const current=read(file),restored=historicalProductWorkbookSource(sourceBeforeTrialH,file,current);assert.throws(()=>historicalProductWorkbookSource(sourceBeforeTrialH,file,current+'\nvoid unapproved;\n'));
  if(pin.added)assert.equal(restored,null);else{const before=execFileSync('git',['show',base+':'+file],{encoding:'utf8',maxBuffer:32*1024**2}).replaceAll('\r\n','\n');assert.equal(restored,before,file);assert.throws(()=>historicalProductWorkbookSource(sourceBeforeTrialH,file,before+'\nvoid unapproved;\n'));}
 }
});
