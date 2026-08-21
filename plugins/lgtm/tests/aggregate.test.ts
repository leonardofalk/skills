import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os'; import { join } from 'node:path';
import test from 'node:test';
import { AggregateError, buildAggregate, type AggregateInput } from '../scripts/aggregate.ts';
import { fingerprint, legacyFingerprint, marker } from '../scripts/lib/fingerprint.ts';
import type { AgentResult, Criterion, Finding, Severity } from '../scripts/lib/types.ts';
const finding=(criterion:Criterion,severity:Severity,overrides:Partial<Finding>={}):Finding=>({criterion,severity,path:'src/example.ts',line:1,side:'RIGHT',message:`${severity} finding in ${criterion}`,...overrides});
const agentResult=(criterion:Criterion,findings:Finding[]):AgentResult=>({criterion,findings,questions:[]});
const input=(overrides:Partial<AggregateInput>={}):AggregateInput=>({locale:'pt-BR',results:[],existingComments:[],unverifiedCount:0,...overrides});

test('keeps the five fixed criterion scores, deductions, weighted total, and verdict rules', () => {
  const output=buildAggregate(input({locale:'en-US',results:[agentResult('spec',[finding('spec','medium')])]}));
  assert.equal(output.locale, 'en-US');
  assert.deepEqual(output.perCriterion,{spec:92,security:100,quality:100,patterns:100,performance:100});
  assert.deepEqual([output.total,output.verdict],[95.6,'APPROVE']);
});
test('blocks approval when unverifiedCount is nonzero even with a perfect score', () => {
  const output=buildAggregate(input({unverifiedCount:1}));
  assert.deepEqual([output.total,output.verdict,output.unverified],[100,'COMMENT',1]);
});
test('sends critical, high, medium, and low survivors to toPost with no overflow', () => {
  const findings=(['low','critical','medium','high'] as Severity[]).map(severity=>finding('spec',severity,{message:severity}));
  const output=buildAggregate(input({results:[agentResult('spec',findings)]}));
  assert.deepEqual([output.toPost.map(x=>x.severity),output.overflow],[['critical','high','medium','low'],[]]);
});
test('does not cap findings and preserves relative order within one severity', () => {
  const findings=Array.from({length:30},(_,i)=>finding('quality','low',{path:`src/file-${i}.ts`,message:`finding ${i}`}));
  const output=buildAggregate(input({results:[agentResult('quality',findings)]}));
  assert.deepEqual([output.toPost.length,output.toPost[0]?.message,output.toPost[29]?.message],[30,'finding 0','finding 29']);
});
test('scores before suppression, suppresses only the same locale, and resolves stale v1 markers', () => {
  const open=finding('spec','high'),same=buildAggregate(input({results:[agentResult('spec',[open])],existingComments:[marker('pt-BR',fingerprint('pt-BR',open))]}));
  assert.deepEqual([same.perCriterion.spec,same.verdict,same.toPost,same.toResolve],[75,'COMMENT',[],[]]);
  assert.deepEqual(buildAggregate(input({results:[agentResult('spec',[open])],existingComments:[marker('en-US',fingerprint('en-US',open))]})).toPost,[open]);
  const fixed=finding('security','critical',{path:'src/fixed.ts'}),old=legacyFingerprint(fixed);
  assert.deepEqual(buildAggregate(input({existingComments:[marker(old)]})).toResolve,[old]);
});
test('throws AggregateError for malformed runtime input', () => {
  for(const bad of [{results:'bad'},{existingComments:'bad'},{unverifiedCount:-1},{locale:'fr-FR'}])
    assert.throws(()=>buildAggregate(input(bad as Partial<AggregateInput>)),AggregateError);
});
const cli = new URL('../scripts/aggregate.ts', import.meta.url).pathname;
test('CLI prints a serialized AggregateOutput', () => {
  const path=join(mkdtempSync(join(tmpdir(),'lgtm-aggregate-')),'input.json');
  writeFileSync(path,JSON.stringify(input({results:[agentResult('spec',[finding('spec','medium')])]})));
  const parsed=JSON.parse(execFileSync(process.execPath,[cli,path],{encoding:'utf8'}));
  assert.deepEqual([parsed.locale,parsed.total],['pt-BR',95.6]);
});
test('CLI exits 2 on usage errors', () => {
  assert.throws(()=>execFileSync(process.execPath,[cli],{encoding:'utf8',stdio:'pipe'}),(e:unknown)=>(e as {status:number}).status===2);
});
