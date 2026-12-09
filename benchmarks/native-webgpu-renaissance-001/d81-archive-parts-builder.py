#!/usr/bin/env python3
"""Split an already verified playable ZIP; emit dependency-free reconstruction."""
import argparse,hashlib,json,pathlib,zipfile
def sha(b):return hashlib.sha256(b).hexdigest()
def git(b):return hashlib.sha1(b"blob "+str(len(b)).encode()+b"\0"+b).hexdigest()
p=argparse.ArgumentParser();p.add_argument("--archive",required=True);p.add_argument("--output",required=True);p.add_argument("--target",choices=["linux-amd64","windows-amd64"],required=True);p.add_argument("--artifact-id",type=int,required=True);p.add_argument("--outer-sha256",required=True);a=p.parse_args()
archive=pathlib.Path(a.archive);raw=archive.read_bytes();out=pathlib.Path(a.output);out.mkdir(parents=True,exist_ok=True)
with zipfile.ZipFile(archive) as z:
 assert z.testzip() is None
 m=json.loads(z.read("steelmoth-native-evaluator/EVALUATOR_SOURCE.json"))
 assert m["source"]["commit"]=="d81d1acf8f3fdbea37102138bbb272f9050d993d"
 assert m["source"]["tree"]=="f9f2c2c45fda65fbeb9b40dc7e6e5f792e7419f9"
parts=[]
for index,start in enumerate(range(0,len(raw),8388608)):
 b=raw[start:start+8388608];name=archive.name+f".part{index:02d}";(out/name).write_bytes(b)
 parts.append({"name":name,"index":index,"offset":start,"bytes":len(b),"sha256":sha(b),"gitBlobSha1":git(b)})
assert b"".join((out/x["name"]).read_bytes() for x in parts)==raw
manifest={"schema":"steelmoth-native-evaluator-archive-parts/v1","sourceCommit":m["source"]["commit"],"sourceTree":m["source"]["tree"],"target":a.target,"actionsArtifact":{"id":a.artifact_id,"runId":48213285424,"outerZipSha256":a.outer_sha256},"archive":{"name":archive.name,"bytes":len(raw),"sha256":sha(raw),"gitBlobSha1":git(raw)},"parts":parts,"disposition":m["disposition"],"boundary":"Byte-exact backup of the directly downloadable playable ZIP. Concatenate parts in index order and verify the whole SHA256. No language toolchain is required to reconstruct or run the evaluator."}
(out/"manifest.json").write_text(json.dumps(manifest,indent=2)+"\n")
(out/"PARTS_SHA256SUMS.txt").write_text("\n".join(x["sha256"]+"  "+x["name"] for x in parts)+"\n")
if a.target=="linux-amd64":
 lines=["#!/bin/sh","set -eu",'cd -- "$(dirname -- "$0")"',"sha256sum --check --strict PARTS_SHA256SUMS.txt",f"archive='{archive.name}'",f"expected='{sha(raw)}'",'if [ -e "$archive" ]; then','  printf \'%s  %s\\n\' "$expected" "$archive" | sha256sum --check --strict -','  printf \'Verified existing %s\\n\' "$archive"','  exit 0',"fi",'temporary="$archive.partial.$$"',"set -C",': > "$temporary"','trap \'rm -f -- "$temporary"\' EXIT HUP INT TERM',"cat -- "+" ".join("'"+x["name"]+"'" for x in parts)+' >| "$temporary"','printf \'%s  %s\\n\' "$expected" "$temporary" | sha256sum --check --strict -','mv --no-clobber -- "$temporary" "$archive"','[ ! -e "$temporary" ] || { printf \'Destination appeared during assembly; refusing replacement.\\n\' >&2; exit 1; }',"trap - EXIT HUP INT TERM",'printf \'Verified %s. Extract it, then run ./steelmoth-evaluator inside the extracted folder.\\n\' "$archive"',"printf 'Draft/HOLD: physical GPU qualification and owner acceptance remain outstanding.\\n'"]
 (out/"REASSEMBLE.sh").write_text("\n".join(lines)+"\n");(out/"REASSEMBLE.sh").chmod(0o755)
else:
 command="$ErrorActionPreference='Stop'; $m=Get-Content -LiteralPath 'manifest.json' -Raw | ConvertFrom-Json; $name=$m.archive.name; if (Test-Path -LiteralPath $name) { if ((Get-FileHash -LiteralPath $name -Algorithm SHA256).Hash -ne $m.archive.sha256) { throw 'Existing archive differs; refusing replacement.' }; Write-Host ('Verified existing '+$name); exit 0 }; $temp=$name+'.partial.'+[Guid]::NewGuid().ToString('N'); $stream=$null; try { $stream=[IO.File]::Open($temp,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None); foreach ($part in $m.parts) { if ((Get-Item -LiteralPath $part.name).Length -ne $part.bytes) { throw ('Wrong length: '+$part.name) }; if ((Get-FileHash -LiteralPath $part.name -Algorithm SHA256).Hash -ne $part.sha256) { throw ('Wrong SHA256: '+$part.name) }; $inputFile=[IO.File]::OpenRead($part.name); try { $inputFile.CopyTo($stream) } finally { $inputFile.Dispose() } }; $stream.Dispose(); $stream=$null; if ((Get-Item -LiteralPath $temp).Length -ne $m.archive.bytes) { throw 'Reconstructed length differs.' }; if ((Get-FileHash -LiteralPath $temp -Algorithm SHA256).Hash -ne $m.archive.sha256) { throw 'Reconstructed SHA256 differs.' }; [IO.File]::Move($temp,$name); Write-Host ('Verified '+$name+'. Extract it, then run steelmoth-evaluator.exe. Draft/HOLD remains.'); } finally { if ($null -ne $stream) { $stream.Dispose() }; if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp } }"
 assert len(command)<7500
 batch='@echo off\r\nsetlocal\r\npushd "%~dp0" || exit /b 1\r\npowershell -NoProfile -Command "'+command+'"\r\nset "_steelmoth_exit=%ERRORLEVEL%"\r\npopd\r\nexit /b %_steelmoth_exit%\r\n'
 (out/"REASSEMBLE.cmd").write_bytes(batch.encode("utf-8"))
readme=f"""# Portable evaluator archive backup
Source: {m['source']['commit']}
Tree: {m['source']['tree']}
Target: {a.target}

The normal download is the complete ZIP in Actions artifact {a.artifact_id}, run 48213285424.
These five parts preserve the same playable inner ZIP. Put all files in this directory together.
"""
if a.target=="linux-amd64":readme+="Run sh REASSEMBLE.sh. It uses the standard shell, cat and sha256sum, verifies every part and the whole archive, and refuses to replace a different existing ZIP.\n"
else:readme+="Double-click REASSEMBLE.cmd, or run it in Command Prompt. It uses the Windows-provided PowerShell/.NET file APIs and SHA256 check, verifies every part and the whole archive, and refuses to replace a different existing ZIP. It does not change PowerShell execution policy.\n"
readme+=f"""
Reconstructed file: {archive.name}
Bytes: {len(raw)}
SHA256: {sha(raw)}

Extract the ZIP. Run steelmoth-evaluator.exe on Windows, or ./steelmoth-evaluator on Linux inside the extracted folder. A browser is required; Python, Node and Go are not required. The executable verifies its package, starts a read-only loopback server and opens the local evaluator. Explicit WebGL2 fallback remains available. Draft/HOLD remains until physical GPU qualification and owner acceptance.
"""
(out/"README.md").write_text(readme)
print(json.dumps({"target":a.target,"output":str(out),"archive":manifest["archive"],"parts":len(parts),"files":[x.name for x in sorted(out.iterdir())]}))
