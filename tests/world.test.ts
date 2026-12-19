import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dryMountWorld, fakeWorldContext } from 'cortico/extensions/dry-mount.ts';
import { PROJECT_HUB } from '../src/definition.ts';
import { FakeHost } from './helpers/fake-host.ts';

let scratchDir: string;
beforeEach(() => {
  scratchDir = mkdtempSync(join(tmpdir(), 'project-hub-world-'));
});
afterEach(() => rmSync(scratchDir, { recursive: true, force: true }));

describe('Project Hub World', () => {
  it('干装载不报失败:装载器会接受它', async () => {
    const report = await dryMountWorld(PROJECT_HUB, { scratchDir, hasWebUiClient: true });
    expect(report.failures).toEqual([]);
  });

  it('挂载时投一条 project-hub.mounted 事件,origin 是 internal', async () => {
    const world = PROJECT_HUB.create(fakeWorldContext(PROJECT_HUB, { scratchDir }));
    const host = new FakeHost();
    await world.start(host);
    expect(host.events[0]?.type).toBe('project-hub.mounted');
    expect(host.events[0]?.origin).toBe('internal');
    await world.stop();
  });

  it('工具全部带 proj_ 前缀,覆盖读写与委派,且不重名', () => {
    const world = PROJECT_HUB.create(fakeWorldContext(PROJECT_HUB, { scratchDir }));
    const names = world.tools().map((t) => t.name);
    expect(names.every((n) => n.startsWith('proj_'))).toBe(true);
    for (const name of ['proj_list', 'proj_todo_add', 'proj_doc_write', 'proj_harness_run']) {
      expect(names).toContain(name);
    }
    expect(new Set(names).size).toBe(names.length);
  });

  it('webUi 声明五个面板、一个配置组与环境提示词', () => {
    const world = PROJECT_HUB.create(fakeWorldContext(PROJECT_HUB, { scratchDir }));
    const decl = world.webUi!('zh');
    expect(decl.panels?.map((p) => p.id)).toEqual(['overview', 'project', 'blueprint', 'delegate', 'settings']);
    expect(decl.config).toHaveLength(1);
    expect(decl.promptDocs?.[0]?.role).toBe('envPrompt');
    expect(typeof decl.invoke).toBe('function');
  });

  it('环境提示词变量随配置热改', async () => {
    const ctx = fakeWorldContext(PROJECT_HUB, { scratchDir });
    const world = PROJECT_HUB.create(ctx);
    ctx.cfg.managedDirs = ['C:/tmp/root-a'];
    const vars = await Promise.resolve(world.envPromptVars());
    expect(vars?.['project-hub.managedRoots']).toContain('C:/tmp/root-a');
  });
});
