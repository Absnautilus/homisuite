// A thrown Supabase/Postgrest error is a plain {message, code, details, hint}
// object, not an instanceof Error -- checking only `cause.message` (or
// falling back to String(cause), which gives "[object Object]") silently
// swallows the real cause and always returns the generic fallback below.
// Same shape as useDiningAccess.ts's own errorMessage() helper.
function extractMessage(cause: unknown): string {
  if (cause && typeof cause === 'object') {
    const candidate = cause as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown }
    return [candidate.code, candidate.message, candidate.details, candidate.hint]
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
      .join(' · ')
  }
  return cause instanceof Error ? cause.message : String(cause)
}

export function readableDiningError(cause: unknown): string {
  const message = extractMessage(cause)
  if (/permission|forbidden|42501/i.test(message)) {
    return 'Non hai i permessi necessari per questa operazione. Se pensi di doverli avere, chiedi a un amministratore di verificare il tuo ruolo e reparto in Team.'
  }
  if (/closes_at|opens_at|restaurant_hours_closes_after_opens/i.test(message)) return 'L’orario di chiusura deve essere successivo a quello di apertura.'
  if (/reservation_status_conflict/i.test(message)) return 'Qualcun altro ha già aggiornato lo stato di questa prenotazione nel frattempo. Ricarica e riprova.'
  if (/confirmation_status/i.test(message)) return 'Stato di conferma non valido.'
  if (/restaurant_reservation_requests_restaurant_id_fkey/i.test(message)) {
    return 'Non puoi eliminare questo ristorante: ha delle prenotazioni associate. Disattivalo con l’interruttore "Visibile" invece di eliminarlo, oppure elimina prima le sue prenotazioni.'
  }
  if (/account_already_exists/i.test(message)) return 'Esiste già un account con questa email.'
  if (/invalid_input/i.test(message)) return 'Controlla il nome e l’indirizzo email inseriti.'
  return 'Operazione non riuscita. Riprova.'
}
