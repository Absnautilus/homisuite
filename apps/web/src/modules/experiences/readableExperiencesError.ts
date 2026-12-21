// Same shape as Dining's own readableDiningError.ts -- a thrown
// Supabase/Postgrest error is a plain {message, code, details, hint}
// object, not an instanceof Error, so checking only `cause.message` (or
// falling back to String(cause), which gives "[object Object]") silently
// swallows the real cause.
function extractMessage(cause: unknown): string {
  if (cause && typeof cause === 'object') {
    const candidate = cause as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown }
    return [candidate.code, candidate.message, candidate.details, candidate.hint]
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
      .join(' · ')
  }
  return cause instanceof Error ? cause.message : String(cause)
}

export function readableExperiencesError(cause: unknown): string {
  const message = extractMessage(cause)
  if (/valid_options|invalid_variant_or_party/i.test(message)) return 'Controlla capacità e fasce di prezzo. Le fasce devono essere in ordine e senza sovrapposizioni.'
  if (/immutable_booking_quote/i.test(message)) return 'La tariffa accettata è vincolata alla prenotazione.'
  // Raised by confirm_experience_reservation -- checked before the generic
  // permission/42501 match below, since that RPC also raises 42501 for
  // "insufficient_privilege" (no experiences.view and no linked-partner
  // account), which deserves this same message.
  if (/already_decided/i.test(message)) return 'Questa prenotazione è già stata gestita (da te o da qualcun altro). Ricarica la pagina per vedere lo stato aggiornato.'
  if (/capacity_exceeded/i.test(message)) return 'Non c’è più posto per questo orario: confermarla supererebbe la capienza massima impostata per questa esperienza.'
  if (/reservation_not_found/i.test(message)) return 'Prenotazione non trovata. Potrebbe essere stata eliminata.'
  if (/reservation_not_confirmed/i.test(message)) return 'Puoi segnare come completata solo una prenotazione già confermata.'
  if (/invalid_status/i.test(message)) return 'Stato non valido.'
  if (/insufficient_privilege|permission|forbidden|42501/i.test(message)) {
    return 'Non hai i permessi necessari per questa operazione. Se pensi di doverli avere, chiedi a un amministratore di verificare il tuo ruolo in Team.'
  }
  if (/account_already_exists/i.test(message)) return 'Esiste già un account con questa email.'
  if (/invalid_input/i.test(message)) return 'Controlla il nome e l’indirizzo email inseriti.'
  return 'Operazione non riuscita. Riprova.'
}
