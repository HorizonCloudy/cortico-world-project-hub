import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dryMountWorld, fakeWorldContext } from 'cortico/extensions/dry-mount.ts';
import { PROJECT_HUB } from '../src/definition.ts';
import { FakeHost } from './helpers/fake-host.ts';

let scratchDir: string;
beforeEach(() => {
  scratchDir = realpathSync(mkdtempSync(join(tmpdir(), 'project-hub-world-')));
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
    expect(vars?.['projectHub.managedRoots']).toContain('C:/tmp/root-a');
  });

  it('环境提示词变量名符合宿主模板语法(只含字母数字下划线与点)', async () => {
    const world = PROJECT_HUB.create(fakeWorldContext(PROJECT_HUB, { scratchDir }));
    const vars = (await Promise.resolve(world.envPromptVars())) ?? {};
    // 宿主 core/template.ts 的占位符是 /\{\{\s*([\w.]+)\s*(?:\|([^}]*))?\}\}/g:连字符不会被识别。
    for (const name of Object.keys(vars)) expect(name).toMatch(/^[\w.]+$/);
    const file = world.webUi!('zh').promptDocs?.[0]?.path;
    const text = await readFile(file!, 'utf8');
    const placeholders = [...text.matchAll(/\{\{\s*([^}\s|]+)/g)].map((m) => m[1]);
    expect(placeholders.length).toBeGreaterThan(0);
    for (const name of placeholders) expect(vars).toHaveProperty(name);
  });
});
