'use strict';

(function(root,factory){
  const node=typeof module==='object'&&module.exports;
  const Base=root?.SteelMothWebGPUGTAO||(node?require('./webgpu_gtao.js'):null);
  const Ownership=root?.SteelMothWebGPUOwnership||(node?require('./webgpu_ownership.js'):null);
  const api=factory(Base,Ownership);
  if(node)module.exports=api;
  if(root)root.SteelMothWebGPUGTAONative=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(Base,Ownership){
  if(!Base||!Ownership)throw new Error('Native GTAO requires the accepted GTAO and ownership producers');
  const SCHEMA='steelmoth-webgpu-gtao-native/v1';

  function parameterBytes(width,height,options={},worldScale=1){
    const bytes=Base.parameterBytes(width,height,options),f=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);
    const scale=Ownership.ownershipWorldScale(worldScale);
    // The adopted shader uses pixels for radius and horizon distance. Scale
    // both together so the radius and occlusion slope retain authored units.
    // No change to the accepted SM-600/601 kernels or reference fixtures.
    f[8]*=scale;f[10]*=scale;
    return bytes;
  }

  class WebGPUGTAONative extends Base.WebGPUGTAO{
    async update(source={},options={}){
      if(this.closed)throw new Error('Native GTAO producer is closed');
      if(this.updating)throw new Error('Native GTAO refuses overlapping updates');
      this.updating=true;
      try{
        const width=Math.max(1,Math.round(source.width||this.width)),height=Math.max(1,Math.round(source.height||this.height));
        if(width!==this.width||height!==this.height)this.configure(width,height);
        if(!source.depthRangeView||!source.normalView)throw new Error('Native GTAO requires canonical depth and normal views');
        if(source.depthHierarchy?.valid===false)throw new Error('Native GTAO refuses a stale hierarchy');
        const generation=this.generation,invalidation=this.invalidationCount;
        await this._pipelines();
        if(this.closed||this.generation!==generation||this.invalidationCount!==invalidation)throw new Error('Native GTAO lifecycle changed during preparation');
        if(source.depthHierarchy?.valid===false)throw new Error('Native GTAO hierarchy invalidated during preparation');
        const cfg=Base.normalizeOptions({...this.options,...options}),scale=Ownership.ownershipWorldScale(options.worldScale??source.worldScale);
        const params=this.registry.require(this._name('params')).handle;
        this.queue.writeBuffer(params,0,parameterBytes(width,height,cfg,scale));
        const raw=this.registry.require(this._name('raw')).handle.createView(),visibility=this.registry.require(this._name('visibility')).handle.createView(),debug=this.registry.require(this._name('debug')).handle.createView();
        const bind=(pipeline,resources)=>this.device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:resources.map((resource,binding)=>({binding,resource}))});
        const uniform={buffer:params};
        const rawBind=bind(this.rawPipeline,[source.depthRangeView,source.normalView,uniform,raw]);
        const upBind=bind(this.upPipeline,[raw,source.depthRangeView,source.normalView,uniform,visibility,debug]);
        const encoder=this.device.createCommandEncoder({label:'SteelMothGTAO:native'});
        for(const [label,pipeline,group,w,h] of [
          ['half-horizon',this.rawPipeline,rawBind,Math.ceil(width/2),Math.ceil(height/2)],
          ['depth-aware-upsample',this.upPipeline,upBind,width,height]
        ]){
          const descriptor={label:`SteelMothGTAO:${label}`};
          if(options.timestampWrites?.[label])descriptor.timestampWrites=options.timestampWrites[label];
          const pass=encoder.beginComputePass(descriptor);
          pass.setPipeline(pipeline);pass.setBindGroup(0,group);pass.dispatchWorkgroups(Math.ceil(w/8),Math.ceil(h/8));pass.end();
        }
        this.queue.submit([encoder.finish()]);
        if(options.wait===true&&typeof this.queue.onSubmittedWorkDone==='function')await this.queue.onSubmittedWorkDone();
        if(this.closed||this.generation!==generation||this.invalidationCount!==invalidation)throw new Error('Native GTAO lifecycle changed before completion');
        this.valid=true;this.lastInvalidationReason='';this.updateCount++;
        this.snapshot={schema:SCHEMA,width,height,halfWidth:Math.ceil(width/2),halfHeight:Math.ceil(height/2),options:cfg,worldScale:scale,nativeRadius:cfg.radius*scale,authoredRadius:cfg.radius,shaderPolicy:'accepted SM-600 WGSL; native-unit parameters only',temporalHistory:false};
        return this.diagnostics();
      }finally{this.updating=false;if(this.closed)this.close();}
    }
  }
  return{SCHEMA,parameterBytes,WebGPUGTAONative};
});

