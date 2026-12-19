import { describe, expect, it } from 'vitest';
import bundle from '../webui/client.js';

describe('WebUI 面板产物', () => {
  it('导出五个面板', () => {
    expect(Object.keys(bundle.panels).sort()).toEqual(['blueprint', 'delegate', 'overview', 'project', 'settings']);
  });

  it('每个面板都有 mount 函数', () => {
    for (const panel of Object.values(bundle.panels)) expect(typeof panel.mount).toBe('function');
  });
});
