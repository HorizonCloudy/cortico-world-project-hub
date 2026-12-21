import { describeTools, type WorldDefinition } from 'cortico/world.ts';
import { projectHubDefaults, type ProjectHubConfigSection } from './core/config.ts';
import { PROJ_EVENT_DECLS, PROJ_TOOL_DECLS, PROJ_TOOL_SUMMARIES } from './tools/decls.ts';
import { ProjectHubWorld } from './world.ts';

export const PROJECT_HUB: WorldDefinition<ProjectHubConfigSection> = {
  id: 'project-hub',
  label: '项目与提案',
  defaults: () => projectHubDefaults(),
  create: (ctx) => new ProjectHubWorld({ ctx }),
  // 自描述:可能出现的全部工具与事件,给人和扩展市场看,不进提示词。
  describe: {
    tools: describeTools([...PROJ_TOOL_DECLS], PROJ_TOOL_SUMMARIES),
    events: [...PROJ_EVENT_DECLS],
  },
};
