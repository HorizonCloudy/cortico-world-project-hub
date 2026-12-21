import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ToolCallContext, ToolDef } from 'cortico/core/types.ts';
import type { WorldContext } from 'cortico/world.ts';
import { fakeWorldContext } from 'cortico/extensions/dry-mount.ts';
import { PROJECT_HUB } from '../src/definition.ts';
import type { ProjectHubConfigSection } from '../src/core/config.ts';
import { PANEL_ALIASES, ProjectHubService } from '../src/core/service.ts';
import type { Project } from '../src/core/model.ts';

let scratch: string;
let managed: string;
let svc: ProjectHubService;
let tools: Map<string, ToolDef>;
let ctx: WorldContext<ProjectHubConfigSection>;

beforeEach(async () => {
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'hub-tools-')));
  managed = join(scratch, 'managed');
  await mkdir(managed, { recursive: true });
  ctx = fakeWorldContext(PROJECT_HUB, { scratchDir: scratch });
  ctx.cfg.managedDirs = [managed];
  svc = new ProjectHubService(ctx);
  tools = new Map(PROJECT_HUB.create(ctx).tools().map((t) => [t.name, t]));
});

afterEach(async () => {
  await rm(scratch, { recursive: true, force: true });
});

const textOf = (result: string | { text: string }): string => (typeof result === 'string' ? result : result.text);

async function call(name: string, args: Record<string, unknown> = {}): Promise<string> {
  const tool = tools.get(name);
  if (!tool) throw new Error(`没有工具 ${name}`);
  const result = await tool.handler(args, {} as ToolCallContext);
  const text = textOf(result);
  // 失败回执带 code 与下一步;测试里当成异常抛,既有断言照常生效。
  if (typeof result !== 'string' && result.failed) throw new Error(text);
  return text;
}

async function makeProject(name = '演示项目'): Promise<Project> {
  const dir = join(managed, name);
  await mkdir(dir, { recursive: true });
  return svc.joinProject({ name, rootDir: dir }, 'human');
}

describe('AI 工具面', () => {
  it('加入项目并列出', async () => {
    const project = await makeProject();
    expect(project.status).toBe('idea');
    const list = JSON.parse(await call('proj_list', {})) as { projects: Array<{ name: string }> };
    expect(list.projects.map((p) => p.name)).toContain('演示项目');
  });

  it('新建项目文件夹并登记', async () => {
    const project = await svc.createProject({ name: '新项目', parentDir: managed, folder: 'new-proj' }, 'human');
    expect(project.rootDir.toLowerCase()).toContain('new-proj');
    await expect(svc.joinProject({ name: '重复', rootDir: join(managed, 'new-proj') }, 'human')).rejects.toThrow(/已登记/);
  });

  it('任务:新增→进行中→完成', async () => {
    const project = await makeProject();
    await call('proj_todo_add', { projectId: project.id, title: '写方案' });
    const afterAdd = JSON.parse(await call('proj_show', { projectId: project.id })) as Project;
    const todo = afterAdd.todos[0]!;
    await call('proj_todo_update', { projectId: project.id, todoId: todo.id, status: 'doing' });
    await call('proj_todo_done', { projectId: project.id, todoId: todo.id, note: '完成说明' });
    const done = (JSON.parse(await call('proj_show', { projectId: project.id })) as Project).todos[0]!;
    expect(done.status).toBe('done');
    expect(done.doneAt).toBeTruthy();
    expect(done.detail).toContain('完成说明');
  });

  it('文档:写→改(有备份)→读(加入监控)', async () => {
    const project = await makeProject();
    const first = JSON.parse(await call('proj_doc_write', { projectId: project.id, path: 'notes/a.md', content: 'v1' })) as { existed: boolean; undoId?: string };
    expect(first.existed).toBe(false);
    const second = JSON.parse(await call('proj_doc_write', { projectId: project.id, path: 'notes/a.md', content: 'v2' })) as { existed: boolean; undoId?: string };
    expect(second.existed).toBe(true);
    expect(second.undoId).toBeTruthy();
    const read = await call('proj_doc_read', { projectId: project.id, path: 'notes/a.md' });
    expect(read).toContain('v2');
    expect(read).toContain('UNTRUSTED DOCUMENT DATA');
    expect(await readFile(join(managed, '演示项目', 'notes', 'a.md'), 'utf8')).toBe('v2');
    const shown = JSON.parse(await call('proj_show', { projectId: project.id })) as Project;
    expect(shown.docs.some((d) => d.path === 'notes/a.md' && d.tracked)).toBe(true);
  });

  it('路径围栏:越界、拒止、绝对路径都拒绝', async () => {
    const project = await makeProject();
    await expect(call('proj_doc_write', { projectId: project.id, path: '../escape.md', content: 'x' })).rejects.toThrow(/\.\./);
    await expect(call('proj_doc_write', { projectId: project.id, path: '.env', content: 'x' })).rejects.toThrow(/\[PROJECT_PATH_DENIED\][\s\S]*拒止/);
    await expect(
      call('proj_doc_write', { projectId: project.id, path: join(managed, 'abs.md'), content: 'x' }),
    ).rejects.toThrow(/绝对路径/);
  });

  it('提案:AI 只能写到评审,通过必须由人类', async () => {
    const project = await makeProject();
    await call('proj_proposal_add', { projectId: project.id, title: '提案A', body: '内容' });
    const proposal = (JSON.parse(await call('proj_show', { projectId: project.id })) as Project).proposals[0]!;
    await call('proj_proposal_update', { projectId: project.id, proposalId: proposal.id, status: 'review', prediction: '通过后重复错误会下降' });
    await expect(
      call('proj_proposal_update', { projectId: project.id, proposalId: proposal.id, status: 'approved' }),
    ).rejects.toThrow(/人类/);
    await svc.panelInvoke('project', 'decideProposal', [project.id, proposal.id, 'approved', '同意']);
    const after = (JSON.parse(await call('proj_show', { projectId: project.id })) as Project).proposals[0]!;
    expect(after.status).toBe('approved');
    expect(after.decisions).toHaveLength(1);
  });

  it('AI 不能归档项目', async () => {
    const project = await makeProject();
    await expect(call('proj_update', { projectId: project.id, status: 'archived' })).rejects.toThrow(/人类/);
  });

  it('纳管目录/审批没有 AI 工具入口', () => {
    const names = [...tools.keys()];
    expect(names.some((n) => /managed/i.test(n))).toBe(false);
    expect(names.some((n) => /approve/i.test(n))).toBe(false);
    // 新建/加入项目是使用者的授权动作,只由人类在面板完成。
    expect(names).not.toContain('proj_create');
    expect(names).not.toContain('proj_join');
  });

  it('纳管目录只能由人类经面板添加', async () => {
    const other = join(scratch, 'other-root');
    await mkdir(other);
    await svc.panelInvoke('settings', 'addManagedDir', [other]);
    expect((ctx.cfg.managedDirs ?? []).map((d) => d.toLowerCase())).toContain(other.toLowerCase());
    await expect(svc.panelInvoke('settings', 'addManagedDir', [other])).rejects.toThrow(/已在纳管清单/);
  });

  it('写限速', async () => {
    ctx.cfg.maxWritesPerMinute = 2;
    const project = await makeProject();
    await call('proj_doc_write', { projectId: project.id, path: 'a.md', content: '1' });
    await call('proj_doc_write', { projectId: project.id, path: 'b.md', content: '2' });
    await expect(call('proj_doc_write', { projectId: project.id, path: 'c.md', content: '3' })).rejects.toThrow(/频繁/);
  });

  it('导出后可由人类导入还原', async () => {
    const project = await makeProject();
    await call('proj_todo_add', { projectId: project.id, title: '任务1' });
    await call('proj_export', { projectId: project.id });
    const todo = (JSON.parse(await call('proj_show', { projectId: project.id })) as Project).todos[0]!;
    await call('proj_todo_done', { projectId: project.id, todoId: todo.id });
    await svc.panelInvoke('project', 'import', [project.id, '.project-hub/export.json']);
    const restored = JSON.parse(await call('proj_show', { projectId: project.id })) as Project;
    expect(restored.todos[0]!.status).toBe('todo');
  });

  it('没有 cognition 通道时明确报错', async () => {
    // 需要批准的档位下 AI 不带已批准提案会先被闸门拒绝;这里测的是通道缺失,切到自我审核档位。
    ctx.persist({ executionMode: 'self-review' });
    await expect(call('proj_harness_run', { harnessId: 'cognition', prompt: 'x' })).rejects.toThrow(/host\.cognition/);
  });

  it('创建项目自动生成脚手架,同步保留手写区,思考与联想可追加', async () => {
    const project = await svc.createProject({ name: '脚手架项目', parentDir: managed, folder: 'scaffold-proj' }, 'human');
    const root = join(managed, 'scaffold-proj');
    for (const file of ['AGENTS.md', 'CLAUDE.md', 'TODO.md', 'HANDOFF.md', 'THINKING.md', 'COOPANION.md', 'EVOLUTION.md']) {
      expect(existsSync(join(root, file)), file).toBe(true);
    }
    await writeFile(join(root, 'TODO.md'), `${await readFile(join(root, 'TODO.md'), 'utf8')}\n手写备注\n`);
    await call('proj_todo_add', { projectId: project.id, title: '新任务' });
    await call('proj_sync_docs', { projectId: project.id });
    const todo = await readFile(join(root, 'TODO.md'), 'utf8');
    expect(todo).toContain('手写备注');
    expect(todo).toContain('新任务');
    await call('proj_think', { projectId: project.id, text: '我在想下一步。' });
    expect(await readFile(join(root, 'THINKING.md'), 'utf8')).toContain('我在想下一步。');
    await call('proj_note', { projectId: project.id, kind: 'user', text: '用户写的内容' });
    const coop = await readFile(join(root, 'COOPANION.md'), 'utf8');
    expect(coop.indexOf('用户写的内容')).toBeLessThan(coop.indexOf('## Coopanion 联想'));
    await call('proj_evolve', { projectId: project.id, kind: 'lesson', title: '教训一', text: '先写测试再改。' });
    const evolution = await readFile(join(root, 'EVOLUTION.md'), 'utf8');
    expect(evolution).toContain('教训一');
    expect(evolution.indexOf('先写测试再改。')).toBeLessThan(evolution.indexOf('## L2'));
  });

  it('autoSyncDocs:任务变更后自动刷新 TODO/HANDOFF,THINKING 保持人设日记,关掉即停', async () => {
    const project = await svc.createProject({ name: '自动同步', parentDir: managed, folder: 'autosync' }, 'human');
    const thinkingPath = join(managed, 'autosync', 'THINKING.md');
    const thinkingBefore = await readFile(thinkingPath, 'utf8');
    await call('proj_todo_add', { projectId: project.id, title: '自动任务' });
    expect(await readFile(join(managed, 'autosync', 'TODO.md'), 'utf8')).toContain('自动任务');
    expect(await readFile(thinkingPath, 'utf8')).toBe(thinkingBefore);
    ctx.cfg.autoSyncDocs = false;
    await call('proj_todo_add', { projectId: project.id, title: '不同步任务' });
    expect(await readFile(join(managed, 'autosync', 'TODO.md'), 'utf8')).not.toContain('不同步任务');
  });

  it('经验卡:AI 只能提议与反馈,启用/删除必须人类', async () => {
    const card = JSON.parse(
      await call('proj_experience_propose', { title: '先备份再覆盖', whenToUse: '覆盖文档前', exitRule: '回执含 backupId' }),
    ) as { id: string; enabled: boolean };
    expect(card.enabled).toBe(false);
    await expect(svc.setExperienceEnabled(card.id, true, 'ai')).rejects.toThrow(/人类/);
    await expect(svc.removeExperience(card.id, 'ai')).rejects.toThrow(/人类/);
    // 没有机器证据时,人类也不能启用。
    await expect(svc.panelInvoke('settings', 'experienceEnable', [card.id, true])).rejects.toThrow(/评估/);
    for (let i = 0; i < 3; i += 1) await svc.panelInvoke('settings', 'evalCaseAdd', [{ code: `CASE_${i}`, expect: [card.id] }]);
    const report = JSON.parse(await call('proj_eval_run', { cardId: card.id })) as { passed: boolean };
    expect(report.passed).toBe(true);
    await svc.panelInvoke('settings', 'experienceEnable', [card.id, true]);
    expect((await svc.listExperience()).find((c) => c.id === card.id)?.enabled).toBe(true);
    const project = await makeProject('覆盖文档前备份');
    expect(await call('proj_show', { projectId: project.id })).toContain('经验卡提示');
    // 任务进入进行中 / 完成时也带提示,其他状态不带。
    await call('proj_todo_add', { projectId: project.id, title: '覆盖文档前先备份' });
    const todo = (await svc.getProject(project.id)).todos[0]!;
    expect(await call('proj_todo_update', { projectId: project.id, todoId: todo.id, status: 'doing' })).toContain('经验卡提示');
    expect(await call('proj_todo_update', { projectId: project.id, todoId: todo.id, status: 'blocked' })).not.toContain('经验卡提示');
    expect(await call('proj_todo_done', { projectId: project.id, todoId: todo.id })).toContain('经验卡提示');
    await svc.panelInvoke('settings', 'experienceRemove', [card.id]);
    expect((await svc.listExperience()).some((c) => c.id === card.id)).toBe(false);
  });

  it('项目中枢自身数据受保护,不能经项目空间读写', async () => {
    ctx.cfg.managedDirs = [scratch];
    const deployment = join(scratch, 'deployment');
    await mkdir(deployment, { recursive: true });
    const project = await svc.joinProject({ name: '部署目录', rootDir: deployment }, 'human');
    const internal = join(deployment, 'data', 'project-hub', 'audit.jsonl');
    await mkdir(join(deployment, 'data', 'project-hub'), { recursive: true });
    await writeFile(internal, 'x');
    await expect(
      call('proj_doc_write', { projectId: project.id, path: 'data/project-hub/audit.jsonl', content: 'y' }),
    ).rejects.toThrow(/自身的数据/);
    await expect(
      call('proj_doc_delete', { projectId: project.id, path: 'data/project-hub/audit.jsonl' }),
    ).rejects.toThrow(/自身的数据/);
    expect(await readFile(internal, 'utf8')).toBe('x');
  });

  it('面板别名都解析到真实路由', async () => {
    for (const alias of Object.keys(PANEL_ALIASES)) {
      // purgeTrash 没有参数,调用即执行;它由面板备份/回收站用例单独覆盖。
      if (alias === 'settings.purgeTrash') continue;
      const [panel, method] = alias.split('.');
      // 空参数会在第一个 str(0) 处失败,证明别名确实落到了一条真实路由上。
      await expect(svc.panelInvoke(panel!, method!, [])).rejects.toThrow(/参数 0 必须是字符串/);
    }
  });

  it('提案账本:通过前必须有预测,裁决只能人类', async () => {
    const project = await makeProject();
    await call('proj_proposal_add', { projectId: project.id, title: '账本提案', body: '内容' });
    const proposal = (JSON.parse(await call('proj_show', { projectId: project.id })) as Project).proposals[0]!;
    await expect(svc.decideProposal(project.id, proposal.id, 'approved', '同意', 'human')).rejects.toThrow(/预测/);
    await call('proj_proposal_update', {
      projectId: project.id,
      proposalId: proposal.id,
      prediction: '经验卡会让重复错误下降',
      windowHours: 1,
      metrics: 'doc.write 失败数',
    });
    await expect(svc.decideProposalVerdict(project.id, proposal.id, 'pass', 'x', undefined, 'ai')).rejects.toThrow(/人类/);
    await svc.decideProposal(project.id, proposal.id, 'approved', '同意', 'human');
    let after = (JSON.parse(await call('proj_show', { projectId: project.id })) as Project).proposals[0]!;
    expect(after.approvedAt).toBeTruthy();
    expect(after.verdict).toBeUndefined();
    await svc.panelInvoke('project', 'decideVerdict', [project.id, proposal.id, 'pass', '达到预期', '失败数 0']);
    after = (JSON.parse(await call('proj_show', { projectId: project.id })) as Project).proposals[0]!;
    expect(after.verdict).toBe('pass');
    expect(after.verdictAt).toBeTruthy();
  });
});
