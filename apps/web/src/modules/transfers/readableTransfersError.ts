// Same shape as readableExperiencesError/readableSpecialsError -- a thrown
// Supabase/Postgrest error is a plain {message, code, details, hint}
// object, not an instanceof Error.
function extractMessage(cause: unknown): string {
  if (cause && typeof cause === 'object') {
    const candidate = cause as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown }
    return [candidate.code, candidate.message, candidate.details, candidate.hint]
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
      .join(' · ')
  }
  return cause instanceof Error ? cause.message : String(cause)
}

export function readableTransfersError(cause: unknown): string {
  const message = extractMessage(cause)
  if (/already_decided/i.test(message)) return 'Questa richiesta è già stata gestita (da te o da qualcun altro). Ricarica la pagina per vedere lo stato aggiornato.'
  if (/request_not_found/i.test(message)) return 'Richiesta non trovata. Potrebbe essere stata eliminata.'
  if (/hotel_not_found|route_not_found|taxi_company_not_found/i.test(message)) return 'Elemento non trovato. Ricarica la pagina.'
  if (/insufficient_privilege|permission|forbidden|42501/i.test(message)) {
    return 'Non hai i permessi necessari per questa operazione. Se pensi di doverli avere, chiedi a un amministratore di verificare il tuo ruolo in Team.'
  }
  if (/account_already_exists/i.test(message)) return 'Esiste già un account con questa email.'
  if (/invalid_input/i.test(message)) return 'Controlla il nome e l’indirizzo email inseriti.'
  return 'Operazione non riuscita. Riprova.'
}
