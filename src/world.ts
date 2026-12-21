/** World 实现:把中枢服务接到工具、事件、配置与四个 WebUI 面板上。 */
import { fileURLToPath } from 'node:url';
import type { Language } from 'cortico/core/language.ts';
import type { ToolDef, World, WorldHost, WorldWebUiDecl } from 'cortico/core/types.ts';
import type { WorldContext } from 'cortico/world.ts';
import { PROJECT_HUB_CONFIG_GROUP, type ProjectHubConfigSection } from './core/config.ts';
import { ProjectHubService } from './core/service.ts';
import { harnessTools } from './tools/harness.ts';
import { readTools } from './tools/read.ts';
import { writeTools } from './tools/write.ts';

const ENV_PROMPT_FILE = fileURLToPath(new URL('./ENV_PROMPT.md', import.meta.url));

const TEXT = {
  zh: {
    label: '项目与提案',
    overview: '总览',
    overviewDesc: '项目卡片、统计与入门指引。',
    project: '项目',
    projectDesc: '步骤、任务、提案、文档与活动。',
    blueprint: '蓝图',
    blueprintDesc: '连接项目节点,运行并查看结果。',
    delegate: '委派',
    delegateDesc: 'Harness 白名单、审批收件箱与运行历史。',
    settings: '设置与安全',
    settingsDesc: '纳管目录、Harness 白名单、安全参数与危险区。',
    envTitle: '项目中枢 · 环境提示词',
    envDesc: '这段说明进入 system 前缀,告诉模型如何使用项目中枢的工具。',
    managedRootsVar: '当前纳管根目录列表(或提示尚未设置)。',
    harnessCountVar: '白名单 Harness 数量。',
    approvalVar: 'Harness 委派的审批模式。',
  },
  en: {
    label: 'Projects & Proposals',
    overview: 'Overview',
    overviewDesc: 'Project cards, stats and a getting-started guide.',
    project: 'Project',
    projectDesc: 'Steps, tasks, proposals, documents and activity.',
    blueprint: 'Blueprint',
    blueprintDesc: 'Connect project nodes, run workflows and inspect results.',
    delegate: 'Delegation',
    delegateDesc: 'Harness allowlist, approval inbox and run history.',
    settings: 'Settings & Safety',
    settingsDesc: 'Managed directories, harness allowlist, safety knobs and danger zone.',
    envTitle: 'Project Hub · Environment Prompt',
    envDesc: 'Goes into the system prefix and tells the model how to use the project hub tools.',
    managedRootsVar: 'Current managed roots (or a hint that none are set).',
    harnessCountVar: 'Number of allowlisted harnesses.',
    approvalVar: 'Approval mode for harness delegation.',
  },
} as const;

const pick = (language?: Language) => (language?.startsWith('zh') ? TEXT.zh : TEXT.en);

export interface ProjectHubWorldOptions {
  ctx: WorldContext<ProjectHubConfigSection>;
}

export class ProjectHubWorld implements World {
  readonly id = 'project-hub';
  private readonly svc: ProjectHubService;

  constructor(opts: ProjectHubWorldOptions) {
    this.svc = new ProjectHubService(opts.ctx);
  }

  envPromptVars(): Record<string, string> {
    return this.svc.envPromptVars();
  }

  tools(): ToolDef[] {
    return [...readTools(this.svc), ...writeTools(this.svc), ...harnessTools(this.svc)];
  }

  webUi(language?: Language): WorldWebUiDecl {
    const t = pick(language);
    return {
      label: t.label,
      panels: [
        { id: 'overview', title: t.overview, description: t.overviewDesc },
        { id: 'project', title: t.project, description: t.projectDesc },
        { id: 'blueprint', title: t.blueprint, description: t.blueprintDesc },
        { id: 'delegate', title: t.delegate, description: t.delegateDesc },
        { id: 'settings', title: t.settings, description: t.settingsDesc },
      ],
      config: [PROJECT_HUB_CONFIG_GROUP],
      promptDocs: [
        {
          key: 'worlds.project-hub.envPrompt',
          title: t.envTitle,
          description: t.envDesc,
          path: ENV_PROMPT_FILE,
          role: 'envPrompt',
          vars: [
            // 模板变量名只能用 [\w.](宿主 core/template.ts):不要用 project-hub 这种带连字符的前缀。
            { name: 'projectHub.managedRoots', description: t.managedRootsVar },
            { name: 'projectHub.harnessCount', description: t.harnessCountVar },
            { name: 'projectHub.approvalMode', description: t.approvalVar },
          ],
        },
      ],
      invoke: (panel, method, args) => this.svc.panelInvoke(panel, method, args),
    };
  }

  async start(host: WorldHost): Promise<void> {
    await this.svc.mount(host);
  }

  async stop(): Promise<void> {
    await this.svc.unmount();
  }

  /** 主循环一轮结束:后台按人设反思、检查提案观察窗,不阻塞本轮(失败由服务自己记日志)。 */
  onTurnEnded(): void {
    void this.svc.reflectOnTurn();
    void this.svc.checkProposalDue();
  }
}
