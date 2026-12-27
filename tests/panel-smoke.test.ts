/**
 * 面板冒烟:用最小假 DOM 与假 ctx 真挂载四块面板。
 *
 * 这里不追求像素级正确,只保证渲染路径不抛错、按预期调用数据面方法、
 * 且面板只通过 ctx 原语操作 DOM(假 DOM 只有这些原语需要的成员)。
 */
import { describe, expect, it, vi } from 'vitest';
import bundle from '../webui/client.js';

type AnyEl = any;

class FakeEl {
  isConnected = true;
  tag: string;
  children: FakeEl[] = [];
  textContent = '';
  className = '';
  style: Record<string, string> = {};
  classList = { add() {}, remove() {}, toggle() {} };
  value = '';
  checked = false;
  disabled = false;
  constructor(tag = 'div') {
    this.tag = tag;
  }
  append(...nodes: AnyEl[]): void {
    for (const node of nodes) this.children.push(node instanceof FakeEl ? node : new FakeEl('#text'));
  }
  appendChild(node: FakeEl): FakeEl {
    this.children.push(node);
    return node;
  }
  replaceChildren(...nodes: AnyEl[]): void {
    this.children = nodes.map((n) => (n instanceof FakeEl ? n : new FakeEl('#text')));
  }
  click?: () => unknown;
  addEventListener(event: string, listener: () => unknown): void {
    if (event === 'click') this.click = listener;
  }
  prepend(node: FakeEl): void { this.children.unshift(node); }
  get lastChild(): FakeEl | undefined {
    return this.children[this.children.length - 1];
  }
}

function fakeUi(): AnyEl {
  const mk = (tag = 'div') => new FakeEl(tag);
  return {
    h: (tag: string) => mk(tag),
    esc: (s: unknown) => String(s),
    sheet: () => ({ el: mk(), body: mk(), note: mk(), desc: null }),
    foldSheet: () => ({ el: mk(), body: mk(), note: mk(), desc: null }),
    rowbar: () => mk(),
    section: () => mk(),
    actions: () => mk(),
    button: (label: string) => {
      const b = mk('button');
      b.textContent = label;
      return b;
    },
    copyButton: () => mk(),
    pill: () => mk(),
    chip: () => mk(),
    msgline: () => mk(),
    placeholder: () => mk(),
    input: (o?: { value?: string }) => {
      const e = mk('input');
      e.value = o?.value ?? '';
      return e;
    },
    select: (o?: { value?: string; options?: AnyEl[] }) => {
      const e = mk('select');
      const first = o?.options?.[0];
      e.value = o?.value ?? (typeof first === 'string' ? first : first?.value ?? '');
      return e;
    },
    textarea: (o?: { value?: string }) => {
      const e = mk('textarea');
      e.value = o?.value ?? '';
      return e;
    },
    promptInput: () => ({ el: mk(), focus() {}, setDisabled() {}, setPlaceholder() {}, restore() {} }),
    checkbox: (_label: string, o?: { checked?: boolean }) => {
      const el = mk('label');
      const input = mk('input');
      input.checked = !!o?.checked;
      return {
        el,
        input,
        get checked() {
          return input.checked;
        },
        setChecked(v: boolean) {
          input.checked = v;
        },
      };
    },
    field: (_label: string, control: FakeEl) => {
      const e = mk('label');
      e.append(control);
      return e;
    },
    segmented: (items: AnyEl[], o?: { value?: string }) => {
      const el = mk();
      let value = o?.value ?? '';
      return {
        el,
        get value() {
          return value;
        },
        setValue(v: string) {
          value = v;
        },
      };
    },
    table: () => {
      const el = mk('div');
      const body = mk('tbody');
      return {
        el,
        body,
        addRow(cells: AnyEl[]) {
          const row = mk('tr');
          for (const cell of cells) row.append(cell instanceof FakeEl ? cell : mk('td'));
          body.appendChild(row);
          return row;
        },
        clear() {},
      };
    },
    kv: () => mk('table'),
    log: () => {
      const el = mk();
      return { el, append: () => mk(), clear() {}, count: 0, stuck: true, scrollToEnd() {} };
    },
    stat: () => mk(),
    statgrid: () => mk(),
    progress: () => ({ el: mk(), value: 0, max: 1, setValue() {}, setLabel() {} }),
    toast: () => ({ dispose() {} }),
    confirm: async () => false,
    drawer: () => ({ dispose() {} }),
    lightbox: () => ({ dispose() {} }),
    busy: () => ({ dispose() {} }),
    disable: () => ({ dispose() {} }),
    fmt: {
      count: (n: unknown) => String(n),
      bytes: (n: unknown) => String(n),
      percent: (n: unknown) => String(n),
      clock: (n: unknown) => String(n),
      money: (n: unknown) => String(n),
      duration: (n: unknown) => String(n),
    },
  };
}

function fakeCtx(responses: Record<string, unknown>): { ctx: AnyEl; root: FakeEl; calls: Array<{ method: string; args: unknown[] }> } {
  const root = new FakeEl();
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const ctx = {
    pageId: 'world:project-hub',
    panelId: 'overview',
    language: 'zh',
    root,
    signal: new AbortController().signal,
    invoke: async (method: string, args: unknown[] = []) => {
      calls.push({ method, args });
      if (!(method in responses)) throw new Error(`unexpected invoke: ${method}`);
      const value = responses[method];
      return typeof value === 'function' ? (value as (...a: unknown[]) => unknown)(...args) : value;
    },
    invokeBinary: async () => new Blob(['']),
    pickPath: async () => null,
    setConfig: async () => 'ok',
    stream: () => ({ send() {}, open: false, dispose() {} }),
    interval: () => ({ dispose() {} }),
    timeout: () => ({ dispose() {} }),
    frame: () => ({ dispose() {} }),
    own: (d: unknown) => d,
    memo: { get: (_k: string, fallback: unknown) => fallback, set() {} },
    guardLeave: () => ({ dispose() {} }),
    scope: {},
    mountSlot: async () => ({ dispose() {} }),
    ui: fakeUi(),
    refresh: async () => {},
  };
  return { ctx, root, calls };
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i += 1) await new Promise((r) => setTimeout(r, 0));
};

const textOf = (el: FakeEl): string => el.textContent + el.children.map(textOf).join('');
const byClass = (el: FakeEl, cls: string): FakeEl | undefined => {
  if (String(el.className).split(/\s+/).includes(cls)) return el;
  for (const child of el.children) {
    const hit = byClass(child, cls);
    if (hit) return hit;
  }
  return undefined;
};
const buttonsOf = (el: FakeEl): FakeEl[] => [
  ...(el.tag === 'button' ? [el] : []),
  ...el.children.flatMap(buttonsOf),
];
const inputValues = (el: FakeEl): string[] => [
  ...(el.tag === 'input' ? [el.value] : []),
  ...el.children.flatMap(inputValues),
];

const NOW = '2026-01-01T00:00:00.000Z';

const project = {
  id: 'p_1234abcd',
  name: '演示项目',
  summary: '摘要',
  status: 'active',
  rootDir: 'C:/tmp/demo',
  tags: [],
  revision: 3,
  createdAt: NOW,
  updatedAt: NOW,
  steps: [{ id: 's_1', title: '第一步', status: 'doing', order: 0, createdAt: NOW, updatedAt: NOW }],
  todos: [
    { id: 't_1', title: '任务一', status: 'todo', priority: 'high', stepId: 's_1', source: 'ai', createdAt: NOW, updatedAt: NOW },
    { id: 't_2', title: '任务二', status: 'done', priority: 'normal', source: 'ai', createdAt: NOW, updatedAt: NOW, doneAt: NOW },
  ],
  proposals: [{ id: 'r_1', title: '提案一', body: '正文', status: 'review', decisions: [], createdAt: NOW, updatedAt: NOW }],
  docs: [{ path: 'docs/a.md', tracked: true, lastHash: 'h', size: 10 }],
};

const summary = {
  id: project.id,
  name: project.name,
  summary: project.summary,
  status: project.status,
  rootDir: project.rootDir,
  tags: [],
  revision: 3,
  updatedAt: NOW,
  counts: { steps: 1, todos: 2, todosOpen: 1, todosDone: 1, proposals: 1, docs: 1 },
};

const config = {
  docWatchEnabled: true,
  docWatchIntervalSec: 30,
  maxFileBytes: 262144,
  maxWritesPerMinute: 20,
  allowOverwrite: true,
  allowSoftDelete: true,
  harnessRequireApproval: true,
  harnessTimeoutMs: 120000,
  harnessMaxOutputBytes: 262144,
  auditRetentionDays: 30,
};

describe('面板渲染冒烟', () => {
  it('overview:空状态显示引导,并调用 state', async () => {
    const f = fakeCtx({
      state: { managedDirs: [], projects: [], harnesses: [], pending: [] },
    });
    bundle.panels.overview.mount(f.ctx);
    await flush();
    expect(f.calls.some((c) => c.method === 'state')).toBe(true);
    expect(f.root.children.length).toBeGreaterThan(0);
  });

  it('overview:有项目时渲染列表与新建表单', async () => {
    const f = fakeCtx({
      state: { managedDirs: ['C:/work'], projects: [summary], harnesses: [], pending: [] },
    });
    bundle.panels.overview.mount(f.ctx);
    await flush();
    expect(f.root.children.length).toBeGreaterThan(0);
  });

  it('project:选中项目后渲染全部区块', async () => {
    const f = fakeCtx({ list: [summary], get: project });
    bundle.panels.project.mount(f.ctx);
    await flush();
    expect(f.calls.some((c) => c.method === 'list')).toBe(true);
    expect(f.calls.some((c) => c.method === 'get' && c.args[0] === project.id)).toBe(true);
    expect(f.root.children.length).toBeGreaterThan(0);
  });

  it('project:没有项目时给空态', async () => {
    const f = fakeCtx({ list: [] });
    bundle.panels.project.mount(f.ctx);
    await flush();
    expect(f.calls.some((c) => c.method === 'list')).toBe(true);
  });

  it.each([
    ['approved', '终稿'],
    ['draft', '并行提案'],
    ['review', '并行提案'],
  ])('project:修订链保留并行提案的优先级 (%s)', async (status, expected) => {
    const proposal = project.proposals[0];
    const proposals = [
      { ...proposal, status: 'rejected' },
      { ...proposal, id: 'other', title: '并行提案', status },
      { ...proposal, id: 'rev', revisionOf: proposal.id, title: '修订稿', status: 'rejected' },
      { ...proposal, id: 'final', revisionOf: 'rev', title: '终稿', status: 'approved' },
    ];
    const f = fakeCtx({ list: [summary], get: { ...project, proposals } });
    bundle.panels.project.mount(f.ctx);
    await flush();
    const titles = (el: FakeEl): string[] => el.className === 'ph-decision__title'
      ? [el.textContent] : el.children.flatMap(titles);
    expect(titles(f.root)).toEqual([expected]);
  });

  it('project:多份直接修订沿最后追加的分支，旧稿与修订稿可双向打开', async () => {
    const proposal = project.proposals[0];
    const proposals = [
      { ...proposal, id: 'r_orig', title: '原稿', status: 'rejected' },
      { ...proposal, id: 'r_a', revisionOf: 'r_orig', title: '修订甲', status: 'rejected' },
      { ...proposal, id: 'r_b', revisionOf: 'r_orig', title: '修订乙', status: 'rejected' },
    ];
    const f = fakeCtx({ list: [summary], get: { ...project, proposals } });
    const drawers = new Array<FakeEl>();
    f.ctx.ui.drawer = (_title: string, wrapper: FakeEl) => { drawers.push(wrapper); return { dispose() {} }; };
    bundle.panels.project.mount(f.ctx);
    await flush();
    const decision = byClass(f.root, 'ph-decision')!;
    expect(byClass(decision, 'ph-decision__title')?.textContent).toBe('修订乙');

    const open = buttonsOf(decision).find((b) => textOf(b) === '打开');
    expect(open?.click).toBeDefined();
    await open!.click!();
    const latest = drawers[drawers.length - 1]!;
    expect(textOf(latest)).toContain('修订自提案:r_orig');
    expect(textOf(latest)).not.toContain('已有修订稿');

    const toOrigin = buttonsOf(latest).find((b) => textOf(b) === '查看旧稿');
    expect(toOrigin?.click).toBeDefined();
    await toOrigin!.click!();
    const origin = drawers[drawers.length - 1]!;
    expect(origin).not.toBe(latest);
    expect(inputValues(origin)).toContain('原稿');
    expect(textOf(origin)).toContain('已有修订稿:r_a');
    expect(textOf(origin)).toContain('已有修订稿:r_b');

    const toRevisions = buttonsOf(origin).filter((b) => textOf(b) === '查看修订稿');
    expect(toRevisions).toHaveLength(2);
    await toRevisions[0]!.click!();
    const revA = drawers[drawers.length - 1]!;
    expect(revA).not.toBe(origin);
    expect(inputValues(revA)).toContain('修订甲');
    expect(textOf(revA)).toContain('修订自提案:r_orig');
  });

  it('delegate:空列表接收首个请求，空闲时不重复渲染，离开后停止刷新', async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    try {
      const pending: unknown[] = [];
      const f = fakeCtx({ state: () => ({ pending: [...pending], runs: [] }) });
      f.ctx.signal = controller.signal;
      bundle.panels.delegate.mount(f.ctx);
      await vi.advanceTimersByTimeAsync(0);
      const panel = f.root.children[0];
      const first = panel.children[0];
      await vi.advanceTimersByTimeAsync(5000);
      expect(panel.children[0]).toBe(first);
      pending.push({ id: 'h_new', harnessId: 'echo', status: 'pending-approval', prompt: '校对字幕', createdAt: NOW });
      await vi.advanceTimersByTimeAsync(5000);
      expect(panel.children.some((node) => node.className === 'ph-pending')).toBe(true);
      const count = f.calls.length;
      await vi.advanceTimersByTimeAsync(2000);
      expect(f.calls).toHaveLength(count + 1);
      controller.abort();
      await vi.advanceTimersByTimeAsync(10000);
      expect(f.calls).toHaveLength(count + 1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('delegate:首次状态加载失败后按空闲间隔重试，恢复后渲染', async () => {
    vi.useFakeTimers();
    try {
      let fail = true;
      const f = fakeCtx({
        state: () => {
          if (fail) throw new Error('offline');
          return { pending: [], runs: [] };
        },
      });
      bundle.panels.delegate.mount(f.ctx);
      await vi.advanceTimersByTimeAsync(0);
      expect(f.calls).toHaveLength(1);
      expect(f.root.children).toHaveLength(2);
      fail = false;
      await vi.advanceTimersByTimeAsync(5000);
      expect(f.calls).toHaveLength(2);
      const panel = byClass(f.root, 'ph-panel');
      expect(panel?.children.length).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('delegate:面板离开 DOM 后停止刷新', async () => {
    vi.useFakeTimers();
    try {
      const pending = [{ id: 'h_1', harnessId: 'echo', status: 'pending-approval', prompt: '校对字幕', createdAt: NOW }];
      const f = fakeCtx({ state: { pending, runs: [] } });
      bundle.panels.delegate.mount(f.ctx);
      await vi.advanceTimersByTimeAsync(0);
      const count = f.calls.length;
      f.root.isConnected = false;
      await vi.advanceTimersByTimeAsync(10000);
      expect(f.calls).toHaveLength(count);
    } finally {
      vi.useRealTimers();
    }
  });

  it('delegate:渲染待审批、白名单与运行历史', async () => {
    const f = fakeCtx({
      state: {
        harnesses: [{ id: 'echo', label: 'Echo', command: 'node', args: [], cwd: 'project', timeoutMs: 0, maxOutputBytes: 0, envAllow: [], stdinPrompt: true }],
        pending: [
          { id: 'h_1', harnessId: 'echo', channel: 'cli', status: 'pending-approval', prompt: '帮我检查一下', createdAt: NOW, requestedBy: 'ai' },
        ],
        runs: [{ id: 'h_1', harnessId: 'echo', channel: 'cli', status: 'succeeded', createdAt: NOW, requestedBy: 'ai', outputTail: 'ok' }],
      },
    });
    f.root.isConnected = false;
    bundle.panels.delegate.mount(f.ctx);
    await flush();
    expect(f.calls.some((c) => c.method === 'state')).toBe(true);
    expect(f.root.children.length).toBeGreaterThan(0);
  });

  it.each([
    ['打开回收站', '清空回收站', 'purgeTrash'],
    ['打开回收站', '恢复', 'restoreTrash'],
    ['查看备份', '恢复', 'restoreBackup'],
  ])('settings: %s → %s 失败也关闭旧列表并重新加载', async (open, action, method) => {
    const item = { id: 'e1', originalPath: 'a.md', ts: NOW };
    const f = fakeCtx({
      state: { config, backups: [item], trash: [item] },
      [method]: () => { throw new Error('partial'); },
    });
    const buttons = new Array<FakeEl>();
    const make = f.ctx.ui.h;
    f.ctx.ui.h = (tag: string) => {
      const el = make(tag);
      if (tag === 'button') buttons.push(el);
      return el;
    };
    const dispose = vi.fn();
    f.ctx.ui.drawer = () => ({ dispose });
    f.ctx.ui.confirm = async () => true;
    const press = async (label: string) => {
      const b = buttons.find((el) => el.textContent === label);
      expect(b?.click).toBeDefined();
      await b!.click!();
      await flush();
    };
    bundle.panels.settings.mount(f.ctx);
    await flush();
    await press(open);
    await press(action);
    expect(f.calls.some((c) => c.method === method)).toBe(true);
    expect(dispose).toHaveBeenCalledOnce();
    expect(f.calls.filter((c) => c.method === 'state')).toHaveLength(2);
  });

  it('settings:渲染目录、白名单、安全参数与数据区', async () => {
    const f = fakeCtx({
      state: {
        managedDirs: ['C:/work'],
        projects: [summary],
        harnesses: [],
        config,
        backups: [{ id: 'b_1', projectId: project.id, originalPath: 'C:/work/a.md', backupPath: 'x', ts: NOW }],
        trash: [{ id: 't_1', projectId: project.id, originalPath: 'C:/work/b.md', trashedPath: 'y', ts: NOW, reason: 'doc-delete' }],
      },
    });
    bundle.panels.settings.mount(f.ctx);
    await flush();
    expect(f.calls.some((c) => c.method === 'state')).toBe(true);
    expect(f.root.children.length).toBeGreaterThan(0);
  });
});
