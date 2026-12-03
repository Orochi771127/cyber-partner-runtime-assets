import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const sha=b=>createHash('sha256').update(b).digest('hex');
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const oldSha=/^[a-f0-9]{64}$/;
const prefix='assets/production/characters/';
const valid=p=>typeof p==='string'&&p.startsWith(prefix)&&p.split('/').every(x=>x!=='.'&&x!=='..'&&/^[a-z0-9_.-]+$/i.test(x));
const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
export function deriveHostContract({sourceManifestBytes, sourceManifestSha, gameCatalog, approvalRows, readSource, readCheck, assertBytes, emit, expectedNeutralRelease, expectedManifestSha256}){
 assert.equal(sha(sourceManifestBytes),sourceManifestSha,'SOURCE_MANIFEST_DRIFT');
 const base=JSON.parse(sourceManifestBytes);
 assert.ok(base.schemaVersion===1&&base.assetPrefix===prefix&&/^[a-f0-9]{40}$/.test(base.sourceCommit)&&Array.isArray(base.files));
 const selected=new Map(approvalRows.map(x=>[x.path,x]));
 assert.equal(selected.size,approvalRows.length);
 const keys=new Map();
 for(const {recordIndex,lookupKey} of gameCatalog){
  if(typeof lookupKey!=='string')continue;
  assert.ok(Number.isSafeInteger(recordIndex)&&recordIndex>=0&&/^[a-z0-9_]+$/i.test(lookupKey));
  const key=lookupKey.toLowerCase();
  keys.set(key,keys.has(key)?'shared-actor-'+sha(key).slice(0,12):'species-'+String(recordIndex).padStart(3,'0'));
 }
 assert.ok(keys.size>0);
 const rx=new RegExp('(?<![a-z0-9])(?:'+[...keys.keys()].sort((a,b)=>b.length-a.length).map(escape).join('|')+')(?![a-z0-9])','gi');
 const clean=s=>s.replace(rx,k=>keys.get(k.toLowerCase()));
 const rows=[],origPaths=new Set(),newPaths=new Set(),hashes=new Map();
 for(const r of base.files){
   const by=selected.get(r.path);
   assert.ok(valid(r.path)&&!origPaths.has(r.path)&&oldSha.test(r.sha256)&&Number.isSafeInteger(r.bytes)&&r.bytes>0&&by?.sha256===r.sha256,'ORIGINAL_NOT_APPROVED');
   const newPath=clean(r.path);
   assert.ok(valid(newPath)&&!newPaths.has(newPath),'ALIAS_COLLISION');
   origPaths.add(r.path);newPaths.add(newPath);
   const row={r,newPath,approved:by,json:r.path.endsWith('.json')};
   if(row.json&&!hashes.has(r.sha256))hashes.set(r.sha256,row);
   rows.push(row);
 }
 assert.equal(rows.reduce((s,row)=>s+row.r.bytes,0),base.totalBytes);
 const pending=new Set();
 function bytesAndPlan(row){
  if(row.next)return;
  if(!row.json){row.next={path:row.newPath,sha256:row.r.sha256,bytes:row.r.bytes,delivery:row.r.path===row.newPath?'base':'neutral'};return;}
  assert.ok(!pending.has(row.r.path),'DEPENDENCY_CYCLE');pending.add(row.r.path);
  const before=readSource(row.r.path);assert.equal(before.length,row.r.bytes);assert.equal(sha(before),row.r.sha256);
  const text=clean(before.toString('utf8')).replace(/"([a-f0-9]{64})"/g,(whole,digest)=>{
   const ref=hashes.get(digest);if(!ref)return whole;
   bytesAndPlan(ref);return JSON.stringify(ref.next.sha256);
  });
  const buf=Buffer.from(text);const digest=sha(buf);
  assertBytes?.(row.newPath,buf,{jsonFields:row.approved.jsonFields?.map(clean)});
  row.next={path:row.newPath,sha256:digest,bytes:buf.length,delivery:row.newPath===row.r.path&&row.r.sha256===digest?'base':'neutral'};
  row.buf=buf;pending.delete(row.r.path);
 }
 for(const row of rows)bytesAndPlan(row);
 const next=rows.map(r=>r.next);
 const neutralRelease=sha(JSON.stringify(next)).slice(0,40);
 const manifest={schemaVersion:1,assetPrefix:prefix,baseRelease:base.sourceCommit,neutralRelease,files:next};
 const manifestBytes=Buffer.from(JSON.stringify(manifest)+'\n');
 if(emit){
  assert.equal(neutralRelease,expectedNeutralRelease,'RELEASE_ID_NOT_APPROVED');
  assert.equal(sha(manifestBytes),expectedManifestSha256,'RELEASE_DIGEST_NOT_APPROVED');
 }
 let checked=0;
 for(const row of rows){
  assert.equal(origPaths.has(row.newPath)&&row.newPath!==row.r.path,false,'ALIAS_SHADOWS_APPROVED_ORIGINAL');
  const original=row.buf?null:readSource(row.r.path);
  if(original){assert.equal(original.length,row.r.bytes);assert.equal(sha(original),row.r.sha256);assertBytes?.(row.newPath,original);}
  if(readCheck){
    const staged=readCheck(row.next,manifest);
    assert.equal(staged.length,row.next.bytes);assert.equal(sha(staged),row.next.sha256,'STAGED_HOST_BYTES_DRIFT');
    assert.ok(staged.equals(row.buf??original));
    checked++;
  }
 }
 if(emit)for(const row of rows){
  if(row.next.delivery!=='neutral')continue;
  const verified=row.buf??readSource(row.r.path);
  assert.equal(verified.length,row.next.bytes);
  assert.equal(sha(verified),row.next.sha256,'SOURCE_CHANGED_DURING_EMISSION');
  emit(row.next,verified,manifest);
 }
 return {manifest,manifestBytes,manifestSha256:sha(manifestBytes),checked};
}
