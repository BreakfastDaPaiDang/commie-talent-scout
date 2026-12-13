import { z } from 'zod';
import { requestId, expectedVersion } from './commands.ts';
import { personStates, orgStates, memberBasicStates } from '../rules/archive-states.ts';

export const archiveType = z.enum(['person', 'org']);
const contact = z
  .object({
    type: z.string().trim().min(1).max(40),
    value: z.string().trim().min(1).max(500),
    note: z.string().trim().max(500).default(''),
  })
  .strict()
  .refine((c) => c.type.toUpperCase() !== 'QQ' || /^\d{5,20}$/.test(c.value), {
    message: 'QQ 使用 5–20 位数字字符串',
    path: ['value'],
  });
const link = z
  .object({
    label: z.string().trim().max(100).default(''),
    url: z
      .url()
      .max(2000)
      .refine((v) => ['https:', 'http:'].includes(new URL(v).protocol), '链接仅支持 http 或 https'),
  })
  .strict();
const profile = {
  name: z.string().trim().min(1, '名称不能为空').max(120),
  contacts: z.array(contact).max(20).default([]),
  links: z.array(link).max(20).default([]),
};
const statusInput = z.enum([...personStates, ...orgStates]);
const memberIds = z
  .array(z.uuid())
  .max(50)
  .transform((ids) => [...new Set(ids)].sort());
const currentNeed = z.string().trim().max(5000);
export const archiveCreateInput = z
  .object({
    type: archiveType,
    ...profile,
    linked_account_id: z.uuid().nullable().default(null),
    current_need: currentNeed.default(''),
    member_status: z.enum(memberBasicStates).optional(),
    status: statusInput.default('\u89c6\u5978\u89c2\u5bdf'),
    member_ids: memberIds.default([]),
    request_id: requestId,
  })
  .strict();
export const archiveUpdateInput = z
  .object({
    id: z.uuid(),
    expected_version: expectedVersion,
    ...profile,
    linked_account_id: z.uuid().nullable().optional(),
    current_need: currentNeed.optional(),
    contacts: z.array(contact).max(20),
    links: z.array(link).max(20),
    request_id: requestId,
  })
  .strict();
export const archiveStateInput = z
  .object({
    id: z.uuid(),
    expected_version: expectedVersion,
    status: statusInput,
    member_status: z.enum(memberBasicStates).optional(),
    membership_action: z.enum(['leave', 'to_friend']).optional(),
    deadline_at: z.string().datetime().optional(),
    member_ids: memberIds,
    request_id: requestId,
  })
  .strict();
export const archiveDeletionInput = z
  .object({ id: z.uuid(), expected_version: expectedVersion, request_id: requestId })
  .strict();
export const archiveListInput = z.object({
  type: archiveType,
  person_scope: z
    .enum(['all', 'external', 'members'])
    .default('all')
    .describe(
      'Person range: external excludes members; members includes joined people; all preserves existing queries.',
    ),
  deleted: z.union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')]).default(false),
  query: z.string().trim().max(200).default(''),
  scope: z
    .enum(['all', 'mine', 'unread'])
    .default('all')
    .describe('mine 为关联我：当前状态关联成员包含调用者，不限工作或开启状态，仍遵循其他筛选和删除权限。'),
  status: z.string().max(80).default(''),
  member_status: z.enum([...memberBasicStates, '']).default(''),
  member_id: z.union([z.uuid(), z.literal('')]).default(''),
  closed: z.enum(['all', 'open', 'closed']).default('all'),
  closed_history: z
    .enum(['30', '90', 'all'])
    .default('all')
    .describe('已关闭档案的关闭时间范围：最近30天、90天或全部。仅影响关闭档案；未传时保留全部历史，网页默认30天。'),
  tag_ids: z
    .array(z.uuid())
    .max(30)
    .default([])
    .describe(
      '按当前词库类别分组：同类别任一标签匹配、不同类别同时匹配。关闭档案按冻结绑定匹配稳定标签 ID；仅计入当前成员可见的来源。',
    ),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  before: z.string().max(150).optional(),
});
