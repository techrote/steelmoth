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
                    'frozenHDRSha256': 'd'*64, 'extent': [960,540], 'quality': 'Medium'}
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

    def test_capture_cannot_be_performance_or_owner_acceptance(self):
        for key in ('physicalAcceptance','visualAcceptance','performanceAcceptance'):
            data=self.fixture();data[key]=True
            with self.subTest(key=key):self.assertTrue(validate_effect_capture(data))
        data=self.fixture();data['controlsRestored']=False
        self.assertTrue(validate_effect_capture(data))


if __name__ == '__main__':
    unittest.main()
