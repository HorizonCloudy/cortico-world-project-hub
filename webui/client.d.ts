/** 预构建面板产物(webui/client.js)的类型声明,供测试 import。 */
declare const bundle: {
  panels: Record<string, { mount(ctx: unknown): void }>;
};
export default bundle;
