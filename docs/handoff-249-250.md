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

Da un clone dedicato con Docker, Supabase CLI nel PATH e npm ci completato, avviare uno stack locale vuoto senza seed (impostare temporaneamente `[db.seed]` con `enabled = false` nella configurazione locale prima di `supabase start`). Dalla radice del repository eseguire `node scripts/provision-partner-demo.mjs`. Lo script richiede l’API locale sulla porta 54321 e il container del progetto hotsflow-core. Verifica che hotel, partner e utenti siano assenti prima di usare Auth Admin. Crea tre account con password casuali, una struttura e nove richieste. Scrive le credenziali con permessi 0600 in `../partner-demo.json`. Si può indicare un percorso privato esterno al repository come primo argomento. Un file esistente ripete solo i controlli. Dopo la dismissione del sandbox eliminare anche il file privato.

Lo script esegue entrambi i test SQL con rollback e accede con ciascun account via Auth e PostgREST. Controlla catalogo, commissione, richieste e isolamento degli eventi WebSocket aggiornando le revisioni dei partner demo. In caso di provisioning interrotto ripartire con un sandbox vuoto e un nuovo percorso privato.

- Verificare in browser il login dei tre account, due richieste in ingresso e una nello storico per ciascuno, commissione 12%, conferma, rifiuto e Ctrl+Z. Il test SQL ricollega temporaneamente tutti i servizi a un solo partner e verifica la revoca dell'accesso.
- Dopo npm ci eseguire in ordine build, typecheck, lint e test. I moduli workspace generano dichiarazioni necessarie a Web durante la build.

## Risultati e limiti

Build, typecheck e test superati (164 test). Lint senza errori, tre warning React Hooks preesistenti. Entrambi gli script SQL superati su PostgreSQL 15 isolato. Auth GoTrue e PostgREST verificati con tre sessioni distinte. Chromium ha verificato login, routing, commissioni, conferma e Ctrl+Z. Per l'editor varianti e il flusso guest in inglese è stato usato un harness Chromium con risposte simulate.

Lo spazio disco ha impedito di avviare lo stack Supabase completo. Il database ridotto non include pg_cron, pg_net, Storage completo o il server Realtime. Restano da verificare pgTAP integrale, eventi WebSocket tra dispositivi e percorso staff/guest completo su staging. Nessuna migration, operazione su dati o distribuzione in produzione. Per dismettere la demo eliminare esclusivamente il sandbox dedicato. Non importare gli account in un progetto operativo.

## Verifica aggiuntiva del 21 dicembre

Verificati i totali partner di 50 EUR per due persone e 70 EUR per un gruppo di tre. Su PostgreSQL 17 locale con GoTrue, PostgREST e Realtime separati sono passati entrambi gli script SQL e i tre controlli di accesso e isolamento WebSocket. Il test locale ha adattato il recupero della configurazione e il comando psql ai processi separati. La procedura con Supabase CLI completo resta da verificare.

In un secondo database con le modifiche SQL della #246 e il test 105 aggiornato di main sono passate 1.334 asserzioni su 116 file. Schema Storage e permessi ricostruiti, cron e chiamate HTTP simulati. Ripetere la CI dopo l’integrazione della #246 e verificare su staging il percorso completo staff e guest.
