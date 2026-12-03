import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
const sha=b=>createHash('sha256').update(b).digest('hex');
const HEX40=/^[a-f0-9]{40}$/, HEX64=/^[a-f0-9]{64}$/;
const prefix='assets/production/characters/';
const gameMarker='https://orochi771127.github.io/championship-2026/pages-build.json';
const publicHost='https://orochi771127.github.io/cyber-partner-runtime-assets/';
const validPath=p=>typeof p==='string'&&p.startsWith(prefix)&&!/[\\:\x00?#]/.test(p)
 &&p.split('/').every(c=>c&&c!=='.'&&c!=='..');

export function classify(baseBytes,neutralBytes,version){
 const prof=version.neutralRollout;
 assert.match(version.commit,HEX40);assert.match(prof.releaseId,HEX40);
 assert.equal(sha(baseBytes),prof.baseManifestSha256);
 assert.equal(sha(neutralBytes),prof.manifestSha256);
 const base=JSON.parse(baseBytes),neutral=JSON.parse(neutralBytes);
 assert.equal(base.sourceCommit,version.commit);assert.equal(neutral.baseRelease,version.commit);
 assert.equal(neutral.neutralRelease,prof.releaseId);
 assert.equal(base.assetPrefix,prefix);assert.equal(neutral.assetPrefix,prefix);
 const rows=(items,isNeutral)=>{
  assert.ok(Array.isArray(items));const map=new Map();
  for(const r of items){assert.ok(validPath(r.path)&&!map.has(r.path));assert.match(r.sha256,HEX64);
   assert.ok(Number.isSafeInteger(r.bytes)&&r.bytes>0);
   if(isNeutral)assert.ok(r.delivery==='base'||r.delivery==='neutral');
   map.set(r.path,r);
  }
  return map;
 };
 const original=rows(base.files,false),current=rows(neutral.files,true);
 const keep=[],next=[],retire=[];
 for(const r of current.values()){
  if(r.delivery==='base'){const was=original.get(r.path);assert.ok(was);assert.equal(was.sha256,r.sha256);assert.equal(was.bytes,r.bytes);keep.push(r);}
  else next.push(r);
 }
 const retained=new Set(keep.map(r=>r.path));
 for(const was of original.values())if(!retained.has(was.path))retire.push(was.path);
 return {keep,next,retire};
}

export function verifyMarker(receipt,version,activation){
 assert.match(activation.buildId,HEX64);
 assert.equal(receipt.buildId,activation.buildId);
 const d=receipt.externalCharacterAssets;
 assert.equal(d.assetBaseUrl,publicHost+'v/'+version.commit+'/');
 assert.equal(d.manifestUrl,publicHost+'neutral/'+version.neutralRollout.releaseId+'/runtime-manifest.json');
 assert.equal(d.manifestSha256,version.neutralRollout.manifestSha256);
}

export async function stage({input,output,version,activation,receipt}){
 verifyMarker(receipt,version,activation);
 assert.ok(!fs.existsSync(output));
 const root=fs.realpathSync(input);
 const old='v/'+version.commit, fresh='neutral/'+version.neutralRollout.releaseId;
 const original=old+'/runtime-manifest.json', manifest=fresh+'/runtime-manifest.json';
 function read(rel){const f=path.join(root,rel);assert.ok(f.startsWith(root+path.sep));assert.equal(fs.realpathSync(f),f);assert.ok(fs.lstatSync(f).isFile());return fs.readFileSync(f);}
 const baseBytes=read(original),manifestBytes=read(manifest);
 const {keep,next,retire}=classify(baseBytes,manifestBytes,version);
 assert.deepEqual([keep.length,next.length,retire.length],[599,4835,4835]);
 fs.mkdirSync(output);assert.equal(fs.realpathSync(output),path.resolve(output));
 function write(rel,bytes){const f=path.resolve(output,rel);assert.ok(f.startsWith(path.resolve(output)+path.sep));fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,bytes,{flag:'wx'});}
 for(const [group,rows] of [[old,keep],[fresh,next]])for(const r of rows){const rel=group+'/'+r.path,b=read(rel);assert.equal(b.length,r.bytes,rel);assert.equal(sha(b),r.sha256,rel);write(rel,b);}
 write(manifest,manifestBytes);
 write('.nojekyll','');
 write('index.html','<!doctype html><html lang="en"><meta charset="utf-8"><title>Cyber Partner Runtime Assets</title><h1>Cyber Partner Runtime Assets</h1><p><a href="'+manifest+'">Current animation manifest</a></p></html>\n');
 assert.ok(!fs.existsSync(path.join(output,original)));
 for(const rel of retire)assert.ok(!fs.existsSync(path.join(output,old,rel)),rel);
 return {status:'RETIRED_LEGACY_ASSET_URLS_STAGED',retired:retire.length+1,retained:keep.length,neutral:next.length,buildId:receipt.buildId};
}
async function main(){
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
 const cfg=JSON.parse(fs.readFileSync(path.join(root,'config/source.json'),'utf8'));
 assert.equal(cfg.versions.length,1);
 const activation=JSON.parse(fs.readFileSync(path.join(root,'config/retirement.json'),'utf8'));
 const r=await fetch(gameMarker,{redirect:'error',headers:{'cache-control':'no-cache'},signal:AbortSignal.timeout(25000)});
 assert.equal(r.status,200);assert.equal(r.url,gameMarker);assert.match(r.headers.get('content-type')??'',/^application\/json(?:;|$)/i);
 const receipt=await r.json();
 console.log(JSON.stringify(await stage({input:path.join(root,'site'),output:path.join(root,'site-retired'),version:cfg.versions[0],activation,receipt})));
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url)await main();
