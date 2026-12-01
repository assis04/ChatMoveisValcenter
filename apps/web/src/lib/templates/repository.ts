import type postgres from "postgres";
import type { GroupTemplate, GroupTemplateParticipant } from "@/types";

// Modelos de grupo no groups_db. Toda consulta leva o account_id do token
// assinado: e o que isola uma conta da outra.

export class TemplatesUnavailable extends Error {
  constructor(cause: unknown) {
    super("Os modelos de grupo estão indisponíveis agora. Tente de novo em alguns instantes.");
    this.name = "TemplatesUnavailable";
    this.cause = cause;
  }
}

export class TemplateNotFound extends Error {
  constructor() {
    super("Este modelo não existe mais. Recarregue a lista.");
    this.name = "TemplateNotFound";
  }
}

export interface TemplateFields {
  name: string;
  group_name_base: string;
  description: string;
  participants: GroupTemplateParticipant[];
  announce: boolean;
  restrict: boolean;
}

type Row = Omit<GroupTemplate, "created_at" | "updated_at"> & {
  created_at: Date;
  updated_at: Date;
};

const COLUMNS = [
  "id",
  "name",
  "group_name_base",
  "description",
  "participants",
  "announce",
  "restrict",
  "created_at",
  "updated_at",
];

const toTemplate = (row: Row): GroupTemplate => ({
  ...row,
  created_at: row.created_at.toISOString(),
  updated_at: row.updated_at.toISOString(),
});

// So o codigo vai pro log: a mensagem do banco pode trazer dados do modelo.
async function run<T>(query: () => Promise<T>): Promise<T> {
  try {
    return await query();
  } catch (err) {
    const code = (err as { code?: unknown } | null)?.code;
    console.error("[templates] falha no banco:", typeof code === "string" ? code : "desconhecida");
    throw new TemplatesUnavailable(err);
  }
}

export function templatesRepository(sql: postgres.Sql | null) {
  const db = (): postgres.Sql => {
    if (!sql) throw Object.assign(new Error("GROUPS_DB_URL ausente"), { code: "SEM_CONFIG" });
    return sql;
  };
  const values = (fields: Partial<TemplateFields>) => {
    const { participants, ...rest } = fields;
    const out: Record<string, unknown> = { ...rest };
    if (participants !== undefined) {
      out.participants = db().json(participants as unknown as postgres.JSONValue);
    }
    return out;
  };

  return {
    list: (accountId: number): Promise<GroupTemplate[]> =>
      run(async () => {
        const q = db();
        const rows = await q<Row[]>`
          SELECT ${q(COLUMNS)} FROM group_templates
          WHERE account_id = ${accountId}
          ORDER BY created_at, id
        `;
        return rows.map(toTemplate);
      }),

    create: (accountId: number, fields: TemplateFields): Promise<GroupTemplate> =>
      run(async () => {
        const q = db();
        const [row] = await q<Row[]>`
          INSERT INTO group_templates ${q({ ...values(fields), account_id: accountId })}
          RETURNING ${q(COLUMNS)}
        `;
        return toTemplate(row as Row);
      }),

    update: async (
      accountId: number,
      id: string,
      fields: Partial<TemplateFields>,
    ): Promise<GroupTemplate> => {
      const row = await run(async () => {
        const q = db();
        const [updated] = await q<Row[]>`
          UPDATE group_templates SET ${q(values(fields))}
          WHERE id = ${id} AND account_id = ${accountId}
          RETURNING ${q(COLUMNS)}
        `;
        return updated;
      });
      if (!row) throw new TemplateNotFound();
      return toTemplate(row);
    },

    remove: (accountId: number, id: string): Promise<void> =>
      run(async () => {
        await db()`DELETE FROM group_templates WHERE id = ${id} AND account_id = ${accountId}`;
      }),
  };
}
