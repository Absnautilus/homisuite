import { useEffect, useState } from 'react'
import { ArrowLeft, CheckCircle2, Minus, Plus } from 'lucide-react'
import { useUndo } from '@homisuite/ui'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { FieldError, FieldGroup, Label, Textarea } from '@/components/ui/field'
import { CategoryIcon } from '@/components/category-icon'
import { cancelSpecialOrder, createSpecialOrderRequest, fetchSpecialsCatalog, isInvalidSessionError } from '@/lib/guest-api'
import { useLocale } from '@/lib/i18n/locale-context'
import { useBackableStep } from '@/lib/use-backable-step'
import type { Special, SpecialCategory } from '@/lib/types'

type Step =
  | { name: 'discover' }
  | { name: 'category'; category: SpecialCategory }
  | { name: 'detail'; special: Special }
  | { name: 'order'; special: Special }
  | { name: 'confirmed'; special: Special }

export function SpecialsFlow({ token, onSessionExpired }: { token: string; onSessionExpired: () => void }) {
  const { t } = useLocale()
  const [catalog, setCatalog] = useState<{ categories: SpecialCategory[]; specials: Special[] } | null>(null)
  const [catalogError, setCatalogError] = useState<string | null>(null)
  const [step, setStep] = useBackableStep<Step>({ name: 'discover' })

  useEffect(() => {
    fetchSpecialsCatalog()
      .then(setCatalog)
      .catch(() => setCatalogError(t('specials.loadError')))
  }, [t])

  if (catalogError) return <p className="text-center text-sm text-bad-ink">{catalogError}</p>
  if (!catalog) return <p className="text-center text-sm text-muted">{t('flow.loading')}</p>

  if (step.name === 'discover') {
    return (
      <Discover
        categories={catalog.categories}
        specials={catalog.specials}
        onSelectCategory={(category) => setStep({ name: 'category', category })}
      />
    )
  }

  if (step.name === 'category') {
    return (
      <CategoryList
        category={step.category}
        specials={catalog.specials.filter((s) => s.category_id === step.category.id)}
        onBack={() => setStep({ name: 'discover' })}
        onSelect={(special) => setStep({ name: 'detail', special })}
      />
    )
  }

  if (step.name === 'detail') {
    return (
      <SpecialDetail
        special={step.special}
        category={catalog.categories.find((c) => c.id === step.special.category_id) ?? null}
        onBack={() => setStep({ name: 'discover' })}
        onOrder={() => setStep({ name: 'order', special: step.special })}
      />
    )
  }

  if (step.name === 'order') {
    return (
      <OrderForm
        special={step.special}
        token={token}
        onBack={() => setStep({ name: 'detail', special: step.special })}
        onSessionExpired={onSessionExpired}
        onSubmitted={() => setStep({ name: 'confirmed', special: step.special })}
      />
    )
  }

  return <ConfirmPanel special={step.special} onNewOrder={() => setStep({ name: 'discover' })} />
}

function Discover({ categories, specials, onSelectCategory }: {
  categories: SpecialCategory[]
  specials: Special[]
  onSelectCategory: (category: SpecialCategory) => void
}) {
  const { t } = useLocale()
  const groups = categories
    .map((category) => ({ category, specials: specials.filter((s) => s.category_id === category.id) }))
    .filter((group) => group.specials.length > 0)

  return (
    <div className="space-y-5">
      {groups.length > 0 && (
        <section>
          <div className="grid grid-cols-2 gap-3">
            {groups.map(({ category, specials: groupSpecials }) => (
              <CategoryCard key={category.id} category={category} specials={groupSpecials} onSelect={() => onSelectCategory(category)} />
            ))}
          </div>
        </section>
      )}
      {specials.length === 0 && <p className="py-4 text-center text-sm text-muted">{t('specials.empty')}</p>}
    </div>
  )
}

function CategoryCard({ category, specials, onSelect }: { category: SpecialCategory; specials: Special[]; onSelect: () => void }) {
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
        <span className="block text-xs text-muted">{t('specials.categoryPreview', { count: specials.length })}</span>
      </span>
    </button>
  )
}

function CategoryList({ category, specials, onBack, onSelect }: {
  category: SpecialCategory
  specials: Special[]
  onBack: () => void
  onSelect: (special: Special) => void
}) {
  const { t } = useLocale()
  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-muted hover:text-foreground">
        <ArrowLeft size={14} /> {category.name}
      </button>
      <div className="space-y-2">
        {specials.map((special) => <SpecialRow key={special.id} special={special} onSelect={onSelect} />)}
        {specials.length === 0 && <p className="py-4 text-center text-sm text-muted">{t('specials.empty')}</p>}
      </div>
    </div>
  )
}

function SpecialRow({ special, onSelect }: { special: Special; onSelect: (s: Special) => void }) {
  return (
    <button
      type="button"
      onClick={() => onSelect(special)}
      className="flex w-full cursor-pointer items-center gap-3 rounded-lg border border-line bg-white p-3.5 text-left shadow-sm transition-colors hover:border-accent-soft-line hover:bg-accent-soft"
    >
      {special.image_url ? (
        <img src={special.image_url} alt="" className="h-11 w-11 shrink-0 rounded-full object-cover" />
      ) : (
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent-soft text-sm font-bold text-accent">{special.name[0]}</span>
      )}
      <span className="min-w-0 flex-1">
        <span className="truncate text-sm font-semibold text-foreground">{special.name}</span>
      </span>
    </button>
  )
}

function SpecialDetail({ special, category, onBack, onOrder }: {
  special: Special
  category: SpecialCategory | null
  onBack: () => void
  onOrder: () => void
}) {
  const { t } = useLocale()
  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-muted hover:text-foreground">
        <ArrowLeft size={14} /> {t('flow.back')}
      </button>

      {special.image_url ? (
        <img src={special.image_url} alt="" className="h-36 w-full rounded-lg object-cover" />
      ) : (
        <div className="flex h-36 items-center justify-center rounded-lg bg-gradient-to-br from-accent-soft to-surface-2 text-accent">
          <CategoryIcon icon={category?.icon ?? null} className="h-10 w-10" />
        </div>
      )}

      <div>
        <h2 className="text-lg font-bold text-foreground">{special.name}</h2>
        {category?.name && <p className="text-xs text-muted">{category.name}</p>}
      </div>

      {special.description && <p className="text-sm text-foreground/80">{special.description}</p>}

      <Button type="button" className="w-full" onClick={onOrder}>{t('specials.requestOrder')}</Button>
    </div>
  )
}

function OrderForm({ special, token, onBack, onSessionExpired, onSubmitted }: {
  special: Special
  token: string
  onBack: () => void
  onSessionExpired: () => void
  onSubmitted: () => void
}) {
  const { t } = useLocale()
  const pushUndo = useUndo()
  const [quantity, setQuantity] = useState(1)
  const [note, setNote] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function onConfirm() {
    setPending(true)
    setError(null)
    try {
      const orderId = await createSpecialOrderRequest(token, special.id, special.allows_quantity ? quantity : null, note.trim() || null)
      onSubmitted()
      // A brand-new order is always in a cancellable state (see
      // cancelSpecialOrder's own comment) -- undoing the creation is
      // exactly a cancel, no separate "delete" RPC needed.
      pushUndo({
        message: t('specials.confirmTitle'),
        undo: async () => {
          await cancelSpecialOrder(token, orderId)
        },
      })
    } catch (cause) {
      if (isInvalidSessionError(cause)) {
        onSessionExpired()
        return
      }
      setError(t('specials.sendError'))
    } finally {
      setPending(false)
    }
  }

  return (
    <Card>
      <CardHeader className="flex items-center gap-2">
        <button type="button" onClick={onBack} className="cursor-pointer text-muted hover:text-foreground" aria-label={t('flow.back')}><ArrowLeft size={18} /></button>
        <h2 className="text-sm font-semibold text-foreground">{t('specials.requestFor', { name: special.name })}</h2>
      </CardHeader>
      <CardBody>
        {special.allows_quantity && (
          <FieldGroup>
            <Label>{t('specials.quantity')}</Label>
            <div className="flex items-center gap-3">
              <Button type="button" variant="outline" size="sm" disabled={quantity <= 1} onClick={() => setQuantity((q) => Math.max(1, q - 1))} aria-label={t('flow.quantityDecrease')}><Minus size={14} /></Button>
              <span className="w-8 text-center text-sm font-medium tabular-nums">{quantity}</span>
              <Button type="button" variant="outline" size="sm" onClick={() => setQuantity((q) => Math.min(50, q + 1))} aria-label={t('flow.quantityIncrease')}><Plus size={14} /></Button>
            </div>
          </FieldGroup>
        )}
        <FieldGroup>
          <Label htmlFor="specials-note">{t('specials.notes')}</Label>
          <Textarea id="specials-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('specials.notesPlaceholder')} />
        </FieldGroup>
        <FieldError>{error ?? undefined}</FieldError>
        <Button type="button" disabled={pending} className="mt-2 w-full" onClick={onConfirm}>{pending ? t('flow.sendPending') : t('specials.send')}</Button>
      </CardBody>
    </Card>
  )
}

function ConfirmPanel({ special, onNewOrder }: { special: Special; onNewOrder: () => void }) {
  const { t } = useLocale()
  return (
    <div className="rounded-lg border border-ok-ink/25 bg-ok-bg p-6 text-center">
      <CheckCircle2 size={28} className="mx-auto mb-2 text-ok-ink" />
      <p className="text-lg font-semibold text-ok-ink">{t('specials.confirmTitle')}</p>
      <p className="mt-2 text-sm text-ok-ink">{t('specials.confirmBody', { name: special.name })}</p>
      <Button variant="outline" className="mt-4 bg-white" onClick={onNewOrder}>{t('specials.allSpecials')}</Button>
    </div>
  )
}
