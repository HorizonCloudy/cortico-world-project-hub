import { describe, expect, it } from 'vitest';
import { ModelError, parseProject, summarize } from '../src/core/model.ts';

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
});
