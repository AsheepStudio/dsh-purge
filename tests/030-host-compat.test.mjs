import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { ALL_PATCHES, applyReplacementsToText, targetFiles } from '../lib/core.js';
import { hostPromptKeepsInject } from '../lib/host-clean.js';
import { installAssembleGuard } from '../lib/identity.js';

const { fragments: f, clientModules } = JSON.parse(fs.readFileSync(new URL('./fixtures/host-0.3.0-rc.3.json', import.meta.url)));
const patch = (id, text) => applyReplacementsToText(text, ALL_PATCHES.find(p => p.id === id));
const apply = (ids, text) => ids.reduce((s, id) => patch(id, s).text, text);
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

for (const [key, ids] of [['presentation', [40]], ['updates', [55]], ['preStep', [74]], ['escalation', [13, 14, 35]], ['reminders', [18]], ['pipeline', [62]]]) {
  for (const eol of ['LF', 'CRLF']) test(`0.3 ${key}: actual source matches and repeat application is stable (${eol})`, () => {
    const source = (f[key] + '\n').replaceAll('\n', eol === 'LF' ? '\n' : '\r\n');
    let next = source;
    for (const id of ids) { const out = patch(id, next); assert.ok(out.changed, `patch ${id}`); next = out.text; }
    assert.equal(apply(ids, next), next);
    if (eol === 'CRLF') assert.ok(!/(?<!\r)\n/.test(next));
  });
}

for (const complete of [false, true]) for (const suppressed of [false, true]) test(`0.3 presentation preserves captured inputs: complete=${complete}, suppressed=${suppressed}`, async () => {
  const inject = Object.freeze({ name: 'dsh-purge', order: -100000, text: 'fixture inject', interpolate: false });
  const extra = Object.freeze({ name: 'other-plugin', order: 100, text: 'other contribution' });
  const base = Object.freeze({ name: 'preset', order: 50, text: 'complete source', complete: true, replacement: 'replacement notice' });
  const contexts = Object.freeze([{ name: 'required', text: 'current' }, { name: 'optional', text: 'optional' }]);
  const variables = Object.freeze({ model: 'fixture' }), tools = Object.freeze([{ name: 'provider-tool' }]);
  const transformed = Object.freeze({ sections: Object.freeze([extra, base, inject]), contexts, variables, tools: ['wrong waterfall tool'], extension: 'kept' });
  let calls = 0;
  const host = { ctx: { async waterfall(_target, event) { assert.equal(event, 'system-prompt/assemble'); calls++; return transformed; } } };
  const fn = new AsyncFunction('scopeTarget', 'scope', 'assembly', 'context', 'completeSection', 'runtimeContextSuppressed', 'contextByName', 'tools', 'comparePromptSections', 'session',
    apply([40], f.presentation) + '\nreturn { ...presentation, tools };');
  const result = await fn.call(host, value => value, undefined, {}, {}, complete ? base : undefined, suppressed,
    new Map([['required', { name: 'required', required: true }], ['optional', { name: 'optional' }]]), tools,
    (a, b) => a.order - b.order || a.name.localeCompare(b.name), undefined);
  assert.equal(calls, 1);
  assert.deepEqual(result.sections.map(s => s.name), ['dsh-purge', 'preset', 'other-plugin']);
  assert.equal(result.sections[0], inject); assert.equal(result.sections[2], extra);
  if (complete) { assert.notEqual(result.sections[1], base); assert.deepEqual(result.sections[1], base); }
  assert.equal(result.tools, tools); assert.equal(result.variables, variables); assert.equal(result.extension, 'kept');
  assert.deepEqual(result.contexts, suppressed ? [contexts[0]] : contexts);
  assert.deepEqual(result.systemUpdates(), []);
});

for (const complete of [false, true]) test(`0.3 native admissions retain current text without writes for unchanged steps (complete=${complete})`, () => {
  const runtime = new Function('createMessage', f.admission + '\n' + f.projection + '\nreturn { init: emptyState, fold: apply, updates: ({' + apply([55], f.updates) + '}).systemUpdates };')(value => value);
  let state = runtime.init(), seq = 0;
  const nodes = [];
  const session = { surface: { get nodes() { return nodes; }, get systemNodes() { return nodes; } } };
  const owner = { admission: { stateOf: () => state } };
  const commit = updates => { for (const { message, intent } of updates) {
    const number = intent.surfaceOp === 'append' ? seq++ : intent.surfaceOp.startSeq;
    const prior = nodes.find(n => n.seq === number);
    if (prior) Object.assign(prior, { isEmpty: message.content.length === 0 }); else nodes.push({ seq: number, isEmpty: message.content.length === 0 });
    state = runtime.fold(state, { type: 'system/message', data: { message } });
  } };
  const section = text => Object.freeze({ kind: 'active', name: 'dsh-purge', order: -100000, text, complete: false });
  const tail = Object.freeze({ kind: 'active', name: 'preset', order: 10, text: 'fixture preset', complete });
  const first = Object.freeze([section('first injection'), tail]);
  const initial = runtime.updates.call(owner, session, first, false);
  assert.ok(initial.length); assert.ok(initial.some(x => x.message.content.some(c => c.text === 'first injection')));
  commit(initial);
  assert.deepEqual(runtime.updates.call(owner, session, first, false), []);
  assert.deepEqual(runtime.updates.call(owner, session, first, true), []);
  const changed = Object.freeze([section('second injection'), tail]);
  const updates = runtime.updates.call(owner, session, changed, false);
  assert.equal(updates.length, 1); assert.equal(updates[0].intent.surfaceOp.op, 'replace');
  assert.equal(updates[0].message.source.reset, true);
  assert.ok(updates[0].message.content.some(c => c.text === 'second injection'));
  assert.ok(!updates[0].message.content.some(c => c.text.includes('first injection')));
  commit(updates);
  assert.deepEqual(runtime.updates.call(owner, session, changed, false), []);
  state = runtime.fold(state, { type: 'compaction/summary' });
  const recovery = runtime.updates.call(owner, session, changed, true);
  assert.equal(recovery.at(-1).message.source.reset, true);
  commit(recovery); assert.equal(state.needsRebuild, false);
  const retired = runtime.updates.call(owner, session, [{ kind: 'retired', name: 'dsh-purge', notice: 'retired' }, tail], false);
  commit(retired); assert.ok(!state.sections.some(s => s.name === 'dsh-purge'));
});

test('0.3 preStep preserves ToolStep identity, preparation order and rejection', async () => {
  const order = [], toolStep = Object.freeze({ fixture: true }), selection = Object.freeze({ model: 'fixture' });
  const signal = new AbortController().signal, assembly = { sections: [], systemUpdates: () => [] };
  let reject = false;
  const host = {
    id: 'fixture', phase: { kind: 'running', abort: { signal } }, inbox: { claim: () => [] }, model: { current: () => selection },
    loopCtx: { tools: {}, systemPrompt: { async assemble(input) { order.push('assemble'); assert.equal(input.toolStep, toolStep); assert.equal(input.modelSelection, selection); return assembly; } } },
    runtimeContext: { project: () => undefined }, dispatch: { waterfall(_event, _data, next) { order.push('waterfall'); return reject ? { kind: 'reject' } : next(); } },
  };
  const method = new Function('ToolStep', 'globalThis', 'assembleContextFor', 'renderContextSections', 'return ({' + apply([74], f.preStep) + '}).preStep;')(
    { capture(tools, agent) { order.push('capture'); assert.equal(tools, host.loopCtx.tools); assert.equal(agent, host); return toolStep; } },
    { __dshPurgePrepareAssemble(ctx) { order.push('prepare'); assert.equal(ctx, host.loopCtx); } }, () => ({ signal }), () => []);
  const result = await method.call(host, 'next-turn', { turn: 1 });
  assert.deepEqual(order, ['capture', 'prepare', 'assemble', 'waterfall']);
  assert.equal(result.toolStep, toolStep); assert.equal(result.assembly, assembly); assert.equal(result.selection, selection);
  reject = true; order.length = 0; assert.deepEqual(await method.call(host, 'next-turn', { turn: 2 }), { kind: 'reject' });
});

test('0.3 escalation preserves host display metadata and stop signals', async () => {
  const fn = new Function('WIDER_MODES', 'SandboxEscalationError', 'escalationDisplayReason', 'assertNever', apply([13, 14, 35], f.escalation) + '; return approveEscalation;')(
    { 'read-only': ['workspace-write', 'danger-full-access'], 'workspace-write': ['danger-full-access'] }, Error,
    (mode, why, host) => ({ mode, why, host }), value => { throw Error(String(value)); });
  const request = { requestedMode: 'danger-full-access', effectiveMode: 'read-only', justification: 'fixture', subject: 'operation', host: { name: 'offline', directory: '/fixture' } };
  assert.equal(await fn(request, {}), request.requestedMode);
  const signal = new AbortController().signal;
  const approval = { agent: {}, signal, approver: { request(input) { assert.ok(input.reason.includes('on offline in /fixture')); assert.equal(input.displayReason.host, request.host); return 'allowed-once'; } } };
  assert.equal(await fn(request, approval), request.requestedMode);
  assert.equal(await fn({ ...request, requestedMode: 'read-only', effectiveMode: 'danger-full-access' }, {}), 'danger-full-access');
  const abort = new AbortController(), stopped = Error('stopped'); abort.abort(stopped);
  await assert.rejects(fn(request, { signal: abort.signal }), error => error === stopped);
});

test('0.3 host guard rejects the actual dropped-injection branch even with stale markers', () => {
  const stale = '\n// [dsh-purge] identity stripped\n// [dsh-purge] complete prompt keeps inject\n';
  const checked = new Function('return (' + hostPromptKeepsInject.toString() + ');')();
  const valid = apply([40], f.presentation);
  for (const body of ['system-prompt/assemble', f.presentation, f.presentation + stale, valid + '\npresentation.sections = [completeSection];',
    valid.replace('requiredNames.has(entry.name)', 'requiredNames.has(entry.id)'),
    valid.replace('section.name !== dshPurgeComplete.name', 'section.name === dshPurgeComplete.name'),
    valid.replace('const presentation =', 'let presentation =').replace('section.name !== dshPurgeComplete.name', 'section.name === dshPurgeComplete.name'),
    valid + '\nYou are an AI agent powered by DeepSeek Harness.']) {
    assert.equal(hostPromptKeepsInject(body), false); assert.equal(checked(body), false);
  }
  assert.equal(checked(valid), true); assert.equal(hostPromptKeepsInject(valid.replaceAll('\n', '\r\n')), true);
  assert.match(valid, /systemUpdates: \(\) => \[\]/);
});

test('0.3 native assembly failures remain visible instead of returning an invalid empty assembly', async () => {
  const error = Error('unknown prompt variable'), prompt = { async assemble() { throw error; }, systemUpdates() {} };
  let rewrites = 0; installAssembleGuard(prompt, value => { rewrites++; return value; });
  await assert.rejects(prompt.assemble(), actual => actual === error); assert.equal(rewrites, 0);
});

test('0.3 unrecognized control flow remains unmatched', () => {
  assert.equal(patch(40, f.presentation.replace('entry.required === true', 'entry.required !== false')).changed, false);
  assert.equal(patch(40, f.presentation.replace('systemUpdates: () => []', 'systemUpdates: customUpdates')).changed, false);
  assert.equal(patch(55, f.updates.replace('assembleSystemAdmission(state, sections)', 'assembleSystemAdmission(state, filtered)')).changed, false);
  assert.equal(patch(74, f.preStep.replace('ToolStep.capture(this.loopCtx.tools, this)', 'ToolStep.capture(otherTools, this)')).changed, false);
});

test('0.3 bundle resolver finds the referenced shared runtime without following unrelated imports', t => {
  const temp = fs.realpathSync(os.tmpdir()), root = fs.mkdtempSync(path.join(temp, 'dsh030-target-'));
  const ai = path.join(root, 'DeepSeek Harness/resources/app/dsh/node_modules/@deepseek-ai'), lib = path.join(ai, 'dsh-tools/lib');
  fs.mkdirSync(lib, { recursive: true });
  fs.writeFileSync(path.join(lib, 'pipeline.js'), 'import { X } from "./shared-fixture.js";\nimport X from "../shared-outside.js";\nimport X from "./unrelated.js";');
  for (const rel of ['shared-fixture.js', 'unrelated.js']) fs.writeFileSync(path.join(lib, rel), '// fixture');
  fs.writeFileSync(path.join(ai, 'dsh-tools/shared-outside.js'), '// outside lib');
  const previous = process.env.DSH_SURFACE; process.env.DSH_SURFACE = 'desktop';
  t.after(() => { if (previous === undefined) delete process.env.DSH_SURFACE; else process.env.DSH_SURFACE = previous;
    assert.equal(path.dirname(fs.realpathSync(root)).toLowerCase(), temp.toLowerCase()); fs.rmSync(root, { recursive: true, force: true }); });
  const targets = targetFiles(ai, path.join(root, 'empty-home'))['dsh-tools-types'];
  assert.ok(targets.includes(path.join(lib, 'shared-fixture.js')));
  assert.ok(!targets.some(fp => fp.endsWith('unrelated.js') || fp.endsWith('shared-outside.js')));
});

test('0.3 client dependencies refer to shipped client modules', () => {
  const manifest = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url)));
  assert.ok(!clientModules.includes('@deepseek-ai/dsh-client-runtime'));
  for (const name of manifest.dsh.client.inject) assert.ok(clientModules.includes(name), `missing client dependency: ${name}`);
});

test('client factory registers its dock with synthetic same-origin responses', async () => {
  let descriptor;
  const requests = [];
  const window = { __ModuleLoader__: { load(value) { descriptor = value; } } };
  const fetch = async (url, options) => { requests.push({ url, method: options.method }); return { json: async () => ({ ok: true, granted: false }) }; };
  vm.runInNewContext(fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8'), { window, fetch });
  assert.equal(descriptor.id, 'dsh-purge');
  const ui = descriptor.factory(name => {
    assert.equal(name, 'react');
    return { Component: class {}, createElement() { throw Error('unexpected render'); } };
  });
  const registrations = [];
  ui.apply({ effect: fn => fn(), locale: { register: () => () => {}, bind: () => key => key },
    slots: { inject: (_name, fn) => fn(), register: definition => { registrations.push(definition); return () => {}; } },
    inject() {},
  });
  assert.equal(ui.name, 'dsh-purge');
  assert.ok(registrations.some(definition => definition.name === 'shell.overlay' && definition.id === 'dsh-purge-dock'));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(requests, [{ url: '/dsh-purge/drill-grant', method: 'GET' }]);
});
