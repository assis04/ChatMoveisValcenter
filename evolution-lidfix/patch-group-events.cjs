// patch-group-events.cjs - Fork Valcenter (2026-12-17). Roda no build da imagem evolution-lidfix (lidfix5).
//
// Incidente 2026-12-17, numero Mogi: 84 mudancas de participante em 52 grupos em 7 min.
// A Evolution 2.3.7 consulta o WhatsApp a CADA evento de grupo, sem cache nem limite:
//   - group-participants.update: findParticipants (so para enriquecer o webhook) +
//     updateGroupMetadataCache = 2 consultas por evento;
//   - groups.update: updateGroupMetadataCache = 1 consulta por grupo.
// Resultado: rate-overlimit (190 consultas recusadas). Se a rajada dura, o WhatsApp desloga o numero.
//
// Fix: evento de grupo nao consulta mais o WhatsApp.
//   1. Os dois eventos apagam a metadata do grupo do cache em vez de buscar de novo. A busca
//      acontece uma vez, no proximo uso (getGroupMetadataCache, ex.: envio para o grupo).
//   2. O participantsData do webhook sai do cache, sem rede. Nenhuma instancia assina
//      GROUP_PARTICIPANTS_UPDATE (conferido em 2026-12-17); quem acabou de entrar vem sem telefone.
//   3. updateGroupMetadataCache junta buscas simultaneas do mesmo grupo numa so.
//
// Uso: node patch-group-events.cjs /evolution/dist/main.js   (aborta se o codigo mudou)
'use strict';
const fs = require('fs');

const file = process.argv[2];
const fail = (msg) => {
  console.error('PATCH GROUP-EVENTS ABORTADO: ' + msg);
  process.exit(1);
};
let src = fs.readFileSync(file, 'utf8');
const count = (hay, needle) => hay.split(needle).length - 1;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const MARK = '/*group-events-fix*/';

if (src.includes(MARK)) fail('patch ja aplicado');

const DEF = 'async updateGroupMetadataCache(e){try{let t=await this.client.groupMetadata(e),';
if (count(src, DEF) !== 1) fail('definicao do updateGroupMetadataCache mudou (' + count(src, DEF) + 'x)');

// Nome minificado do cache de metadata de grupo, tirado da propria definicao.
const at = src.indexOf(DEF);
const found = /await ([\w$]+)\.set\(e,\{timestamp:Date\.now\(\),data:t\}\)/.exec(src.slice(at, at + 600));
if (!found) fail('gravacao no cache nao encontrada no updateGroupMetadataCache');
const C = found[1];
const engine = new RegExp(
  'var ' + esc(C) + '=new [\\w$]+\\(new [\\w$]+\\([\\w$]+,"groups"\\)\\.getEngine\\(\\)\\)',
);
if (!engine.test(src)) fail('"' + C + '" nao e o cache de grupos');

const PART_HEAD = '"group-participants.update":async e=>{';
const edits = [
  // 1. groups.update: invalida em vez de buscar
  [
    'e.forEach(t=>{(0,R.isJidGroup)(t.id)&&this.updateGroupMetadataCache(t.id)})',
    'e.forEach(t=>{(0,R.isJidGroup)(t.id)&&' + C + '.delete(t.id).catch(()=>{})})',
  ],
  // 2. group-participants.update: enriquecimento do webhook so pelo cache
  [
    'let o=await this.findParticipants({groupJid:e.id});',
    'let o={participants:(await ' + C + '.get(e.id).catch(()=>null))?.data?.participants||[]};',
  ],
  // 1. group-participants.update: invalida em vez de buscar
  [
    'this.updateGroupMetadataCache(e.id)}};this.labelHandle=',
    C + '.delete(e.id).catch(()=>{})}};this.labelHandle=',
  ],
  // 3. buscas simultaneas do mesmo grupo viram uma so
  [
    DEF,
    '__groupMetadataOnce(e){let m=this.__groupMetadataInflight||(this.__groupMetadataInflight=new Map),p=m.get(e);' +
      'return p||(p=this.client.groupMetadata(e).finally(()=>m.delete(e)),m.set(e,p),p)}' +
      MARK +
      'async updateGroupMetadataCache(e){try{let t=await this.__groupMetadataOnce(e),',
  ],
];
for (const [from] of edits) {
  if (count(src, from) !== 1) fail('ancora mudou (' + count(src, from) + 'x): ' + from.slice(0, 70));
}

// As ancoras precisam estar nos handlers certos.
if (count(src, PART_HEAD) !== 1) fail('handler group-participants.update nao encontrado');
const head = src.indexOf(PART_HEAD);
const before = head - src.indexOf(edits[0][0]);
if (before < 0 || before > 300) fail('ancora do groups.update fora do lugar (distancia ' + before + ')');
for (const i of [1, 2]) {
  const d = src.indexOf(edits[i][0]) - head;
  if (d < 0 || d > 3000) fail('ancora ' + i + ' fora do handler de participantes (distancia ' + d + ')');
}

for (const [from, to] of edits) src = src.replace(from, () => to);

// So o getGroupMetadataCache (uso sob demanda) continua buscando.
const left = count(src, 'this.updateGroupMetadataCache(');
if (left !== 2) fail('esperava 2 chamadas restantes (getGroupMetadataCache), achei ' + left);
if (count(src, 'this.findParticipants({groupJid:e.id})') !== 0) fail('findParticipants ainda no handler');

fs.writeFileSync(file, src);
console.log('group-events-fix aplicado (cache: ' + C + ')');
