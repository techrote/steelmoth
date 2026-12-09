#!/usr/bin/env python3
"""Negative controls for matched native capture reports; no pixel fabrication."""
from __future__ import annotations

import copy
import hashlib
import json
import unittest

from run_native_gameplay_campaign import validate_effect_capture


class MatchedCaptureTests(unittest.TestCase):
    def fixture(self):
        identity = {'sceneSha256': 'a'*64, 'gameplaySha256': 'b'*64, 'graphicsSha256': 'c'*64,
                    'frozenHDRSha256': 'd'*64, 'extent': [960,540], 'logicalExtent':[640,360], 'quality': 'Medium',
                    'room':'wet_relay','foliageFrameSha256':'7'*64,
                    'foliageFrame':{'source':'original-gameplay-foliage','roomId':'wet_relay','descriptorSignature':'wet_relay|test',
                        'descriptorKey':'wet_relay|test|q:3','quality':3,'timeSeconds':0,'count':20}}
        water={'schema':'steelmoth-native-water-coverage/v1','room':'wet_relay','fieldRoomId':'wet_relay',
               'fieldRevision':'wet_relay|1|640x360','logicalExtent':[640,360],'sourcePixels':3328,'fieldPixels':3328,
               'sourceBounds':[100,176,200,224],'fieldBounds':[100,176,200,224],'mismatches':0,'nonBinaryPixels':0,
               'sourceMaskSha256':'2'*64,'fieldMaskSha256':'2'*64,'sourceRGBASha256':'3'*64,
               'lifecycle':{'completedFrames':4,'submittedFrames':4,'unchanged':True},
               'output':{'sha256':'4'*64,'nativeExtent':[960,540],'visiblePixels':4000,'expectedPixels':7488,
                         'outsideMaskPixels':0,'boundaryRoundoffPixels':0,'nonfiniteComponents':0,'negativeAlphaPixels':0}}
        identity['waterCoverage']=copy.deepcopy(water)
        baseline = {'gtao':'Off','ssgi':'Off','atmosphere':'Off','waterLighting':False,'foliageLighting':False,
                    'shadowEdges':'Soft','presentationGrade':'Night'}
        changes = [('original',{'presentationGrade':'Original'}),('night',{}),
                   ('shadow-raw',{'shadowEdges':'Raw'}),('shadow-detail',{'shadowEdges':'Detail'}),
                   ('shadow-soft',{}),('gtao-only',{'gtao':'Medium'}),('ssgi-only',{'ssgi':'Medium'}),
                   ('water-only',{'waterLighting':True}),('foliage-only',{'foliageLighting':True}),
                   ('ssgi-water',{'ssgi':'Medium','waterLighting':True}),('ssgi-foliage',{'ssgi':'Medium','foliageLighting':True}),
                   ('atmosphere-only',{'atmosphere':'Medium'}),
                   ('all-effects',{'gtao':'Medium','ssgi':'Medium','atmosphere':'Medium','waterLighting':True,'foliageLighting':True,'shadowEdges':'Detail'})]
        cases = []
        for name, change in changes:
            options = {**baseline, **change}
            cases.append({**identity, 'name':name, 'options':options, 'completedFrames':3,
                          'optionsSha256':hashlib.sha256(json.dumps(options,sort_keys=True,separators=(',',':')).encode()).hexdigest(),
                          'capture':{'file':name+'.png','sha256':'e'*64},
                          'waterCoverage':copy.deepcopy(water),
                          'foliageReceiverEvidence':{'schema':'steelmoth-native-foliage-receiver-evidence/v1',
                              'count':20,'eligibleCount':8,'inspectedCount':1,'rows':[{'cpuSupportReason':2}],
                              'sourceBefore':{'completed':40},'sourceAfter':{'completed':40},
                              'consumedFrame':copy.deepcopy(identity['foliageFrame'])} if name=='ssgi-foliage' else None,
                          'producerLifecycle':{key:{'expected':options[option]!='Off','allocated':options[option]!='Off',
                              'valid':options[option]!='Off','closed':False,'priorAllocated':False,
                              'retiredWhenOff':True if options[option]=='Off' else None}
                              for key,option in [('gtao','gtao'),('temporal','gtao'),('ssgi','ssgi'),('atmosphere','atmosphere')]},
                          'ssgiOpaqueInput':{'sha256':'1'*64,'width':960,'height':540,'bytes':960*540*16,
                              'format':'rgba16float decoded to float32','boundary':'Untimed production opaque SSGI input; receiver toggles must not change this source.'} if options['ssgi']!='Off' else None})
        grades = [{**identity, 'name':'grade-'+mode.lower(),'kind':'frozen-HDR-production-post-and-all-overlays',
                   'options':{**baseline,'presentationGrade':mode},'queueCompleted':True,
                   'capture':{'file':'grade-'+mode+'.png','sha256':'f'*64}} for mode in ('Original','Night')]
        return {'schema':'steelmoth-native-effects-capture/v1','ok':True,'controlsRestored':True,
                'physicalAcceptance':False,'visualAcceptance':False,'performanceAcceptance':False,
                'identity':identity,'cases':cases,'gradePairs':grades}

    def test_complete_matched_identity_report(self):
        self.assertEqual(validate_effect_capture(self.fixture()), [])

    def test_missing_or_reordered_effect_case_rejected(self):
        data=self.fixture();data['cases'].pop()
        self.assertTrue(validate_effect_capture(data))
        data=self.fixture();data['cases'][2],data['cases'][3]=data['cases'][3],data['cases'][2]
        self.assertTrue(validate_effect_capture(data))

    def test_state_extent_or_quality_drift_rejected(self):
        for key,value in [('sceneSha256','9'*64),('gameplaySha256','9'*64),
                          ('graphicsSha256','9'*64),('extent',[640,360]),('quality','Low')]:
            data=self.fixture();data['cases'][6][key]=value
            with self.subTest(key=key):self.assertTrue(validate_effect_capture(data))

    def test_combined_effects_cannot_masquerade_as_isolated_effect(self):
        data=self.fixture();data['cases'][5]['options']['ssgi']='Medium'
        self.assertTrue(validate_effect_capture(data))
        data=self.fixture();data['cases'][5]['optionsSha256']='0'*64
        self.assertTrue(validate_effect_capture(data))

    def test_grade_pair_requires_same_hdr_and_full_original_overlays(self):
        for key,value in [('frozenHDRSha256','9'*64),('queueCompleted',False),
                          ('kind','post-only-with-overlays-missing'),('sceneSha256','9'*64)]:
            data=self.fixture();data['gradePairs'][1][key]=value
            with self.subTest(key=key):self.assertTrue(validate_effect_capture(data))

    def test_missing_capture_or_uncompleted_frame_rejected(self):
        data=self.fixture();data['cases'][3]['capture']=None
        self.assertTrue(validate_effect_capture(data))
        data=self.fixture();data['cases'][3]['completedFrames']=0
        self.assertTrue(validate_effect_capture(data))

    def test_dependent_receiver_requires_identical_live_indirect_source(self):
        for name in ('ssgi-water','ssgi-foliage'):
            for mutation in ('missing','changed','disabled'):
                data=self.fixture();case=next(item for item in data['cases'] if item['name']==name)
                if mutation=='missing':case['ssgiOpaqueInput']=None
                elif mutation=='changed':case['ssgiOpaqueInput']['sha256']='2'*64
                else:case['options']['ssgi']='Off'
                with self.subTest(name=name,mutation=mutation):self.assertTrue(validate_effect_capture(data))

    def test_optional_producer_allocation_and_retirement_are_required(self):
        for name,producer,field,value in [('gtao-only','gtao','valid',False),
                ('ssgi-only','ssgi','allocated',False),('atmosphere-only','atmosphere','closed',True),
                ('night','temporal','retiredWhenOff',False)]:
            data=self.fixture();case=next(item for item in data['cases'] if item['name']==name)
            case['producerLifecycle'][producer][field]=value
            with self.subTest(name=name,field=field):self.assertTrue(validate_effect_capture(data))

    def test_water_mask_must_be_nonempty_aligned_and_unchanged(self):
        for field,value in [('sourcePixels',0),('mismatches',1),('fieldPixels',0),
                ('fieldBounds',[0,0,100,48]),('fieldMaskSha256','8'*64),('fieldRevision','other-room'),
                ('logicalExtent',[960,540]),('sourceRGBASha256',None)]:
            data=self.fixture();data['cases'][7]['waterCoverage'][field]=value
            with self.subTest(field=field):self.assertTrue(validate_effect_capture(data))
        data=self.fixture();data['identity']['waterCoverage']=None
        self.assertTrue(validate_effect_capture(data))

    def test_water_output_must_be_actual_nonzero_and_spatially_supported(self):
        for field,value in [('visiblePixels',0),('outsideMaskPixels',1),('nonfiniteComponents',1),
                ('negativeAlphaPixels',1),('sha256',None),('nativeExtent',[640,360])]:
            data=self.fixture();data['cases'][9]['waterCoverage']['output'][field]=value
            with self.subTest(field=field):self.assertTrue(validate_effect_capture(data))

    def test_water_readback_cannot_cross_production_frame_or_lifecycle(self):
        for field,value in [('unchanged',False),('submittedFrames',5),('completedFrames',0)]:
            data=self.fixture();data['cases'][11]['waterCoverage']['lifecycle'][field]=value
            with self.subTest(field=field):self.assertTrue(validate_effect_capture(data))

    def test_foliage_snapshot_and_receiver_evidence_are_bound_to_gameplay(self):
        data=self.fixture();data['cases'][10]['foliageFrameSha256']='9'*64
        self.assertTrue(validate_effect_capture(data))
        for field,value in [('eligibleCount',0),('inspectedCount',0),('sourceAfter',{'completed':41}),
                ('consumedFrame',{'timeSeconds':12})]:
            data=self.fixture();data['cases'][10]['foliageReceiverEvidence'][field]=value
            with self.subTest(field=field):self.assertTrue(validate_effect_capture(data))

    def test_capture_cannot_be_performance_or_owner_acceptance(self):
        for key in ('physicalAcceptance','visualAcceptance','performanceAcceptance'):
            data=self.fixture();data[key]=True
            with self.subTest(key=key):self.assertTrue(validate_effect_capture(data))
        data=self.fixture();data['controlsRestored']=False
        self.assertTrue(validate_effect_capture(data))


if __name__ == '__main__':
    unittest.main()

