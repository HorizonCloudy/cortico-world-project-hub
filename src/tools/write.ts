/** 受控写工具:项目/步骤/任务/提案属性与项目空间文档。 */
import type { ToolDef } from 'cortico/core/types.ts';
import type { ProjectHubService } from '../core/service.ts';
import { HARNESS_TOOL_NAMES, PROJ_TOOL_DECLS } from './decls.ts';
import { bindTools, json, optInt, optStr, reqStr } from './common.ts';

const WRITE_DECLS = PROJ_TOOL_DECLS.filter(
  (d) => (d.tags.includes('write') || d.tags.includes('act')) && !HARNESS_TOOL_NAMES.includes(d.name),
);

/** 回执尾部追加经验卡提示(人类审核过的卡,按需注入;没有启用卡时为空串)。 */
async function withExperienceHint(svc: ProjectHubService, projectId: string, text: string, context?: string): Promise<string> {
  const hint = await svc.experienceHint(undefined, projectId, context);
  return text + (hint ? `\n\n[经验卡提示 · 人类审核过的]\n${hint}` : '');
}

export function writeTools(svc: ProjectHubService): ToolDef[] {
  return bindTools(WRITE_DECLS, {
    proj_update: async (args) =>
      json(
        await svc.updateProject(
          reqStr(args, 'projectId'),
          { name: args.name, summary: args.summary, status: args.status, tags: args.tags },
          'ai',
          optInt(args, 'expectedRevision'),
        ),
      ),

    proj_step_add: async (args) =>
      json(await svc.addStep(reqStr(args, 'projectId'), { title: reqStr(args, 'title'), order: optInt(args, 'order') }, 'ai')),

    proj_step_update: async (args) =>
      json(
        await svc.updateStep(
          reqStr(args, 'projectId'),
          reqStr(args, 'stepId'),
          { title: args.title, status: args.status, order: optInt(args, 'order') },
          'ai',
        ),
      ),

    proj_todo_add: async (args) =>
      json(
        await svc.addTodo(
          reqStr(args, 'projectId'),
          { title: reqStr(args, 'title'), detail: args.detail, stepId: optStr(args, 'stepId'), priority: args.priority },
          'ai',
        ),
      ),

    proj_todo_update: async (args) => {
      const todoId = reqStr(args, 'todoId');
      const project = await svc.updateTodo(
        reqStr(args, 'projectId'),
        todoId,
        {
          title: args.title,
          detail: args.detail,
          status: args.status,
          priority: args.priority,
          stepId: args.stepId,
        },
        'ai',
      );
      // 任务进入进行中时提醒:这是经验卡最有用的时刻,而不是每次读项目才看到。
      const todo = project.todos.find((item) => item.id === todoId);
      return args.status === 'doing' ? withExperienceHint(svc, project.id, json(project), todo ? todo.title : undefined) : json(project);
    },

    proj_todo_done: async (args) => {
      const todoId = reqStr(args, 'todoId');
      const project = await svc.completeTodo(reqStr(args, 'projectId'), todoId, optStr(args, 'note'), 'ai');
      const todo = project.todos.find((item) => item.id === todoId);
      return withExperienceHint(svc, project.id, json(project), todo ? todo.title : undefined);
    },

    proj_proposal_add: async (args) =>
      json(await svc.addProposal(reqStr(args, 'projectId'), { title: reqStr(args, 'title'), body: args.body ?? '', revisionOf: args.revisionOf }, 'ai')),

    proj_proposal_update: async (args) =>
      json(
        await svc.updateProposal(
          reqStr(args, 'projectId'),
          reqStr(args, 'proposalId'),
          {
            title: args.title,
            body: args.body,
            status: args.status,
            prediction: args.prediction,
            windowHours: args.windowHours,
            minEvidence: args.minEvidence,
            metrics: args.metrics,
          },
          'ai',
        ),
      ),

    proj_doc_write: async (args, ctx) => {
      if (typeof args.content !== 'string') throw new Error('参数 content 必须是字符串');
      const mode = optStr(args, 'mode') ?? 'replace';
      if (!['create', 'replace', 'append'].includes(mode)) throw new Error('mode 只能是 create、replace 或 append');
      return json(
        await svc.writeDoc(
          reqStr(args, 'projectId'),
          reqStr(args, 'path'),
          args.content,
          { mode: mode as 'create' | 'replace' | 'append', expectedSha256: optStr(args, 'expectedSha256'), signal: ctx.signal },
          'ai',
        ),
      );
    },

    proj_doc_delete: async (args) =>
      json(await svc.deleteDoc(reqStr(args, 'projectId'), reqStr(args, 'path'), optStr(args, 'expectedSha256'), 'ai')),

    proj_export: async (args) =>
      json(await svc.exportProject(reqStr(args, 'projectId'), optStr(args, 'path'), 'ai')),

    proj_scaffold: async (args) => json(await svc.scaffoldProject(reqStr(args, 'projectId'), 'ai')),

    proj_sync_docs: async (args) => json(await svc.syncProjectDocs(reqStr(args, 'projectId'), 'ai')),

    proj_think: async (args) =>
      json(await svc.appendThinking(reqStr(args, 'projectId'), { text: reqStr(args, 'text'), title: optStr(args, 'title') })),

    proj_note: async (args) =>
      json(await svc.appendCoopNote(reqStr(args, 'projectId'), { kind: reqStr(args, 'kind'), text: reqStr(args, 'text') })),

    proj_evolve: async (args) =>
      json(
        await svc.appendEvolution(
          reqStr(args, 'projectId'),
          { kind: reqStr(args, 'kind'), text: reqStr(args, 'text'), title: optStr(args, 'title') },
        ),
      ),

    proj_experience_propose: async (args) => json(await svc.proposeExperience(args, 'ai')),

    proj_experience_feedback: async (args) =>
      json(await svc.experienceFeedback(reqStr(args, 'id'), args.helpful === true)),

    proj_eval_run: async (args) => json(await svc.runEval(reqStr(args, 'cardId'), 'ai')),
  });
}
