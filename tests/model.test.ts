import { describe, expect, it } from 'vitest';
import { MAIN_DIR_ID, ModelError, parseProject, summarize } from '../src/core/model.ts';

const NOW = '2026-01-01T00:00:00.000Z';

function raw(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'p_1234abcd',
    name: '演示项目',
    summary: '摘要',
    status: 'active',
    rootDir: 'C:/work/demo',
    tags: [],
    revision: 3,
    createdAt: NOW,
    updatedAt: NOW,
    steps: [],
    todos: [],
    proposals: [],
    docs: [],
    ...overrides,
  };
}

describe('Project 目录表', () => {
  it('缺 directories 时默认一个主目录', () => {
    const project = parseProject(raw());
    expect(project.directories).toEqual([{ id: 'main', path: 'C:/work/demo' }]);
    expect(project.directories[0]!.path).toBe(project.rootDir);
  });

  it('rootDir 不在目录表时补一个主目录并放第一位', () => {
    const project = parseProject(raw({ directories: [{ id: 'd_docs', path: 'C:/work/docs' }] }));
    expect(project.directories).toHaveLength(2);
    expect(project.directories[0]).toEqual({ id: 'main', path: 'C:/work/demo' });
    expect(project.directories[1]).toEqual({ id: 'd_docs', path: 'C:/work/docs' });
  });

  it('rootDir 在目录表中间时移到第一位(主目录恒为 directories[0])', () => {
    const project = parseProject(
      raw({
        directories: [
          { id: 'd_a', path: 'C:/work/a' },
          { id: 'main', path: 'C:/work/demo' },
          { id: 'd_b', path: 'C:/work/b' },
        ],
      }),
    );
    expect(project.directories.map((d) => d.id)).toEqual(['main', 'd_a', 'd_b']);
    expect(project.directories[0]!.path).toBe(project.rootDir);
  });

  it('id 重复、路径重复都拒绝', () => {
    expect(() => parseProject(raw({ directories: [{ id: 'main', path: 'C:/work/a' }, { id: 'main', path: 'C:/work/b' }] }))).toThrow(ModelError);
    expect(() =>
      parseProject(raw({ directories: [{ id: 'main', path: 'C:/work/demo' }, { id: 'd_x', path: 'C:/work/demo' }] })),
    ).toThrow(/路径重复/);
  });

  it('空 id、空路径、含分隔符的 id 都拒绝', () => {
    expect(() => parseProject(raw({ directories: [{ id: '', path: 'C:/work/a' }] }))).toThrow(ModelError);
    expect(() => parseProject(raw({ directories: [{ id: 'd_x', path: '  ' }] }))).toThrow(ModelError);
    expect(() => parseProject(raw({ directories: [{ id: 'd/x', path: 'C:/work/a' }] }))).toThrow(/路径前缀/);
  });

  it('directories 不是数组时 fail-closed', () => {
    expect(() => parseProject(raw({ directories: 'C:/work/demo' }))).toThrow(ModelError);
    expect(() => parseProject(raw({ directories: Array.from({ length: 21 }, (_, i) => ({ id: `d${i}`, path: `C:/work/${i}` })) }))).toThrow(/上限|超过/);
  });

  it('summarize 带目录数', () => {
    const project = parseProject(
      raw({ directories: [{ id: 'main', path: 'C:/work/demo' }, { id: 'd_docs', path: 'C:/work/docs' }] }),
    );
    expect(summarize(project).counts.directories).toBe(2);
  });

  it('主目录的 id 是导出的常量 MAIN_DIR_ID,补主目录与重名避让都以它为基准', () => {
    expect(MAIN_DIR_ID).toBe('main');
    expect(parseProject(raw()).directories[0]!.id).toBe(MAIN_DIR_ID);
    const taken = parseProject(raw({ directories: [{ id: MAIN_DIR_ID, path: 'C:/work/a' }, { id: 'd_x', path: 'C:/work/b' }] }));
    expect(taken.directories.map((d) => d.id)).toEqual(['main-2', 'main', 'd_x']);
  });

  it('主目录按大小写不敏感匹配:目录表里的路径与 rootDir 大小写不同也算主目录', () => {
    // pathKey 按运行平台决定是否忽略大小写;在非 Windows 平台上临时按 win32 跑这一段。
    const original = Object.getOwnPropertyDescriptor(process, 'platform')!;
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
    try {
      const project = parseProject(raw({ directories: [{ id: 'main', path: 'c:/WORK/Demo/' }] }));
      // 不另补主目录、不多出第二项:它本来就是主目录。
      expect(project.directories).toEqual([{ id: 'main', path: 'c:/WORK/Demo/' }]);
    } finally {
      Object.defineProperty(process, 'platform', original);
    }
  });

  it('目录 id 只许字母、数字、下划线与连字符', () => {
    for (const id of ['d.x', 'd x', '@d', 'd:x', 'd#1', 'd/x', 'd\\x', '..', '.', '中文']) {
      expect(() => parseProject(raw({ directories: [{ id, path: 'C:/work/a' }] })), id).toThrow(/路径前缀/);
    }
    expect(() => parseProject(raw({ directories: [{ id: 'd_ab12-X_9', path: 'C:/work/a' }] }))).not.toThrow();
    expect(() => parseProject(raw({ directories: [{ id: 'a'.repeat(65), path: 'C:/work/a' }] }))).toThrow(ModelError);
  });

  it('旧的 <dirId>/rest 文档登记迁移成 @<dirId>/rest', () => {
    const project = parseProject(
      raw({
        directories: [{ id: 'main', path: 'C:/work/demo' }, { id: 'd_docs', path: 'C:/work/docs' }, { id: 'd_ops', path: 'C:/work/ops' }],
        docs: [
          { path: 'd_docs/a.md', tracked: true },
          { path: 'd_ops/deep/b.md', tracked: true, lastHash: 'h' },
          { path: 'README.md', tracked: true },
          { path: '@d_docs/already.md', tracked: true },
          // 首段不是目录 id 的普通子目录路径不动。
          { path: 'docs/c.md', tracked: true },
          { path: 'main-2/d.md', tracked: true },
        ],
      }),
    );
    expect(project.docs.map((d) => d.path)).toEqual([
      '@d_docs/a.md',
      '@d_ops/deep/b.md',
      'README.md',
      '@d_docs/already.md',
      'docs/c.md',
      'main-2/d.md',
    ]);
    // 迁移保留其余字段。
    expect(project.docs[1]!.lastHash).toBe('h');
  });

  it('迁移只针对非主目录的 id:main/x.md 原样保留', () => {
    const project = parseProject(
      raw({ directories: [{ id: 'main', path: 'C:/work/demo' }, { id: 'd_x', path: 'C:/work/x' }], docs: [{ path: 'main/x.md', tracked: true }] }),
    );
    expect(project.docs.map((d) => d.path)).toEqual(['main/x.md']);
  });
});
