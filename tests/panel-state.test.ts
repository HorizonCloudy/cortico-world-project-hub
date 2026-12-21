import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeWorldContext } from 'cortico/extensions/dry-mount.ts';
import { PROJECT_HUB } from '../src/definition.ts';
import { ProjectHubService } from '../src/core/service.ts';

let scratch: string;
let managed: string;
let svc: ProjectHubService;

beforeEach(async () => {
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'hub-state-')));
  managed = join(scratch, 'managed');
  await mkdir(managed, { recursive: true });
  const ctx = fakeWorldContext(PROJECT_HUB, { scratchDir: scratch });
  ctx.cfg.managedDirs = [managed];
  svc = new ProjectHubService(ctx);
  await mkdir(join(managed, 'demo'));
  await svc.joinProject({ name: '演示', rootDir: join(managed, 'demo') }, 'human');
  await svc.addHarness(
    { id: 'echo', label: 'Echo', command: 'node', args: [], cwd: 'project', timeoutMs: 0, maxOutputBytes: 0, envAllow: [], stdinPrompt: true },
    'human',
  );
});

afterEach(async () => {
  await rm(scratch, { recursive: true, force: true });
});

describe('面板窄查询', () => {
  it('总览只带自己用的键,Harness 只投影 id/label', async () => {
    const state = await svc.overviewState();
    expect(Object.keys(state).sort()).toEqual(['harnesses', 'managedDirs', 'pending', 'projects']);
    expect(state.harnesses).toHaveLength(1);
    expect(Object.keys(state.harnesses[0]!).sort()).toEqual(['id', 'label']);
  });

  it('设置只带自己用的键,项目投影 id/rootDir 与各目录路径', async () => {
    // 目录表里有附加目录时,设置面板才能按「受影响的目录路径」统计项目。
    const demo = (await svc.listProjects())[0]!;
    const extra = join(managed, 'extra');
    await mkdir(extra);
    await svc.addProjectDirectory(demo.id, extra, 'human', '资料');

    const state = await svc.settingsState();
    expect(Object.keys(state).sort()).toEqual(['backups', 'config', 'harnesses', 'managedDirs', 'projects', 'trash']);
    expect(state.projects).toHaveLength(1);
    expect(Object.keys(state.projects[0]!).sort()).toEqual(['directories', 'id', 'rootDir']);
    // 只放路径,不带 id / label;主目录在最前。
    expect(state.projects[0]!.id).toBe(demo.id);
    expect(state.projects[0]!.rootDir).toBe(demo.rootDir);
    expect(state.projects[0]!.directories).toEqual([demo.rootDir, extra]);
    expect(Object.keys(state.harnesses[0]!).sort()).toEqual(['command', 'cwd', 'envAllow', 'id', 'label']);
    expect(state.config).toHaveProperty('autoSyncDocs');
  });

  it('委派只带自己用的键,项目只投影 id/name', async () => {
    const state = await svc.delegateState();
    expect(Object.keys(state).sort()).toEqual(['executionMode', 'harnesses', 'health', 'pending', 'projects', 'requireApproval', 'runs']);
    expect(Object.keys(state.projects[0]!).sort()).toEqual(['id', 'name']);
    // 健康度只投影 id/ok/reason,完整探测走 proj_harness_health。
    for (const entry of state.health) expect(Object.keys(entry).every((key) => ['id', 'ok', 'reason'].includes(key))).toBe(true);
  });
});
