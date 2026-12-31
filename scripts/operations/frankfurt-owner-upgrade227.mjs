// Owner-operated 226→227. Auth and business data remain in place.
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,realpath} from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {historySql} from './frankfurt-owner-upgrade.mjs';
import {readReady227Reference,ready227ReferenceName} from './frankfurt-reference227.mjs';
import {read225SourceEvidence as read227SourceEvidence} from './frankfurt-owner-upgrade225.mjs';
import {DEFAULT_WORKDIR,OLD_REF,TARGET,assertOutsideRepository} from './frankfurt-owner-build.mjs';
import {executeInput} from './build-empty-supabase.mjs';
import {schemaCatalogSql} from '../testing/schema-catalog.mjs';
import {sha256,canonicalLf} from '../testing/maintenance-db-contract.mjs';
import {readRealtimePublication} from '../testing/realtime151-contract.mjs';
import {compareApplicationAcl} from './application-acl-verification.mjs';
import {persistCatalogComparison} from './frankfurt-catalog-verification.mjs';
import {registeredBackupPreflight} from './backup-task-preflight.mjs';
import {operationalManifest,operationalSchema} from './operational-schema.mjs';
import {read227BackupEvidence,assert227ProtectionComplete} from './upgrade225-protection.mjs';
import {capture220RuntimeState as capture227RuntimeState,bind220CatalogTrigger as bind227CatalogTrigger} from './upgrade220-runtime-state.mjs';
import {assert224SourceRowsPreserved as assert227SourceRowsPreserved} from './upgrade224-data.mjs';
import {frozen220TriggerAclProfile as frozen227TriggerAclProfile,expectFrankfurt220TriggerAcl as expectFrankfurt227TriggerAcl} from './frozen220-trigger-acl.mjs';
import {checkRegistration227,pending225Registration,readPendingRegistration227,registrationFailure225,registrationState225Name,runUpgrade227Owner,saveRegistration225,sourceDigest225,upgrade225ErrorCode} from './upgrade225-registration.mjs';
const root=path.resolve(import.meta.dirname,'../..');
export const upgrade227Versions=Object.freeze(['227']);
export function assert227History(history,reference){
 const base=reference.prefixes['226'].appliedVersions;assert.equal(base.length,186);assert.deepEqual(reference.appliedVersions,[...base,'227']);
 assert.ok(Array.isArray(history)&&[186,187].includes(history.length),'UPGRADE227_REQUIRES_COMPLETE226_OR227');
 assert.deepEqual(history,reference.appliedVersions.slice(0,history.length),'UPGRADE227_UNREVIEWED_HISTORY');return reference.appliedVersions.slice(history.length);
}
export async function inputs227(reference){return Promise.all(reference.manifest.filter(m=>Number(m.name.slice(0,3))>138).map(async unit=>{
 const input=await readFile(path.join(root,'supabase/migrations',unit.name));assert.equal(sha256(canonicalLf(input.toString('utf8'))),unit.sha256,'UPGRADE227_PIN_MISMATCH');return {...unit,version:unit.name.slice(0,3),input};
}));}
async function verify227Prefix(executor,output,reference,version,runtime,report){
 const read=await executeInput(executor,schemaCatalogSql);assert.equal(read.code,0,'UPGRADE227_CATALOG_READ_FAILED');const observed=JSON.parse(read.stdout.trim()),prefix=reference.prefixes[version];assert.ok(prefix);
 const expected=bind227CatalogTrigger(prefix.catalog,runtime),dates={beforeBuildDate:prefix.buildUtcDate,afterBuildDate:new Date().toISOString().slice(0,10)};
 await writeFile(path.join(output,'catalog-observed.json'),JSON.stringify(observed,null,2)+'\n');
 assert.equal(frozen227TriggerAclProfile(observed.functions),'frankfurt','UPGRADE227_FRANKFURT_TRIGGER_ACL_REQUIRED');
 expected.functions=expectFrankfurt227TriggerAcl(expected.functions);
 // Compare the exact observed catalog against the Frankfurt-bound reference.
 await writeFile(path.join(output,'runtime-state.json'),JSON.stringify(runtime,null,2)+'\n');
 const comparison=await persistCatalogComparison(output,expected,observed,dates,report);assert.equal(comparison.unexpectedDifferenceCount,0,'UPGRADE227_UNEXPECTED_CATALOG_DIFFERENCE');
 const acl=compareApplicationAcl(expected,observed);await writeFile(path.join(output,'application-acl-comparison.json'),JSON.stringify(acl,null,2)+'\n');assert.equal(acl.ok,true,'UPGRADE227_ACL_MISMATCH');
 assert.deepEqual(await readRealtimePublication(executor),prefix.realtimePublication,'UPGRADE227_PUBLICATION_CHANGED');
 assert.deepEqual(await capture227RuntimeState(executor,reference),runtime,'UPGRADE227_RUNTIME_STATE_CHANGED');
 report.catalogUnexpectedDifferenceCount=0;report.runtimeStatePreserved=true;return observed;
}
const backupCommitment=({sha256,sourceEvidenceSha256,finishedAt})=>({sha256,sourceEvidenceSha256,finishedAt});
const sourceChanged=()=>registrationFailure225('UPGRADE_REGISTRATION_SOURCE_CHANGED');
const invalidState=()=>registrationFailure225('UPGRADE_REGISTRATION_STATE_INVALID');
const initializeReport=(report,backupEvidence)=>Object.assign(report,{
 applied:[],recorded:[],remoteWriteAttempted:false,targetCeiling:227,beforeBackup:backupCommitment(backupEvidence),
});

async function finishRegistration227({executor,reference,repair,finalDryRun,report,stateFile,state,before}){
 Object.assign(report,{stage:'repair-227',status:pending225Registration,registrationState:stateFile,nextAction:'RESUME_REGISTRATION_ONLY'});
 report.remoteWriteAttempted=true;
 try{await repair('227');}catch{throw registrationFailure225(pending225Registration);}
 const after=await read227SourceEvidence(executor);
 assert.deepEqual(after.history,reference.appliedVersions,'UPGRADE227_RECORD_AFTER_SUCCESS_ONLY');
 report.recorded.push('227');
 for(const key of ['catalog','roles','memberships','sequences','storage','pgNetSequenceState','preload'])assert.deepEqual(after[key],before[key],'UPGRADE227_PROTECTED_STATE_CHANGED:'+key);
 assert227SourceRowsPreserved(before,after);
 saveRegistration225(stateFile,{...state,status:'REGISTRATION_COMPLETE'});
 report.status='REGISTRATION_COMPLETE';
 report.stage='official-cli-dry-run';
 report.nextAction=undefined;
 await finalDryRun();
 Object.assign(report,{ok:true,complete:false,protectionPending:true,realtimeMembers:13,allBusinessRowsPreserved:true,nextAction:'BACKUP227_THEN_ISOLATED_RESTORE_THEN_VERIFY_ONLY'});
 return report;
}

export async function upgrade227WithExecutor({executor,reference,output,repair,finalDryRun,report={},backupEvidence}){
 assert.ok(backupEvidence,'UPGRADE227_BACKUP_EVIDENCE_REQUIRED');
 const sql=async input=>{const r=await executeInput(executor,input);assert.equal(r.code,0,'UPGRADE227_SQL_FAILED');return r.stdout.trim();};
 const current=JSON.parse(await sql(historySql)),pending=assert227History(current,reference);assert.deepEqual(pending,['227'],'UPGRADE227_ALREADY_APPLIED_USE_VERIFY_ONLY');
 const runtime=await capture227RuntimeState(executor,reference),before=await read227SourceEvidence(executor);
 assert.equal(sha256(JSON.stringify(before)),backupEvidence.sourceEvidenceSha256,'UPGRADE227_SOURCE_CHANGED_SINCE_BACKUP');
 initializeReport(report,backupEvidence);
 const pre=path.join(output,'preflight-prefix');await mkdir(pre);await verify227Prefix(executor,pre,reference,'226',runtime,report);
 const unit=(await inputs227(reference)).find(u=>u.version==='227');assert.ok(unit);
 report.stage='apply-227';report.remoteWriteAttempted=true;await sql(unit.input);report.applied.push('227');
 const post=path.join(output,'prefix-227');await mkdir(post);await verify227Prefix(executor,post,reference,'227',runtime,report);
 const applied=await read227SourceEvidence(executor);
 assert227SourceRowsPreserved(before,applied);
 // The exact catalog transition was checked above. Every other source commitment must still match.
 assert.equal(sourceDigest225({...applied,catalog:before.catalog}),backupEvidence.sourceEvidenceSha256,'UPGRADE227_PROTECTED_SOURCE_CHANGED_AFTER_SQL');
 const stateFile=path.join(output,registrationState225Name);
 const state={format:1,status:pending225Registration,projectRef:report.projectRef,targetCeiling:227,
  referenceSha256:sourceDigest225(reference),beforeBackup:backupCommitment(backupEvidence),
  sourceSha256:sourceDigest225(applied),runtimeSha256:sourceDigest225(runtime)};
 saveRegistration225(stateFile,state);
 return finishRegistration227({executor,reference,repair,finalDryRun,report,stateFile,state,before:applied});
}

export async function resume227Registration({executor,reference,output,workdir,repair,finalDryRun,report={},backupEvidence,registrationState}){
 const {file:stateFile,state}=await readPendingRegistration227(registrationState,workdir);
 if(state.format!==1||state.projectRef!==TARGET.id||report.projectRef!==TARGET.id||state.targetCeiling!==227
  ||state.referenceSha256!==sourceDigest225(reference)
  ||sourceDigest225(state.beforeBackup)!==sourceDigest225(backupCommitment(backupEvidence)))throw invalidState();
 let applied;
 try{
  const runtime=await capture227RuntimeState(executor,reference);
  assert.equal(sourceDigest225(runtime),state.runtimeSha256);
  applied=await read227SourceEvidence(executor);
  assert.deepEqual(applied.history,reference.prefixes['226'].appliedVersions);
  assert.equal(sourceDigest225(applied),state.sourceSha256);
  const oldCatalog=JSON.parse(await readFile(path.join(path.dirname(stateFile),'preflight-prefix','catalog-observed.json'),'utf8'));
  assert.equal(sourceDigest225({...applied,catalog:oldCatalog}),backupEvidence.sourceEvidenceSha256);
  await verify227Prefix(executor,output,reference,'227',runtime,report);
  assert.equal(sourceDigest225(await read227SourceEvidence(executor)),state.sourceSha256);
 }catch{throw sourceChanged();}
 initializeReport(report,backupEvidence);
 report.applied=['227'];
 report.resumedRegistration=true;
 return finishRegistration227({executor,reference,repair,finalDryRun,report,stateFile,state,before:applied});
}
export async function offline227(args){
 assert.ok(args.every((v,i)=>['--dry-run','--workdir'].includes(v)||args[i-1]==='--workdir'),'UNKNOWN_OFFLINE_OPTION');
 const at=args.indexOf('--workdir'),workdir=path.resolve(at<0?DEFAULT_WORKDIR:args[at+1]);assertOutsideRepository(workdir);assertOutsideRepository(await realpath(workdir),await realpath(root));
 assert.equal((await readFile(path.join(root,'supabase/.temp/project-ref'),'utf8')).trim(),OLD_REF);
 const reference=await readReady227Reference(root,path.join(workdir,ready227ReferenceName));await inputs227(reference);
 const output=path.join(workdir,'offline227-'+new Date().toISOString().replaceAll(/[:.]/gu,'-'));await mkdir(output);
 const report={ok:true,mode:'offline227',output,migrationCeiling:227,migrations:187,pending:['227'],prefix226Migrations:186,remoteWriteAttempted:false,networkAccess:false,latestHostedStateNotRead:true,localReferenceComparisonOnly:true,protectionRequired:'BACKUP226_BEFORE_APPLY_AND_BACKUP227_RESTORE_BEFORE_VERIFY_COMPLETE'};
 await writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n');return report;
}
export function upgrade227Arguments(args){
 const values=['--backup-evidence','--restore-evidence','--upgrade-report','--registration-state'],extra={},forward=[];
 for(let i=0;i<args.length;i++){const key=args[i];if(values.includes(key)){assert.ok(!extra[key]&&args[i+1]&&!args[i+1].startsWith('--'),'UPGRADE227_ONE_EVIDENCE_VALUE_REQUIRED');extra[key]=path.resolve(args[++i]);}else forward.push(key);}
 const modes=forward.filter(arg=>['--apply','--verify-only','--resume-registration','--preflight-registration','--dry-run'].includes(arg));
 assert.ok(modes.length<=1,'ONE_MODE_REQUIRED');
 const hasExactly=(...keys)=>Object.keys(extra).length===keys.length&&keys.every(key=>extra[key]);
 if(forward.includes('--apply'))assert.ok(hasExactly('--backup-evidence'),'UPGRADE227_BEFORE_BACKUP_REQUIRED');
 else if(forward.includes('--resume-registration'))assert.ok(hasExactly('--backup-evidence','--registration-state'),'UPGRADE227_PENDING_REGISTRATION_EVIDENCE_REQUIRED');
 else if(forward.includes('--verify-only'))assert.ok(hasExactly('--backup-evidence','--restore-evidence','--upgrade-report'),'UPGRADE227_BACKUP_RESTORE_APPLY_REPORT_REQUIRED');
 else assert.equal(Object.keys(extra).length,0,'UPGRADE227_OFFLINE_HAS_NO_PROTECTION_INPUT');
 return {forward,extra};
}
export async function run227(args,{preflight=registeredBackupPreflight,manifest=()=>operationalManifest(),runOwner=runUpgrade227Owner}={}){
 const {forward,extra}=upgrade227Arguments(args);let protection;
 if(forward.includes('--apply')||forward.includes('--resume-registration'))await preflight(root);
 if(forward.includes('--verify-only'))protection=await assert227ProtectionComplete({backupFile:extra['--backup-evidence'],restoreFile:extra['--restore-evidence'],upgradeFile:extra['--upgrade-report']});
 await manifest();assert.equal(operationalSchema.upgradeCommand,'frankfurt-owner-upgrade227','UPGRADE_ADAPTER_NOT_CURRENT');
 const loadBeforeBackup=()=>read227BackupEvidence(extra['--backup-evidence'],226);
 return runOwner(forward,{loadReference:readReady227Reference,referenceName:ready227ReferenceName,
  pipeline:async options=>upgrade227WithExecutor({...options,backupEvidence:await loadBeforeBackup()}),
  registration:{preflight:checkRegistration227,resume:async options=>resume227Registration({...options,
   backupEvidence:await loadBeforeBackup(),registrationState:extra['--registration-state']})},
  inputsFor:inputs227,offlinePlan:offline227,
  verifyReadOnly:async(executor,output,reference,_original,_dates,report)=>{const runtime=await capture227RuntimeState(executor,reference);await verify227Prefix(executor,output,reference,'227',runtime,report);assert.equal(sha256(JSON.stringify(await read227SourceEvidence(executor))),protection.afterSourceEvidenceSha256,'UPGRADE227_SOURCE_CHANGED_SINCE_RESTORE');Object.assign(report,{targetCeiling:227,complete:true,protectionPending:false,protection});}});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 try{
  const r=await run227(process.argv.slice(2));
  console.log(JSON.stringify({ok:r.ok,complete:r.complete,protectionPending:r.protectionPending,output:r.output,
   error:r.error,registrationPreflight:r.registrationPreflight,status:r.status,registrationState:r.registrationState,
   applied:r.applied,recorded:r.recorded,nextAction:r.nextAction,remoteWriteAttempted:r.remoteWriteAttempted}));
  if(!r.ok)process.exitCode=1;
 }catch(error){console.error(upgrade225ErrorCode(error));process.exitCode=1;}
}
