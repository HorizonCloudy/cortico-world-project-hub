import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    env: { CORTICO_LANGUAGE: 'zh' },
    testTimeout: 20000,
    // 收尾钩子要杀子进程、清临时目录:Windows 高负载下 10 秒不够。
    hookTimeout: 30000,
    pool: 'forks',
  },
});
