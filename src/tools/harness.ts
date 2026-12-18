/** 委派工具:调用白名单 Harness 或 host.cognition,并支持取消。 */
import type { ToolDef } from 'cortico/core/types.ts';
import type { ProjectHubService } from '../core/service.ts';
import { HARNESS_TOOL_NAMES, PROJ_TOOL_DECLS } from './decls.ts';
import { bindTools, json, reqStr, optStr } from './common.ts';

const HARNESS_DECLS = PROJ_TOOL_DECLS.filter((d) => HARNESS_TOOL_NAMES.includes(d.name));

export function harnessTools(svc: ProjectHubService): ToolDef[] {
  return bindTools(HARNESS_DECLS, {
    proj_harness_run: async (args, ctx) => {
      const run = await svc.requestHarness(
        {
          harnessId: reqStr(args, 'harnessId'),
          prompt: reqStr(args, 'prompt'),
          projectId: optStr(args, 'projectId'),
          todoId: optStr(args, 'todoId'),
          proposalId: optStr(args, 'proposalId'),
        },
        'ai',
      );
      // 长耗时委派:interrupt 时取消子进程(若工具所在轮被打断)。
      if (ctx.signal) {
        ctx.signal.addEventListener('abort', () => {
          void svc.cancelHarness(run.id).catch(() => {});
        }, { once: true });
      }
      return json({
        note:
          run.status === 'pending-approval'
            ? '已排队,等待人类在「委派」面板批准后才能执行。不要声称它已经运行。'
            : run.status === 'running'
              ? '已启动;结束后会以 project-hub.harness-finished 事件通知。'
              : '已结束。',
        run,
      });
    },

    proj_harness_cancel: async (args) => json(await svc.cancelHarness(reqStr(args, 'runId'))),
  });
}
