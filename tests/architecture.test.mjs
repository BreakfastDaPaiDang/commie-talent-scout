import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sourceDependencies,
  dependencyCycles,
  boundaryViolation,
  checkArchitecture,
} from '../scripts/check-architecture.mjs';

test('dependency checks distinguish type-only imports and reexports from runtime dependencies', () => {
  const dependencies = sourceDependencies(
    `import type {A} from './types'; import {type B} from './other'; export type {C} from './contract'; export {Button} from './button'; import './style.css';`,
  );
  assert.deepEqual(
    dependencies.map((d) => [d.path, d.typeOnly]),
    [
      ['./types', true],
      ['./other', true],
      ['./contract', true],
      ['./button', false],
      ['./style.css', false],
    ],
  );
});

test('shared dependencies are allowed while an actual return path is reported', () => {
  const graph = new Map([
    ['page', ['modal', 'share']],
    ['share', ['modal']],
    ['modal', ['button']],
    ['button', []],
  ]);
  assert.deepEqual(dependencyCycles(graph), []);
  graph.set('button', ['page']);
  assert.ok(dependencyCycles(graph).some((cycle) => cycle[0] === 'page' && cycle.at(-1) === 'page'));
});

test('browser and shared contracts cannot acquire implementation dependencies, and internal services cannot call their facade', () => {
  assert.ok(boundaryViolation('app/client/Tasks.tsx', 'app/server/work-tasks.ts', false));
  assert.ok(boundaryViolation('app/shared/tasks.ts', 'app/server/work-tasks.ts', true));
  assert.ok(boundaryViolation('app/server/work-tasks/queries.ts', 'app/server/work-tasks.ts', true));
  assert.ok(boundaryViolation('app/ui/Modal.tsx', 'app/client/api.ts', false));
  assert.equal(boundaryViolation('app/client/Tasks.tsx', 'app/shared/work-tasks.ts', true), null);
});

test('lazy imports and inline type references are subject to the same boundaries', () => {
  const deps = sourceDependencies("const lazy=()=>import('../server/code'); type Alias=import('./contract').Item;");
  assert.deepEqual(
    deps.map((d) => [d.path, d.typeOnly]),
    [
      ['../server/code', false],
      ['./contract', true],
    ],
  );
  assert.ok(boundaryViolation('app/ui/Read.tsx', 'app/server/reading.ts', true));
  assert.ok(boundaryViolation('app/server/other.ts', 'app/server/work-tasks/references.ts', false));
  assert.ok(boundaryViolation('knowledge/src/workspace-http.ts', 'knowledge/src/workspace/inputs.ts', true));
  assert.equal(boundaryViolation('knowledge/src/workspace.ts', 'knowledge/src/workspace/inputs.ts', true), null);
  assert.ok(boundaryViolation('app/server/index.ts', 'knowledge/src/service.ts', false));
});

test('the explicit any check ignores string literals and comments', () => {
  const lines = [];
  sourceDependencies("const example='any'; // any\nfunction parse(input:any) {return input;}", (line) =>
    lines.push(line),
  );
  assert.deepEqual(lines, [2]);
});

test('browser cannot import server code indirectly via shared rules', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'cts-architecture-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const dir of ['app/client', 'app/rules', 'app/server']) mkdirSync(join(root, dir), { recursive: true });
  writeFileSync(join(root, 'app/client/main.ts'), "import('../rules/feature');");
  writeFileSync(join(root, 'app/rules/feature.ts'), "import '../server/command.ts';");
  writeFileSync(join(root, 'app/server/command.ts'), 'export const run=()=>{};');
  assert.match(checkArchitecture(root).errors.join('\n'), /app\/rules\/feature\.ts.*app\/server\/command\.ts/);
});
