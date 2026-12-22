import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');

// 画面間のイベント連携をNodeで検査する。レイアウトやブラウザ固有の動作は扱わない。
function createNode() {
  const listeners = new Map();
  const attributes = new Map();
  return {
    value: '', textContent: '', children: [], dataset: {},
    classList: { add() {}, remove() {}, toggle() {} },
    querySelectorAll: () => [],
    focus() {},
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren(...nodes) { this.children = nodes; },
    getAttribute(name) { return attributes.get(name); },
    setAttribute(name, value) { attributes.set(name, value); },
    removeAttribute(name) { attributes.delete(name); },
    addEventListener(type, handler) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(handler);
    },
    async dispatch(type) {
      const handlers = listeners.get(type);
      if (!handlers) throw new Error(`${this.id} に ${type} の登録がありません`);
      for (const handler of handlers) await handler({ target: this, currentTarget: this });
    },
    click() { return this.dispatch('click'); },
  };
}

export function installDocument(t) {
  const nodes = new Map();
  for (const [, id] of html.matchAll(/\bid="([^"]+)"/g)) {
    nodes.set(id, { ...createNode(), id });
  }
  const el = (id) => nodes.get(id);
  globalThis.document = Object.assign(createNode(), {
    createElement: createNode,
    createDocumentFragment: createNode,
    getElementById: el,
  });
  t.after(() => { delete globalThis.document; });
  return el;
}
