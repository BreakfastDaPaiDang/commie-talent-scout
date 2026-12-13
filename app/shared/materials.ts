export type MaterialInfo = {
  id: string;
  archive_id: string;
  owner_id: string;
  owner_name: string;
  name: string;
  description: string;
  mime_type: string;
  byte_size: number;
  sha256: string;
  state: string;
  deleted: boolean;
  version: number;
  created_at: string;
  updated_at: string;
  editable: boolean;
  download_url: string;
  preview_url: string | null;
  reference_url: string;
};

export type MaterialCapacity = {
  limit_bytes: number;
  used_bytes: number;
  reserved_bytes: number;
  available_bytes: number;
  version: number;
  count: number;
  default_bytes: number;
  max_file_bytes: number;
};
