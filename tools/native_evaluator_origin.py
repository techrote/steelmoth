#!/usr/bin/env python3
"""Read-only identity proof for a running extracted evaluator's loopback origin."""
from __future__ import annotations
import hashlib
import json
from pathlib import Path
import urllib.parse
import urllib.request


def loopback_origin(value):
    parsed = urllib.parse.urlsplit(value)
    if (parsed.scheme != 'http' or parsed.hostname != '127.0.0.1' or not parsed.port or
            parsed.username is not None or parsed.password is not None or
            parsed.path not in ('', '/') or parsed.query or parsed.fragment):
        raise ValueError('external evaluator origin must be http://127.0.0.1:<port> with no path, query or credentials')
    return f'http://127.0.0.1:{parsed.port}'


def verify_origin(root, origin, source):
    origin = loopback_origin(origin)
    manifest_path = Path(root) / 'EVALUATOR_SOURCE.json'
    if not manifest_path.is_file():
        raise ValueError('external origin requires an extracted exact-source evaluator')
    local = manifest_path.read_bytes(); manifest = json.loads(local)
    if (manifest.get('schema') != 'steelmoth-native-evaluator/v1' or
            manifest.get('source', {}).get('commit') != source.get('commit') or
            manifest.get('source', {}).get('tree') != source.get('tree')):
        raise ValueError('external evaluator source identity mismatch')
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            raise ValueError('external evaluator must not redirect')
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    records = []
    for name, expected in {'EVALUATOR_SOURCE.json': hashlib.sha256(local).hexdigest(), **source['runtimeFileSha256']}.items():
        url = origin + '/' + urllib.parse.quote(name, safe='/')
        request = urllib.request.Request(url, headers={'Cache-Control': 'no-cache'})
        with opener.open(request, timeout=30) as response:
            if response.status != 200 or response.url != url:
                raise ValueError('external evaluator returned an unexpected redirect or status: ' + name)
            payload = response.read()
        actual = hashlib.sha256(payload).hexdigest()
        if actual != expected:
            raise ValueError('external evaluator served different bytes: ' + name)
        records.append({'path': name, 'sha256': actual, 'bytes': len(payload)})
    return {'schema': 'steelmoth-extracted-evaluator-origin/v1', 'origin': origin,
            'sourceCommit': source['commit'], 'sourceTree': source['tree'], 'verifiedFiles': records,
            'boundary': 'Every served runtime file and embedded source manifest match the extracted candidate before browser startup. The caller owns and retains the actual standalone host process.'}
