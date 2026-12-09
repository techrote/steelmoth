import base64,hashlib,http.client,io,json,os,pathlib,re,select,signal,subprocess,sys,tempfile,time,urllib.request,zipfile
configuration=json.loads(sys.argv[1])
def h(data):return hashlib.sha256(data).hexdigest()
reports=list(configuration.get('referenceArtifacts',[])); sources=[item['sourceRuntimeFileSha256'] for item in reports]; linux_payload=None
for item in configuration["artifacts"]:
 raw=urllib.request.urlopen(item["url"],timeout=120).read()
 if item.get("outerSha256") and h(raw)!=item["outerSha256"]:raise ValueError("outer Actions ZIP SHA mismatch")
 with zipfile.ZipFile(io.BytesIO(raw)) as outer:
  candidates=[n for n in outer.namelist() if n.endswith(".zip")]
  if len(candidates)!=1:raise ValueError("one playable archive required")
  nested=outer.read(candidates[0])
 with zipfile.ZipFile(io.BytesIO(nested)) as archive:
  prefix="steelmoth-native-evaluator/"
  manifest=json.loads(archive.read(prefix+"EVALUATOR_SOURCE.json"))
  src=manifest["source"]
  if src["commit"]!=configuration["commit"] or src["tree"]!=configuration["tree"]:raise ValueError("wrong source identity")
  expected=set(manifest["files"])|{"EVALUATOR_SOURCE.json","SHA256SUMS.txt"}
  members=[n.removeprefix(prefix) for n in archive.namelist()]
  if len(members)!=len(set(members)) or set(members)!=expected:raise ValueError("archive member mismatch")
  if archive.testzip() is not None:raise ValueError("archive CRC mismatch")
  for name,expected_hash in manifest["files"].items():
   content=archive.read(prefix+name)
   if h(content)!=expected_hash:raise ValueError("file SHA mismatch "+name)
  for name,expected_hash in src["fileSha256"].items():
   content=archive.read(prefix+name)
   git_sha=hashlib.sha1(b"blob "+str(len(content)).encode()+b"\0"+content).hexdigest()
   if h(content)!=expected_hash or git_sha!=src["gitBlobSha1"][name] or git_sha!=configuration["gitBlobs"].get(name):raise ValueError("exact Git blob mismatch "+name)
  sums={}
  for line in archive.read(prefix+"SHA256SUMS.txt").decode().splitlines():
   digest,name=line.split("  ",1);sums[name]=digest
  for name,expected_hash in sums.items():
   if h(archive.read(prefix+name))!=expected_hash:raise ValueError("SHA256SUMS mismatch "+name)
  executable_name="steelmoth-evaluator.exe" if item["target"].startswith("windows") else "steelmoth-evaluator"
  if archive.getinfo(prefix+executable_name).external_attr>>16 & 0o111 == 0:raise ValueError("executable archive permission missing")
  files={n:archive.read(prefix+n) for n in members}
 sources.append(src["fileSha256"])
 report={"artifactId":item["id"],"target":item["target"],"outerActionsZipSha256":h(raw),"playableZipSha256":h(nested),"playableZipBytes":len(nested),"source":{k:src[k] for k in ("commit","tree")},"exactGitBlobCount":len(src["gitBlobSha1"]),"fileCount":len(files),"allMemberHashesVerified":True,"disposition":manifest.get("disposition"),"sourceRuntimeFileSha256":src["fileSha256"]}
 reports.append(report)
 if item["target"]=="linux-amd64":linux_payload=(files,nested)
if len(sources)>1 and any(item!=sources[0] for item in sources[1:]):raise ValueError("cross-platform committed source bytes differ")
result={"schema":"steelmoth-native-portable-delivery-verification/v1","ok":True,"crossPlatformSourceBytesEqual":True if len(sources)>1 else None,"artifacts":reports,"physicalAcceptance":False,"autoWebGPUPromoted":False}
if linux_payload is not None:
 files,nested=linux_payload
 work=pathlib.Path(configuration["output"]).resolve();work.mkdir(parents=True,exist_ok=False)
 extracted=work/"steelmoth-native-evaluator";extracted.mkdir()
 for name,data in files.items():
  relative=pathlib.PurePosixPath(name)
  if relative.is_absolute() or ".." in relative.parts:raise ValueError("unsafe extraction")
  path=extracted/name;path.parent.mkdir(parents=True,exist_ok=True);path.write_bytes(data)
 exe=extracted/"steelmoth-evaluator"
 if not exe.read_bytes().startswith(b"\x7fELF"):raise ValueError("Linux binary missing")
 exe.chmod(0o755)
 verification=subprocess.run([str(exe),"-verify-only"],capture_output=True,text=True,timeout=30,check=True)
 result["nativeExecutableVerifyOnly"]={"exitCode":verification.returncode,"stdout":verification.stdout,"stderr":verification.stderr}
 proc=subprocess.Popen([str(exe),"-no-browser","-port","0","-backend","webgpu"],stdout=subprocess.PIPE,stderr=subprocess.STDOUT,bufsize=0)
 lines=[];deadline=time.monotonic()+30;buffer=b"";url=None
 try:
  while time.monotonic()<deadline:
   if proc.poll() is not None:raise ValueError("server exited before URL")
   ready,_,_=select.select([proc.stdout],[],[],.2)
   if ready:
    chunk=os.read(proc.stdout.fileno(),4096);buffer+=chunk
    match=re.search(rb"http://127[.]0[.]0[.]1:[0-9]+/index[.]html[?]rendererBackend=webgpu",buffer)
    if match:url=match.group().decode();break
  if url is None:raise ValueError("server did not expose a verified loopback URL: "+buffer.decode(errors="replace"))
  authority=url.split("/")[2];port=int(authority.split(":")[1]);checks=[]
  def request(name,path,expected_status,method="GET",host=None,mime=None,body=None):
   conn=http.client.HTTPConnection("127.0.0.1",port,timeout=10)
   conn.request(method,path,headers={"Host":host or authority})
   response=conn.getresponse();content=response.read();headers=dict(response.getheaders());conn.close()
   if response.status!=expected_status:raise ValueError(name+": HTTP "+str(response.status))
   if mime and not headers.get("Content-Type","").startswith(mime):raise ValueError(name+": wrong MIME")
   if body is not None and content!=body:raise ValueError(name+": bytes differ")
   if headers.get("X-Content-Type-Options")!="nosniff" or headers.get("Cache-Control")!="no-store":raise ValueError(name+": response protections absent")
   checks.append({"name":name,"status":response.status,"contentType":headers.get("Content-Type"),"bytes":len(content),"sha256":h(content)})
  request("ordinary entry","/index.html?rendererBackend=webgpu",200,mime="text/html",body=files["index.html"])
  request("ordinary engine","/engine/game.js",200,mime="text/javascript",body=files["engine/game.js"])
  request("authored campaign","/game_data/story.json",200,mime="application/json",body=files["game_data/story.json"])
  request("source identity","/EVALUATOR_SOURCE.json",200,mime="application/json",body=files["EVALUATOR_SOURCE.json"])
  request("HEAD entry","/index.html",200,method="HEAD",body=b"")
  request("unknown member","/not-in-package",404)
  request("encoded traversal","/%2e%2e/outside",400)
  request("unrelated Host","/index.html",403,host="example.invalid")
  request("read-only endpoint","/index.html",405,method="POST")
  target=extracted/"engine/game.js";target.write_bytes(b"intentional verification-only source mutation")
  try:request("changed file rejected","/engine/game.js",412)
  finally:target.write_bytes(files["engine/game.js"])
  request("restored exact file","/engine/game.js",200,mime="text/javascript",body=files["engine/game.js"])
  result["actualStandaloneHTTP"]={"url":url,"boundAddress":"127.0.0.1","checks":checks,"sourceRestored":True}
 finally:
  if proc.poll() is None:
   proc.send_signal(signal.SIGINT)
   try:tail=proc.communicate(timeout=10)[0]
   except subprocess.TimeoutExpired:proc.kill();tail=proc.communicate(timeout=10)[0];raise
  else:tail=proc.communicate(timeout=10)[0]
  result["nativeHostExitCode"]=proc.returncode
  (work/"native-host.log").write_bytes(buffer+tail)
 if proc.returncode!=0:raise ValueError("standalone server did not stop cleanly")
 after=subprocess.run([str(exe),"-verify-only"],capture_output=True,text=True,timeout=30,check=True)
 result["postHTTPSourceVerification"]=after.returncode==0
 (work/"steelmoth-native-evaluator-linux-amd64.zip").write_bytes(nested)
 result["linuxExtractedRoot"]=str(extracted)
 result["linuxPlayableArchive"]=str(work/"steelmoth-native-evaluator-linux-amd64.zip")
 result["ok"]=True
 (work/"portable-delivery-verification.json").write_text(json.dumps(result,indent=2)+"\n")
print(json.dumps(result,indent=2))
