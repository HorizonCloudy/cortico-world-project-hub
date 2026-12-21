/** 包入口:默认导出 `WorldDefinition`,加载器按 `cortico.kind === 'world'` 认它。 */
import { PROJECT_HUB } from './definition.ts';

export default PROJECT_HUB;
export { PROJECT_HUB };
export type { ProjectHubConfigSection } from './core/config.ts';
