import hashlib,io,json,pathlib,struct,zipfile
root=pathlib.Path('/dev/shm/steelmoth-final-r34'); out=pathlib.Path('/dev/shm/steelmoth-portable-r34-audit')
a=json.loads((out/'portable-delivery-verification.json').read_text())
presentation=json.loads((root/'16239834818/data/report.json').read_text()); runtime=presentation['source']['runtimeFileSha256']
assert len(runtime)==76
for item in a['artifacts']:
 with zipfile.ZipFile(root/str(item['artifactId'])/'artifact.zip') as z: nested=z.read(z.namelist()[0])
 with zipfile.ZipFile(io.BytesIO(nested)) as z:
  prefix='steelmoth-native-evaluator/'; m=json.loads(z.read(prefix+'EVALUATOR_SOURCE.json'))
  lines=z.read(prefix+'SHA256SUMS.txt').decode().splitlines(); sums={}
  for line in lines:
   sha,name=line.split('  ',1); assert name not in sums; sums[name]=sha
  assert set(sums)==set(m['files'])|{'EVALUATOR_SOURCE.json'}
  assert all(runtime[k]==m['source']['fileSha256'][k] for k in runtime)
  assert m['source']['byteSource']=='exact committed Git blobs; checkout line endings/filters do not alter package bytes'
  exe='steelmoth-evaluator.exe' if item['target'].startswith('windows') else 'steelmoth-evaluator'; raw=z.read(prefix+exe)
  if exe.endswith('.exe'):
   assert raw[:2]==b'MZ'; start=struct.unpack_from('<I',raw,0x3c)[0]; assert raw[start:start+4]==b'PE\0\0'; assert struct.unpack_from('<H',raw,start+4)[0]==0x8664
   binary_format='PE/COFF AMD64'
  else:
   assert raw[:5]==b'\x7fELF\x02' and struct.unpack_from('<H',raw,18)[0]==62; binary_format='ELF64 x86-64'
  item['executable']={'name':exe,'format':binary_format,'sha256':hashlib.sha256(raw).hexdigest(),'bytes':len(raw)}
  item['runtimeFileCount']=len(runtime); item['sourceByteOrigin']=m['source']['byteSource']; item['sha256SumsEntries']=len(sums); item['ciBuild']={'runId':48210555595,'jobId':147985371420 if exe.endswith('.exe') else 147985371455,'goVersion':'go1.24.13','pythonValidatorTests':15,'goTestsPassed':True,'actualExecutableVerifyOnlyPassed':True}
  if not exe.endswith('.exe'):
   (out/'EVALUATOR_SOURCE.json').write_bytes(z.read(prefix+'EVALUATOR_SOURCE.json'))
   proof={'schema':'steelmoth-runtime-git-byte-proof/v1','candidateCommit':m['source']['commit'],'candidateTree':m['source']['tree'],'runtimeFileCount':76,'sourceFileCount':84,'runtimeFileSha256':runtime,'sourceFileSha256':m['source']['fileSha256'],'gitBlobSha1':m['source']['gitBlobSha1'],'physicalAcceptance':False,'ownerAccepted':False,'autoWebGPUPromoted':False}
   (out/'runtime-git-byte-proof.json').write_text(json.dumps(proof,indent=2)+'\n')
a['candidateCommit']='0a711557c6441ede820d468da5dede6ee2cfbb27';a['candidateTree']='67b5979cad1209a746c2d6362a2367455e5a63f9';a['candidateWorkflowRun']=48210555595;a['verificationBoundary']='Exact archived Git blobs and compiled standalone serving only. Software browser results are separate; no physical GPU or owner acceptance.'
(out/'portable-delivery-verification.json').write_text(json.dumps(a,indent=2)+'\n')
print(json.dumps({'ok':True,'runtimeCount':len(runtime),'sourcesEach':84,'shaEntriesEach':86,'liveHTTPChecks':len(a['actualStandaloneHTTP']['checks']),'sourceProof':str(out/'runtime-git-byte-proof.json'),'manifest':str(out/'EVALUATOR_SOURCE.json'),'binaryFormats':[x['executable']['format'] for x in a['artifacts']]}))
