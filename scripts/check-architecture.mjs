import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from '@babel/parser';

export function sourceDependencies(source, onAny) {
  const tree = parse(source, { sourceType: 'module', plugins: ['typescript', 'jsx'] });
  const dependencies = tree.program.body.flatMap((node) => {
    if (!['ImportDeclaration', 'ExportNamedDeclaration', 'ExportAllDeclaration'].includes(node.type) || !node.source)
      return [];
    const typeOnly =
      node.importKind === 'type' ||
      node.exportKind === 'type' ||
      (!!node.specifiers?.length && node.specifiers.every((s) => s.importKind === 'type' || s.exportKind === 'type'));
    return [{ path: node.source.value, typeOnly, line: node.loc.start.line }];
  });
  function collect(node) {
    if (!node?.type) return;
    if (node.type === 'TSAnyKeyword') onAny?.(node.loc.start.line);
    if (node.type === 'ImportExpression' || node.type === 'TSImportType') {
      const source = node.source ?? node.argument;
      if (source?.type === 'StringLiteral')
        dependencies.push({ path: source.value, typeOnly: node.type === 'TSImportType', line: node.loc.start.line });
    }
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) child.forEach(collect);
      else if (child?.type) collect(child);
    }
  }
  collect(tree.program);
  return dependencies;
}

export function dependencyCycles(graph) {
  const visited = new Set(),
    active = new Set(),
    stack = [],
    cycles = [];
  function visit(file) {
    if (active.has(file)) {
      cycles.push([...stack.slice(stack.indexOf(file)), file]);
      return;
    }
    if (visited.has(file)) return;
    visited.add(file);
    active.add(file);
    stack.push(file);
    for (const next of graph.get(file) ?? []) visit(next);
    stack.pop();
    active.delete(file);
  }
  for (const file of graph.keys()) visit(file);
  return cycles;
}

export function boundaryViolation(file, target, typeOnly) {
  if (
    file.startsWith('app/shared/') &&
    (target.startsWith('app/server/') ||
      target.startsWith('app/client/') ||
      target.startsWith('app/ui/') ||
      target.startsWith('knowledge/src/'))
  )
    return '共享数据契约不能依赖业务实现';
  if (
    (file.startsWith('app/client/') || file.startsWith('app/ui/')) &&
    (target.startsWith('app/server/') || target.startsWith('knowledge/src/'))
  )
    return '前端不能引用服务实现，跨端类型放入 app/shared';
  if (file.startsWith('app/ui/') && target.startsWith('app/client/')) return '共享界面不能反向依赖正式站适配器';
  if (file.startsWith('app/server/work-tasks/') && target === 'app/server/work-tasks.ts')
    return '任务内部模块不能回调总入口';
  if (file.startsWith('knowledge/src/workspace/') && target === 'knowledge/src/workspace.ts')
    return '知识库内部模块不能回调总入口';
  if (
    target.startsWith('app/server/work-tasks/') &&
    !file.startsWith('app/server/work-tasks/') &&
    file !== 'app/server/work-tasks.ts'
  )
    return '任务服务内部文件只能通过公共入口使用';
  if (
    target.startsWith('knowledge/src/workspace/') &&
    !file.startsWith('knowledge/src/workspace/') &&
    file !== 'knowledge/src/workspace.ts'
  )
    return '知识工作区内部文件只能通过公共入口使用';
  if (
    file.startsWith('app/server/') &&
    target.startsWith('knowledge/src/') &&
    !['knowledge/src/workspace-tools.ts', 'knowledge/src/catalog-tools.ts'].includes(target)
  )
    return '主站只可依赖知识服务的工具契约';
  if (file.startsWith('knowledge/src/') && target.startsWith('app/') && !target.startsWith('app/shared/'))
    return '知识服务只可引用主站共享契约';
  return null;
}

export function checkArchitecture(root = process.cwd()) {
  const files = [];
  function collect(dir) {
    for (const item of readdirSync(resolve(root, dir), { withFileTypes: true })) {
      const file = dir + '/' + item.name;
      if (item.isDirectory()) collect(file);
      else if (/\.(?:ts|tsx|js|jsx)$/.test(file)) files.push(file);
    }
  }
  for (const dir of ['app', 'knowledge/src', 'prototypes/frontend/src'])
    if (existsSync(resolve(root, dir))) collect(dir);
  const known = new Set(files),
    graph = new Map(),
    allImports = new Map(),
    errors = [];
  for (const file of files) {
    const edges = [],
      all = [];
    for (const dependency of sourceDependencies(readFileSync(resolve(root, file), 'utf8'), (line) => {
      if (!file.startsWith('prototypes/')) errors.push(file + ':' + line + ' 请使用明确的数据类型或在边界校验 unknown');
    })) {
      if (!dependency.path.startsWith('.')) continue;
      const base = posix.normalize(posix.join(posix.dirname(file), dependency.path));
      const target = [base, ...['.ts', '.tsx', '.js', '.jsx', '/index.ts', '/index.tsx'].map((ext) => base + ext)].find(
        (candidate) => known.has(candidate),
      );
      if (!target) continue;
      const violation = boundaryViolation(file, target, dependency.typeOnly);
      if (violation) errors.push(`${file}:${dependency.line} → ${target}：${violation}`);
      all.push(target);
      if (!dependency.typeOnly) edges.push(target);
    }
    graph.set(file, edges);
    allImports.set(file, all);
  }
  // A browser entry may reach server code through otherwise permitted shared rules.
  const browserFiles = new Set(files.filter((file) => file.startsWith('app/client/') || file.startsWith('app/ui/')));
  for (const file of browserFiles) {
    for (const target of graph.get(file) ?? []) {
      if (target.startsWith('app/server/') || target.startsWith('knowledge/src/')) {
        errors.push(file + ' → ' + target + '：前端间接依赖服务端实现');
      } else browserFiles.add(target);
    }
  }
  for (const cycle of dependencyCycles(graph)) errors.push('循环依赖：' + cycle.join(' → '));
  if (!errors.length)
    for (const cycle of dependencyCycles(allImports)) errors.push('含类型的循环依赖：' + cycle.join(' → '));
  return { files: files.length, errors };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = checkArchitecture();
  if (result.errors.length) {
    console.error(result.errors.join('\n'));
    process.exitCode = 1;
  } else
    console.log(`Architecture boundaries passed (${result.files} source files, no runtime or type import cycles).`);
}
