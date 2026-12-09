"""Untimed same-state native/retained-WebGL grading observation."""
import json


def run_grade_capture(cdp, out, args, report, root, capture, write_json):
    journey=[]
    for index in range(args.effect_room):
        item=cdp.evaluate(f'nativeCampaign.room({index})');journey.append(item)
        write_json(out/f'grade-journey-{index:02d}.json',item)
        cdp.evaluate('nativeCampaign.next()')
    cdp.evaluate("nativeCampaign.tap('Enter');nativeCampaign.render('ordinary grade room')")
    report['gradeJourney']=journey
    for name in ('native_effect_capture.js','native_grade_audit.js'):
        source=(root/'tools'/name).read_text(encoding='utf-8')
        (out/('injected-'+name)).write_text(source,encoding='utf-8');cdp.evaluate(source)
    cdp.evaluate('globalThis.gradeAudit=new SteelMothOriginalGradeAudit.OriginalGradeAudit(nativeCampaign);true')
    shots={}
    try:
        report['gradeAuditPartial']=cdp.evaluate('gradeAudit.initialize()')
        write_json(out/'grade-frozen-ordinary-scene.json',cdp.evaluate('gradeAudit.scene'))
        shots['nativeOriginal']=capture(cdp,out,'grade-native-original')
        report['captures'].append(shots['nativeOriginal'])
        report['gradeAuditPartial']=cdp.evaluate('gradeAudit.webgl()')
        shots['retainedWebGL']=capture(cdp,out,'grade-retained-webgl')
        report['captures'].append(shots['retainedWebGL'])
    finally:
        result=cdp.evaluate('gradeAudit.close()');result['captures']=shots
        report['gradeAudit']=result;write_json(out/'grade-domain-audit.json',result)
    if not result.get('ok') or not result.get('authoredAuthorityUnchanged') or len(shots)!=2:
        raise RuntimeError('Incomplete same-state Original grading comparison')
    report.pop('gradeAuditPartial',None)
    print('NATIVE_GRADE_AUDIT_JSON '+json.dumps({'ok':result['ok'],'room':result['identity']['room'],
        'sceneSha256':result['identity']['sceneSha256'],'samples':len(result['rows']),
        'controlsRestored':result['controlsRestored'],'physicalAcceptance':False}),flush=True)
