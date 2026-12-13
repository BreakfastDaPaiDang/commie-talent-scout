import type { Actor } from './types.ts';

export function referenceVisibility(actor: Actor) {
  return {
    sql: "(ar.deleted=0 OR ?='admin') AND (o.deleted=0 OR o.author_id=? OR ?='admin')",
    args: [actor.role, actor.id, actor.role],
  };
}
