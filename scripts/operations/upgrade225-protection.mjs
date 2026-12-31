// Local evidence is owner-controlled,not a remote attestation. Never opens a DB.
import assert from 'node:assert/strict';
import {readFile,stat} from 'node:fs/promises';
import path from 'node:path';
import {sha256 as fileSha256} from '../offsite-backup/offsite-core.mjs';
import {TARGET,assertOutsideRepository} from './frankfurt-owner-build.mjs';
const hash=/^[a-f0-9]{64}$/u;
const historyFiles=Object.freeze({224:184,225:185,226:186,227:187});
export const read225BackupEvidence=(filename,ceiling,options)=>readBackupEvidence(filename,ceiling,225,options);
export const read226BackupEvidence=(filename,ceiling,options)=>readBackupEvidence(filename,ceiling,226,options);
export const read227BackupEvidence=(filename,ceiling,options)=>readBackupEvidence(filename,ceiling,227,options);
async function readBackupEvidence(filename,ceiling,target,{now=Date.now(),notBefore=0}={}){
 assert.ok([target-1,target].includes(ceiling),'UPGRADE'+target+'_EXACT_HISTORY_REQUIRED');
 assertOutsideRepository(path.resolve(filename));
 const evidence=JSON.parse(await readFile(filename,'utf8'));
 assert.equal(evidence.ok,true,'UPGRADE225_SUCCESSFUL_BACKUP_REQUIRED');assert.equal(evidence.projectRef,TARGET.id,'UPGRADE225_BACKUP_PROJECT_MISMATCH');
 assert.equal(evidence.formatVersion,2);assert.equal(evidence.historyCeiling,ceiling);assert.equal(evidence.historyFiles,historyFiles[ceiling]);
 assert.match(evidence.sha256,hash);assert.match(evidence.sourceEvidenceSha256,hash,'UPGRADE225_BACKUP_SOURCE_COMMITMENT_REQUIRED');
 const finished=Date.parse(evidence.finishedAt);assert.ok(Number.isFinite(finished)&&finished>=notBefore&&finished<=now&&now-finished<=26*3600_000,'UPGRADE225_BACKUP_NOT_CURRENT');
 const archive=path.resolve(evidence.archivePath);assertOutsideRepository(archive);assert.equal(path.basename(archive),evidence.archiveName);assert.match(evidence.archiveName,/^nawasrah-backup-[0-9TZ-]+\.nwb$/u);
 assert.equal((await stat(archive)).size,evidence.archiveBytes,'UPGRADE225_BACKUP_BYTES_CHANGED');assert.equal(await fileSha256(archive),evidence.sha256,'UPGRADE225_BACKUP_HASH_CHANGED');
 return evidence;
}
export const assert225ProtectionComplete=options=>assertProtectionComplete(options,225);
export const assert226ProtectionComplete=options=>assertProtectionComplete(options,226);
export const assert227ProtectionComplete=options=>assertProtectionComplete(options,227);
async function assertProtectionComplete({backupFile,restoreFile,upgradeFile,now=Date.now()},target){
 for(const file of [backupFile,restoreFile,upgradeFile])assertOutsideRepository(path.resolve(file));
 const upgrade=JSON.parse(await readFile(upgradeFile,'utf8'));
 assert.equal(upgrade.ok,true);assert.equal(upgrade.projectRef,TARGET.id);assert.equal(upgrade.targetCeiling,target);assert.equal(upgrade.protectionPending,true);assert.equal(upgrade.catalogUnexpectedDifferenceCount,0);assert.deepEqual(upgrade.recorded,[String(target)]);
 assert.match(upgrade.beforeBackup?.sha256,hash);assert.match(upgrade.beforeBackup?.sourceEvidenceSha256,hash);
 const applied=Date.parse(upgrade.endedAt);assert.ok(Number.isFinite(applied)&&applied<=now,'UPGRADE225_APPLY_REPORT_REQUIRED');
 const backup=await readBackupEvidence(backupFile,target,target,{now,notBefore:applied});
 const restore=JSON.parse(await readFile(restoreFile,'utf8'));
 assert.equal(restore.ok,true,'UPGRADE225_SUCCESSFUL_RESTORE_REQUIRED');assert.equal(restore.projectRef,TARGET.id);assert.equal(restore.mode,'isolated-complete-restore');
 assert.equal(restore.historyCeiling,target);assert.equal(restore.historyFiles,historyFiles[target]);assert.equal(restore.archiveSha256,backup.sha256);assert.equal(restore.sourceEvidenceSha256,backup.sourceEvidenceSha256);
 assert.equal(restore.network,'none');assert.equal(restore.hostedConnectionsMade,false);assert.equal(restore.liveVolumesModified,false);
 for(const key of ['allRowsAndHashesMatch','allSequencesMatch','rolesAndMembershipsMatch','catalogAclOwnerSettingsMatch','historyMatch','storageMetadataMatch'])assert.equal(restore[key],true,'UPGRADE225_STRICT_RESTORE_PROOF_REQUIRED:'+key);
 assert.deepEqual(restore.exceptionsApplied,[]);assert.equal(restore.pgNetSequenceState?.exactRawState,true);assert.deepEqual(restore.pgNetSequenceState?.exceptionsApplied,[]);
 assert.ok(restore.integrityChecks?.length>5&&restore.integrityChecks.every(c=>c.status==='healthy'&&Number(c.issueCount)===0));
 const restored=Date.parse(restore.completedAt);assert.ok(Number.isFinite(restored)&&restored>=Date.parse(backup.finishedAt)&&restored<=now);
 return {beforeArchiveSha256:upgrade.beforeBackup.sha256,afterArchiveSha256:backup.sha256,afterSourceEvidenceSha256:backup.sourceEvidenceSha256,strictIsolatedRestore:true,complete:true};
}
