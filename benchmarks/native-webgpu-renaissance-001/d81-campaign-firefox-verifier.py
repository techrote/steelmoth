#!/usr/bin/env python3
"""Independent retained-artifact audit. Does not drive or modify the game."""
from __future__ import annotations
import argparse,hashlib,json,pathlib,struct,zipfile

def sha(raw): return hashlib.sha256(raw).hexdigest()
def git_sha(raw): return hashlib.sha1(b"blob "+str(len(raw)).encode()+b"\0"+raw).hexdigest()
def read(path): return json.loads(path.read_text(encoding="utf-8"))
def require(ok,reason):
    if not ok: raise AssertionError(reason)
def safe(name):
    p=pathlib.PurePosixPath(name)
    require(not p.is_absolute() and ".." not in p.parts and "\\" not in name,"unsafe archive path")
    return p
def archive_evidence(root,item):
    path=root/str(item["id"])/"artifact.zip"; raw=path.read_bytes(); directory=path.parent/"data"; members=[]
    require(sha(raw)==item["sha256"],"artifact transport digest")
    with zipfile.ZipFile(path) as z:
        require(z.testzip() is None,"ZIP CRC")
        require(len(z.namelist())==len(set(z.namelist())),"unique ZIP members")
        for info in z.infolist():
            member=safe(info.filename)
            if info.is_dir(): continue
            content=z.read(info)
            require((directory/member).read_bytes()==content,"extracted artifact bytes")
            members.append({"file":info.filename,"bytes":len(content),"sha256":sha(content)})
    sums={}
    for line in (directory/"SHA256SUMS.txt").read_text().splitlines():
        if not line.strip(): continue
        digest,name=line.split(maxsplit=1);name=name.lstrip("*")
        require(name not in sums,"unique checksum members")
        require(sha((directory/safe(name)).read_bytes())==digest,"checksum "+name)
        sums[name]=digest
    require(set(sums)=={x["file"] for x in members}-{"SHA256SUMS.txt"},"complete artifact checksums")
    return directory,{"artifactId":item["id"],"bytes":len(raw),"sha256":sha(raw),"gitBlobSha1":git_sha(raw),"members":members,"checksumEntries":len(sums)}
def source_evidence(report,config,proof,directory):
    source=report["source"];after=report["sourceAfter"]
    require(source["commit"]==config["commit"] and source["tree"]==config["tree"],"report source identity")
    require(after["commit"]==config["commit"] and after["tree"]==config["tree"],"ending source identity")
    require(report["sourceUnchanged"] and after["runtimeFileSha256"]==source["runtimeFileSha256"],"runtime unchanged")
    require(source["runtimeFileSha256"]==proof["runtimeFileSha256"] and len(source["runtimeFileSha256"])==76,"all 76 Git-verified runtime bytes")
    observer_names={"native_gameplay_campaign.js","run_native_gameplay_campaign.py"}
    if report["browser"].get("kind")=="firefox": observer_names.add("run_native_gameplay_firefox.py")
    expected={name:config["observers"][name]["sha256"] for name in observer_names}
    require(source["observerSha256"]==expected and after["observerSha256"]==expected,"exact observer source")
    controller=(directory/("injected-controller.js" if report["browser"].get("kind")=="firefox" else "injected-campaign.js")).read_bytes()
    require(sha(controller)==expected["native_gameplay_campaign.js"] and git_sha(controller)==config["observers"]["native_gameplay_campaign.js"]["gitBlobSha1"],"injected controller exact Git bytes")
    if report.get("observer"):
        obs=report["observer"]
        require(obs["originalIndexSha256"]==proof["runtimeFileSha256"]["index.html"],"ordinary original entry")
        require(sha((directory/"observer-index.html").read_bytes())==obs["servedIndexSha256"],"exact observed entry")
        require(sha((directory/"observer-preload.js").read_bytes())==obs["preloadSha256"],"exact observer preload")
    status=source.get("status","")
    return {"commit":config["commit"],"tree":config["tree"],"runtimeFileCount":76,"runtimeFileSha256":source["runtimeFileSha256"],"observerSources":{k:config["observers"][k] for k in sorted(observer_names)},"sourceUnchanged":True,"reportedWorkingTreeStatus":{"sha256":sha(status.encode()),"lines":len(status.splitlines()),"clean":not status.strip(),"boundary":"Raw Git-byte equality above is authoritative. Original reports retain full checkout status; Windows autocrlf/index stat effects are not called a clean checkout."}}
def capture_evidence(report,directory):
    output=[]
    for capture in report["captures"]:
        raw=(directory/safe(capture["file"])).read_bytes()
        require(raw.startswith(b"\x89PNG\r\n\x1a\n"),"PNG signature")
        require(sha(raw)==capture["sha256"] and len(raw)==capture["bytes"],"PNG capture bytes")
        require(struct.unpack(">II",raw[16:24])==(960,540),"actual PNG extent")
        require(capture["dpr"]==1,"capture DPR")
        output.append(capture)
    return output
def campaign_evidence(report,item,story):
    c=report["campaign"];native=item.get("backend")=="webgpu";firefox=item["kind"]=="firefox"
    require(report["ok"] and c["ok"],"campaign result")
    errors=report.get("javascriptErrors",[]) if firefox else report["javascriptExceptions"]
    require(not errors,"unexpected JavaScript exception")
    require(not report["physicalAcceptance"] and not report["performanceAcceptance"] and not c["visualAcceptance"],"acceptance boundary")
    rooms=[x["key"] for x in story["rooms"]]; objectives=[o["object_id"] for r in story["rooms"] for o in r["objects"]];fragments=["fragment_"+x for x in rooms]
    require(len(rooms)==9 and len(objectives)==27,"authored campaign size")
    require([x["key"] for x in c["authoredRooms"]]==rooms,"authored room order")
    require([x["key"] for x in c["rooms"]]==rooms,"actual visited room order")
    require([x["id"] for x in c["objectives"]]==objectives,"27 original objective completions")
    require([x["id"] for x in c["collectibles"]]==fragments,"9 authored fragments")
    require(c["companions"]==[{"id":"mote","room":"dusk_switchyard"}],"actual companion recruitment")
    require([(x["from"],x["to"]) for x in c["transitions"]]==[(i,i+1) for i in range(8)],"8 sequential original doors")
    actual_backend="webgpu" if native else "webgl2";room_diagnostics=[]
    expected_options={"gtao":"Medium" if item.get("effects")=="all" else "Off","ssgi":"Medium" if item.get("effects")=="all" else "Off","atmosphere":"Medium" if item.get("effects")=="all" else "Off","waterLighting":item.get("effects")=="all","foliageLighting":item.get("effects")=="all","shadowEdges":"Detail" if item.get("effects")=="all" else "Soft","presentationGrade":"Night"}
    for room in c["rooms"]:
        state=room["snapshot"];backend=state["game"]["backend"]
        require(backend["activeBackend"]==actual_backend and backend["presentationBackend"]==actual_backend,"actual room backend")
        require(not backend["autoWebGPUEnabled"],"Auto remains closed")
        require(room["end"]["frameErrorCount"]==0,"room frame error")
        row={"room":room["key"],"originalFoliage":state["game"]["foliageFX"]}
        if native:
            p=backend["webgpuPresenter"];f=p["foliageFrame"];g=state["game"]["foliageFX"];effects=p["effects"]
            require(p["completedFrames"]>0 and state["presentationCanvases"]==1,"completed native canvas")
            require(f["source"]=="original-gameplay-foliage" and f["roomId"]==room["key"],"canonical foliage authority and room")
            require(f["foregroundCount"]==g["foregroundCount"] and f["instanceCount"]==g["instances"],"native/original foliage class parity")
            require(f["timeSeconds"]>=0,"valid original foliage clock")
            require(effects["options"]==expected_options,"independent options retained through campaign")
            require(effects["meta"]["roomId"]==room["key"],"effect history room identity")
            if item.get("effects")=="all":
                require(all(effects.get(k) is not None for k in ("gtao","temporal","ssgi","atmosphere")),"all four effect producers allocated in each room")
                require(all(effects["effective"][k] for k in ("gtao","ssgi","atmosphere")),"all native effects effective in each room")
            row.update({"nativeFoliage":f,"completedFrames":p["completedFrames"],"effectsOptions":effects["options"],"effectsHistory":{k:effects.get(k) for k in ("meta","generation","invalidationCount","lastInvalidationReason")},"water":p.get("water")})
        room_diagnostics.append(row)
    progress=c["final"]["progress"];reloaded=report["reloadedProgress"]
    for state in (progress,reloaded):
        require(set(state["completed"])==set(objectives),"complete objective save/reload")
        require(set(state["collectibles"])==set(fragments),"complete collectible save/reload")
        require(state["released"]==["mote"] and state["companions"]==[] and state["room"]==8,"final release/room save/reload")
    require(progress["frameErrorCount"]==0 and reloaded["errors"]==0,"save/reload errors")
    count=122 if firefox else 126
    require(len(c["checks"])==count and all(x["ok"] for x in c["checks"]),"all gameplay checks")
    checks=[x["name"] for x in c["checks"]]
    required=["graphics modal blocks player movement","pause control works","pointer controls flashlight independently","ordinary keyboard movement advances player","editor undo restores room exactly","editor redo restores edit exactly","editor final restore preserves gameplay","progress is persisted"]
    require(all(x in checks for x in required),"adversarial ordinary controls, editor and save gates")
    if not firefox:
        controls=report["graphicsControls"]["controls"]
        require(len(controls)==7 and len({x["name"] for x in controls})==7 and all(x["count"]==1 and not x["disabled"] for x in controls),"seven independent graphics controls")
        require({x["name"]:x["value"] for x in controls}==expected_options,"graphics control selected values")
    require(len(report["captures"])==(16 if native else 12 if firefox else 13),"complete gameplay captures")
    lifecycle=None
    if native:
        require(report["resize-small"]["canvas"]==[480,270] and report["resize-restored"]["canvas"]==[960,540],"native resize round trip")
        require(report["switchToWebGL2"]["game"]["backend"]["presentationBackend"]=="webgl2","explicit fallback selection")
        require(report["switchToWebGPU"]["game"]["backend"]["presentationBackend"]=="webgpu","native reselection")
        loss=report["deviceLoss"];require(loss["game"]["backend"]["presentationBackend"]=="webgl2" and "destroyed" in loss["game"]["backend"]["fallbackReason"],"real GPUDevice.destroy fallback")
        require(loss["presentationCanvases"]==0,"no native presentation canvas remains after actual loss")
        for key in ("switchToWebGL2","switchToWebGPU","resize-small","resize-restored","deviceLoss"):
            require(report[key]["progress"]==progress,"live progress and player position preserved across "+key)
        retirement=report["resourceRetirementChecks"];require(len(retirement)==2,"backend and actual loss retirement")
        require(all(x["ok"] and x["coordinatorClosed"] for x in retirement),"coordinator closed")
        for check in retirement:
            require(all(v["slotCleared"] for v in check["producers"].values()),"all producer slots released")
            if item.get("effects")=="all":require(all(v["wasAllocated"] and v["closed"] for v in check["producers"].values()),"allocated effect producers truly closed")
        for state in report["nativeEffectLifecycle"]:
            require(state["settings"]==expected_options,"lifecycle effect settings preserved")
            if item.get("effects")=="all":require(all(state["allocated"].values()),"effect allocations survive reselect and resize")
        lifecycle={"resize":[[960,540],[480,270],[960,540]],"backendRoundTrip":["webgpu","webgl2","webgpu"],"actualDeviceLossFallback":"webgl2","liveProgressAndPositionPreservedAcrossAllLifecycleSteps":True,"retirementChecks":retirement,"effectCheckpoints":report["nativeEffectLifecycle"]}
    return {"ok":True,"checks":checks,"roomOrder":rooms,"objectiveOrder":objectives,"transitions":c["transitions"],"collectibles":c["collectibles"],"companions":c["companions"],"finalProgress":progress,"reloadedProgress":reloaded,"roomDiagnostics":room_diagnostics,"foregroundOverlapRooms":[x["room"] for x in room_diagnostics if x["originalFoliage"]["foregroundCount"]>0],"simulationSteps":c["simulationSteps"],"renderedFrames":c["renderedFrames"],"nativeLifecycle":lifecycle,"boundary":c["boundary"]}
def firefox_evidence(report,item,directory,story):
    config=report["configuration"];software=item["context"]=="software"
    require(report["browser"]["kind"]=="firefox" and report["browser"]["freshProfile"],"actual fresh Firefox")
    require(config["webglForceEnabled"]==software and config["stockGraphicsPreferences"]== (not software),"stock/software context labels")
    require(not config["webgpuPreferenceOverride"],"no WebGPU preference promotion")
    require(report["geckodriverExited"] and report["webdriverSessionQuit"],"Firefox process/session cleanup")
    if not software:
        require(not report["ok"] and not report.get("campaign"),"stock context failure retained")
        log=(directory/"geckodriver.log").read_text(errors="replace")
        require("AllowWebgl2:false restricts context creation on this system" in log,"actual context capability error")
        require("GLRenderer@" in report["error"],"ordinary retained renderer startup boundary")
        return {"classification":"hosted-stock-WebGL2-context-unavailable","requestedBackend":item["backend"],"nativeAccepted":False,"campaignPassed":False,"evidence":"Firefox reports AllowWebgl2:false restricts context creation on this system; ordinary retained GLRenderer cannot bootstrap.","error":report["error"],"browserLogEvidence":[x for x in log.splitlines() if "AllowWebgl2" in x]}
    require(report["adapter"]["webgl2"] and "Microsoft Basic Render Driver" in report["adapter"]["webgl2"],"software adapter identity")
    if item["backend"]=="webgpu":
        require(not report["ok"] and not report["requestedBackendPassed"],"requested native unavailable not passed")
        require(report["nativeCapability"]["status"]=="unavailable" and "requestAdapter returned null" in report["nativeCapability"]["reason"],"actual WebGPU adapter unavailable")
        require(report["adapter"]["webgpu"] is None and report["fallbackGameplayPassed"],"retained fallback controls passed")
        require(len(report["captures"])==2 and all(x["presentationBackend"]=="webgl2" for x in report["captures"]),"actual fallback captures")
        require(not report["javascriptErrors"],"no unexpected JavaScript errors")
        return {"classification":"native-unavailable-retained-fallback-controls-pass","requestedBackend":"webgpu","actualBackend":"webgl2","nativeAccepted":False,"campaignPassed":False,"expectedRunnerExitCode":2,"nativeCapability":report["nativeCapability"],"fallbackGameplayPassed":True}
    require(report["requestedBackendPassed"] and report["fallbackGameplayPassed"],"explicit software WebGL2 passed")
    return {"classification":"explicit-software-WebGL2-full-campaign-pass","nativeAccepted":False,"campaignPassed":True,"campaign":campaign_evidence(report,item,story)}
def audit(args):
    config=read(pathlib.Path(args.config));root=pathlib.Path(args.evidence_root);portable=pathlib.Path(args.portable_root)
    manifest=read(portable/"EVALUATOR_SOURCE.json");proof=read(pathlib.Path(args.runtime_proof))
    require(manifest["source"]["commit"]==config["commit"] and manifest["source"]["tree"]==config["tree"],"portable candidate identity")
    require(proof["candidateCommit"]==config["commit"] and proof["candidateTree"]==config["tree"],"runtime proof identity")
    require(len(manifest["source"]["fileSha256"])==84,"complete source graph")
    for name,digest in manifest["source"]["fileSha256"].items():
        raw=(portable/safe(name)).read_bytes()
        require(sha(raw)==digest and git_sha(raw)==manifest["source"]["gitBlobSha1"][name]==config["gitBlobs"][name],"portable Git byte guard "+name)
    story=read(portable/"game_data/story.json");rows=[]
    for item in config["artifacts"]:
        directory,archive=archive_evidence(root,item);report=read(directory/"report.json")
        source=source_evidence(report,config,proof,directory);captures=capture_evidence(report,directory)
        require(not report["physicalAcceptance"] and not report["performanceAcceptance"],"no physical/frame-budget approval")
        details=firefox_evidence(report,item,directory,story) if item["kind"]=="firefox" else campaign_evidence(report,item,story)
        rows.append({"name":item["name"],"artifact":archive,"source":source,"browser":report["browser"],"adapter":report.get("adapter"),"configuration":report["configuration"],"captures":captures,"details":details})
    result={"schema":"steelmoth-r34-independent-campaign-firefox-audit/v1","candidateCommit":config["commit"],"candidateTree":config["tree"],"candidateWorkflowRun":config["runId"],"auditPassed":True,"boundary":"Independent exact-Git-byte and retained artifact audit. Automated ordinary Game.update input routes, selected completed rendered frames, original objectives/save/reload; no human-playtest, physical GPU, art acceptance, frame-budget or Auto admission. Capability failures are preserved as failures and never converted to native passes.","physicalAcceptance":False,"ownerAcceptance":False,"autoWebGPUPromoted":False,"portableSourceFilesVerified":84,"runtimeFilesVerified":76,"artifacts":rows}
    pathlib.Path(args.output).write_text(json.dumps(result,indent=2,sort_keys=True)+"\n",encoding="utf-8")
    print(json.dumps({"auditPassed":True,"candidateCommit":config["commit"],"artifacts":[{"name":x["name"],"captures":len(x["captures"]),"campaignChecks":len(x["details"].get("checks",x["details"].get("campaign",{}).get("checks",[]))),"classification":x["details"].get("classification","campaign-pass")} for x in rows],"output":args.output}))
def main():
    p=argparse.ArgumentParser();p.add_argument("--config",required=True);p.add_argument("--evidence-root",required=True);p.add_argument("--portable-root",required=True);p.add_argument("--runtime-proof",required=True);p.add_argument("--output",required=True);audit(p.parse_args())
if __name__=="__main__":main()
