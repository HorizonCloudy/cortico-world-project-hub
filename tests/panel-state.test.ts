import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeWorldContext } from 'cortico/extensions/dry-mount.ts';
import { PROJECT_HUB } from '../src/definition.ts';
import { ProjectHubService } from '../src/core/service.ts';

let scratch: string;
let managed: string;
let svc: ProjectHubService;

beforeEach(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'hub-state-'));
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

  it('设置只带自己用的键,项目只投影 id/rootDir', async () => {
    const state = await svc.settingsState();
    expect(Object.keys(state).sort()).toEqual(['backups', 'config', 'harnesses', 'managedDirs', 'projects', 'trash']);
    expect(Object.keys(state.projects[0]!).sort()).toEqual(['id', 'rootDir']);
    expect(Object.keys(state.harnesses[0]!).sort()).toEqual(['command', 'cwd', 'envAllow', 'id', 'label']);
    expect(state.config).toHaveProperty('autoSyncDocs');
  });

  it('委派只带自己用的键,项目只投影 id/name', async () => {
    const state = await svc.delegateState();
    expect(Object.keys(state).sort()).toEqual(['executionMode', 'harnesses', 'pending', 'projects', 'requireApproval', 'runs']);
    expect(Object.keys(state.projects[0]!).sort()).toEqual(['id', 'name']);
  });
});
