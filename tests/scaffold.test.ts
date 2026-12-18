import { describe, expect, it } from 'vitest';
import type { Project } from '../src/core/model.ts';
import { AUTO_BEGIN, AUTO_END, insertUnderSection, replaceAutoBlock, scaffoldFiles } from '../src/core/scaffold.ts';

const NOW = '2026-01-01T00:00:00.000Z';

const project: Project = {
  id: 'p_1234abcd',
  name: '演示',
  summary: '摘要',
  status: 'active',
  rootDir: 'C:/work/demo',
  directories: [{ id: 'main', path: 'C:/work/demo' }],
  tags: [],
  revision: 3,
  createdAt: NOW,
  updatedAt: NOW,
  steps: [{ id: 's_1', title: '第一步', status: 'doing', order: 0, createdAt: NOW, updatedAt: NOW }],
  todos: [
    { id: 't_1', title: '未完成任务', status: 'todo', priority: 'high', stepId: 's_1', source: 'ai', createdAt: NOW, updatedAt: NOW },
    { id: 't_2', title: '已完成任务', status: 'done', priority: 'normal', source: 'ai', createdAt: NOW, updatedAt: NOW, doneAt: NOW },
  ],
  proposals: [],
  docs: [],
};

describe('项目脚手架模板', () => {
  it('生成六个主文件夹文档', () => {
    expect(scaffoldFiles(project, NOW).map((f) => f.path)).toEqual([
      'AGENTS.md',
      'CLAUDE.md',
      'TODO.md',
      'HANDOFF.md',
      'THINKING.md',
      'COOPANION.md',
      'EVOLUTION.md',
    ]);
  });

  it('TODO 列出未完成与已完成', () => {
    const todo = scaffoldFiles(project, NOW).find((f) => f.path === 'TODO.md')!;
    expect(todo.content).toContain('未完成 (1)');
    expect(todo.content).toContain('已完成 (1)');
    expect(todo.content).toContain('未完成任务');
  });

  it('HANDOFF 反映当前步骤与进度', () => {
    const handoff = scaffoldFiles(project, NOW).find((f) => f.path === 'HANDOFF.md')!;
    expect(handoff.content).toContain('当前步骤:第一步');
    expect(handoff.content).toContain('revision 3');
  });

  it('replaceAutoBlock 只改自动区块,保留手写', () => {
    const text = `手写前\n${AUTO_BEGIN}\n旧内容\n${AUTO_END}\n手写后`;
    const next = replaceAutoBlock(text, '新内容');
    expect(next).toContain('手写前');
    expect(next).toContain('手写后');
    expect(next).toContain('新内容');
    expect(next).not.toContain('旧内容');
  });

  it('insertUnderSection 插到对应小节,不影响别的小节', () => {
    const text = '# X\n\n## 用户记录\n\nold-user\n\n## Coopanion 联想\n\nold-assoc\n';
    const next = insertUnderSection(text, '## 用户记录', '- new-user');
    expect(next.indexOf('new-user')).toBeLessThan(next.indexOf('## Coopanion 联想'));
    expect(next).toContain('old-assoc');
  });
});
