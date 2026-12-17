FROM evoapicloud/evolution-api:v2.3.7
# Evolution 2.3.7 descarta mensagem de GRUPO quando o participante vem como @lid:
# parsePhoneNumberFromString("+<lid>") -> undefined -> .formatInternational() -> TypeError.
# Afeta enviadas pelo celular (fromMe sempre usa participant) e recebidas @lid sem participantAlt.
# Upstream (main, out/2026) ainda tem o bug. REAPLICAR em qualquer troca de versao da Evolution.
RUN f=/evolution/dist/main.js \
 && test "$(grep -o ').formatInternational()' $f | wc -l)" = 2 \
 && sed -i 's/)\.formatInternational()/)?.formatInternational()||"Participante"/g' $f \
 && test "$(grep -o 'formatInternational()||"Participante"' $f | wc -l)" = 2 \
 && node --check $f

# 2026-11-05: msg de GRUPO reenviada apos falha de descriptografia vem sem key.participant
# (pushName = "<lid>@lid") e o ChatwootService quebra em participant.split -> msg some.
# patch-lidnull.js reconstitui a key. Aborta o build se o codigo da Evolution mudou.
COPY patch-lidnull.js /tmp/patch-lidnull.js
RUN node /tmp/patch-lidnull.js /evolution/dist/main.js \
 && node --check /evolution/dist/main.js \
 && rm /tmp/patch-lidnull.js

# lidfix4: Baileys rc.9 confirma as stanzas <status> do WhatsApp (PR evolution-api#2788)
COPY patch-status-ack.cjs /tmp/patch-status-ack.cjs
RUN node /tmp/patch-status-ack.cjs /evolution

# lidfix5 (2026-12-17): evento de grupo nao consulta mais o WhatsApp. Cada mudanca de
# participante custava 2 consultas sem cache; mexida em massa nos grupos do Mogi deu
# rate-overlimit. patch-group-events.cjs aborta o build se o codigo da Evolution mudou.
COPY patch-group-events.cjs /tmp/patch-group-events.cjs
RUN node /tmp/patch-group-events.cjs /evolution/dist/main.js \
 && node --check /evolution/dist/main.js \
 && rm /tmp/patch-group-events.cjs
