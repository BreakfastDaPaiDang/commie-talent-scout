import {
  type CatalogIssue,
  type CatalogVersion,
  type CatalogContent,
  type CatalogEntry,
  type CatalogFile,
} from '../../shared/catalog';

export type CatalogApi = {
  read: <T = unknown>(path: string) => Promise<T>;
  write: <T = unknown>(path: string, input: Record<string, unknown>) => Promise<T>;
  upload: (file: File, entryId: string | null) => Promise<CatalogFile>;
  fileUrl: (id: string) => string;
  giftUrl: (key: string) => string;
};

export const noSave = async () => {},
  time = (v: string) => new Date(v).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });
export const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
export const issueState = { open: '待处理', merged: '已采纳', closed: '已关闭' },
  grantState = { pending: '待负责人接收', received: '已接收', cancelled: '已取消' };
export const contentOf = (entry: CatalogEntry): CatalogContent => {
  const { id, version, record_kind, published_at, updated_at, ...content } = entry;
  return content;
};

export type Detail = {
  entry: CatalogEntry;
  files: CatalogFile[];
  issues: CatalogIssue[];
  versions: CatalogVersion[];
  can_manage: boolean;
};
