# Guest lifecycle: one reservation, pre/in/post-stay

Status: architecture decision; **not implemented by this document**. Captures
the agreed design before the first implementation PR (see "Work order"
below). Supersedes `docs/guest-access.md`'s note that `reservation_id` on
`guest_sessions` is opaque `text` and that "the core doesn't own a
reservation/room/PMS model": the `reservations` table already exists
(`20260912120000_reservations`) and this document is the "separate
guest-domain design" `docs/hotel-core-rooms-stays.md` gates a real guest
table on.

## Principle: HomiSuite works fully with zero PMS connected

A PMS (OPERA or any other) is never required. It's one of four sources for
reservation data, in increasing cost and decreasing manual effort:

| Fonte | Come funziona | Costo | Per chi |
| --- | --- | --- | --- |
| Inserimento manuale | Camera, cognome e date in pochi secondi; PIN/QR generati da soli | Incluso | Tutti, anche senza PMS |
| Import da file | L'hotel esporta dal PMS la lista arrivi/ospiti in casa (CSV/Excel) e la carica; colonne abbinate una volta sola | Incluso | Qualsiasi PMS |
| Report via email | Il PMS invia un report ogni mattina a un indirizzo HomiSuite, importato da solo (riusa Smart Inbox, che già riceve e legge email) | Incluso | PMS con report programmati (quasi tutti) |
| API PMS (OPERA e altri) | Sincronizzazione automatica in tempo reale | Add-on a pagamento | Chi ha budget e vuole zero lavoro manuale |

Manuale, file ed email restano **inclusi in ogni piano**; solo l'API è un
add-on. `reservations.source` (oggi `manual`/`opera`) diventa l'enum che
registra quale di queste quattro ha creato la riga — `opera` resta per l'API
specifica, con `file_import`/`email_import` come nuovi valori e `manual`
invariato.

Quello che segue (chiusura automatica, import, pre/in/post) va costruito
**sullo stesso meccanismo per tutte e quattro le fonti**: ogni miglioramento
vale per chi non ha budget quanto per chi ha l'API.

## The model: reservation as the one thread

| Livello | Cosa rappresenta | Esiste oggi? |
| --- | --- | --- |
| Ospite (`guests`) | La persona: nome, email, telefono, lingua, consensi | No — da creare |
| Prenotazione (`reservations`) | Il filo unico, dalla conferma a dopo la partenza: date, codice, canale, note | Sì — va arricchita |
| Soggiorno (`stays`) | L'occupazione fisica di una camera | Sì — resta com'è |

`stays` is untouched: the room+surname login and the double-room guard
already work on it. A room change creates a second `stays` row; the
reservation stays one. `reservations.guest_id` is the new link to the
`guests` table (nullable at first — a manual entry may not have one yet).

## States: pre / in / post live on the reservation

`reservation_status` adds `checked_out` to its existing `upcoming` /
`checked_in` / `cancelled` / `no_show`:

```
upcoming (pre) → checked_in (in) → checked_out (post)
```

- **Check-in** (reception button, file import, or API): the reservation
  moves to `checked_in`, gets a room, and creates (or links) the `stays` row.
- **At `departure_date`**: moves on its own to `checked_out`; the room PIN
  stops working — with or without a PMS. This is the single highest-value
  fix for the manual-entry hotel today (currently nothing closes a stay
  automatically).

## One guest link for the whole trip

The guest gets one personal link at confirmation (email or WhatsApp), used
throughout. What it shows changes by phase, access level unchanged in kind:

| Fase | Cosa vede l'ospite | Livello di accesso |
| --- | --- | --- |
| Pre | Benvenuto, orario arrivo, richieste (transfer, cena, early check-in), check-in online con documenti | medio (link personale) |
| In | Richieste in camera, housekeeping, chatbot, ristoranti ed esperienze | medio; alto per azioni a pagamento |
| Post | Grazie, richiesta recensione, oggetti dimenticati, offerta per tornare | basso, quasi tutto in sola lettura |

`guest_sessions` (already built, `verification_level` 10/20/30 per
`docs/guest-access.md`) is the mechanism: bind the session to the
**reservation**, not the room. Check-in does not mint a new session — it
upgrades the existing one. Room+surname login stays as the fallback for a
guest without the link.

## Contact data: three rules

1. **Privacy (GDPR)**: collect only what's needed; keep marketing consent
   separate from stay-communication consent; erase or anonymize contacts a
   fixed period after departure; email/phone visible only to staff with a
   dedicated permission (`core.guests.contact.read`).
2. **Masked emails**: Booking.com/Expedia often give bridge addresses and
   sometimes no phone at all — the flow must work regardless, and online
   check-in is the moment to ask the guest for their real contact details.
3. **Same four sources as reservations** (manual/file/email/API), now
   extended to cover guest contact fields too.

## Work order

1. `guests` table (contacts + consents) + reservation fields (`checked_out`
   status, `guest_id`, new `source` values).
2. Reservations list in Core, visible without the Housekeeping module
   enabled, with file import.
3. Reservation → stay transition at check-in; automatic closure at
   `departure_date`.
4. Personal guest link, content keyed by phase.

Phases 1–2 of the OPERA integration proposed separately stay valid, but are
built on this same import plumbing so they benefit every hotel, not only the
ones paying for the API add-on.
