import type { ReadDelivery } from './reading';

export type AttachmentInfo = {
  id: string;
  mime_type: string;
  byte_size: number;
  width: number;
  height: number;
  url: string;
};

export type Observation = {
  reading?: ReadDelivery | null;
  id: string;
  archive_id: string;
  author_id: string;
  author_name: string;
  created_at: string;
  updated_at: string;
  version: number;
  content_version: number;
  body: string;
  occurred_at: string | null;
  deleted: boolean;
  deleted_at: string | null;
  deleted_by: string | null;
  deleted_by_name: string | null;
  editable: boolean;
  deletable: boolean;
  restorable: boolean;
  attachments: AttachmentInfo[];
  author_avatar_url: string;
};
