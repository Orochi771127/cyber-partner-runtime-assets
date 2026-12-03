import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {deriveHostContract} from './derive-neutral-host.mjs';
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const digest=/^[a-f0-9]{64}$/;
export async function buildNeutralRollout({source,output,commit,profile,pinnedInputs,verifyOnly=false}){
 assert.match(commit,/^[a-f0-9]{40}$/);
 assert.ok(profile&&Object.keys(profile).sort().join('|')==='baseManifestSha256|manifestSha256|releaseId');
 assert.match(profile.releaseId,/^[a-f0-9]{40}$/);
 assert.match(profile.manifestSha256,digest);assert.match(profile.baseManifestSha256,digest);
 const sourceRoot=fs.realpathSync(source),out=fs.realpathSync(output);
 const originalPath=path.join(out,'v',commit),neutralParent=path.join(out,'neutral');
 const target=path.join(neutralParent,profile.releaseId);
 assert.equal(fs.realpathSync(originalPath),originalPath);
 const safeRead=(root,rel)=>{
  const full=path.join(root,rel);assert.ok(full.startsWith(root+path.sep));assert.equal(fs.realpathSync(full),full);
  assert.ok(fs.lstatSync(full).isFile());return fs.readFileSync(full);
 };
 const pinnedValidator=pinnedInputs?.assertBytes??(await import(pathToFileURL(path.join(sourceRoot,'scripts/lib/public-runtime-boundary.mjs')))).assertPublicBytes;
 const args={
  sourceManifestBytes:safeRead(originalPath,'runtime-manifest.json'), sourceManifestSha:profile.baseManifestSha256,
  gameCatalog:pinnedInputs?.catalog??read(path.join(sourceRoot,'src/data/championship/catalogs/creature-species.r1.json')).records,
  approvalRows:pinnedInputs?.approval??read(path.join(sourceRoot,'docs/contracts/championship/PUBLIC_RUNTIME_ALLOWLIST.v1.json')).files,
  readSource:f=>safeRead(originalPath,f), assertBytes:pinnedValidator,
  expectedNeutralRelease:profile.releaseId,expectedManifestSha256:profile.manifestSha256,
 };
 if(verifyOnly){
  args.readCheck=(r,m)=>{
   assert.equal(m.neutralRelease,profile.releaseId);
   return safeRead(r.delivery==='base'?originalPath:target,r.path);
  };
 }else{
  assert.ok(!fs.existsSync(target),'NEUTRAL_RELEASE_EXISTS');
  fs.mkdirSync(neutralParent,{recursive:true});assert.equal(fs.realpathSync(neutralParent),neutralParent);
  fs.mkdirSync(target);
  args.emit=(r,b,m)=>{
   assert.equal(m.neutralRelease,profile.releaseId);
   const file=path.join(target,r.path);
   assert.ok(file.startsWith(target+path.sep));fs.mkdirSync(path.dirname(file),{recursive:true});
   fs.writeFileSync(file,b,{flag:'wx'});
  };
 }
 const result=deriveHostContract(args);
 assert.equal(result.manifest.baseRelease,commit);
 assert.equal(result.manifest.neutralRelease,profile.releaseId);
 assert.equal(result.manifestSha256,profile.manifestSha256);
 if(verifyOnly)assert.ok(result.manifestBytes.equals(safeRead(target,'runtime-manifest.json')));
 else fs.writeFileSync(path.join(target,'runtime-manifest.json'),result.manifestBytes,{flag:'wx'});
 return result;
}
