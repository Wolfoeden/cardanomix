import type { Me } from "../shared/types";
import { toIso, type AppContext } from "./context";
import type { Queryable } from "./db";

export interface UserRow {
  id: string;
  identity: string;
  receive_address: string;
  display_name: string;
  is_banned: boolean;
  created_at: Date | string;
}

export async function findUser(db: Queryable, id: string): Promise<UserRow | null> {
  const { rows } = await db.query<UserRow>("select * from users where id = $1", [id]);
  return rows[0] ?? null;
}

export function isAdmin(ctx: AppContext, identity: string): boolean {
  return ctx.config.adminIdentities.has(identity);
}

export function toMe(row: UserRow, admin: boolean): Me {
  return {
    id: row.id,
    displayName: row.display_name,
    createdAt: toIso(row.created_at),
    identity: row.identity,
    receiveAddress: row.receive_address,
    isAdmin: admin,
  };
}
