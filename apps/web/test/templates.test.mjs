// Roda com: node --test "test/*.test.mjs"   (Node >= 22.18, que le .ts direto)
// Precisa de um Postgres com a migracao aplicada:
//   TEST_GROUPS_DB_URL        conexao da role groups_app
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import {
  TemplateNotFound,
  TemplatesUnavailable,
  templatesRepository,
} from "../src/lib/templates/repository.ts";
import { templateBody, templateId, templatePatch } from "../src/lib/templates/schema.ts";

const url = process.env.TEST_GROUPS_DB_URL;
if (!url) throw new Error("defina TEST_GROUPS_DB_URL");

const sql = postgres(url, { max: 2, prepare: false, onnotice: () => {} });
const repo = templatesRepository(sql);

const A = 900001;
const B = 900002;
const body = (extra = {}) =>
  templateBody.parse({
    name: "Projeto padrão",
    group_name_base: "Projeto — ",
    description: "Contexto",
    participants: [{ name: "Ana Conceição", phone_number: "+5511999990000" }],
    announce: true,
    ...extra,
  });

const clean = () => sql`DELETE FROM group_templates WHERE account_id IN (${A}, ${B})`;
before(clean);
after(async () => {
  await clean();
  await sql.end();
});

test("cria e lista com todos os campos, na ordem de criacao", async () => {
  const first = await repo.create(A, body());
  const second = await repo.create(A, body({ name: "Segundo" }));

  const list = await repo.list(A);
  assert.deepEqual(list.map((t) => t.id), [first.id, second.id]);
  assert.deepEqual(list[0].participants, [
    { name: "Ana Conceição", phone_number: "+5511999990000" },
  ]);
  assert.equal(list[0].announce, true);
  assert.equal(list[0].restrict, false);
  assert.equal(new Date(list[0].created_at).toISOString(), list[0].created_at);
  assert.equal("account_id" in list[0], false);
  await clean();
});

test("participants vai como array JSON, nao como texto", async () => {
  const { id } = await repo.create(A, body());
  const [row] = await sql`
    SELECT jsonb_typeof(participants) AS tipo, participants->0->>'name' AS nome
    FROM group_templates WHERE id = ${id}`;
  assert.deepEqual({ ...row }, { tipo: "array", nome: "Ana Conceição" });
  await clean();
});

test("uma conta nao le, nao edita e nao apaga o modelo da outra", async () => {
  const mine = await repo.create(A, body());

  assert.deepEqual(await repo.list(B), []);
  await assert.rejects(repo.update(B, mine.id, { name: "invadido" }), TemplateNotFound);
  await repo.remove(B, mine.id);

  const [still] = await repo.list(A);
  assert.equal(still.name, "Projeto padrão");
  await clean();
});

test("o corpo da requisicao nao consegue escolher a conta", async () => {
  const input = body({ account_id: B, id: "00000000-0000-0000-0000-000000000000" });
  const created = await repo.create(A, input);

  assert.notEqual(created.id, "00000000-0000-0000-0000-000000000000");
  assert.equal((await repo.list(B)).length, 0);
  assert.equal((await repo.list(A)).length, 1);
  await clean();
});

test("edicao parcial so muda o que veio", async () => {
  const created = await repo.create(A, body());
  const updated = await repo.update(A, created.id, templatePatch.parse({ name: "Novo nome" }));

  assert.equal(updated.name, "Novo nome");
  assert.equal(updated.group_name_base, "Projeto — ".trim());
  assert.equal(updated.description, "Contexto");
  assert.equal(updated.participants.length, 1);
  assert.equal(updated.announce, true);
  assert.ok(updated.updated_at >= created.updated_at);
  await clean();
});

test("editar troca o time inteiro e apagar remove", async () => {
  const created = await repo.create(A, body());
  const updated = await repo.update(A, created.id, templatePatch.parse({ participants: [] }));
  assert.deepEqual(updated.participants, []);

  await repo.remove(A, created.id);
  assert.deepEqual(await repo.list(A), []);
  await assert.rejects(repo.update(A, created.id, { name: "x" }), TemplateNotFound);
});

test("texto com SQL e gravado como texto", async () => {
  const evil = "x'); DROP TABLE group_templates; --";
  const created = await repo.create(A, body({ name: evil }));
  assert.equal(created.name, evil);
  assert.equal((await repo.list(A))[0].name, evil);
  await clean();
});

test("id invalido e edicao vazia sao recusados antes do banco", () => {
  assert.equal(templateId.safeParse("1 OR 1=1").success, false);
  assert.equal(templatePatch.safeParse({}).success, false);
  assert.equal(templatePatch.safeParse({ name: "" }).success, false);
});

test("banco fora do ar vira mensagem clara, sem detalhe tecnico", async () => {
  const down = postgres("postgres://x:y@127.0.0.1:1/z", { connect_timeout: 1, max: 1 });
  for (const broken of [templatesRepository(down), templatesRepository(null)]) {
    await assert.rejects(broken.list(A), (err) => {
      assert.ok(err instanceof TemplatesUnavailable);
      assert.match(err.message, /indisponíveis/);
      assert.doesNotMatch(err.message, /ECONNREFUSED|GROUPS_DB_URL|127\.0\.0\.1/);
      return true;
    });
  }
  await down.end({ timeout: 0 });
});

test("a role do app nao altera a estrutura nem cria objeto", async () => {
  for (const command of [
    "DROP TABLE group_templates",
    "ALTER TABLE group_templates ADD COLUMN x int",
    "TRUNCATE group_templates",
    "CREATE TABLE public.invasor (id int)",
    "CREATE ROLE invasor",
    "CREATE DATABASE invasor",
  ]) {
    await assert.rejects(sql.unsafe(command), { code: "42501" }, command);
  }
});
