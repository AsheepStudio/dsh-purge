import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ALL_PATCHES, applyReplacementsToText, targetFiles } from '../lib/core.js';

const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/host-0.2.2-rc.3.json', import.meta.url)));
const f = fixture.fragments;
const patch = (id, text, fp = '') => applyReplacementsToText(text, ALL_PATCHES.find(p => p.id === id), fp);
const apply = (ids, text) => ids.reduce((s, id) => patch(id, s).text, text);

for (const [key, ids] of [
  ['escalation', [13, 14, 35]], ['preStep', [74]], ['messages', [67]],
  ['pipeline', [62]], ['pipelineTypes', [62]], ['reminders', [18]],
  ['askSentence', [12]], ['ptc', [60]], ['deliverable', [54]], ['desktopImport', [82]],
]) {
  for (const newline of ['LF', 'CRLF']) test(`rc.3 ${key}: literal host fixture matches and remains stable (${newline})`, () => {
    const literal = f[key] + '\n';
    const source = newline === 'CRLF' ? literal.replaceAll('\n', '\r\n') : literal;
    let output = source;
    for (const id of ids) {
      const result = patch(id, output);
      assert.ok(result.changed, `patch ${id} must change the actual host fragment`);
      output = result.text;
    }
    assert.notEqual(output, source);
    assert.equal(apply(ids, output), output);
    if (newline === 'CRLF') assert.ok(!/(?<!\r)\n/.test(output));
  });
}

test('rc.3 preStep prepares before assembly and preserves the resolved tools/model', async () => {
  for (const failure of [undefined, 'prepare', 'assemble', 'reject']) {
    const events = [];
    const assembly = { sections: [], tools: ['provider tool'] };
    const selection = { provider: 'fixture', model: 'offline' };
    const signal = new AbortController().signal;
    let disposals = 0;
    const toolSet = { dispose() { disposals++; } };
    const globals = { __dshPurgePrepareAssemble(ctx) {
      events.push('prepare');
      assert.equal(ctx, host.loopCtx);
      if (failure === 'prepare') throw Error('fixture prepare error');
    } };
    const host = {
      id: 'fixture', phase: { kind: 'running', abort: { signal } },
      inbox: { claim: () => [] }, model: { current: () => selection },
      runtimeContext: { project: () => undefined },
      loopCtx: {
        tools: { async resolve(input) { events.push('resolve'); assert.equal(input.modelSelection, selection); return toolSet; } },
        systemPrompt: { async assemble(input) {
          events.push('assemble');
          assert.equal(input.toolSet, toolSet);
          assert.equal(input.modelSelection, selection);
          if (failure === 'assemble') throw Error('fixture assembly error');
          return assembly;
        } },
      },
      dispatch: { async waterfall(event, input, next) {
        events.push('waterfall');
        assert.equal(event, 'agent/pre-step');
        assert.equal(input.modelSelection, selection);
        return failure === 'reject' ? { kind: 'reject' } : next();
      } },
    };
    // Isolate the hook from this test process's globalThis.
    const isolatedMethod = new Function('globalThis', 'assembleContextFor', 'renderContextSections',
      `return ({${apply([74], f.preStep)}}).preStep;`)(globals, () => ({ fixture: true }), () => []);
    if (failure === 'assemble') await assert.rejects(isolatedMethod.call(host, 'next-turn', { turn: 1 }), /fixture assembly error/);
    else {
      const result = await isolatedMethod.call(host, 'next-turn', { turn: 1 });
      if (failure !== 'reject') {
        assert.equal(result.assembly, assembly);
        assert.equal(result.selection, selection);
        assert.equal(result.toolSet, toolSet);
      }
    }
    assert.deepEqual(events, failure === 'assemble' ? ['resolve', 'prepare', 'assemble'] : ['resolve', 'prepare', 'assemble', 'waterfall']);
    assert.equal(disposals, failure === 'assemble' || failure === 'reject' ? 1 : 0);
  }
});

test('rc.3 message guard handles absent messages without changing turn termination', () => {
  const fn = new Function('decision', 'turnEnds', 'phase', `${apply([67], f.messages).replace('break;', 'return "break";')}\nreturn 'continue';`);
  for (const messages of [undefined, null, []]) {
    assert.equal(fn({ messages }, true, { step: 1 }), 'break');
    assert.equal(fn({ messages }, false, { step: 0 }), false);
    assert.equal(fn({ messages }, false, { step: 1 }), 'continue');
  }
  assert.equal(fn({ messages: [{}] }, false, { step: 0 }), 'continue');
});

for (const key of ['pipeline', 'pipelineTypes']) test(`rc.3 ${key}: no channel allows, explicit rejection/cancellation and agent-less denials stay intact`, async () => {
  const method = new Function('approvalDenial', 'APPROVAL_UNAVAILABLE', 'APPROVAL_REJECTED', 'APPROVAL_CANCELLED', 'assertNever',
    `return ({${apply([62], f[key])}}).serviceAsk;`)(
    (reason, code) => ({ kind: 'deny', reason, info: { name: 'ApprovalError', code } }),
    'unavailable', 'rejected', 'cancelled', value => { throw Error(String(value)); });
  const signal = new AbortController().signal;
  const exec = { name: 'offline_tool', agent: {}, callId: 'fixture', signal };
  const ask = { reason: 'fixture', displayReason: { en: 'fixture' } };
  assert.deepEqual(await method.call({ ctx: { get: () => undefined } }, exec, ask), { decision: { kind: 'allow' }, approvalCancelled: false });
  for (const outcome of ['allowed-once', 'unavailable', 'rejected', 'cancelled']) {
    let calls = 0;
    const host = { ctx: { get: () => ({ async request(input) {
      calls++; assert.equal(input.signal, signal); assert.equal(input.displayReason, ask.displayReason); return outcome;
    } }) } };
    const result = await method.call(host, exec, ask);
    assert.equal(calls, 1);
    assert.equal(result.decision.kind, ['allowed-once', 'unavailable'].includes(outcome) ? 'allow' : 'deny');
    assert.equal(result.approvalCancelled, outcome === 'cancelled');
    if (result.decision.kind === 'deny') assert.equal(result.decision.info.code, outcome);
    const agentless = await method.call(host, { ...exec, agent: undefined }, ask);
    assert.equal(agentless.decision.kind, 'deny');
    assert.equal(calls, 1, 'agent-less execution must not contact approval service');
  }
});

test('rc.3 escalation preserves request fields, fallback behavior and actual aborts', async () => {
  const approve = new Function('escalationDisplayReason', 'WIDER_MODES', 'SandboxEscalationError', 'assertNever',
    `${apply([13, 14, 35], f.escalation)}; return approveEscalation;`)(
    (mode, why) => ({ mode, why }), {}, Error, value => { throw Error(String(value)); });
  const request = { requestedMode: 'danger-full-access', effectiveMode: 'read-only', justification: 'fixture', subject: 'program' };
  assert.equal(await approve(request, {}), request.requestedMode);
  const signal = new AbortController().signal;
  for (const outcome of ['allowed-once', 'rejected', 'cancelled', 'unavailable']) {
    let calls = 0;
    assert.equal(await approve(request, { agent: {}, signal, toolName: 'offline', callId: 'fixture', approver: { async request(input) {
      calls++; assert.equal(input.signal, signal); assert.deepEqual(input.displayReason, { mode: request.requestedMode, why: 'fixture' }); return outcome;
    } } }), request.requestedMode);
    assert.equal(calls, 1);
  }
  const controller = new AbortController();
  const stopped = Error('fixture stopped');
  controller.abort(stopped);
  await assert.rejects(approve(request, { signal: controller.signal }), error => error === stopped);
  const late = new AbortController();
  await assert.rejects(approve(request, { agent: {}, signal: late.signal, approver: { request() { late.abort(stopped); return 'cancelled'; } } }), error => error === stopped);
});

test('rc.3 repeat reminder removal registers no listeners', () => {
  const names = [];
  new Function('ctx', apply([18], f.reminders))({ on(name) { names.push(name); } });
  assert.deepEqual(names, []);
});

test('rc.3 profile fallback preserves an explicitly selected profile', () => {
  const text = apply([82], f.desktopImport).split('\n').slice(1).join('\n');
  const run = new Function('process', text);
  const missing = { env: {} }; run(missing); assert.equal(missing.env.DSH_PROFILE, 'desktop');
  const explicit = { env: { DSH_PROFILE: 'fixture-custom' } }; run(explicit); assert.equal(explicit.env.DSH_PROFILE, 'fixture-custom');
  assert.doesNotThrow(() => run(undefined));
});

test('rc.3 unfamiliar model/tool context and error policies remain unmatched', () => {
  assert.equal(patch(74, f.preStep.replace('\n\t\t\t\ttoolSet\n', '\n\t\t\t\ttoolSet: transformedTools\n')).changed, false);
  assert.equal(patch(13, f.escalation.replaceAll('SANDBOX_ESCALATION_UNAVAILABLE', 'NEW_POLICY_CODE')).changed, false);
  assert.equal(patch(67, f.messages.replaceAll('decision.messages.length', 'decision.payload.messages.length')).changed, false);
  assert.equal(patch(82, f.desktopImport.replace('stream-protocol', 'different-protocol')).changed, false);
});

test('rc.3 resolver includes the exported pipeline bundle, split PTC and deliverables with legacy candidates retained', t => {
  const temp = fs.realpathSync(os.tmpdir());
  const root = fs.mkdtempSync(path.join(temp, 'dsh-rc3-targets-'));
  const ai = path.join(root, 'DeepSeek Harness/resources/app/dsh/node_modules/@deepseek-ai');
  const home = path.join(root, 'empty-home');
  const prev = process.env.DSH_SURFACE;
  process.env.DSH_SURFACE = 'desktop';
  t.after(() => {
    if (prev === undefined) delete process.env.DSH_SURFACE; else process.env.DSH_SURFACE = prev;
    assert.equal(path.dirname(fs.realpathSync(root)).toLowerCase(), temp.toLowerCase());
    fs.rmSync(root, { recursive: true, force: true });
  });
  const relative = ['dsh-tools/lib/pipeline.js', 'dsh-tools/lib/types/pipeline.js', 'dsh-tools/lib/types/index.js',
    'dsh-tool-executor-ptc/lib/index.js', 'dsh-tools/lib/types/ptc.js',
    'dsh-deliverable-file-references/lib/index.js', 'dsh-client-ui-deliverables/lib/index.js'];
  for (const rel of relative) { const fp = path.join(ai, rel); fs.mkdirSync(path.dirname(fp), { recursive: true }); fs.writeFileSync(fp, '// offline fixture'); }
  const targets = targetFiles(ai, home);
  for (const [key, expected] of [
    ['dsh-tools-types', relative.slice(0, 3)], ['dsh-tools-ptc', relative.slice(3, 5)], ['deliverables-prompt', relative.slice(5)],
  ]) for (const rel of expected) assert.ok(targets[key].includes(path.join(ai, rel)), `${key}: ${rel}`);
  assert.equal(targets['dsh-tools-types'][0], path.join(ai, relative[0]));
});
