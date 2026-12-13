import { z } from 'zod';

const uuid = z.uuid(),
  text = (max: number) => z.string().trim().max(max),
  request = { request_id: uuid };
export const contentSchema = z
  .object({
    name: text(120).min(1),
    kind: text(60).default(''),
    purposes: z.array(text(80).min(1)).max(30).default([]),
    capacity: z.number().int().min(0).max(100000).nullable().default(null),
    active: z.boolean().default(true),
    deleted: z.boolean().default(false),
    note: text(20000).default(''),
    group_id: uuid.nullable().default(null),
    owner_id: uuid.nullable().default(null),
    collaborator_ids: z.array(uuid).max(30).default([]),
    provider: text(1000).default(''),
    conditions: text(4000).default(''),
    contact: text(2000).default(''),
    requirements: text(5000).default(''),
    time_commitment: text(1000).default(''),
    support: text(4000).default(''),
    headcount: z.number().int().min(0).max(100000).nullable().default(null),
    attachment_ids: z.array(uuid).max(30).default([]),
    source: text(2000).default(''),
  })
  .strict();
export const groupSchema = z
  .object({ name: text(120).min(1), description: text(3000).default(''), maintainer_ids: z.array(uuid).min(1).max(30) })
  .strict();
export const catalogSchemas = {
  list: z.object({
    search: text(100).default(''),
    kind: z.enum(['all', 'resource', 'position']).default('all'),
    offset: z.coerce.number().int().min(0).default(0),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    include_deleted: z.union([z.boolean(), z.enum(['true', 'false'])]).default(false),
  }),
  publish: z
    .object({ ...request, id: uuid, record_kind: z.enum(['resource', 'position']), content: contentSchema })
    .strict(),
  group: z.object({ ...request, id: uuid, content: groupSchema }).strict(),
  issue: z
    .object({
      ...request,
      id: uuid,
      target_type: z.enum(['entry', 'group']),
      target_id: uuid,
      base_version: z.number().int().positive(),
      title: text(200).min(1),
      body: text(15000).min(1),
      proposal: z.union([contentSchema, groupSchema]).nullable().default(null),
    })
    .strict(),
  comment: z.object({ ...request, issue_id: uuid, body: text(10000).min(1) }).strict(),
  resolve: z
    .object({
      ...request,
      issue_id: uuid,
      expected_version: z.number().int().positive(),
      action: z.enum(['merge', 'close']),
      result: text(5000).min(1),
    })
    .strict(),
  grant: z
    .object({
      ...request,
      id: uuid,
      entry_id: uuid,
      recipient_name: text(120).min(1),
      recipient_archive_id: uuid.nullable().default(null),
      receiver_id: uuid,
      note: text(3000).default(''),
    })
    .strict(),
  grantAction: z
    .object({
      ...request,
      id: uuid,
      expected_version: z.number().int().positive(),
      action: z.enum(['receive', 'revoke', 'rotate']),
      result: text(3000).min(1),
    })
    .strict(),
};
