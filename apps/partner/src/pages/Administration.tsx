import { useEffect, useState, type FormEvent, type ReactElement } from 'react'
import { Button, Modal, ModuleNav, PageHeader } from '@homisuite/ui'
import { Car, Compass, Gift, LayoutGrid, Utensils } from 'lucide-react'
import { supabase } from '../lib/supabase'
import {
  CreateTeamMemberPinError, InviteTeamMemberError, ResetTeamMemberPinError,
  createTeamMemberPin, inviteTeamMember, resetTeamMemberPin,
} from '../api'
import type { PartnerDriver } from '../types'

const inviteErrors: Record<string, string> = {
  account_already_exists: 'Esiste già un account con questa email.',
  invalid_input: 'Controlla nome ed email inseriti.',
  forbidden: 'Non hai i permessi per invitare un nuovo collaboratore.',
  partner_not_found: 'Attività non trovata. Aggiorna la pagina e riprova.',
  server_not_configured: 'Invio email non disponibile al momento. Riprova più tardi.',
}
function readableInviteError(error: unknown): string {
  const code = error instanceof InviteTeamMemberError ? error.code : null
  return (code && inviteErrors[code]) || 'Invito non riuscito. Riprova tra poco.'
}

const pinCreateErrors: Record<string, string> = {
  username_already_taken: 'Questo nome utente è già in uso. Scegline un altro.',
  invalid_input: 'Controlla nome, nome utente e PIN inseriti.',
  forbidden: 'Non hai i permessi per creare un nuovo accesso.',
  partner_not_found: 'Attività non trovata. Aggiorna la pagina e riprova.',
}
function readablePinCreateError(error: unknown): string {
  const code = error instanceof CreateTeamMemberPinError ? error.code : null
  return (code && pinCreateErrors[code]) || 'Creazione non riuscita. Riprova tra poco.'
}

function readableResetPinError(error: unknown): string {
  const code = error instanceof ResetTeamMemberPinError ? error.code : null
  if (code === 'forbidden') return 'Non hai i permessi per reimpostare questo PIN.'
  return 'Reimpostazione non riuscita. Riprova tra poco.'
}

const roles = { operator: 'Operatività', accounts: 'Operatività e contabilità', manager: 'Responsabile', driver: 'Autista' }
type Member = {
  member: string
  display_name: string
  capability: keyof typeof roles
  active: boolean
  me: boolean
  driver_id: string | null
  can_view_all_transfers: boolean
  login_username: string | null
}
const modules = { dining: 'Ristoranti', experiences: 'Experiences', specials: 'Specials', transfers: 'Transfer' }
const moduleIcons: Record<keyof typeof modules, ReactElement> = {
  dining: <Utensils />,
  experiences: <Compass />,
  specials: <Gift />,
  transfers: <Car />,
}
type Entry = {
  booking: string
  module: keyof typeof modules
  day: string | null
  hotel: string
  amount: number | null
  reference: string | null
  paid_at: string | null
}
const euro = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' })
export function Administration({
  team, servicePartnerId, isTaxiCompany, drivers, businessName,
}: {
  team: boolean
  servicePartnerId: string | null
  isTaxiCompany: boolean
  drivers: PartnerDriver[]
  businessName: string | null
}) {
  const [entries, setEntries] = useState<Entry[]>([])
  const [members, setMembers] = useState<Member[]>([])
  const [version, refresh] = useState(0)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteMode, setInviteMode] = useState<'email' | 'pin'>('email')
  const [inviteName, setInviteName] = useState('')
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteUsername, setInviteUsername] = useState('')
  const [invitePin, setInvitePin] = useState('')
  const [inviteBusy, setInviteBusy] = useState(false)
  const [inviteError, setInviteError] = useState('')
  const [inviteSentFor, setInviteSentFor] = useState<string | null>(null)
  const [pinCreated, setPinCreated] = useState<{ username: string; pin: string } | null>(null)
  const [resettingPin, setResettingPin] = useState<Member | null>(null)
  const [resetPinValue, setResetPinValue] = useState('')
  const [resetPinBusy, setResetPinBusy] = useState(false)
  const [resetPinError, setResetPinError] = useState('')
  const [resetPinDone, setResetPinDone] = useState<string | null>(null)
  const [hotel, H] = useState(''),
    [month, M] = useState(''),
    [status, S] = useState('')
  const [statementModule, setStatementModule] = useState<'all' | keyof typeof modules>('all')
  const [selected, select] = useState<Entry | null>(null)
  const [loading, L] = useState(true),
    [busy, B] = useState(false),
    [error, E] = useState('')
  useEffect(() => {
    let live = true
    L(true)
    async function readAll() {
      const entries: Entry[] = []
      const members: Member[] = []
      const size = 500
      for (let offset = 0; live; offset += size) {
        const query = team
          ? supabase.rpc('partner_team').order('display_name').order('member')
          : supabase
              .rpc('partner_statement')
              .order('day', { ascending: false, nullsFirst: false })
              .order('module')
              .order('booking')
        const { data, error } = await query.range(offset, offset + size - 1)
        if (!live) return
        if (error || !Array.isArray(data)) {
          E('Caricamento non riuscito.')
          setEntries([])
          setMembers([])
          L(false)
          return
        }
        if (team) members.push(...data)
        else entries.push(...data)
        if (data.length < size) break
      }
      if (!live) return
      setMembers(members)
      setEntries(entries)
      L(false)
    }
    void readAll()
    return () => {
      live = false
    }
  }, [team, version])
  async function submitInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!servicePartnerId) return
    setInviteBusy(true)
    setInviteError('')
    try {
      if (inviteMode === 'email') {
        await inviteTeamMember(servicePartnerId, inviteName.trim(), inviteEmail.trim())
        setInviteSentFor(inviteEmail.trim())
        setInviteEmail('')
      } else {
        await createTeamMemberPin(servicePartnerId, inviteName.trim(), inviteUsername.trim(), invitePin)
        setPinCreated({ username: inviteUsername.trim().toLowerCase(), pin: invitePin })
        setInviteUsername('')
        setInvitePin('')
      }
      setInviteName('')
      refresh((n) => n + 1)
    } catch (cause) {
      setInviteError(inviteMode === 'email' ? readableInviteError(cause) : readablePinCreateError(cause))
    } finally {
      setInviteBusy(false)
    }
  }
  async function submitResetPin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!resettingPin) return
    setResetPinBusy(true)
    setResetPinError('')
    try {
      await resetTeamMemberPin(resettingPin.member, resetPinValue)
      setResetPinDone(resetPinValue)
      setResetPinValue('')
    } catch (cause) {
      setResetPinError(readableResetPinError(cause))
    } finally {
      setResetPinBusy(false)
    }
  }
  async function apply(rpc: string, args: Record<string, unknown>) {
    B(true)
    E('')
    const { error } = await supabase.rpc(rpc, args)
    B(false)
    if (error) {
      E('Modifica non salvata. Controlla i permessi e aggiorna la pagina.')
      return
    }
    select(null)
    refresh((n) => n + 1)
  }
  const list = entries.filter(
    (e) =>
      (statementModule === 'all' || e.module === statementModule) &&
      (!hotel || e.hotel === hotel) &&
      (!month || e.day?.startsWith(month)) &&
      (!status || (status === 'paid' ? e.paid_at : !e.paid_at)),
  )
  // Only split into per-service tabs when there's more than one kind of
  // movement to split -- a single-service partner never sees an
  // undifferentiated "Tutti i servizi" tab sitting alone.
  const statementModules = [...new Set(entries.map((e) => e.module))] as (keyof typeof modules)[]
  const statementTabs: { value: 'all' | keyof typeof modules; label: string; icon: ReactElement }[] = [
    { value: 'all', label: 'Tutti i servizi', icon: <LayoutGrid /> },
    ...statementModules.map((m) => ({ value: m, label: modules[m], icon: moduleIcons[m] })),
  ]
  const sum = (paid: boolean) =>
    euro.format(
      list.filter((e) => !!e.paid_at === paid).reduce((n, e) => n + Math.round((e.amount ?? 0) * 100), 0) / 100,
    )
  if (loading) return <p role="status">Caricamento…</p>
  return (
    <>
      {error && !selected && <p role="alert">{error}</p>}
      {team ? (
        <>
          <PageHeader
            title="Collaboratori"
            description="Un responsabile può invitare nuovi collaboratori e assegnare ruoli. La contabilità può registrare saldi esterni. I responsabili possono anche pubblicare il profilo."
          />
          <section className="partner-card">
            <div className="hub-filters">
              <strong>Invita un collaboratore</strong>
              <Button
                variant="secondary"
                disabled={!servicePartnerId}
                onClick={() => {
                  setInviteOpen(true)
                  setInviteMode('email')
                  setInviteError('')
                  setInviteSentFor(null)
                  setPinCreated(null)
                }}
              >
                + Invita
              </Button>
            </div>
          </section>
          {inviteOpen && (
            <Modal
              open
              title={inviteMode === 'email' ? 'Invita un collaboratore' : 'Crea un accesso con PIN'}
              onClose={() => {
                if (!inviteBusy) setInviteOpen(false)
              }}
            >
              {inviteSentFor ? (
                <p role="status">Invito inviato a {inviteSentFor}.</p>
              ) : pinCreated ? (
                <>
                  <p role="status">
                    Accesso creato. Comunica queste credenziali alla persona: non verranno mostrate di nuovo.
                  </p>
                  <p>
                    Nome utente<br />
                    <strong>{pinCreated.username}</strong>
                  </p>
                  <p>
                    PIN<br />
                    <strong>{pinCreated.pin}</strong>
                  </p>
                </>
              ) : (
                <form className="partner-card" onSubmit={(e) => { void submitInvite(e) }}>
                  <div className="hub-filters" role="radiogroup" aria-label="Tipo di accesso">
                    <label>
                      <input type="radio" name="invite-mode" checked={inviteMode === 'email'} onChange={() => setInviteMode('email')} /> Invito via email
                    </label>
                    <label>
                      <input type="radio" name="invite-mode" checked={inviteMode === 'pin'} onChange={() => setInviteMode('pin')} /> Accesso con PIN
                    </label>
                  </div>
                  <label className="partner-field">
                    Nome e cognome
                    <input required value={inviteName} onChange={(e) => setInviteName(e.target.value)} maxLength={120} />
                  </label>
                  {inviteMode === 'email' ? (
                    <label className="partner-field">
                      Email
                      <input required type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} />
                    </label>
                  ) : (
                    <>
                      <label className="partner-field">
                        Nome utente
                        <input
                          required
                          value={inviteUsername}
                          onChange={(e) => setInviteUsername(e.target.value)}
                          pattern="[a-zA-Z0-9._-]{3,30}"
                          maxLength={30}
                          autoCapitalize="none"
                        />
                      </label>
                      <label className="partner-field">
                        PIN (6 cifre)
                        <input
                          required
                          inputMode="numeric"
                          pattern="\d{6}"
                          maxLength={6}
                          autoComplete="off"
                          value={invitePin}
                          onChange={(e) => setInvitePin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        />
                      </label>
                      <p className="muted">
                        Un accesso con nome utente e PIN, pensato per chi non ha un indirizzo email o ha poca
                        familiarità con la tecnologia (ad esempio un autista). Nessuna email viene inviata.
                      </p>
                    </>
                  )}
                  {inviteError && <p role="alert">{inviteError}</p>}
                  <Button type="submit" disabled={inviteBusy}>
                    {inviteBusy ? (inviteMode === 'email' ? 'Invio…' : 'Creazione…') : inviteMode === 'email' ? 'Invia invito' : 'Crea accesso'}
                  </Button>
                </form>
              )}
            </Modal>
          )}
          <section className="partner-card">
            {members.map((m) => (
              <div className="hub-filters" key={m.member}>
                <strong>
                  {m.display_name}
                  {m.me ? ' · Tu' : !m.active ? ' · Disattivato' : ''}
                </strong>
                <select
                  aria-label={'Ruolo di ' + m.display_name}
                  disabled={busy || m.me || !m.active}
                  value={m.capability}
                  onChange={(e) => {
                    const role = e.target.value as keyof typeof roles
                    if (role === 'driver' && !isTaxiCompany) return
                    if (window.confirm('Assegnare il ruolo «' + roles[role] + '» a ' + m.display_name + '?'))
                      void apply('partner_set_capability', { p_member: m.member, p_capability: role, p_driver_id: null })
                  }}
                >
                  {Object.entries(roles)
                    .filter(([v]) => v !== 'driver' || isTaxiCompany)
                    .map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                </select>
                {m.capability === 'driver' ? (
                  <select
                    aria-label={'Autista collegato a ' + m.display_name}
                    disabled={busy || !m.active}
                    value={m.driver_id ?? ''}
                    onChange={(e) => {
                      const driverId = e.target.value || null
                      void apply('partner_set_capability', { p_member: m.member, p_capability: 'driver', p_driver_id: driverId })
                    }}
                  >
                    <option value="">— Nessun autista collegato —</option>
                    {drivers.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                ) : null}
                {m.capability === 'driver' ? (
                  <label className="hub-checkbox-field">
                    <input
                      type="checkbox"
                      disabled={busy || !m.active}
                      checked={m.can_view_all_transfers}
                      onChange={(e) =>
                        void apply('partner_set_driver_broad_access', { p_member: m.member, p_enabled: e.target.checked })
                      }
                    />
                    Vede tutte le corse (non solo le proprie)
                  </label>
                ) : null}
                {m.login_username ? (
                  <Button
                    variant="secondary"
                    disabled={busy || !m.active}
                    onClick={() => {
                      setResettingPin(m)
                      setResetPinValue('')
                      setResetPinError('')
                      setResetPinDone(null)
                    }}
                  >
                    Reimposta PIN
                  </Button>
                ) : null}
              </div>
            ))}
          </section>
          {resettingPin && (
            <Modal
              open
              title={`Reimposta PIN di ${resettingPin.display_name}`}
              onClose={() => {
                if (!resetPinBusy) setResettingPin(null)
              }}
            >
              {resetPinDone ? (
                <>
                  <p role="status">PIN reimpostato. Comunica il nuovo PIN alla persona: non verrà mostrato di nuovo.</p>
                  <p>
                    Nuovo PIN<br />
                    <strong>{resetPinDone}</strong>
                  </p>
                </>
              ) : (
                <form className="partner-card" onSubmit={(e) => { void submitResetPin(e) }}>
                  <label className="partner-field">
                    Nuovo PIN (6 cifre)
                    <input
                      required
                      inputMode="numeric"
                      pattern="\d{6}"
                      maxLength={6}
                      autoComplete="off"
                      value={resetPinValue}
                      onChange={(e) => setResetPinValue(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    />
                  </label>
                  {resetPinError && <p role="alert">{resetPinError}</p>}
                  <Button type="submit" disabled={resetPinBusy}>
                    {resetPinBusy ? 'Salvataggio…' : 'Reimposta'}
                  </Button>
                </form>
              )}
            </Modal>
          )}
        </>
      ) : (
        <>
          <PageHeader
            title="Rendiconto commissioni"
            description="Stime sugli accordi attuali per servizi completati e presenze registrate. I saldi registrati mantengono l’importo originale. Gli importi non calcolabili sono esclusi dai totali."
          />
          {statementTabs.length > 1 ? (
            <ModuleNav
              propertyName={businessName ?? 'Homisuite'}
              moduleName="Rendiconto"
              ariaLabel="Servizio"
              items={statementTabs}
              value={statementModule}
              onValueChange={(next) => setStatementModule(next as 'all' | keyof typeof modules)}
            />
          ) : null}
          <div className="hub-filters">
            <select aria-label="Struttura" value={hotel} onChange={(e) => H(e.target.value)}>
              <option value="">Tutti gli hotel</option>
              {[...new Set(entries.map((e) => e.hotel))].map((h) => (
                <option key={h}>{h}</option>
              ))}
            </select>
            <input aria-label="Mese del servizio" type="month" value={month} onChange={(e) => M(e.target.value)} />
            <select aria-label="Saldo" value={status} onChange={(e) => S(e.target.value)}>
              <option value="">Tutti i saldi</option>
              <option value="due">Aperti</option>
              <option value="paid">Saldati</option>
            </select>
            <Button
              variant="secondary"
              onClick={() => {
                M('')
                S('')
                H('')
              }}
            >
              Azzera
            </Button>
          </div>
          <div className="hub-metrics">
            <article className="partner-card">
              Da saldare<strong>{sum(false)}</strong>
            </article>
            <article className="partner-card">
              Saldato<strong>{sum(true)}</strong>
            </article>
          </div>
          <section className="partner-card">
            <h2>Movimenti · {list.length}</h2>
            {list.map((e) => (
              <div className="hub-agreement" key={e.module + e.booking}>
                <span>
                  {e.hotel} · {modules[e.module]} · {e.day?.split('-').reverse().join('/') ?? 'Data assente'}
                  <br />
                  <small>{e.booking.slice(0, 8)}</small>
                </span>
                <strong>{e.amount == null ? 'Importo non disponibile' : euro.format(e.amount)}</strong>
                {e.paid_at ? (
                  <span>
                    Saldo del {new Date(e.paid_at).toLocaleDateString('it-IT')} · {e.reference}
                  </span>
                ) : (
                  <Button disabled={!e.amount || e.amount < 0} variant="secondary" onClick={() => select(e)}>
                    Registra saldo
                  </Button>
                )}
              </div>
            ))}
          </section>
          {selected && (
            <Modal
              open
              title="Registra saldo esterno"
              onClose={() => {
                if (!busy) {
                  select(null)
                  E('')
                }
              }}
            >
              <p>
                {selected.hotel} · {euro.format(selected.amount ?? 0)}
              </p>
              <p>Confermi un pagamento già avvenuto. Non verrà inviato denaro. La registrazione è definitiva.</p>
              <form
                className="partner-card"
                onSubmit={(e) => {
                  e.preventDefault()
                  void apply('partner_record_receipt', {
                    p_module: selected.module,
                    p_booking: selected.booking,
                    p_expected: selected.amount,
                    p_reference: new FormData(e.currentTarget).get('ref'),
                  })
                }}
              >
                <label className="partner-field">
                  Riferimento contabile
                  <input required name="ref" maxLength={120} pattern=".*\S.*" />
                </label>
                {error && <p role="alert">{error}</p>}
                <Button type="submit" disabled={busy}>
                  Conferma registrazione
                </Button>
              </form>
            </Modal>
          )}
        </>
      )}
    </>
  )
}
