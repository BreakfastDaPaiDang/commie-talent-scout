import type { Archive, BoundMember } from '../shared/archives.ts';
import { effectiveMemberStatus } from '../rules/archive-states.ts';
import { archiveReminder } from '../rules/archive-reminders.ts';
import { isMemberArchive, type PersonRole, type MemberBasicState } from '../rules/archive-states.ts';
import { contactReminder } from '../rules/contact-reminders.ts';

export type Row = {
  member_work_paused: number;
  linked_account_id: string | null;
  id: string;
  type: 'person' | 'org';
  name: string;
  contacts_json: string;
  links_json: string;
  current_need: string;
  status: string;
  person_role: PersonRole | null;
  member_status: MemberBasicState | null;
  closed: number;
  deleted: number;
  deleted_at: string | null;
  deleted_by: string | null;
  deleted_snapshot_version: number | null;
  last_open_status: string | null;
  avatar_id: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  version: number;
  tag_snapshot_version: number | null;
};

export function present(
  row: Row & { members_json?: string; observation_count?: number; latest_observation?: string | null },
  at = Date.now(),
): Archive {
  const { contacts_json, links_json, members_json, member_work_paused, ...rest } = row;
  const contacts = JSON.parse(contacts_json) as Archive['contacts'];
  return {
    ...rest,
    person_role: row.type === 'person' ? (isMemberArchive(row) ? 'member' : 'external') : null,
    member_status: isMemberArchive(row) ? effectiveMemberStatus(row.member_status, member_work_paused) : null,
    closed: !!row.closed,
    deleted: !!row.deleted,
    update_reminder: archiveReminder({ ...row, closed: !!row.closed, deleted: !!row.deleted }, at),
    contact_reminder: contactReminder(row.type, row.status, contacts),
    contacts,
    links: JSON.parse(links_json),
    observation_count: row.observation_count ?? 0,
    latest_observation: row.latest_observation ?? null,
    members: JSON.parse(members_json ?? '[]').map((m: BoundMember) => ({ ...m, frozen: !!m.frozen })),
    bindings: {},
    tags: [],
  };
}
export const observationSummary =
  '(SELECT count(*) FROM observations o WHERE o.archive_id=a.id AND o.deleted=0) observation_count,(SELECT substr(v.body,1,240) FROM observations o JOIN observation_versions v ON v.observation_id=o.id AND v.version=o.content_version WHERE o.archive_id=a.id AND o.deleted=0 ORDER BY o.updated_at DESC,o.id DESC LIMIT 1) latest_observation';
export const currentMembers =
  "(SELECT json_group_array(json_object('id',m.id,'name',m.name,'frozen',m.frozen)) FROM archive_bindings b JOIN members m ON m.id=b.member_id WHERE b.archive_id=a.id AND b.status=a.status) members_json";
export const allBindings = `(SELECT json_group_array(json_object(
  'status',status,'id',id,'name',name,'frozen',frozen))
  FROM (SELECT b.status,m.id,m.name,m.frozen FROM archive_bindings b
    JOIN members m ON m.id=b.member_id WHERE b.archive_id=a.id ORDER BY m.name,m.id)
) bindings_json`;
