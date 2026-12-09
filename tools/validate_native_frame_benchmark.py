#!/usr/bin/env python3
"""Adversarial evidence checks; these synthetic rows are not GPU measurements."""
from __future__ import annotations
import copy
import unittest
from run_native_frame_benchmark import compare_pairs

def sample(mode):
    frames=[{'passes':[{'commandGpuMs':10.,'queueSpanGpuMs':12.,'cpuCallbackMs':14.,
        'commandSubmissionCount':2,'commandSpans':[{'gpuAvailable':True,'gpuMs':4.},{'gpuAvailable':True,'gpuMs':6.}]}]} for _ in range(2)]
    def summary(value):
        return {'count':2,'meanMs':value,'medianMs':value,'p95Ms':value,'minMs':value,'maxMs':value}
    return {'schema':'steelmoth-native-frame-timing/v1','ok':True,'physicalAcceptance':False,'performanceAcceptance':False,
        'configuration':{'samples':2,'warmup':1,'kernelMode':mode,'renderSettings':{'exposure':1.6},
            'effects':{'gtao':'Off'},'extent':[960,540],'room':'workshop','inputIdentity':{'scene':'fixed'}},
        'timestampDiagnostics':{'supported':True},'rawFrames':frames,
        'coverage':[{'restored':True,'unmeasuredSubmissions':0,'submissions':2} for _ in range(2)],
        'frameAccounting':{'warmup':1,'retained':2,'completedDelta':3,'droppedDelta':0},
        'sceneFingerprintBefore':'a'*64,'sceneFingerprintAfter':'a'*64,
        'world':{'sha256':'b'*64},'darkBloom':{'sha256':'c'*64},
        'statistics':{'commandGpu':summary(10.),'queueSpanGpu':summary(12.),'callbackWall':summary(14.)}}

class Evidence(unittest.TestCase):
    def setUp(self):
        self.cases=[{'repeat':0,'mode':mode,'result':sample(mode)} for mode in ('reference','bounded')]
    def reject(self, mutate):
        mutate(self.cases)
        with self.assertRaises(ValueError): compare_pairs(self.cases,1)
    def test_valid_equal_cost_pair(self):
        result=compare_pairs(self.cases,1)[0]
        self.assertTrue(result['matchedQuality']); self.assertEqual(result['meanReductionPercent'],0.)
    def test_omitted_repeat(self):
        self.reject(lambda r:r.pop())
    def test_false_target_acceptance(self):
        self.reject(lambda r:r[1]['result'].update(performanceAcceptance=True))
    def test_cpu_substitute(self):
        self.reject(lambda r:r[1]['result']['timestampDiagnostics'].update(supported=False))
    def test_missing_frame(self):
        self.reject(lambda r:r[1]['result']['rawFrames'].pop())
    def test_unmeasured_submission(self):
        self.reject(lambda r:r[1]['result']['coverage'][0].update(unmeasuredSubmissions=1))
    def test_observer_not_restored(self):
        self.reject(lambda r:r[1]['result']['coverage'][0].update(restored=False))
    def test_missing_span(self):
        self.reject(lambda r:r[1]['result']['rawFrames'][0]['passes'][0]['commandSpans'].pop())
    def test_nonfinite_gpu_time(self):
        self.reject(lambda r:r[1]['result']['rawFrames'][0]['passes'][0].update(commandGpuMs=float('nan')))
    def test_counterfeit_summary(self):
        self.reject(lambda r:r[1]['result']['statistics']['commandGpu'].update(meanMs=.1))
    def test_dropped_frame(self):
        self.reject(lambda r:r[1]['result']['frameAccounting'].update(droppedDelta=1))
    def test_changed_quality(self):
        self.reject(lambda r:r[1]['result']['configuration']['extent'].__setitem__(0,640))
    def test_changed_hdr_output(self):
        self.reject(lambda r:r[1]['result']['world'].update(sha256='d'*64))
    def test_changed_dark_bloom_output(self):
        self.reject(lambda r:r[1]['result']['darkBloom'].update(sha256='d'*64))
    def test_false_kernel_label(self):
        self.reject(lambda r:r[1]['result']['configuration'].update(kernelMode='reference'))
    def test_scene_drift(self):
        self.reject(lambda r:r[1]['result'].update(sceneFingerprintAfter='d'*64))

    def make_ordinary(self):
        for case in self.cases:
            result=case['result'];result['configuration']['frameBoundary']='ordinary'
            for row in result['coverage']:
                row['resources']={'restored':True,'calls':{'createBindGroup':2},'synchronousCallWallMs':{'createBindGroup':.1}}
            frame={'schema':'steelmoth-ordinary-frame-boundary/v1','restored':True,
                'completedDelta':1,'submittedDelta':1,'droppedDelta':0,'completeFrameWallMs':20.,
                'renderCallWallMs':5.,'nativeDrainWallMs':16.,'cpuScenePrepMs':2.,'cpuSceneSubmitMs':3.,
                'cpuSynchronousTotalMs':5.,'lastHostCompletionWaitMs':12.}
            result['ordinaryFrames']=[dict(frame),dict(frame)]
            result['ordinaryStatistics']={key:{'count':2,'meanMs':value,'medianMs':value,'p95Ms':value,'minMs':value,'maxMs':value}
                for key,value in frame.items() if key.endswith('Ms')}
    def test_complete_ordinary_boundary(self):
        self.make_ordinary();self.assertTrue(compare_pairs(self.cases,1)[0]['matchedQuality'])
    def test_missing_original_frame(self):
        self.make_ordinary();self.reject(lambda r:r[1]['result']['ordinaryFrames'].pop())
    def test_false_original_frame_summary(self):
        self.make_ordinary();self.reject(lambda r:r[1]['result']['ordinaryStatistics']['completeFrameWallMs'].update(meanMs=1.))
    def test_false_cpu_phase_sum(self):
        self.make_ordinary();self.reject(lambda r:r[1]['result']['ordinaryFrames'][0].update(cpuScenePrepMs=10.))
    def test_mismatched_ordinary_frame_accounting(self):
        self.make_ordinary();self.reject(lambda r:r[1]['result']['ordinaryFrames'][0].update(droppedDelta=1))
    def test_invalid_completion_interval(self):
        self.make_ordinary();self.reject(lambda r:r[1]['result']['ordinaryFrames'][0].update(lastHostCompletionWaitMs=100.))
    def test_missing_resource_restoration(self):
        self.make_ordinary();self.reject(lambda r:r[1]['result']['coverage'][0]['resources'].update(restored=False))
    def test_mismatched_measurement_boundaries(self):
        self.make_ordinary();self.reject(lambda r:r[1]['result']['configuration'].update(frameBoundary='replay'))

if __name__=='__main__': unittest.main()
