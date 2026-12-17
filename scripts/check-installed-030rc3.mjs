// Offline integration against a locally installed official desktop. Run in its
// Electron Node mode; sources are replaced in this process's loader only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { registerHooks } from 'node:module';
import { createHash } from 'node:crypto';
import { ALL_PATCHES, applyReplacementsToText } from '../lib/core.js';
import { hostPromptKeepsInject } from '../lib/host-clean.js';
import { installAssembleGuard, rewritePromptAssembly } from '../lib/identity.js';

const install = path.resolve(process.argv[2]);
const app = path.join(install, 'resources/app.asar');
const manifest = JSON.parse(fs.readFileSync(path.join(app, 'package.json'), 'utf8'));
assert.equal(manifest.version, '0.3.0-rc.3');
const ai = path.join(app, 'dsh/node_modules/@deepseek-ai');
const sourceFile = path.join(ai, 'dsh-system-prompt/lib/index.js');
const original = fs.readFileSync(sourceFile, 'utf8');
const selected = ALL_PATCHES.filter(p => (Array.isArray(p.file) ? p.file : [p.file]).includes('system-prompt'));
const rewriteSource = source => selected.reduce((text, p) => applyReplacementsToText(text, p, sourceFile).text, source);
const patched = rewriteSource(original);
assert.equal(hostPromptKeepsInject(original), false);
assert.equal(hostPromptKeepsInject(patched), true);
assert.equal(rewriteSource(patched), patched);
const replacements = new Map([[pathToFileURL(sourceFile).href.toLowerCase(), patched]]);
const pipelineEntry = path.join(ai, 'dsh-tools/lib/pipeline.js');
const entrySource = fs.readFileSync(pipelineEntry, 'utf8');
const sharedName = /from "(\.\/shared-[A-Za-z0-9_-]+\.js)"/.exec(entrySource)?.[1];
assert.ok(sharedName);
const sharedFile = path.join(path.dirname(pipelineEntry), sharedName);
const sharedOriginal = fs.readFileSync(sharedFile, 'utf8');
const pipelinePatch = ALL_PATCHES.find(p => p.id === 62);
const sharedPatched = applyReplacementsToText(sharedOriginal, pipelinePatch, sharedFile);
assert.ok(sharedPatched.changed);
replacements.set(pathToFileURL(sharedFile).href.toLowerCase(), sharedPatched.text);
const hook = registerHooks({ load(url, context, next) {
  const source = replacements.get(url.toLowerCase());
  return source === undefined ? next(url, context) : { format: 'module', source, shortCircuit: true };
} });
try {
  const { Context } = await import(pathToFileURL(path.join(ai, 'cordis/lib/index.js')).href);
  const { default: SystemPrompt, renderPrompt, renderContextSnapshot } = await import(pathToFileURL(sourceFile).href);
  let passed = 0;
  for (const complete of [false, true]) for (const suppressed of [false, true]) for (const guarded of [false, true]) {
    const ctx = new Context();
    const states = new WeakMap();
    let definition;
    ctx.provide('sessionProjections', { async register(value) {
      definition = value;
      return { stateOf(session) { if (!states.has(session)) states.set(session, value.init()); return states.get(session); } };
    } });
    try {
      await ctx.plugin(SystemPrompt, { includeHarnessIdentity: false, includeRuntimeContext: !suppressed, personaSuffix: 'Your working directory is {{cwd}}.' });
      ctx.systemPrompt.variable('provider', () => 'offline-provider');
      ctx.systemPrompt.variable('model', () => 'offline-model');
      ctx.systemPrompt.tools(() => ({ schemas: [{ name: 'offline_tool', description: 'fixture', parameters: { type: 'object', properties: {} } }] }));
      let cwd = 'C:\\fixture\\{{model}}', inject = 'First offline injection';
      ctx.systemPrompt.context({ name: 'working-directory:current', order: 0, required: true, interpolate: false, text: () => JSON.stringify(cwd) });
      ctx.systemPrompt.context({ name: 'optional', order: 1, text: 'optional runtime fact' });
      if (complete) ctx.systemPrompt.section({ name: 'offline-complete', order: 100, complete: true, interpolate: false, text: 'Complete offline preset.' });
      const rewriteAssembly = input => rewritePromptAssembly(input, { fallbackInject: inject, dropPurgeAfterFold: false, capabilityProtocol: false });
      ctx.on('system-prompt/assemble', async (_input, _context, next) => ({ ...rewriteAssembly(await next()), tools: [{ name: 'wrong_waterfall_tool' }] }));
      if (guarded) assert.equal(typeof installAssembleGuard(ctx.systemPrompt, rewriteAssembly), 'function');
      const nodes = [];
      let seq = 0;
      const session = { surface: { get nodes() { return nodes; }, get systemNodes() { return nodes; } } };
      const commit = updates => { for (const { message, intent } of updates) {
        const number = intent.surfaceOp === 'append' ? seq++ : intent.surfaceOp.startSeq;
        const existing = nodes.find(node => node.seq === number);
        if (existing) existing.isEmpty = message.content.length === 0;
        else nodes.push({ seq: number, isEmpty: message.content.length === 0 });
        const next = definition.apply(states.get(session) ?? definition.init(), { type: 'system/message', data: { message } });
        states.set(session, definition.stateSchema.parse(next));
      } };
      const assembled = await ctx.systemPrompt.assemble({ session });
      assert.ok(renderPrompt(assembled).includes(inject));
      assert.ok(!renderPrompt(assembled).includes('{{cwd}}'));
      assert.deepEqual(assembled.tools.map(tool => tool.name), ['offline_tool']);
      assert.equal(assembled.contexts.some(entry => entry.name === 'optional'), !suppressed);
      const first = assembled.systemUpdates(false);
      assert.ok(first.some(update => update.message.content.some(block => block.text.includes(inject))));
      commit(first);
      assert.deepEqual((await ctx.systemPrompt.assemble({ session })).systemUpdates(false), []);
      assert.deepEqual(assembled.systemUpdates(true), []);
      cwd = 'D:\\fixture\\second';
      const refreshed = ctx.systemPrompt.refreshContext(assembled, { session });
      assert.ok(renderContextSnapshot(refreshed).includes(JSON.stringify(cwd)));
      assert.equal(refreshed.systemUpdates, assembled.systemUpdates);
      inject = 'Second offline injection';
      const next = await ctx.systemPrompt.assemble({ session });
      const updates = next.systemUpdates(false);
      assert.ok(updates.length);
      assert.equal(updates.at(-1).intent.surfaceOp.op, 'replace');
      assert.ok(updates.at(-1).message.content.some(block => block.text.includes(inject)));
      assert.ok(!updates.at(-1).message.content.some(block => block.text.includes('First offline injection')));
      commit(updates);
      assert.deepEqual((await ctx.systemPrompt.assemble({ session })).systemUpdates(false), []);
      states.set(session, definition.apply(states.get(session), { type: 'compaction/summary' }));
      const recovery = next.systemUpdates(true);
      assert.equal(recovery.at(-1).message.source.reset, true);
      commit(recovery);
      assert.equal(states.get(session).needsRebuild, false);
      ctx.systemPrompt.section({ name: 'offline-bad-variable', order: 200, text: '{{undefined_fixture_variable}}' });
      await assert.rejects(ctx.systemPrompt.assemble({ session }), /unknown prompt variable/);
      passed++;
      console.log(JSON.stringify({ complete, suppressed, guarded, firstAndFollowingAdmissions: true, unchangedStepsIdle: true, compactionRetry: true, strictErrorsPreserved: true, passed: true }));
    } finally { await ctx.fiber.dispose(); }
  }
  const { ToolExecutionPipeline } = await import(pathToFileURL(pipelineEntry).href);
  const method = ToolExecutionPipeline.prototype.serviceAsk;
  const execution = { name: 'offline_tool', agent: {}, callId: 'offline', signal: new AbortController().signal };
  assert.equal((await method.call({ ctx: { get: () => undefined } }, execution, {})).decision.kind, 'allow');
  for (const outcome of ['allowed-once', 'unavailable', 'rejected', 'cancelled']) {
    const result = await method.call({ ctx: { get: () => ({ request: async () => outcome }) } }, execution, {});
    assert.equal(result.decision.kind, outcome === 'rejected' || outcome === 'cancelled' ? 'deny' : 'allow');
    assert.equal(result.approvalCancelled, outcome === 'cancelled');
  }
  console.log(JSON.stringify({ cases: passed, realRuntimePipelineCases: 5, node: process.version, electron: process.versions.electron, hostVersion: manifest.version, hostBuild: manifest.dshBuildCommit, systemPromptSha256: createHash('sha256').update(original).digest('hex'), installedFilesChanged: false, authenticatedModelCalls: 0 }));
} finally { hook.deregister(); }
