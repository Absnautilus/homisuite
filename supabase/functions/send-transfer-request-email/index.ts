import { createClient } from 'npm:@supabase/supabase-js@2.116.0'
import { escapeHtml, sendTransactionalEmail } from '../_shared/resendEmail.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

type TransferRequestRecord = {
  hotel_id?: unknown
  guest_first_name?: unknown
  guest_last_name?: unknown
  guest_email?: unknown
  room_number?: unknown
  booking_number?: unknown
  pax?: unknown
  bags_personal?: unknown
  bags_cabin?: unknown
  bags_standard?: unknown
  bags_large?: unknown
  transfer_date?: unknown
  transfer_time?: unknown
  direction?: unknown
  route_from?: unknown
  route_to?: unknown
  quoted_price?: unknown
  notes?: unknown
  locale?: unknown
}

type Body = {
  type?: unknown
  table?: unknown
  record?: unknown
}

// Kept self-contained (no import of apps/guest's own dictionaries.ts --
// that file uses Vite path aliases and is bundled for a browser, neither of
// which this Deno function can rely on) but covers the same 12 locales as
// the rest of the guest app, for the same reason: a guest who switched the
// app to their own language shouldn't suddenly get an Italian email.
type Locale = 'it' | 'en' | 'fr' | 'de' | 'es' | 'pt' | 'ja' | 'bn' | 'hi' | 'ar' | 'zh' | 'ru'

interface Strings {
  subject: string
  greeting: (name: string) => string
  intro: (hotel: string) => string
  arrival: string
  departure: string
  route: string
  date: string
  time: string
  pax: string
  bags: string
  price: string
  priceNote: string
  room: string
  booking: string
  notes: string
  footer: string
}

const STRINGS: Record<Locale, Strings> = {
  it: {
    subject: 'Richiesta di trasferimento ricevuta',
    greeting: (name) => `Ciao ${name},`,
    intro: (hotel) => `abbiamo ricevuto la tua richiesta di trasferimento per ${hotel}. Ecco il riepilogo:`,
    arrival: 'Arrivo', departure: 'Partenza', route: 'Tratta', date: 'Data', time: 'Ora', pax: 'Persone', bags: 'Bagagli',
    price: 'Prezzo stimato', priceNote: "L'importo esatto sarà confermato dalla struttura.",
    room: 'Camera', booking: 'Prenotazione', notes: 'Note',
    footer: 'La struttura esaminerà la richiesta e ti contatterà per la conferma.',
  },
  en: {
    subject: 'Transfer request received',
    greeting: (name) => `Hi ${name},`,
    intro: (hotel) => `we've received your transfer request for ${hotel}. Here's a summary:`,
    arrival: 'Arrival', departure: 'Departure', route: 'Route', date: 'Date', time: 'Time', pax: 'Passengers', bags: 'Baggage',
    price: 'Estimated price', priceNote: 'The exact amount will be confirmed by the property.',
    room: 'Room', booking: 'Booking reference', notes: 'Notes',
    footer: 'The property will review your request and contact you to confirm it.',
  },
  fr: {
    subject: 'Demande de transfert reçue',
    greeting: (name) => `Bonjour ${name},`,
    intro: (hotel) => `nous avons bien reçu votre demande de transfert pour ${hotel}. Voici le récapitulatif :`,
    arrival: 'Arrivée', departure: 'Départ', route: 'Trajet', date: 'Date', time: 'Heure', pax: 'Personnes', bags: 'Bagages',
    price: 'Prix estimé', priceNote: "Le montant exact sera confirmé par l'établissement.",
    room: 'Chambre', booking: 'Numéro de réservation', notes: 'Remarques',
    footer: "L'établissement examinera votre demande et vous contactera pour la confirmer.",
  },
  de: {
    subject: 'Transferanfrage erhalten',
    greeting: (name) => `Hallo ${name},`,
    intro: (hotel) => `wir haben Ihre Transferanfrage für ${hotel} erhalten. Hier die Zusammenfassung:`,
    arrival: 'Ankunft', departure: 'Abreise', route: 'Strecke', date: 'Datum', time: 'Uhrzeit', pax: 'Personen', bags: 'Gepäck',
    price: 'Geschätzter Preis', priceNote: 'Der genaue Betrag wird von der Unterkunft bestätigt.',
    room: 'Zimmer', booking: 'Buchungsnummer', notes: 'Anmerkungen',
    footer: 'Die Unterkunft wird Ihre Anfrage prüfen und sich zur Bestätigung bei Ihnen melden.',
  },
  es: {
    subject: 'Solicitud de traslado recibida',
    greeting: (name) => `Hola ${name},`,
    intro: (hotel) => `hemos recibido tu solicitud de traslado para ${hotel}. Aquí tienes el resumen:`,
    arrival: 'Llegada', departure: 'Salida', route: 'Trayecto', date: 'Fecha', time: 'Hora', pax: 'Personas', bags: 'Equipaje',
    price: 'Precio estimado', priceNote: 'El importe exacto será confirmado por el alojamiento.',
    room: 'Habitación', booking: 'Número de reserva', notes: 'Notas',
    footer: 'El alojamiento revisará tu solicitud y se pondrá en contacto contigo para confirmarla.',
  },
  pt: {
    subject: 'Pedido de transfer recebido',
    greeting: (name) => `Olá ${name},`,
    intro: (hotel) => `recebemos o seu pedido de transfer para ${hotel}. Aqui está o resumo:`,
    arrival: 'Chegada', departure: 'Partida', route: 'Trajeto', date: 'Data', time: 'Hora', pax: 'Pessoas', bags: 'Bagagem',
    price: 'Preço estimado', priceNote: 'O valor exato será confirmado pelo alojamento.',
    room: 'Quarto', booking: 'Número de reserva', notes: 'Notas',
    footer: 'O alojamento irá analisar o seu pedido e entrará em contacto para o confirmar.',
  },
  ja: {
    subject: '送迎リクエストを受け付けました',
    greeting: (name) => `${name} 様`,
    intro: (hotel) => `${hotel} への送迎リクエストを受け付けました。内容は以下の通りです。`,
    arrival: '到着', departure: '出発', route: '区間', date: '日付', time: '時刻', pax: '人数', bags: '荷物',
    price: '概算料金', priceNote: '正確な金額は施設が確認します。',
    room: '部屋番号', booking: '予約番号', notes: '備考',
    footer: '施設がリクエストを確認し、確定のためご連絡します。',
  },
  bn: {
    subject: 'ট্রান্সফার অনুরোধ পাওয়া গেছে',
    greeting: (name) => `প্রিয় ${name},`,
    intro: (hotel) => `আমরা ${hotel}-এর জন্য আপনার ট্রান্সফার অনুরোধ পেয়েছি। সারাংশ নিচে দেওয়া হলো:`,
    arrival: 'আগমন', departure: 'প্রস্থান', route: 'রুট', date: 'তারিখ', time: 'সময়', pax: 'ব্যক্তি', bags: 'ব্যাগেজ',
    price: 'আনুমানিক মূল্য', priceNote: 'সঠিক পরিমাণ প্রতিষ্ঠান কর্তৃক নিশ্চিত করা হবে।',
    room: 'রুম নম্বর', booking: 'বুকিং নম্বর', notes: 'নোট',
    footer: 'প্রতিষ্ঠান আপনার অনুরোধ পর্যালোচনা করবে এবং নিশ্চিত করতে যোগাযোগ করবে।',
  },
  hi: {
    subject: 'ट्रांसफ़र अनुरोध प्राप्त हुआ',
    greeting: (name) => `नमस्ते ${name},`,
    intro: (hotel) => `हमें ${hotel} के लिए आपका ट्रांसफ़र अनुरोध प्राप्त हो गया है। सारांश यहाँ है:`,
    arrival: 'आगमन', departure: 'प्रस्थान', route: 'मार्ग', date: 'तारीख़', time: 'समय', pax: 'व्यक्ति', bags: 'सामान',
    price: 'अनुमानित कीमत', priceNote: 'सटीक राशि की पुष्टि संपत्ति द्वारा की जाएगी।',
    room: 'कमरा नंबर', booking: 'बुकिंग नंबर', notes: 'नोट्स',
    footer: 'संपत्ति आपके अनुरोध की समीक्षा करेगी और पुष्टि के लिए संपर्क करेगी।',
  },
  ar: {
    subject: 'تم استلام طلب النقل',
    greeting: (name) => `مرحبًا ${name}،`,
    intro: (hotel) => `لقد استلمنا طلب النقل الخاص بك إلى ${hotel}. إليك الملخص:`,
    arrival: 'الوصول', departure: 'المغادرة', route: 'المسار', date: 'التاريخ', time: 'الوقت', pax: 'عدد الأشخاص', bags: 'الأمتعة',
    price: 'السعر التقديري', priceNote: 'سيتم تأكيد المبلغ الدقيق من قبل المنشأة.',
    room: 'رقم الغرفة', booking: 'رقم الحجز', notes: 'ملاحظات',
    footer: 'ستراجع المنشأة طلبك وتتواصل معك لتأكيده.',
  },
  zh: {
    subject: '已收到接送请求',
    greeting: (name) => `您好 ${name}，`,
    intro: (hotel) => `我们已收到您前往 ${hotel} 的接送请求。摘要如下：`,
    arrival: '抵达', departure: '离开', route: '路线', date: '日期', time: '时间', pax: '人数', bags: '行李',
    price: '预估价格', priceNote: '确切金额将由酒店确认。',
    room: '房间号', booking: '预订号', notes: '备注',
    footer: '酒店将审核您的请求并与您联系以确认。',
  },
  ru: {
    subject: 'Запрос на трансфер получен',
    greeting: (name) => `Здравствуйте, ${name},`,
    intro: (hotel) => `мы получили ваш запрос на трансфер для ${hotel}. Вот сводка:`,
    arrival: 'Прибытие', departure: 'Отъезд', route: 'Маршрут', date: 'Дата', time: 'Время', pax: 'Пассажиры', bags: 'Багаж',
    price: 'Ориентировочная цена', priceNote: 'Точная сумма будет подтверждена отелем.',
    room: 'Номер комнаты', booking: 'Номер бронирования', notes: 'Примечания',
    footer: 'Отель рассмотрит ваш запрос и свяжется с вами для подтверждения.',
  },
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    const emailFrom = Deno.env.get('EMAIL_FROM')
    if (!supabaseUrl || !serviceRoleKey || !emailFrom) return json({ error: 'server_not_configured' }, 500)

    const body = (await request.json()) as Body
    if (body.type !== 'INSERT' || body.table !== 'transfer_requests') return json({ skipped: 'not_an_insert' }, 200)

    const record = body.record as TransferRequestRecord | undefined
    const hotelId = readUuid(record?.hotel_id)
    const guestEmail = typeof record?.guest_email === 'string' ? record.guest_email.trim() : ''
    if (!hotelId || !guestEmail) return json({ skipped: 'no_recipient' }, 200)

    const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } })
    // Same branding source as the guest app itself (guest_stay_info RPC /
    // brand-color.ts / getHotelLogoUrl in guest-api.ts): hotels.name is
    // legacy-native, but the brand color and logo live on Core's own
    // properties.settings, reached through legacy_property_mapping. Three
    // plain queries instead of one nested embed -- legacy_hotel_id isn't
    // declared unique on legacy_property_mapping, so PostgREST's embed
    // shape (object vs array) can't be relied on here. Falls back to
    // Homisuite's own default purple / no logo when a hotel has no Core
    // mapping yet (most don't) or never set either.
    const { data: hotel } = await admin.from('hotels').select('name').eq('id', hotelId).maybeSingle()
    const hotelName = hotel?.name ?? 'la struttura'
    const { data: mapping } = await admin.from('legacy_property_mapping').select('platform_property_id').eq('legacy_hotel_id', hotelId).maybeSingle()
    const { data: property } = mapping?.platform_property_id
      ? await admin.from('properties').select('id, settings').eq('id', mapping.platform_property_id).maybeSingle()
      : { data: null }
    const settings = (property?.settings ?? {}) as Record<string, unknown>
    const brandColor = isHexColor(settings.brandColor) ? (settings.brandColor as string) : '#9c4fc7'
    const logoUpdatedAt = typeof settings.logoUpdatedAt === 'string' ? settings.logoUpdatedAt : null
    const logoUrl = property?.id && logoUpdatedAt
      ? `${admin.storage.from('property-logos').getPublicUrl(`${property.id}/logo.png`).data.publicUrl}?v=${encodeURIComponent(logoUpdatedAt)}`
      : null

    const locale = isLocale(record?.locale) ? record.locale : 'it'
    const s = STRINGS[locale]

    const guestName = [record?.guest_first_name, record?.guest_last_name].filter((part) => typeof part === 'string' && part.trim()).join(' ').trim() || guestEmail
    const direction = record?.direction === 'departure' ? s.departure : s.arrival
    const routeFrom = typeof record?.route_from === 'string' ? record.route_from : ''
    const routeTo = typeof record?.route_to === 'string' ? record.route_to : ''
    const date = typeof record?.transfer_date === 'string' ? record.transfer_date : ''
    const time = typeof record?.transfer_time === 'string' ? record.transfer_time.slice(0, 5) : ''
    const pax = typeof record?.pax === 'number' ? record.pax : null
    const totalBags = [record?.bags_personal, record?.bags_cabin, record?.bags_standard, record?.bags_large]
      .map((value) => (typeof value === 'number' ? value : 0))
      .reduce((sum, value) => sum + value, 0)
    const price = typeof record?.quoted_price === 'number' ? record.quoted_price : null
    const roomNumber = typeof record?.room_number === 'string' && record.room_number.trim() ? record.room_number.trim() : null
    const bookingNumber = typeof record?.booking_number === 'string' && record.booking_number.trim() ? record.booking_number.trim() : null
    const notes = typeof record?.notes === 'string' && record.notes.trim() ? record.notes.trim() : null

    const rows: Array<[string, string]> = [
      [s.route, `${direction} · ${routeFrom} → ${routeTo}`],
      [s.date, date],
      [s.time, time],
      [s.pax, String(pax ?? '')],
      [s.bags, String(totalBags)],
    ]
    if (price != null) rows.push([s.price, `€${price.toFixed(2)}`])
    if (roomNumber) rows.push([s.room, roomNumber])
    if (bookingNumber) rows.push([s.booking, bookingNumber])
    if (notes) rows.push([s.notes, notes])

    const text = [
      s.greeting(guestName),
      '',
      s.intro(hotelName),
      '',
      ...rows.map(([label, value]) => `${label}: ${value}`),
      price != null ? `\n${s.priceNote}` : '',
      '',
      s.footer,
    ].filter((line) => line !== '').join('\n')

    const html = buildBrandedEmailHtml({
      hotelName, brandColor, logoUrl,
      greeting: s.greeting(guestName), intro: s.intro(hotelName), rows,
      priceNote: price != null ? s.priceNote : null, footer: s.footer,
    })

    await sendTransactionalEmail({ from: emailFrom, to: guestEmail, subject: s.subject, text, html })

    return json({ ok: true }, 200)
  } catch (error) {
    console.error('send-transfer-request-email failed', error)
    return json({ error: 'unexpected_error' }, 500)
  }
})

function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && value in STRINGS
}

function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value)
}

// Plain hex math instead of CSS color-mix()/relative luminance functions --
// email clients (Outlook's Word renderer above all) support neither, so
// every shade the template needs is computed here and written out as a
// literal #rrggbb.
function mixWithWhite(hex: string, amount: number): string {
  const channel = (start: number) => parseInt(hex.slice(start, start + 2), 16)
  const mix = (value: number) => Math.round(value * amount + 255 * (1 - amount)).toString(16).padStart(2, '0')
  return `#${mix(channel(1))}${mix(channel(3))}${mix(channel(5))}`
}

function relativeLuminance(hex: string): number {
  const channel = (start: number) => parseInt(hex.slice(start, start + 2), 16) / 255
  const linear = (value: number) => (value <= 0.03928 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4))
  return 0.2126 * linear(channel(1)) + 0.7152 * linear(channel(3)) + 0.0722 * linear(channel(5))
}

const FONT_STACK = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif"

// Table-based layout with every style inline, the way HTML email has to be
// written to render consistently (Outlook's Word-based renderer in
// particular ignores most CSS that isn't inline, and anything beyond
// tables for structure). Branded with the hotel's own logo/color when set
// (same properties.settings source the guest app itself reads -- see the
// brandColor/logoUrl lookup above), falling back to Homisuite's own
// default purple and a plain text hotel name when a hotel never
// configured either.
function buildBrandedEmailHtml(input: {
  hotelName: string
  brandColor: string
  logoUrl: string | null
  greeting: string
  intro: string
  rows: Array<[string, string]>
  priceNote: string | null
  footer: string
}): string {
  const headerTextColor = relativeLuminance(input.brandColor) > 0.45 ? '#201d12' : '#ffffff'
  const rowDivider = mixWithWhite(input.brandColor, 0.08)
  const headerContent = input.logoUrl
    ? `<img src="${input.logoUrl}" alt="${escapeHtml(input.hotelName)}" height="36" style="display:block;max-height:36px;border:0;">`
    : `<span style="font-family:Georgia,'Times New Roman',serif;font-size:20px;font-weight:700;color:${headerTextColor};letter-spacing:.02em;">${escapeHtml(input.hotelName)}</span>`
  const rowsHtml = input.rows.map(([label, value]) => `
      <tr>
        <td style="padding:7px 0;border-bottom:1px solid ${rowDivider};font-size:13px;color:#817c6a;width:42%;vertical-align:top;font-family:${FONT_STACK};">${escapeHtml(label)}</td>
        <td style="padding:7px 0;border-bottom:1px solid ${rowDivider};font-size:14px;color:#2c2a22;font-weight:600;vertical-align:top;font-family:${FONT_STACK};">${escapeHtml(value)}</td>
      </tr>`).join('')

  return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f1ec;padding:32px 16px;">
  <tr>
    <td align="center">
      <table role="presentation" width="100%" style="max-width:560px;background:#ffffff;border-radius:12px;border:1px solid #e7e4da;" cellpadding="0" cellspacing="0">
        <tr>
          <td style="background:${input.brandColor};padding:22px 28px;border-radius:12px 12px 0 0;">${headerContent}</td>
        </tr>
        <tr>
          <td style="padding:28px 28px 8px;">
            <p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#2c2a22;font-family:${FONT_STACK};">${escapeHtml(input.greeting)}</p>
            <p style="margin:0 0 20px;font-size:15px;line-height:1.55;color:#2c2a22;font-family:${FONT_STACK};">${escapeHtml(input.intro)}</p>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rowsHtml}
            </table>
            ${input.priceNote ? `<p style="margin:14px 0 0;font-size:12.5px;line-height:1.5;color:#817c6a;font-family:${FONT_STACK};">${escapeHtml(input.priceNote)}</p>` : ''}
          </td>
        </tr>
        <tr>
          <td style="padding:18px 28px 26px;">
            <p style="margin:0;font-size:13.5px;line-height:1.5;color:#4a4636;border-top:1px solid #f0eee6;padding-top:16px;font-family:${FONT_STACK};">${escapeHtml(input.footer)}</p>
          </td>
        </tr>
      </table>
      <table role="presentation" width="100%" style="max-width:560px;" cellpadding="0" cellspacing="0">
        <tr>
          <td align="center" style="padding:18px 8px 0;font-size:11.5px;color:#a6a18d;font-family:${FONT_STACK};">Homisuite</td>
        </tr>
      </table>
    </td>
  </tr>
</table>`
}

function readUuid(value: unknown): string | null {
  const candidate = String(value ?? '').trim()
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(candidate) ? candidate : null
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}
