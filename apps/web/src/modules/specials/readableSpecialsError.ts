// Much thinner than Experiences' own readableExperiencesError: there is
// no confirm_*-style RPC here raising capacity/already-decided exceptions
// -- every write is a plain table UPDATE/INSERT/DELETE, so the only
// errors worth mapping are a permission denial and the guarded-transition
// "affected no rows" case (api.ts's own claimOrder/completeOrder/cancelOrder),
// which reads as a plain generic failure here since it's ambiguous between
// "not found" and "someone else got there first" -- the caller already
// reloads the list on failure, which is what actually resolves that
// ambiguity for the person looking at the screen.
function extractMessage(cause: unknown): string {
  if (cause && typeof cause === 'object') {
    const candidate = cause as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown }
    return [candidate.code, candidate.message, candidate.details, candidate.hint]
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
      .join(' · ')
  }
  return cause instanceof Error ? cause.message : String(cause)
}

export function readableSpecialsError(cause: unknown): string {
  const message = extractMessage(cause)
  if (/affected no rows/i.test(message)) return 'Questo ordine è già stato aggiornato da qualcun altro. Ricarica la pagina per vedere lo stato aggiornato.'
  if (/insufficient_privilege|permission|forbidden|42501/i.test(message)) {
    return 'Non hai i permessi necessari per questa operazione. Se pensi di doverli avere, chiedi a un amministratore di verificare il tuo ruolo in Team.'
  }
  return 'Operazione non riuscita. Riprova.'
}
