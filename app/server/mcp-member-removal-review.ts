import type {McpServer} from '@modelcontextprotocol/server';
import {z} from 'zod';
import {MemberRemovalReview, removalReviewProposalInput, removalReviewReadInput} from './member-removal-review.ts';
import {registerJournalFields} from './mcp-journal.ts';
import type {McpReply} from './mcp-members.ts';
import type {Actor, Env} from './types.ts';

export const removalReviewToolNames = ['get_member_removal_review', 'propose_member_removal_review'];
export const removalReviewGuide = [
  '用 get_member_removal_review 查进度、有效期、提议依据和任务。previous_round 返回最近结束的一轮。',
  '资格沿用 #182。网页与 MCP 每社员每轮共计一票。首票起 30 天内第三票创建一张待领取任务，到期不足三票从零开新轮。',
  '先读档案、观察版本和当前 round_number。取得用户对对象、依据和理由的明确授权后，用所连接账号调用 propose_member_removal_review。结果不明先查 get_request_result，重试沿用原请求。轮次变化后重新确认。',
  '复核期间保留当事人身份和权限。负责人联系本人、核实依据并报执委会。待裁决时记录进展，裁决后记回档案，引用该观察并以 removal_review_decided 交付。'
];
registerJournalFields('get_member_removal_review', ['archive_id']);
registerJournalFields('propose_member_removal_review', ['archive_id', 'round_number', 'observation_id', 'content_version', 'request_id']);

const evidence = z.object({observation_id: z.string(), content_version: z.number(), url: z.string()});
export const removalReviewDetailsOutput = z.object({
  round_number: z.number(), started_at: z.string(), expires_at: z.string(), task_id: z.string().nullable(),
  task_status: z.enum(['open', 'completed', 'expired', 'cancelled']).nullable(),
  proposals: z.array(z.object({
    id: z.string(), member_archive_id: z.string(), name: z.string(), reason: z.string(),
    created_at: z.string(), evidence: evidence.nullable()
  }))
});
export function registerRemovalReviewTools(server: McpServer, env: Env, actor: Actor, reply: McpReply) {
  const service = new MemberRemovalReview(env, actor, 'mcp');
  const annotations = {readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false};
  server.registerTool('get_member_removal_review', {
    description: '读取清退复核进度、有效期、提议依据、关联任务和本人提议资格。',
    inputSchema: removalReviewReadInput,
    outputSchema: z.object({
      round_number: z.number(), count: z.number(), required: z.number(), can_propose: z.boolean(), mine: z.boolean(),
      eligibility_unavailable: z.boolean(), round: removalReviewDetailsOutput.nullable(),
      previous_round: removalReviewDetailsOutput.nullable()
    }),
    annotations
  }, (input: z.infer<typeof removalReviewReadInput>) => reply(() => service.summary(input)));
  server.registerTool('propose_member_removal_review', {
    description: '经用户明确授权后，用所连接的活跃社员账号提交有据的复核提议。第三票发起待领取任务，由执委会裁决。',
    inputSchema: removalReviewProposalInput,
    outputSchema: z.object({
      id: z.string(), archive_id: z.string(), round_number: z.number(), expires_at: z.string(),
      count: z.number(), required: z.number(), task_id: z.string().nullable(), triggered: z.boolean()
    }).passthrough(),
    annotations: {...annotations, readOnlyHint: false}
  }, (input: z.infer<typeof removalReviewProposalInput>) => reply(() => service.propose(input)));
}
