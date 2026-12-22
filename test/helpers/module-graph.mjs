import { readFile } from 'node:fs/promises';

const IMPORT_PATTERN = /(?:^|\n)\s*(?:import(?:\s+[^;]*?\s+from)?|export\s+[^;]*?\s+from)\s*['"](\.{1,2}\/[^'"]+)['"]/g;

export function importedModulePaths(source, importer, rootUrl) {
  const importerUrl = new URL(importer, rootUrl);
  return [...source.matchAll(IMPORT_PATTERN)].map((match) => {
    const resolved = new URL(match[1], importerUrl);
    if (!resolved.href.startsWith(rootUrl.href)) {
      throw new Error(`${importer} がプロジェクト外を参照しています: ${match[1]}`);
    }
    return decodeURIComponent(resolved.href.slice(rootUrl.href.length));
  });
}

export async function collectModuleGraph(entry, rootUrl = new URL('../../', import.meta.url)) {
  const graph = new Map();
  const queue = [entry];
  while (queue.length > 0) {
    const path = queue.shift();
    if (graph.has(path)) continue;
    const source = await readFile(new URL(path, rootUrl), 'utf8');
    const imports = importedModulePaths(source, path, rootUrl);
    graph.set(path, imports);
    queue.push(...imports);
  }
  return graph;
}

export function findCycles(graph) {
  const cycles = [];
  const visited = new Set();
  const active = [];
  const activeSet = new Set();

  function visit(path) {
    if (activeSet.has(path)) {
      const start = active.indexOf(path);
      cycles.push([...active.slice(start), path]);
      return;
    }
    if (visited.has(path)) return;
    visited.add(path);
    active.push(path);
    activeSet.add(path);
    for (const dependency of graph.get(path) ?? []) visit(dependency);
    active.pop();
    activeSet.delete(path);
  }

  for (const path of graph.keys()) visit(path);
  return cycles;
}

export function moduleLayer(path) {
  if (path === 'app.mjs') return 'app';
  if (path.startsWith('views/')) return 'views';
  if (path.startsWith('ui/')) return 'ui';
  if (path.startsWith('lib/')) return 'lib';
  return null;
}

export function dependencyViolations(graph) {
  const allowed = {
    app: new Set(['views', 'ui', 'lib']),
    views: new Set(['views', 'ui', 'lib']),
    ui: new Set(['ui', 'lib']),
    lib: new Set(['lib']),
  };
  const violations = [];
  for (const [path, dependencies] of graph) {
    const sourceLayer = moduleLayer(path);
    if (!sourceLayer) {
      violations.push(`${path}: 配置先は app.mjs、views/、ui/、lib/ のいずれかにしてください`);
      continue;
    }
    for (const dependency of dependencies) {
      const dependencyLayer = moduleLayer(dependency);
      if (!dependencyLayer) {
        violations.push(`${path} -> ${dependency}: 依存先の配置を判定できません`);
      } else if (!allowed[sourceLayer].has(dependencyLayer)) {
        violations.push(`${path} -> ${dependency}: ${sourceLayer} から ${dependencyLayer} への依存は禁止です`);
      }
    }
  }
  return violations;
}
