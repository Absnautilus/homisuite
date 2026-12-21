# Handoff per Claude · Experiences e Partner Hub

Branch `chatgpt/experiences-variants`, base `2af03d2`. Riferimenti #249, #250.

## Convivenza con #246

Le due migration del 20 dicembre sono additive. Non modificano le migration dei grant, la suite pgTAP o gli smoke test di #246. La colonna di presenza e la RPC `partner_set_attendance` restano a carico di #246. Fino alla loro disponibilità, la lettura Restaurants riprova senza la colonna mancante su errore 42703 e nasconde i controlli presenza. La fixture E2E abilita Dining per la struttura di test. Verificare insieme le due PR su un reset Supabase completo prima del rilascio.

## Contratti

1. `20261220120000_experience_quotes.sql` aggiunge varianti e condizioni JSONB al catalogo e uno snapshot alla richiesta. Include le colonne contabili mancanti su installazioni pulite con `IF NOT EXISTS`. Controllare i tipi effettivi delle colonne già esistenti prima della migration. Le prenotazioni storiche restano senza snapshot sintetico.
2. L'editor segue il flusso esistente di modifica dopo la creazione. Le fasce sono inclusive, ordinate, positive per numero di partecipanti e senza sovrapposizioni. I vuoti rendono indisponibile la tariffa. Il limite complessivo del servizio rimane valido in aggiunta a quello della variante. L'importo è in EUR, in linea con il listino esistente. Per cambiare numero di partecipanti a una variante prenotata occorre riprenotare.
3. `book_experience` controlla sessione, hotel, modulo, categoria, data e preventivo. Il trigger determina il prezzo anche in caso di inserimento staff. La firma legacy resta utilizzabile per il catalogo semplice. Lo snapshot conserva l'intera mappa delle condizioni. La Guest App richiede conferma esplicita se presenti. I totali originali restano distinti dalle rettifiche contabili delle prenotazioni semplici.
4. `20261220121000_partner_services.sql` mantiene l'identità globale del partner. I collegamenti dei cataloghi e i moduli abilitati determinano le schede disponibili. I taxi mantengono il proprio percorso. Per Specials si usa il tipo esistente `other`. Conferma e rifiuto corrispondono a `in_progress` e `cancelled`. La commissione esposta è quella contrattuale corrente per hotel, senza note interne.
5. Le RPC controllano il partner attivo e l'hotel del servizio. `partner_decide` registra un solo token di annullamento per utente per 30 secondi e controlla la versione della riga. `partner_refresh` pubblica solo identificativo e revisione. Il portale ripiega sulla rilettura ogni 15 secondi se Realtime è indisponibile. Lo storico guest conserva il polling autenticato via token di soggiorno.

## Verifica riproducibile

- Usare un database locale usa e getta, migrato senza seed operativo. Creare tre utenti confermati con Auth Admin createUser e password casuali distinte. Conservare password e chiavi solo nel gestore di segreti locale.
- Eseguire `psql "$LOCAL_DATABASE_URL" -v restaurant_user="$R_ID" -v experience_user="$E_ID" -v special_user="$S_ID" -f scripts/partner-demo.sql`. Lo script rifiuta database con hotel già presenti. Popola una struttura, tre cataloghi, tre contratti e nove prenotazioni.
- Eseguire `psql "$LOCAL_DATABASE_URL" -f scripts/check-experience-quotes.sql` e `psql "$LOCAL_DATABASE_URL" -f scripts/check-partner-services.sql`. Entrambi eseguono rollback. Il secondo richiede le fixture demo iniziali.
- Verificare in browser il login dei tre account, due richieste in ingresso e una nello storico per ciascuno, commissione 12%, conferma, rifiuto e Ctrl+Z. Il test SQL ricollega temporaneamente tutti i servizi a un solo partner e verifica la revoca dell'accesso.
- Dopo npm ci eseguire in ordine build, typecheck, lint e test. I moduli workspace generano dichiarazioni necessarie a Web durante la build.

## Risultati e limiti

Build, typecheck e test superati (164 test). Lint senza errori, tre warning React Hooks preesistenti. Entrambi gli script SQL superati su PostgreSQL 15 isolato. Auth GoTrue e PostgREST verificati con tre sessioni distinte. Chromium ha verificato login, routing, commissioni, conferma e Ctrl+Z. Per l'editor varianti e il flusso guest in inglese è stato usato un harness Chromium con risposte simulate.

Lo spazio disco ha impedito di avviare lo stack Supabase completo. Il database ridotto non include pg_cron, pg_net, Storage completo o il server Realtime. Restano da verificare pgTAP integrale, eventi WebSocket tra dispositivi e percorso staff/guest completo su staging. Nessuna migration, operazione su dati o distribuzione in produzione. Per dismettere la demo eliminare esclusivamente il sandbox dedicato. Non importare gli account in un progetto operativo.
