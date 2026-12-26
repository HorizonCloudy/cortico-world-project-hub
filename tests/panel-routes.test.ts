import { promises as fs } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeWorldContext } from 'cortico/extensions/dry-mount.ts';
import { PROJECT_HUB } from '../src/definition.ts';
import type { ProjectHubConfigSection } from '../src/core/config.ts';
import { ProjectHubService } from '../src/core/service.ts';
import type { Project } from '../src/core/model.ts';

let scratch: string;
let managed: string;
let ctx: ReturnType<typeof fakeWorldContext<ProjectHubConfigSection>>;
let svc: ProjectHubService;

beforeEach(async () => {
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'hub-panel-routes-')));
  managed = join(scratch, 'managed');
  await mkdir(managed, { recursive: true });
  ctx = fakeWorldContext(PROJECT_HUB, { scratchDir: scratch });
  ctx.cfg.managedDirs = [managed];
  svc = new ProjectHubService(ctx);
});

afterEach(async () => {
  await rm(scratch, { recursive: true, force: true });
});

async function makeProject(name = '演示项目'): Promise<Project> {
  const dir = join(managed, name);
  await mkdir(dir, { recursive: true });
  return (await svc.panelInvoke('overview', 'join', [{ name, rootDir: dir, summary: '' }])) as Project;
}

describe('面板快捷路由', () => {
  it('初始文档生成中断时只在创建回执告警，保留项目和已生成的文档', async () => {
    const root = join(managed, 'partial');
    await mkdir(join(root, 'TODO.md'), { recursive: true });
    const created = await svc.panelInvoke('overview', 'create', [{ name: 'partial', parentDir: managed }]) as Project;
    expect(created).toHaveProperty('scaffoldWarning', 'check-documents');
    expect(await svc.getProject(created.id)).not.toHaveProperty('scaffoldWarning');
    const original = await readFile(join(root, 'AGENTS.md'), 'utf8');
    await rm(join(root, 'TODO.md'), { recursive: true });
    const fill = await svc.scaffoldProject(created.id, 'ai');
    expect(fill.skipped).toContain('AGENTS.md');
    expect(fill.created).toContain('TODO.md');
    expect(await readFile(join(root, 'AGENTS.md'), 'utf8')).toBe(original);
  });

  it('不支持硬链接时返回可识别的警告，创建权限不变', async () => {
    const input = { name: 'links', parentDir: managed };
    await expect(svc.createProject(input, 'ai')).rejects.toThrow();
    const link = vi.spyOn(fs, 'link').mockRejectedValueOnce(Object.assign(new Error('unavailable'), { code: 'ENOTSUP' }));
    try {
      const created = await svc.panelInvoke('overview', 'create', [input]) as Project;
      expect(created).toHaveProperty('scaffoldWarning', 'unsupported-links');
      expect(await fs.readdir(created.rootDir)).toEqual([]);
    } finally {
      link.mockRestore();
    }
  });

  it('跳过已有文档或关闭自动生成时不误报', async () => {
    const root = join(managed, 'skip');
    await mkdir(root);
    await fs.writeFile(join(root, 'AGENTS.md'), 'manual');
    const created = await svc.createProject({ name: 'skip', parentDir: managed }, 'human');
    expect(created).not.toHaveProperty('scaffoldWarning');
    expect(await readFile(join(root, 'AGENTS.md'), 'utf8')).toBe('manual');
    ctx.cfg.scaffoldOnCreate = false;
    const disabled = await svc.createProject({ name: 'disabled', parentDir: managed }, 'human');
    expect(disabled).not.toHaveProperty('scaffoldWarning');
    expect(await fs.readdir(disabled.rootDir)).toEqual([]);
  });

  it('总览可完成引导、提案决定与任务完成', async () => {
    const other = join(scratch, 'other');
    await mkdir(other);
    await svc.panelInvoke('overview', 'addManagedDir', [other]);
    expect((ctx.cfg.managedDirs ?? []).map((d) => d.toLowerCase())).toContain(other.toLowerCase());

    const project = await makeProject();
    let current = await svc.addProposal(project.id, { title: '提案', body: '正文' }, 'human');
    const proposal = current.proposals[0]!;
    await svc.panelInvoke('overview', 'updateProposal', [project.id, proposal.id, { status: 'review', prediction: '通过后重复错误会下降' }]);
    await svc.panelInvoke('overview', 'decideProposal', [project.id, proposal.id, 'approved', '同意']);
    current = await svc.getProject(project.id);
    expect(current.proposals[0]!.status).toBe('approved');
    expect(current.proposals[0]!.decisions).toHaveLength(1);

    current = await svc.addTodo(project.id, { title: '任务', stepId: '', priority: 'normal' }, 'human');
    const todo = current.todos[0]!;
    await svc.panelInvoke('overview', 'updateTodo', [project.id, todo.id, { status: 'doing' }]);
    await svc.panelInvoke('overview', 'completeTodo', [project.id, todo.id]);
    current = await svc.getProject(project.id);
    expect(current.todos[0]!.status).toBe('done');

    const events = (await svc.panelInvoke('overview', 'activity', [undefined, 20])) as unknown[];
    expect(Array.isArray(events)).toBe(true);
    expect(events.length).toBeGreaterThan(0);
  });

  it('委派状态带项目摘要与审批模式', async () => {
    const project = await makeProject();
    const state = (await svc.panelInvoke('delegate', 'state', [])) as { projects?: Array<{ id: string }>; requireApproval?: boolean };
    expect(state.projects?.some((p) => p.id === project.id)).toBe(true);
    expect(state.requireApproval).toBe(true);
  });

  it('设置的备份恢复、回收站恢复与清空可用', async () => {
    const project = await makeProject();
    const target = join(project.rootDir, 'a.md');
    await svc.writeDoc(project.id, 'a.md', 'v1', { mode: 'create' }, 'human');
    await svc.writeDoc(project.id, 'a.md', 'v2', { mode: 'replace' }, 'human');
    const backups = (await svc.panelInvoke('project', 'listBackups', [])) as Array<{ id: string; projectId: string }>;
    const backup = backups.find((b) => b.projectId === project.id);
    expect(backup).toBeTruthy();
    await svc.panelInvoke('settings', 'restoreBackup', [backup!.id]);
    expect(await readFile(target, 'utf8')).toBe('v1');

    const after = await svc.getProject(project.id);
    const sha = after.docs.find((d) => d.path === 'a.md')?.lastHash;
    const deleted = (await svc.deleteDoc(project.id, 'a.md', sha, 'human')) as { trashId: string };
    expect(deleted.trashId).toBeTruthy();
    await svc.panelInvoke('settings', 'restoreTrash', [deleted.trashId]);
    expect(await readFile(target, 'utf8')).toBe('v1');

    const again = await svc.getProject(project.id);
    const sha2 = again.docs.find((d) => d.path === 'a.md')?.lastHash;
    await svc.deleteDoc(project.id, 'a.md', sha2, 'human');
    const purged = (await svc.panelInvoke('settings', 'purgeTrash', [])) as { purged: number };
    expect(purged.purged).toBeGreaterThanOrEqual(1);
  });

  it('审批必须带有效修订号:过期或类型不对都拒绝', async () => {
    ctx.cfg.harnesses = [
      {
        id: 'echo',
        label: 'Echo',
        command: process.execPath,
        args: ['-e', 'process.exit(0)'],
        cwd: 'project',
        timeoutMs: 0,
        maxOutputBytes: 0,
        envAllow: [],
        stdinPrompt: false,
      },
    ];
    const run = await svc.requestHarness({ harnessId: 'echo', prompt: 'x' }, 'human');
    expect(run.status).toBe('pending-approval');
    await expect(svc.panelInvoke('delegate', 'approve', [run.id, run.rev + 1])).rejects.toThrow(/STALE_APPROVAL/);
    await expect(svc.panelInvoke('delegate', 'approve', [run.id, String(run.rev)])).rejects.toThrow(/修订号/);
    const denied = (await svc.panelInvoke('delegate', 'deny', [run.id])) as { status: string };
    expect(denied.status).toBe('cancelled');
  });
});
