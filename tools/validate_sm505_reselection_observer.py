#!/usr/bin/env python3
"""Exercise SM-505 page-realm reselection and its bounded observation contract."""
from pathlib import Path
import ast, json, subprocess, unittest

SOURCE=Path(__file__).with_name('validate_sm505_presentation_browser.py')
tree=ast.parse(SOURCE.read_text(encoding='utf-8'))
names={'WEBGPU_RESELECT_BEGIN','WEBGPU_RESELECT_STATE'}
selected=[node for node in tree.body if
          (isinstance(node,ast.Assign) and any(isinstance(t,ast.Name) and t.id in names for t in node.targets))
          or (isinstance(node,ast.FunctionDef) and node.name=='reselect_webgpu')]
assert len(selected)==3

class Clock:
    def __init__(self): self.now=0.
    def monotonic(self): return self.now
    def sleep(self,seconds): self.now+=seconds

def ready(**changes):
    state={'selection':'fulfilled','selectionInvokeDelayMs':0,'selectionElapsedMs':10,
           'error':None,'requestedBackend':'webgpu','activeBackend':'webgpu',
           'presentationBackend':'webgpu','status':'ready','presenterReady':True,
           'presenterClosed':False,'completedFrames':1,'presentationCanvasCount':1,'runtimeError':None}
    return {**state,**changes}

class CDP:
    def __init__(self,env,clock,state):
        self.env=env;self.clock=clock;self.state=state
        self.timeout=30;self.deadline=240;self.selectRequests=0;self.polls=0
        self.startResult=True;self.failure=None
    def eval(self,expression):
        if expression==self.env['WEBGPU_RESELECT_BEGIN']:
            self.selectRequests+=1;return self.startResult
        if expression!=self.env['WEBGPU_RESELECT_STATE']:raise AssertionError('unbounded or unknown evaluation')
        self.polls+=1
        if self.failure:raise self.failure
        return self.state(self.clock.now,self.polls) if callable(self.state) else self.state

class ReselectionTests(unittest.TestCase):
    def setUp(self):
        self.clock=Clock();self.env={'time':self.clock}
        exec(compile(ast.Module(body=selected,type_ignores=[]),str(SOURCE),'exec'),self.env)
        self.report={}
    def invoke(self,state,deadline=1):
        client=CDP(self.env,self.clock,state)
        result=self.env['reselect_webgpu'](client,deadline,self.report)
        return client,result
    def test_real_ready_completed_frame_and_one_select(self):
        client,result=self.invoke(ready())
        self.assertEqual(client.selectRequests,1);self.assertEqual(client.polls,1)
        self.assertEqual(result['completedFrames'],1);self.assertTrue(self.report['reselectionWait']['completed'])
        self.assertEqual(client.timeout,30);self.assertEqual(client.deadline,240)
    def test_manager_ready_and_pending_presenter_never_pass(self):
        client=CDP(self.env,self.clock,ready(selection='pending',presentationBackend='webgl2',status='ready-platform',presenterReady=False,presenterClosed=None,completedFrames=0))
        with self.assertRaisesRegex(TimeoutError,'original workload deadline'):
            self.env['reselect_webgpu'](client,.6,self.report)
        self.assertEqual(client.selectRequests,1);self.assertFalse(self.report['reselectionWait']['completed'])
        self.assertLessEqual(self.clock.now,.6);self.assertGreaterEqual(client.polls,3)
    def test_submitted_or_legacy_presented_without_completed_frame_never_pass(self):
        with self.assertRaises(TimeoutError):
            self.invoke(ready(completedFrames=0,submittedFrames=30,presentedFrames=30),.4)
    def test_ready_state_without_selection_fulfillment_never_pass(self):
        with self.assertRaises(TimeoutError):self.invoke(ready(selection='pending'),.4)
    def test_closed_presenter_or_duplicate_surface_never_pass(self):
        for changes in ({'presenterClosed':True},{'presentationCanvasCount':0},{'presentationCanvasCount':2}):
            with self.subTest(changes=changes):
                self.setUp()
                with self.assertRaises(TimeoutError):self.invoke(ready(**changes),.2)
    def test_presentation_is_not_inferred_from_active_device(self):
        with self.assertRaises(TimeoutError):self.invoke(ready(presentationBackend='webgl2'),.4)
    def test_initialization_longer_than_scalar_timeout_uses_same_global_deadline(self):
        client,result=self.invoke(lambda now,n:ready() if now>=45 else ready(selection='pending',presentationBackend='webgl2',status='ready-platform',presenterReady=False,presenterClosed=None,completedFrames=0),240)
        self.assertEqual(client.selectRequests,1);self.assertGreaterEqual(self.clock.now,45)
        self.assertLess(self.clock.now,46);self.assertEqual(client.timeout,30);self.assertEqual(client.deadline,240)
        self.assertEqual(self.report['reselectionWait']['globalDeadlineRemainingSeconds'],240)
    def test_rejected_selection_is_immediate_and_error_is_preserved(self):
        with self.assertRaisesRegex(RuntimeError,'TypeError: shader initialization sentinel'):
            self.invoke(ready(selection='rejected',error={'name':'TypeError','message':'shader initialization sentinel'}))
        self.assertEqual(self.clock.now,0);self.assertEqual(self.report['reselectionWait']['pollCount'],1)
    def test_fulfilled_runtime_fallback_is_not_a_success(self):
        with self.assertRaisesRegex(RuntimeError,'fallback-runtime: device sentinel'):
            self.invoke(ready(status='fallback-runtime',activeBackend='webgl2',presentationBackend='webgl2',runtimeError='device sentinel'))
    def test_existing_deadline_is_not_restarted(self):
        self.clock.now=10
        client=CDP(self.env,self.clock,ready())
        with self.assertRaisesRegex(TimeoutError,'deadline expired'):
            self.env['reselect_webgpu'](client,10,self.report)
        self.assertEqual(client.selectRequests,0);self.assertEqual(self.clock.now,10)
    def test_ready_response_arriving_after_global_deadline_is_rejected(self):
        def late(now,poll):
            self.clock.now=2
            return ready()
        with self.assertRaisesRegex(TimeoutError,'after the original workload deadline'):
            self.invoke(late,1)
        self.assertFalse(self.report['reselectionWait']['completed'])
        self.assertEqual(self.report['reselectionWait']['lastState']['completedFrames'],1)
    def test_transport_failure_survives_phase_recording(self):
        error=RuntimeError('CDP transport sentinel');client=CDP(self.env,self.clock,ready());client.failure=error
        with self.assertRaises(RuntimeError) as caught:self.env['reselect_webgpu'](client,240,self.report)
        self.assertIs(caught.exception,error);self.assertEqual(client.selectRequests,1)
        self.assertFalse(self.report['reselectionWait']['completed'])
        self.assertEqual(self.report['reselectionWait']['elapsedSeconds'],0)
    def test_acknowledgement_must_be_primitive_true(self):
        client=CDP(self.env,self.clock,ready());client.startResult={'promise':'not allowed'}
        with self.assertRaisesRegex(RuntimeError,'primitive acknowledgement'):
            self.env['reselect_webgpu'](client,240,self.report)
        self.assertEqual(client.polls,0)
    def test_exact_page_javascript_next_task_success_rejection_and_stale_callbacks(self):
        code=r"""
const assert=require('assert/strict'),vm=require('vm');
const begin=process.argv[1],stateExpression=process.argv[2];
async function flush(){await new Promise(resolve=>setImmediate(resolve))}
function context(select){
 const tasks=[];let calls=0;
 const r={requestedBackend:'webgpu',activeBackend:'webgpu',presentationBackend:'webgl2',status:'ready-platform',presenter:null,lastError:null,
          select:(mode,opts)=>{calls++;assert.equal(mode,'webgpu');assert.equal(opts.persist,false);return select(r)}};
 const c={steelMothBackendRuntime:r,performance:{now:()=>123},Promise,setTimeout:(fn,ms)=>{assert.equal(ms,0);tasks.push(fn)},document:{querySelectorAll:()=>[{}]}};
 c.globalThis=c;vm.createContext(c);
 return {c,r,tasks,calls:()=>calls,begin:()=>vm.runInContext(begin,c),state:()=>JSON.parse(JSON.stringify(vm.runInContext(stateExpression,c)))};
}
(async()=>{
 let resolve;const x=context(()=>new Promise(r=>resolve=r));
 assert.equal(x.begin(),true);assert.equal(x.calls(),0);assert.equal(x.tasks.length,1);
 const local=x.c.__sm505Reselection;
 assert.throws(()=>x.begin(),/already started/);assert.equal(x.tasks.length,1);
 x.tasks.shift()();await flush();assert.equal(x.calls(),1);assert.equal(x.state().selection,'pending');
 assert.equal(x.state().presenterReady,false);assert.equal(x.state().completedFrames,0);
 resolve({hugeRendererGraph:{notReturnedByCDP:true}});await flush();
 assert.equal(x.state().selection,'fulfilled');assert.equal(x.calls(),1);
 x.r.presentationBackend='webgpu';x.r.status='ready';x.r.presenter={ready:true,closed:false,presentedFrames:99,submittedFrames:99,completedFrames:0};
 assert.equal(x.state().completedFrames,0);
 x.r.presenter.completedFrames=1;assert.equal(x.state().completedFrames,1);
 assert.ok(JSON.stringify(x.state()).length<4096);
 for(const sync of [true,false]){
  const y=context(()=>{const e=Object.assign(new Error('M'.repeat(5000)),{name:'N'.repeat(300)});if(sync)throw e;return Promise.reject(e)});
  assert.equal(y.begin(),true);assert.equal(y.calls(),0);y.tasks.shift()();await flush();
  assert.equal(y.calls(),1);assert.equal(y.state().selection,'rejected');
  assert.equal(y.state().error.name.length,160);assert.equal(y.state().error.message.length,2048);
 }
 let lateResolve;const z=context(()=>new Promise(r=>lateResolve=r));
 z.begin();const prior=z.c.__sm505Reselection;z.tasks.shift()();await flush();
 z.c.__sm505Reselection={status:'later-marker'};lateResolve();await flush();
 assert.equal(prior.status,'fulfilled');assert.equal(z.c.__sm505Reselection.status,'later-marker');
 console.log(JSON.stringify({ok:true,nextTaskInvocation:true,exactlyOneSelect:true,primitiveAck:true,rejectionAndSyncThrowCaptured:true,staleCallbackIsolated:true}));
})().catch(e=>{console.error(e);process.exitCode=1});
"""
        result=subprocess.run(['node','-e',code,self.env['WEBGPU_RESELECT_BEGIN'],self.env['WEBGPU_RESELECT_STATE']],capture_output=True,text=True,timeout=15)
        self.assertEqual(result.returncode,0,result.stdout+result.stderr)
        self.assertTrue(json.loads(result.stdout)['ok'])

if __name__=='__main__':unittest.main(verbosity=2)
