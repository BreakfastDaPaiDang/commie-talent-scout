import {z} from 'zod';
import {MemberRemovalReview, removalReviewProposalInput, removalReviewReadInput} from './member-removal-review.ts';
import {registerJournalFields} from './mcp-journal.ts';
import type {McpReply} from './mcp-members.ts';
import type {Actor, Env} from './types.ts';

export const removalReviewToolNames = ['get_member_removal_review', 'propose_member_removal_review'];
export const removalReviewGuide = [
  '使用 get_member_removal_review 查询正式社员的当前提议数、轮次、有效期、提议理由、观察版本链接和复核任务。已结束的最近一轮通过 previous_round 返回。先读取档案及要引用的确切观察版本。',
  '只有取得 #182 活跃成员投票权的正式社员可提议。网页和 MCP 按同一社员档案每轮计一票，管理员适用同样规则。首票起 30 天内第三位社员提议时自动创建唯一的待领取任务。到期不足三票则下一轮从零开始。',
  '只有用户已明确授权针对该社员、该依据和该理由的提议时，才调用 propose_member_removal_review。使用所连接账号的投票权和刚读取的 round_number。结果不明时先核对 get_request_result；重试须复用原 request_id 和原参数。轮次已变更时重新读取并向用户确认。',
  '复核期间当事人保留身份和原有权限。负责人联系本人、核对三份依据，将事实和本人回应或联系情况报执委会。待裁决时用任务评论记录进展。执委会裁决后把处理结果登记到关联档案，引用该观察并以 removal_review_decided 提交交付。'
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
export function registerRemovalReviewTools(server: any, env: Env, actor: Actor, reply: McpReply) {
  const service = new MemberRemovalReview(env, actor, 'mcp');
  const annotations = {readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false};
  server.registerTool('get_member_removal_review', {
    description: '读取正式社员档案的复核提议进度、30 天有效期、提议理由及观察版本、已发起的任务和本人是否可提议。',
    inputSchema: removalReviewReadInput,
    outputSchema: z.object({
      round_number: z.number(), count: z.number(), required: z.number(), can_propose: z.boolean(), mine: z.boolean(),
      eligibility_unavailable: z.boolean(), round: removalReviewDetailsOutput.nullable(),
      previous_round: removalReviewDetailsOutput.nullable()
    }),
    annotations
  }, (input: z.infer<typeof removalReviewReadInput>) => reply(() => service.summary(input)));
  server.registerTool('propose_member_removal_review', {
    description: '仅经用户明确授权后，以所连接的活跃社员账号对正式社员提交有理由和观察依据的提议。第三票创建待领取复核任务，身份及权限保持有效，清退决定由执委会裁决。',
    inputSchema: removalReviewProposalInput,
    outputSchema: z.object({
      id: z.string(), archive_id: z.string(), round_number: z.number(), expires_at: z.string(),
      count: z.number(), required: z.number(), task_id: z.string().nullable(), triggered: z.boolean()
    }).passthrough(),
    annotations: {...annotations, readOnlyHint: false}
  }, (input: z.infer<typeof removalReviewProposalInput>) => reply(() => service.propose(input)));
}
