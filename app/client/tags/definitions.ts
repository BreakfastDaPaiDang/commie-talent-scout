export type Kind = 'person' | 'org';
export type Definition = {
  id: string;
  type: Kind;
  name: string;
  description: string;
  category_id?: string;
  category_name?: string;
  color: string;
  version: number;
  enabled: number;
  deleted?: number;
  category_deleted?: number;
  merged_into?: string | null;
};
export type Counts = { archives: number; bindings: number; open: number; closed: number };
export type Detail = {
  definition: Definition;
  counts: Counts;
  can_administer: boolean;
  history: { version: number; definition: Definition & { reason?: string }; actor_name: string; created_at: string }[];
  next_cursor: number | null;
};
export type Impact = {
  preview_id: string;
  diff: { field: string; before: unknown; after: unknown }[];
  counts: Counts;
  changed: boolean;
};
export const fields: Record<string, string> = { name: '名称', description: '释义', category_id: '类别', color: '颜色' };
export const fullName = (d: Definition) => (d.category_name ? `${d.category_name}：${d.name}` : d.name);
