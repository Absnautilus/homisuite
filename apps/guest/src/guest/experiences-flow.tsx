import { useEffect, useState } from 'react'
import { ArrowLeft, CheckCircle2, Minus, Plus } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { getHotelId } from '@/lib/env'
import { Checkbox, ExperienceChoices, experienceQuote, QuoteSummary, useUndo } from '@homisuite/ui'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { FieldError, FieldGroup, Input, Label, Textarea } from '@/components/ui/field'
import { CategoryIcon } from '@/components/category-icon'
import { cancelExperienceReservation, createExperienceReservationRequest, fetchExperiencesCatalog, isInvalidSessionError } from '@/lib/guest-api'
import { useLocale } from '@/lib/i18n/locale-context'
import { useBackableStep } from '@/lib/use-backable-step'
import type { Experience, ExperienceCategory } from '@/lib/types'

type Step =
  | { name: 'discover' }
  | { name: 'category'; category: ExperienceCategory }
  | { name: 'detail'; experience: Experience }
  | { name: 'request'; experience: Experience; variant: string }
  | { name: 'confirmed'; experience: Experience }

export function ExperiencesFlow({ token, onSessionExpired }: { token: string; onSessionExpired: () => void }) {
  const { t } = useLocale()
  const [catalog, setCatalog] = useState<{ categories: ExperienceCategory[]; experiences: Experience[] } | null>(null)
  const [catalogError, setCatalogError] = useState<string | null>(null)
  const [step, setStep] = useBackableStep<Step>({ name: 'discover' })

  useEffect(() => {
    const load = () => fetchExperiencesCatalog()
      .then(setCatalog)
      .catch(() => setCatalogError(t('experiences.loadError')))
    void load()
    const channel = supabase.channel('experience-catalog')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'experiences', filter: 'hotel_id=eq.' + getHotelId() }, load).subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [t])

  if (catalogError) return <p className="text-center text-sm text-bad-ink">{catalogError}</p>
  if (!catalog) return <p className="text-center text-sm text-muted">{t('flow.loading')}</p>

  if (step.name === 'discover') {
    return (
      <Discover
        categories={catalog.categories}
        experiences={catalog.experiences}
        onSelectCategory={(category) => setStep({ name: 'category', category })}
      />
    )
  }

  if (step.name === 'category') {
    return (
      <CategoryList
        category={step.category}
        experiences={catalog.experiences.filter((e) => e.category_id === step.category.id)}
        onBack={() => setStep({ name: 'discover' })}
        onSelect={(experience) => setStep({ name: 'detail', experience })}
      />
    )
  }

  if (step.name === 'detail') {
    return (
      <ExperienceDetail
        experience={catalog.experiences.find(x => x.id === step.experience.id) ?? step.experience}
        category={catalog.categories.find((c) => c.id === step.experience.category_id) ?? null}
        onBack={() => setStep({ name: 'discover' })}
        onRequest={variant => setStep({ name: 'request', experience: step.experience, variant })}
      />
    )
  }

  if (step.name === 'request') {
    return (
      <RequestWizard
        variant={step.variant}
        experience={catalog.experiences.find(x => x.id === step.experience.id) ?? step.experience}
        token={token}
        onBack={() => setStep({ name: 'detail', experience: step.experience })}
        onSessionExpired={onSessionExpired}
        onSubmitted={() => setStep({ name: 'confirmed', experience: step.experience })}
      />
    )
  }

  return <ConfirmPanel experience={step.experience} onNewRequest={() => setStep({ name: 'discover' })} />
}

function Discover({ categories, experiences, onSelectCategory }: {
  categories: ExperienceCategory[]
  experiences: Experience[]
  onSelectCategory: (category: ExperienceCategory) => void
}) {
  const { t } = useLocale()
  const groups = categories
    .map((category) => ({ category, experiences: experiences.filter((e) => e.category_id === category.id) }))
    .filter((group) => group.experiences.length > 0)

  return (
    <div className="space-y-5">
      {groups.length > 0 && (
        <section>
          <div className="grid grid-cols-2 gap-3">
            {groups.map(({ category, experiences: groupExperiences }) => (
              <CategoryCard key={category.id} category={category} experiences={groupExperiences} onSelect={() => onSelectCategory(category)} />
            ))}
          </div>
        </section>
      )}
      {experiences.length === 0 && <p className="py-4 text-center text-sm text-muted">{t('experiences.empty')}</p>}
    </div>
  )
}

function CategoryCard({ category, experiences, onSelect }: { category: ExperienceCategory; experiences: Experience[]; onSelect: () => void }) {
  const { t } = useLocale()
  return (
    <button
      type="button"
      onClick={onSelect}
      className="flex cursor-pointer flex-col items-center overflow-hidden rounded-lg border border-line bg-white text-center shadow-sm transition-colors hover:border-accent-soft-line hover:bg-accent-soft"
    >
      {category.image_url ? (
        <img src={category.image_url} alt="" className="h-24 w-full object-cover" />
      ) : (
        <span className="mt-5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
          {category.icon ? <CategoryIcon icon={category.icon} className="h-5 w-5" /> : <span className="text-sm font-bold">{category.name.trim()[0]?.toUpperCase()}</span>}
        </span>
      )}
      <span className="min-w-0 px-5 pt-2 pb-5">
        <span className="block text-sm font-semibold text-foreground">{category.name}</span>
        <span className="block text-xs text-muted">{t('experiences.categoryPreview', { count: experiences.length })}</span>
      </span>
    </button>
  )
}

function CategoryList({ category, experiences, onBack, onSelect }: {
  category: ExperienceCategory
  experiences: Experience[]
  onBack: () => void
  onSelect: (experience: Experience) => void
}) {
  const { t } = useLocale()
  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-muted hover:text-foreground">
        <ArrowLeft size={14} /> {category.name}
      </button>
      <div className="space-y-2">
        {experiences.map((experience) => <ExperienceRow key={experience.id} experience={experience} onSelect={onSelect} />)}
        {experiences.length === 0 && <p className="py-4 text-center text-sm text-muted">{t('experiences.empty')}</p>}
      </div>
    </div>
  )
}

function ExperienceRow({ experience, onSelect }: { experience: Experience; onSelect: (e: Experience) => void }) {
  const { t } = useLocale()
  const meta = !experience.variants.length && experience.duration_minutes ? t('experiences.durationMinutes', { minutes: experience.duration_minutes }) : null
  return (
    <button
      type="button"
      onClick={() => onSelect(experience)}
      className="flex w-full cursor-pointer items-center gap-3 rounded-lg border border-line bg-white p-3.5 text-left shadow-sm transition-colors hover:border-accent-soft-line hover:bg-accent-soft"
    >
      {experience.image_url ? (
        <img src={experience.image_url} alt="" className="h-11 w-11 shrink-0 rounded-full object-cover" />
      ) : (
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent-soft text-sm font-bold text-accent">{experience.name[0]}</span>
      )}
      <span className="min-w-0 flex-1">
        <span className="truncate text-sm font-semibold text-foreground">{experience.name}</span>
        {meta && <span className="block text-xs text-muted">{meta}</span>}
      </span>
    </button>
  )
}

function ExperienceDetail({ experience, category, onBack, onRequest }: {
  experience: Experience
  category: ExperienceCategory | null
  onBack: () => void
  onRequest: (id: string) => void
}) {
  const { t, locale } = useLocale()
  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-muted hover:text-foreground">
        <ArrowLeft size={14} /> {t('flow.back')}
      </button>

      {experience.image_url ? (
        <img src={experience.image_url} alt="" className="h-36 w-full rounded-lg object-cover" />
      ) : (
        <div className="flex h-36 items-center justify-center rounded-lg bg-gradient-to-br from-accent-soft to-surface-2 text-accent">
          <CategoryIcon icon={category?.icon ?? null} className="h-10 w-10" />
        </div>
      )}

      <div>
        <h2 className="text-lg font-bold text-foreground">{experience.name}</h2>
        {(category?.name || experience.duration_minutes) && (
          <p className="text-xs text-muted">
            {[category?.name, !experience.variants.length && experience.duration_minutes ? t('experiences.durationMinutes', { minutes: experience.duration_minutes }) : null].filter(Boolean).join(' · ')}
          </p>
        )}
      </div>

      {experience.description && <p className="text-sm text-foreground/80">{experience.description}</p>}

      {experience.variants.length ? (
        <ExperienceChoices options={experience.variants} onSelect={onRequest} locale={locale}
          labels={{ heading: t('experiences.chooseOption'), participants: t('experiences.pax'),
            person: t('experiences.perPerson'), group: t('experiences.perGroup') }} />
      ) : (
        <>
          {experience.price != null && <strong>{new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(experience.price)} {t('experiences.perPerson')}</strong>}
          <Button type="button" className="w-full" onClick={() => onRequest('')}>{t('experiences.requestBooking')}</Button>
        </>
      )}
    </div>
  )
}

function RequestWizard({ experience, variant, token, onBack, onSessionExpired, onSubmitted }: {
  experience: Experience
  variant: string
  token: string
  onBack: () => void
  onSessionExpired: () => void
  onSubmitted: () => void
}) {
  const { t, locale } = useLocale()
  const [accepted, setAccepted] = useState('')
  const option = experience.variants.find(v => v.id === variant)
  const pushUndo = useUndo()
  const [date, setDate] = useState('')
  const [time, setTime] = useState('10:00')
  const [pax, setPax] = useState(() => option
    ? option.tiers.some(t => t.min <= 2 && t.max >= 2) ? 2 : option.tiers[0]?.min ?? 1
    : Math.min(2, experience.max_participants ?? 20))
  const [note, setNote] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const limit = Math.min(option?.capacity ?? 20, experience.max_participants ?? Infinity)
  const lower = option ? option.tiers.filter(t => t.min < pax).at(-1) : null
  const upper = option ? option.tiers.find(t => t.max > pax) : null
  const previous = option ? Math.min(pax - 1, lower?.max ?? pax) : pax - 1
  const next = option ? Math.max(pax + 1, upper?.min ?? pax) : pax + 1
  const quote = experienceQuote(experience, variant, pax)
  const agreement = JSON.stringify([quote, pax, date, time])
  const needsAcceptance = !!quote && Object.values(quote.terms).some(text => text.trim())
  const ready = pax <= limit && !!quote && (!needsAcceptance || accepted === agreement)
  async function onConfirm() {
    if (!quote || !ready) return
    setPending(true)
    setError(null)
    try {
      const reservationId = await createExperienceReservationRequest(token, experience.id, date, time, pax, note.trim() || null, quote)
      onSubmitted()
      // A brand-new reservation is always in a cancellable state (see
      // cancelExperienceReservation's own comment) -- undoing the creation
      // is exactly a cancel, no separate "delete" RPC needed.
      pushUndo({
        message: t('experiences.confirmTitle'),
        undo: async () => {
          await cancelExperienceReservation(token, reservationId)
        },
      })
    } catch (cause) {
      if (isInvalidSessionError(cause)) {
        onSessionExpired()
        return
      }
      setError(t('experiences.sendError'))
    } finally {
      setPending(false)
    }
  }

  return (
    <Card>
      <CardHeader className="flex items-center gap-2">
        <button type="button" onClick={onBack} className="cursor-pointer text-muted hover:text-foreground" aria-label={t('flow.back')}><ArrowLeft size={18} /></button>
        <h2 className="text-sm font-semibold text-foreground">{t('experiences.requestFor', { name: experience.name })}</h2>
      </CardHeader>
      <CardBody>
        <QuoteSummary quote={quote} locale={locale} duration={experience.duration_minutes} labels={{
          duration: t('experiences.duration'), total: t('experiences.totalPrice'), policy: t('experiences.policy'),
        }} />
        <h3 className="mb-3 text-sm font-semibold">{t('experiences.details')}</h3>
        <FieldGroup>
          <Label htmlFor="experiences-date">{t('experiences.date')}</Label>
          <Input id="experiences-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </FieldGroup>
        <FieldGroup>
          <Label htmlFor="experiences-time">{t('experiences.time')}</Label>
          <Input id="experiences-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </FieldGroup>
        <FieldGroup>
          <Label>{t('experiences.pax')}</Label>
          <div className="flex items-center gap-3">
            <Button type="button" variant="outline" size="sm" disabled={option ? !lower : pax <= 1} onClick={() => setPax(previous)} aria-label={t('flow.quantityDecrease')}><Minus size={14} /></Button>
            <span className="w-8 text-center text-sm font-medium tabular-nums">{pax}</span>
            <Button type="button" variant="outline" size="sm" disabled={next > limit || (!!option && !upper)} onClick={() => setPax(next)} aria-label={t('flow.quantityIncrease')}><Plus size={14} /></Button>
          </div>
        </FieldGroup>
        <FieldGroup>
          <Label htmlFor="experiences-note">{t('experiences.notes')}</Label>
          <Textarea id="experiences-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('experiences.notesPlaceholder')} />
        </FieldGroup>
        <FieldError>{error ?? undefined}</FieldError>
        {needsAcceptance && <label htmlFor="accept-experience" className="flex items-center gap-2">
          <Checkbox id="accept-experience" checked={accepted === agreement} onCheckedChange={checked => setAccepted(checked ? agreement : '')} />
          {t('experiences.acceptTerms')}
        </label>}
        <Button type="button" disabled={!date || !time || pending || !ready} className="mt-2 w-full" onClick={onConfirm}>{pending ? t('flow.sendPending') : t('experiences.send')}</Button>
      </CardBody>
    </Card>
  )
}

function ConfirmPanel({ experience, onNewRequest }: { experience: Experience; onNewRequest: () => void }) {
  const { t } = useLocale()
  return (
    <div className="rounded-lg border border-ok-ink/25 bg-ok-bg p-6 text-center">
      <CheckCircle2 size={28} className="mx-auto mb-2 text-ok-ink" />
      <p className="text-lg font-semibold text-ok-ink">{t('experiences.confirmTitle')}</p>
      <p className="mt-2 text-sm text-ok-ink">{t('experiences.confirmBody', { name: experience.name })}</p>
      <Button variant="outline" className="mt-4 bg-white" onClick={onNewRequest}>{t('experiences.allExperiences')}</Button>
    </div>
  )
}
