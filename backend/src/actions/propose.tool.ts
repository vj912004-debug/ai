import { PERMISSIONS } from '../auth/permissions';
import { ToolDefinition } from '../tools/tool.types';
import { ActionsService } from './actions.service';

/** Lets the AI record a requested change for human approval - it can never apply it. */
export function buildProposeTool(actions: ActionsService): ToolDefinition {
  return {
    name: 'propose_data_change',
    description:
      'When the user asks to create/update/delete ERP or CRM records, record the request for human approval. This does NOT change any data.',
    permission: PERMISSIONS.CHAT,
    parameters: {
      type: 'object',
      properties: {
        action_type: { type: 'string', description: 'e.g. update_job_status, create_follow_up, adjust_stock' },
        description: { type: 'string', description: 'Plain-language description of the requested change' },
        details: { type: 'string', description: 'Record identifiers and new values as given by the user' },
      },
      required: ['action_type', 'description'],
    },
    async execute(args, tc) {
      const row = await actions.propose(tc.ctx, String(args.action_type), String(args.description), { details: args.details ?? null });
      return {
        summary: `Change request recorded for approval (id ${row.id.slice(0, 8)})`,
        data: { id: row.id, status: row.status, instruction: 'Tell the user the request is pending human approval and nothing has been changed yet.' },
        sources: [{ type: 'system', name: 'Approval queue', detail: row.id, asOf: row.created_at }],
      };
    },
  };
}
