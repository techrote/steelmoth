'use strict';
// Inject before ordinary index.html scripts. Diagnostic only: fences real native
// producers without changing their inputs, shaders, settings or render order.
// Host completion waits are never GPU timestamp or performance measurements.
(() => {
  const root = globalThis;
  if (root.__smNativeStageProbe) throw new Error('native stage probe already installed');
  const report = root.__smNativeStageProbe = {
    schema: 'steelmoth-native-stage-completion/v1', installed: false,
    boundary: 'Observer serialization of unmodified ordinary-game producer calls. Diagnostic host waits only; no GPU performance or visual acceptance.',
    maxFrames: 2, frames: 0, events: [], droppedEvents: 0,
    explicitDeviceDestroy: [], losses: []
  };
  let sequence = 0;
  const now = () => performance.now();
  const record = (phase, stage, extra = {}) => {
    const event = {sequence: ++sequence, frame: report.frames, phase, stage, hostMs: now(), ...extra};
    if (report.events.length < 512) report.events.push(event); else report.droppedEvents++;
    console.info('SM_NATIVE_STAGE_PROBE ' + JSON.stringify(event));
    return event;
  };
  const destroy = root.GPUDevice?.prototype?.destroy;
  if (typeof destroy === 'function') {
    root.GPUDevice.prototype.destroy = function(...args) {
      const evidence = {hostMs: now(), stack: String(new Error('observer: GPUDevice.destroy called').stack)};
      if (report.explicitDeviceDestroy.length < 8) report.explicitDeviceDestroy.push(evidence);
      record('device-destroy-call', 'device', evidence);
      return destroy.apply(this, args);
    };
  }
  let activeFrame = false;
  const objects = new WeakSet();
  const devices = new WeakSet();
  const watchDevice = (device) => {
    if (!device || devices.has(device)) return;
    devices.add(device);
    device.lost.then(info => {
      const evidence = {hostMs: now(), reason: info.reason, message: info.message};
      report.losses.push(evidence); record('device-lost', 'device', evidence);
    });
  };
  const fence = async (queue, stage, started) => {
    record('enqueued', stage);
    await queue.onSubmittedWorkDone();
    record('completed', stage, {hostElapsedMs: now() - started});
  };
  const install = presenter => {
    watchDevice(presenter.device);
    const targets = [
      ['ownership', presenter.gb, ['renderInstances']],
      ['depth-hierarchy', presenter.depth, ['buildFromOwnership']],
      ['occluder-bins', presenter.occ, ['update']],
      ['clusters', presenter.clusters, ['update']],
      ['dominance', presenter.dominance, ['update']],
      ['dso', presenter.dso, ['update']],
      ['dso-hierarchy', presenter.dsoHierarchy, ['update']],
      ['dark-bloom', presenter.bloom, ['update']],
      ['dark-bloom-temporal', presenter.bloomTemporal, ['update']],
      ['local-shadows', presenter.shadows, ['render']],
      ['visibility', presenter.visibility, ['update']],
      ['lighting', presenter.lighting, ['accumulateDirect', 'resolveDirect']],
      ['water', presenter.water, ['render']]
    ];
    for (const [label, object, methods] of targets) {
      if (!object || objects.has(object)) continue;
      objects.add(object);
      for (const method of methods) {
        const original = object[method];
        if (typeof original !== 'function') throw new Error('native stage probe missing ' + label + '.' + method);
        object[method] = async function(...args) {
          if (!activeFrame) return original.apply(this, args);
          const stage = label + '.' + method, started = now();
          record('entered', stage);
          try {
            const value = await original.apply(this, args);
            await fence(presenter.queue, stage, started);
            return value;
          } catch (error) {
            record('failed', stage, {message: String(error?.stack || error)});
            throw error;
          }
        };
      }
    }
  };
  const namespace = 'SteelMothWebGPUScenePresenter';
  let exported;
  Object.defineProperty(root, namespace, {
    configurable: true,
    get() { return exported; },
    set(api) {
      if (exported) throw new Error('native stage probe saw a second presenter export');
      exported = api;
      const prototype = api?.WebGPUScenePresenter?.prototype;
      if (!prototype) throw new Error('native stage probe missing presenter class');
      const build = prototype._buildResources;
      prototype._buildResources = async function(...args) {
        const value = await build.apply(this, args); install(this); return value;
      };
      for (const name of ['_renderBackgroundReceivers', '_opaqueComposite']) {
        const original = prototype[name];
        prototype[name] = function(...args) {
          if (!activeFrame) return original.apply(this, args);
          const started = now(); record('entered', name);
          const value = original.apply(this, args);
          // Preserve synchronous caller semantics. The next producer fence waits
          // for this submission too; this own queue snapshot locates completion.
          fence(this.queue, name, started).catch(error => record('failed', name, {message: String(error?.stack || error)}));
          return value;
        };
      }
      const render = prototype._render;
      prototype._render = async function(...args) {
        report.frames++;
        activeFrame = report.frames <= report.maxFrames;
        if (!activeFrame) return render.apply(this, args);
        record('entered', 'ordinary-frame', {extent: [this.width, this.height], room: args[0]?.frame?.roomId});
        try {
          const value = await render.apply(this, args);
          record('completed', 'ordinary-frame', {completedFrames: this.completedFrames});
          return value;
        } catch (error) {
          record('failed', 'ordinary-frame', {message: String(error?.stack || error)});
          throw error;
        } finally { activeFrame = false; }
      };
      report.installed = true;
      record('installed', namespace);
    }
  });
})();
