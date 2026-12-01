import postgres from "postgres";

// Banco proprio da Gestao de Grupos (groups_db, no Postgres da VPS). SERVIDOR-ONLY.
// A role groups_app so le/grava linhas das tabelas do app (infra/groups-db/).

let sql: postgres.Sql | null = null;

export function groupsDb(): postgres.Sql | null {
  const url = process.env.GROUPS_DB_URL;
  if (!url) return null;
  sql ??= postgres(url, {
    max: 3,
    idle_timeout: 60,
    connect_timeout: 5,
    prepare: false,
    connection: { application_name: "gestao-grupos-app", statement_timeout: 5_000 },
  });
  return sql;
}
