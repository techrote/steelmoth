'use strict';

// Injected observer/controller for ordinary index.html. This never writes player
// coordinates, objectives, room indices, collision maps, or renderer outputs.
// Browser runners own fresh profiles, source fingerprints, PNGs and teardown.
class NativeGameplayCampaign {
  constructor(options = {}) {
    this.options = {backend: 'webgpu', renderEverySteps: 120, frameTimeoutMs: 30000,
      routeTimeoutMs: 180000, ...options};
    if (!['webgpu', 'webgl2'].includes(this.options.backend)) throw new Error('invalid campaign backend');
    for (const key of ['renderEverySteps', 'frameTimeoutMs', 'routeTimeoutMs']) {
      if (!Number.isSafeInteger(this.options[key]) || this.options[key] < 1) throw new Error('invalid ' + key);
    }
    this.game = globalThis.game;
    this.runtime = globalThis.steelMothBackendRuntime;
    this.now = performance.now();
    this.held = new Set();
    this.originalLoop = null;
    this.expectedBackend = this.options.backend;
    this.report = {schema: 'steelmoth-native-gameplay-campaign/v1', ok: false,
      checks: [], rooms: [], objectives: [], transitions: [], collectibles: [], companions: [],
      simulationSteps: 0, renderedFrames: 0, inputEvents: 0, keyTrace: [],
      physicalAcceptance: false, visualAcceptance: false, performanceAcceptance: false,
      boundary: 'Ordinary index.html, authored campaign and unmodified game update/render methods. DOM keyboard events drive collision-constrained movement at fixed 1/60 second steps; no teleport or direct progress writes. Selected simulation steps are presented. This is deterministic gameplay regression, not real-time pacing or human playtesting.'};
  }
  check(name, condition, evidence = {}) {
    const entry = {name, ok: !!condition, ...evidence};
    this.report.checks.push(entry);
    if (!condition) throw new Error(name + ': ' + JSON.stringify(evidence));
  }
  progress() {
    const g = this.game;
    return {room: g.room.index, roomKey: g.room.key, position: [g.x, g.y],
      completed: [...g.state.completed].sort(), collectibles: [...g.state.moths].sort(),
      companions: [...g.state.robots].sort(), released: [...g.state.released].sort(),
      frameErrorCount: g.frameErrorCount};
  }
  snapshot() {
    return {progress: this.progress(), runtime: this.runtime.diagnostics(),
      game: this.game.diagnostics(), settings: {...this.game.graphics},
      canvas: [this.game.canvas.width, this.game.canvas.height],
      presentationCanvases: document.querySelectorAll('#webgpuPresentation').length,
      simulationSteps: this.report.simulationSteps, renderedFrames: this.report.renderedFrames};
  }
  healthy(label) {
    const g = this.game, d = this.runtime;
    if (g.frameErrorCount !== 0 || g.contextLost || g.renderer.gl.isContextLost()) {
      throw new Error(label + ': game/fallback fault ' + JSON.stringify(g.diagnostics()));
    }
    if (d.presentationBackend !== this.expectedBackend || d.activeBackend !== this.expectedBackend) {
      throw new Error(label + ': unexpected backend ' + JSON.stringify(d.diagnostics()));
    }
    if (globalThis.SteelMothWebGPUDevice?.AUTO_WEBGPU_ENABLED !== false) throw new Error(label + ': Auto admission gate was changed');
    if ((d.manager?.uncapturedErrors || []).length) throw new Error(label + ': uncaptured WebGPU errors');
    if ((globalThis.__smNativeCampaignErrors || []).length) throw new Error(label + ': JavaScript errors ' + JSON.stringify(globalThis.__smNativeCampaignErrors));
    if (!Number.isFinite(g.x + g.y)) throw new Error(label + ': non-finite player position');
  }
  event(key, down) {
    const code = key === ' ' ? 'Space' : key.length === 1 ? 'Key' + key.toUpperCase() : key;
    window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', {key, code, bubbles: true, cancelable: true}));
    this.report.inputEvents++;
    if (this.report.keyTrace.length < 4096) this.report.keyTrace.push({step: this.report.simulationSteps, key, down});
  }
  keys(next = []) {
    const wanted = new Set(next);
    for (const key of this.held) if (!wanted.has(key)) this.event(key, false);
    for (const key of wanted) if (!this.held.has(key)) this.event(key, true);
    this.held = wanted;
  }
  tap(key) { this.event(key, true); this.event(key, false); }
  async idle(label) {
    const deadline = performance.now() + this.options.frameTimeoutMs;
    while (this.expectedBackend === 'webgpu') {
      this.healthy(label);
      const p = this.runtime.presenter;
      if (p && !p.rendering && !p.pending && !p.waitingForGPU) return;
      if (performance.now() > deadline) throw new Error(label + ': GPU completion deadline');
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  }
  async render(label = 'campaign frame') {
    await this.idle(label);
    const p = this.expectedBackend === 'webgpu' ? this.runtime.presenter : null;
    const before = p?.completedFrames;
    this.game.render(this.now);
    await this.idle(label);
    if (p && (!Number.isSafeInteger(before) || p.completedFrames !== before + 1)) {
      throw new Error(label + ': normal RenderScene did not complete exactly one GPU frame');
    }
    if (!p) this.game.renderer.gl.finish();
    this.report.renderedFrames++;
    this.healthy(label);
    return this.snapshot();
  }
  async steps(count, keys = []) {
    this.keys(keys);
    for (let i = 0; i < count; i++) {
      this.now += 1000 / 60;
      this.game.update(1 / 60, this.now);
      this.report.simulationSteps++;
      this.healthy('simulation step ' + this.report.simulationSteps);
      if (this.report.simulationSteps % this.options.renderEverySteps === 0) await this.render('movement');
    }
  }
  async start() {
    const g = this.game;
    this.check('ordinary game bootstrap', !!g?.renderer && !!this.runtime && !globalThis.SteelMothRenderHarness?.enabled);
    this.check('fresh campaign', g.room.index === 0 && g.state.completed.size === 0 && g.state.moths.size === 0);
    this.check('nine authored rooms and 27 objectives', g.rooms.length === 9 && g.totalObjectives === 27);
    this.originalLoop = g.loop;
    g.loop = () => {};
    await this.idle('initial idle');
    this.tap('Enter');
    this.check('story dismissal reaches gameplay', !g.isModal());
    this.report.initial = await this.render('initial normal-game frame');
    this.report.authoredRooms = g.storyData.rooms.map(r => ({key: r.key, objectives: r.objects.map(o => o.object_id)}));
    return this.report.initial;
  }
  route(target, radius) {
    const g = this.game, room = g.room, candidates = [];
    // Candidates are actual collision-clear tile centres. The game's own path
    // finder checks every connecting segment at the player's collision radius.
    for (let ty = 1; ty < 18; ty++) for (let tx = 1; tx < 39; tx++) {
      const point = room.center([tx, ty]);
      if (Math.hypot(point[0] - target[0], point[1] - target[1]) > radius || !room.centerClear([tx, ty], 2.4)) continue;
      candidates.push({tile: [tx, ty], point, rank: Math.hypot(point[0] - g.x, point[1] - g.y)});
    }
    candidates.sort((a, b) => a.rank - b.rank);
    for (const candidate of candidates) {
      const tiles = room.findPathClear(room.tile(g.x, g.y), candidate.tile, 2.4);
      if (tiles.length) return tiles.map(tile => room.center(tile));
    }
    throw new Error('no collision-clear path in ' + room.key + ' to ' + target + ' radius ' + radius);
  }
  async walk(target, radius, label, allowTransition = false) {
    const g = this.game, roomIndex = g.room.index, deadline = performance.now() + this.options.routeTimeoutMs;
    const before = [g.x, g.y], stepBefore = this.report.simulationSteps;
    for (let attempt = 0; attempt < 4; attempt++) {
      const points = this.route(target, radius);
      let interrupted = false;
      for (const point of points) {
        for (let step = 0; step < 120; step++) {
          if (performance.now() > deadline) throw new Error(label + ': movement deadline');
          if (g.room.index !== roomIndex || g.pendingRoomTransition) {
            if (!allowTransition) throw new Error(label + ': unexpected room transition');
            this.keys(); return {before, after: [g.x, g.y], steps: this.report.simulationSteps - stepBefore};
          }
          if (Math.hypot(g.x - target[0], g.y - target[1]) < radius) {
            this.keys(); return {before, after: [g.x, g.y], steps: this.report.simulationSteps - stepBefore};
          }
          const dx = point[0] - g.x, dy = point[1] - g.y;
          if (Math.hypot(dx, dy) < 1.35) break;
          const keys = [];
          if (Math.abs(dx) > .65) keys.push(dx < 0 ? 'a' : 'd');
          if (Math.abs(dy) > .65) keys.push(dy < 0 ? 'w' : 's');
          await this.steps(1, keys);
          if (step === 119) interrupted = true;
        }
        if (interrupted) break;
      }
    }
    this.keys();
    throw new Error(label + ': collision-constrained controller could not reach target; position=' + [g.x, g.y]);
  }
  async pulse() {
    this.keys();
    // Use the real event cooldown; do not rewrite lastManualPulse to pass.
    const remaining = 185 - (performance.now() - this.game.lastManualPulse);
    if (remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining));
    this.tap(' ');
  }
  async room(index) {
    const g = this.game;
    this.check('sequential room entry ' + index, g.room.index === index, {actual: g.room.index});
    this.tap('Enter');
    this.check('room story dismissed ' + index, !g.isModal());
    const start = this.progress(), room = g.room;
    await this.render('room ' + index + ' entry');
    const first = room.spec.objects.find(o => !g.state.isDone(o.object_id));
    const firstPoint = room.center(room.objects[first.object_id]);
    if (Math.hypot(g.x - firstPoint[0], g.y - firstPoint[1]) > 44) {
      const before = g.state.completed.size;
      await this.pulse();
      this.check('out-of-range pulse cannot complete ' + index, g.state.completed.size === before);
    }
    this.check('next area locked before objectives ' + index,
      room.spec.next_room == null || !g.roomUnlocked(room.spec.next_room));
    for (const objective of room.spec.objects) {
      const target = room.center(room.objects[objective.object_id]);
      const path = await this.walk(target, 34, objective.object_id);
      const before = [...g.state.completed].sort();
      await this.pulse();
      this.check('pulse completes next authored objective ' + objective.object_id,
        g.state.isDone(objective.object_id) && g.state.completed.size === before.length + 1 && before.every(id => g.state.isDone(id)),
        {distance: Math.hypot(g.x - target[0], g.y - target[1])});
      this.report.objectives.push({id: objective.object_id, room: room.key, kind: objective.kind,
        path, completed: [...g.state.completed].sort(), snapshot: await this.render(objective.object_id)});
    }
    this.check('room completion ' + room.key, g.state.roomComplete(room.spec));
    for (const item of room.mothPickups) {
      if (!g.state.hasMoth(item.id)) await this.walk(room.center(item.tile), 12, item.id);
      await this.steps(1);
      this.check('authored fragment reachable ' + item.id, g.state.hasMoth(item.id));
      this.report.collectibles.push({id: item.id, room: room.key});
    }
    for (const companion of room.decorRobots || []) {
      if (!companion.id || room.index < 6 || g.state.isReleased(companion.id)) continue;
      if (!g.state.hasRobot(companion.id)) await this.walk(room.center(companion.tile), 22, companion.id);
      await this.steps(1);
      this.check('companion recruited ' + companion.id, g.state.hasRobot(companion.id));
      this.report.companions.push({id: companion.id, room: room.key});
    }
    if (room.key === 'edge_station') this.check('Mote release follows objective', g.state.isReleased('mote') && !g.state.hasRobot('mote'));
    this.report.rooms.push({index, key: room.key, start, end: this.progress(), snapshot: await this.render('room ' + index + ' complete')});
    return this.report.rooms[this.report.rooms.length - 1];
  }
  async next() {
    const g = this.game, room = g.room, targetIndex = room.spec.next_room;
    this.check('real next door exists', targetIndex != null && g.state.roomComplete(room.spec));
    const point = room.center(room.doorTile(room.spec.next_side, room.spec.next_fraction, 1));
    const path = await this.walk(point, 13, 'door from ' + room.key, true);
    for (let i = 0; i < 120 && g.room.index === room.index; i++) await this.steps(1);
    this.check('door performs next room transition ' + room.key, g.room.index === targetIndex, {actual: g.room.index, targetIndex});
    const result = {from: room.index, to: g.room.index, fromKey: room.key, toKey: g.room.key, path};
    this.report.transitions.push(result);
    return result;
  }
  async modalAndInputChecks() {
    const g = this.game, before = [g.x, g.y];
    this.keys(); this.tap('g');
    this.check('graphics remains accessible', !document.querySelector('#graphicsMenu').classList.contains('hidden') && !!document.querySelector('#backendSelect'));
    await this.steps(8, ['d']);
    this.check('graphics modal blocks player movement', g.x === before[0] && g.y === before[1]);
    this.keys(); this.tap('g');
    this.check('graphics closes back to game', !g.isModal());
    this.tap('p');
    this.check('pause control works', g.paused === true);
    this.event('d', true); this.held.add('d');
    this.check('movement resumes from pause', g.paused === false);
    this.keys();
    const cone = g.playerLightCone(), rect = g.canvas.getBoundingClientRect();
    g.canvas.dispatchEvent(new PointerEvent('pointermove', {clientX: rect.left + rect.width * .9, clientY: rect.top + rect.height * .15, bubbles: true}));
    const aimed = g.playerLightCone();
    this.check('pointer controls flashlight independently', g.mouseAimActive && (aimed.dx !== cone.dx || aimed.dy !== cone.dy) && g.x === before[0] && g.y === before[1]);
    const room = g.room, tile = room.tile(g.x, g.y);
    const adjacent = [[tile[0] + 1, tile[1]], [tile[0] - 1, tile[1]],
      [tile[0], tile[1] + 1], [tile[0], tile[1] - 1]].find(point =>
        point[0] > 1 && point[0] < 38 && point[1] > 1 && point[1] < 17 &&
        room.centerClear(point, 2.4) && room.edgeClear(tile, point, 2.4));
    this.check('ordinary movement has a collision-clear adjacent tile', !!adjacent);
    const movement = await this.walk(room.center(adjacent), 3, 'ordinary keyboard movement');
    this.check('ordinary keyboard movement advances player',
      movement.steps > 0 && Math.hypot(g.x - before[0], g.y - before[1]) > 8,
      {before, after: [g.x, g.y], simulationSteps: movement.steps});
    return this.render('input and graphics controls');
  }
  async openGraphicsControls() {
    this.keys(); await this.idle('before graphics controls');
    this.check('graphics capture starts in ordinary gameplay', !this.game.isModal());
    this.tap('g');
    const menu=document.querySelector('#graphicsMenu'),runtime=globalThis.steelMothWebGPUEffectsRuntime;
    this.check('G opens actual graphics menu', !!menu&&!menu.classList.contains('hidden'));
    const settings=runtime?.settings?.(),names=['gtao','ssgi','atmosphere','waterLighting','foliageLighting','shadowEdges','presentationGrade'];
    const controls=names.map(name=>{
      const nodes=document.querySelectorAll('#webgpuEffect_'+name),node=nodes[0];
      return {name,count:nodes.length,tag:node?.tagName||null,type:node?.type||null,
        disabled:node?.disabled??true,value:node?.type==='checkbox'?node.checked:node?.value??null};
    });
    this.check('seven independent native graphics controls reflect selection',
      !!settings&&controls.every(item=>item.count===1&&!item.disabled&&
        item.value===settings[item.name]&&(typeof settings[item.name]==='boolean'?item.type==='checkbox':item.tag==='SELECT')),
      {settings,controls});
    await this.render('actual graphics menu');
    return {settings,controls,snapshot:this.snapshot()};
  }
  async closeGraphicsControls() {
    this.keys();this.tap('g');
    this.check('graphics capture closes to ordinary gameplay', !this.game.isModal());
    return this.render('graphics menu closed');
  }
  retainEffectResources(presenter) {
    const coordinator=presenter?.effects||null;
    return {coordinator, before:coordinator?.diagnostics?.()||null,
      producers:Object.fromEntries(['gtao','temporal','ssgi','atmosphere'].map(name=>[name,coordinator?.[name]||null]))};
  }
  checkEffectRetirement(retained,label) {
    if(!retained.coordinator)return null;
    const result={before:retained.before,coordinatorClosed:retained.coordinator.closed===true,
      producers:Object.fromEntries(Object.entries(retained.producers).map(([name,producer])=>[name,
        {wasAllocated:!!producer,closed:producer?.closed??null,slotCleared:retained.coordinator[name]===null}]))};
    this.check(label+' closes native effect resources',result.coordinatorClosed&&
      Object.values(result.producers).every(item=>item.slotCleared&&(!item.wasAllocated||item.closed===true)),result);
    return result;
  }
  async editorRoundTrip() {
    const g = this.game, e = globalThis.rmfEditor;
    this.check('ordinary editor available', !!e?.paintAt && !!e?.undoOne && !!e?.redoOne);
    const before = JSON.stringify(e.rawRoom()), progress = JSON.stringify(this.progress());
    this.tap('F2');
    this.check('F2 opens ordinary editor', e.active);
    const sprite = (g.art.roles.decor_plants || []).find(name => !!g.art.regions[name]) || Object.keys(g.art.regions)[0];
    e.choice = {kind: 'decor', sprite, label: 'campaign observer temporary decoration'};
    e.beginTransaction('campaign temporary decoration'); e.paintVisited.clear();
    e.paintAt({x: 320, y: 160}); e.commitTransaction();
    const changed = JSON.stringify(e.rawRoom());
    this.check('editor transaction changes authored room', changed !== before);
    await this.render('editor changed');
    e.undoOne(); await this.render('editor undo');
    this.check('editor undo restores room exactly', JSON.stringify(e.rawRoom()) === before);
    e.redoOne(); await this.render('editor redo');
    this.check('editor redo restores edit exactly', JSON.stringify(e.rawRoom()) === changed);
    e.undoOne(); this.tap('F2'); await this.render('editor restored');
    this.check('editor final restore preserves gameplay', JSON.stringify(e.rawRoom()) === before && JSON.stringify(this.progress()) === progress && !e.active);
    return this.snapshot();
  }
  async switchBackend(mode) {
    this.keys(); await this.idle('before backend switch');
    const progress = JSON.stringify(this.progress()), old = this.runtime.presenter;
    const effects = this.retainEffectResources(old);
    await this.runtime.select(mode, {persist: false}); this.expectedBackend = mode;
    const after = await this.render('switch to ' + mode);
    this.check('switch to ' + mode + ' preserves gameplay', JSON.stringify(this.progress()) === progress);
    this.check('switch to ' + mode + ' owns one surface', after.presentationCanvases === (mode === 'webgpu' ? 1 : 0));
    if (old && old !== this.runtime.presenter) {
      this.check('retired presenter after switch', old.closed === true && old.canvas === null);
      after.effectRetirement = this.checkEffectRetirement(effects, 'backend switch');
    }
    return after;
  }
  async deviceLoss() {
    this.keys(); await this.idle('before explicit device destruction');
    this.check('device loss starts on real WebGPU presenter', this.runtime.presentationBackend === 'webgpu' && !!this.runtime.manager?.device);
    const progress = JSON.stringify(this.progress()), old = this.runtime.presenter, device = this.runtime.manager.device;
    const effects = this.retainEffectResources(old);
    device.destroy();
    const deadline = performance.now() + this.options.frameTimeoutMs;
    while (this.runtime.presentationBackend !== 'webgl2') {
      if (performance.now() > deadline) throw new Error('actual GPUDevice.destroy did not fall back');
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    this.expectedBackend = 'webgl2';
    const result = await this.render('actual device.destroy fallback');
    this.check('actual device.destroy preserves gameplay', JSON.stringify(this.progress()) === progress);
    this.check('actual device.destroy removes GPU surface', result.presentationCanvases === 0 && old.closed === true);
    result.effectRetirement = this.checkEffectRetirement(effects, 'device.destroy');
    result.boundary = 'Actual browser GPUDevice.destroy() resolves device.lost; this is not a spontaneous hardware/driver reset.';
    return result;
  }
  finish() {
    this.keys();
    const g = this.game;
    this.check('all nine authored rooms completed', this.report.rooms.length === 9 && g.rooms.every(room => g.state.roomComplete(room.spec)));
    this.check('all 27 objective events retained', this.report.objectives.length === 27 && g.state.completed.size === 27);
    this.check('all eight real door transitions retained', this.report.transitions.length === 8);
    this.check('all nine fragments collected', this.report.collectibles.length === 9 && g.state.moths.size === 9);
    this.check('Mote recruited then released', this.report.companions.some(c => c.id === 'mote') && g.state.isReleased('mote') && !g.state.hasRobot('mote'));
    const saved = JSON.parse(localStorage.getItem('signalOrchardStateV103'));
    this.check('progress is persisted', saved.room === 8 && saved.completed.length === 27 && saved.collectibles.length === 9 && saved.released.includes('mote'));
    this.report.final = this.snapshot(); this.report.ok = this.report.checks.every(c => c.ok);
    return this.report;
  }
}

globalThis.NativeGameplayCampaign = NativeGameplayCampaign;
if (typeof module === 'object' && module.exports) module.exports = {NativeGameplayCampaign};
