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
  urgentContact: string
  noReply: string
}

const STRINGS: Record<Locale, Strings> = {
  it: {
    subject: 'Abbiamo ricevuto la tua richiesta di trasferimento',
    greeting: (name) => `Ciao ${name},`,
    intro: (hotel) => `grazie per averci contattato: abbiamo ricevuto la tua richiesta di trasferimento per ${hotel}. Ecco un rapido riepilogo di quanto inviato:`,
    arrival: 'Arrivo', departure: 'Partenza', route: 'Tratta', date: 'Data', time: 'Ora', pax: 'Persone', bags: 'Bagagli',
    price: 'Prezzo stimato', priceNote: "L'importo esatto sarà confermato dalla struttura.",
    room: 'Camera', booking: 'Prenotazione', notes: 'Note',
    footer: 'A breve riceverai la conferma della prenotazione con tutti i dettagli su modalità di pagamento, politica di cancellazione e istruzioni.',
    urgentContact: 'Hai bisogno di contattare la struttura con urgenza?',
    noReply: 'Questo è un messaggio automatico: non rispondere a questa email.',
  },
  en: {
    subject: 'Your transfer request has been received',
    greeting: (name) => `Hi ${name},`,
    intro: (hotel) => `thank you for reaching out — we've received your transfer request for ${hotel}. Here's a quick summary of what you submitted:`,
    arrival: 'Arrival', departure: 'Departure', route: 'Route', date: 'Date', time: 'Time', pax: 'Passengers', bags: 'Baggage',
    price: 'Estimated price', priceNote: 'The exact amount will be confirmed by the property.',
    room: 'Room', booking: 'Booking reference', notes: 'Notes',
    footer: "You'll shortly receive a confirmation of your booking with full details on payment, cancellation policy and instructions.",
    urgentContact: 'Need to reach the property urgently?',
    noReply: "This is an automated message — please don't reply to this email.",
  },
  fr: {
    subject: 'Nous avons bien reçu votre demande de transfert',
    greeting: (name) => `Bonjour ${name},`,
    intro: (hotel) => `merci de nous avoir contactés : nous avons bien reçu votre demande de transfert pour ${hotel}. Voici un récapitulatif de ce que vous avez envoyé :`,
    arrival: 'Arrivée', departure: 'Départ', route: 'Trajet', date: 'Date', time: 'Heure', pax: 'Personnes', bags: 'Bagages',
    price: 'Prix estimé', priceNote: "Le montant exact sera confirmé par l'établissement.",
    room: 'Chambre', booking: 'Numéro de réservation', notes: 'Remarques',
    footer: 'Vous recevrez prochainement la confirmation de votre réservation avec tous les détails sur le mode de paiement, la politique d\'annulation et les instructions.',
    urgentContact: "Besoin de contacter l'établissement en urgence ?",
    noReply: "Ceci est un message automatique : merci de ne pas y répondre.",
  },
  de: {
    subject: 'Ihre Transferanfrage wurde erhalten',
    greeting: (name) => `Hallo ${name},`,
    intro: (hotel) => `vielen Dank für Ihre Anfrage – wir haben Ihre Transferanfrage für ${hotel} erhalten. Hier eine kurze Zusammenfassung Ihrer Angaben:`,
    arrival: 'Ankunft', departure: 'Abreise', route: 'Strecke', date: 'Datum', time: 'Uhrzeit', pax: 'Personen', bags: 'Gepäck',
    price: 'Geschätzter Preis', priceNote: 'Der genaue Betrag wird von der Unterkunft bestätigt.',
    room: 'Zimmer', booking: 'Buchungsnummer', notes: 'Anmerkungen',
    footer: 'Sie erhalten in Kürze die Bestätigung Ihrer Buchung mit allen Details zu Zahlungsart, Stornobedingungen und Anweisungen.',
    urgentContact: 'Müssen Sie die Unterkunft dringend erreichen?',
    noReply: 'Dies ist eine automatische Nachricht – bitte antworten Sie nicht auf diese E-Mail.',
  },
  es: {
    subject: 'Hemos recibido tu solicitud de traslado',
    greeting: (name) => `Hola ${name},`,
    intro: (hotel) => `gracias por contactarnos: hemos recibido tu solicitud de traslado para ${hotel}. Aquí tienes un resumen rápido de lo enviado:`,
    arrival: 'Llegada', departure: 'Salida', route: 'Trayecto', date: 'Fecha', time: 'Hora', pax: 'Personas', bags: 'Equipaje',
    price: 'Precio estimado', priceNote: 'El importe exacto será confirmado por el alojamiento.',
    room: 'Habitación', booking: 'Número de reserva', notes: 'Notas',
    footer: 'En breve recibirás la confirmación de tu reserva con todos los detalles sobre la forma de pago, la política de cancelación y las instrucciones.',
    urgentContact: '¿Necesitas contactar con el alojamiento con urgencia?',
    noReply: 'Este es un mensaje automático: por favor, no respondas a este correo.',
  },
  pt: {
    subject: 'Recebemos o seu pedido de transfer',
    greeting: (name) => `Olá ${name},`,
    intro: (hotel) => `obrigado por nos contactar: recebemos o seu pedido de transfer para ${hotel}. Aqui está um breve resumo do que enviou:`,
    arrival: 'Chegada', departure: 'Partida', route: 'Trajeto', date: 'Data', time: 'Hora', pax: 'Pessoas', bags: 'Bagagem',
    price: 'Preço estimado', priceNote: 'O valor exato será confirmado pelo alojamento.',
    room: 'Quarto', booking: 'Número de reserva', notes: 'Notas',
    footer: 'Em breve receberá a confirmação da sua reserva com todos os detalhes sobre a forma de pagamento, a política de cancelamento e as instruções.',
    urgentContact: 'Precisa de contactar o alojamento com urgência?',
    noReply: 'Esta é uma mensagem automática: por favor, não responda a este e-mail.',
  },
  ja: {
    subject: '送迎リクエストを受け付けました',
    greeting: (name) => `${name} 様`,
    intro: (hotel) => `お問い合わせいただきありがとうございます。${hotel} への送迎リクエストを受け付けました。以下はご送信いただいた内容の概要です。`,
    arrival: '到着', departure: '出発', route: '区間', date: '日付', time: '時刻', pax: '人数', bags: '荷物',
    price: '概算料金', priceNote: '正確な金額は施設が確認します。',
    room: '部屋番号', booking: '予約番号', notes: '備考',
    footer: 'まもなく、お支払い方法、キャンセルポリシー、ご案内の詳細を含むご予約確定のご連絡をお送りいたします。',
    urgentContact: '至急施設に連絡する必要がありますか?',
    noReply: 'これは自動送信メールです。返信はご遠慮ください。',
  },
  bn: {
    subject: 'আপনার ট্রান্সফার অনুরোধ গ্রহণ করা হয়েছে',
    greeting: (name) => `প্রিয় ${name},`,
    intro: (hotel) => `যোগাযোগ করার জন্য ধন্যবাদ — আমরা ${hotel}-এর জন্য আপনার ট্রান্সফার অনুরোধ পেয়েছি। আপনার পাঠানো তথ্যের সংক্ষিপ্ত বিবরণ এখানে দেওয়া হলো:`,
    arrival: 'আগমন', departure: 'প্রস্থান', route: 'রুট', date: 'তারিখ', time: 'সময়', pax: 'ব্যক্তি', bags: 'ব্যাগেজ',
    price: 'আনুমানিক মূল্য', priceNote: 'সঠিক পরিমাণ প্রতিষ্ঠান কর্তৃক নিশ্চিত করা হবে।',
    room: 'রুম নম্বর', booking: 'বুকিং নম্বর', notes: 'নোট',
    footer: 'শীঘ্রই আপনি পেমেন্ট পদ্ধতি, বাতিলকরণ নীতি এবং নির্দেশাবলী সম্পর্কিত সম্পূর্ণ বিবরণসহ আপনার বুকিং নিশ্চিতকরণ পাবেন।',
    urgentContact: 'জরুরিভাবে প্রতিষ্ঠানের সাথে যোগাযোগ করতে হবে?',
    noReply: 'এটি একটি স্বয়ংক্রিয় বার্তা — অনুগ্রহ করে এই ইমেইলের উত্তর দেবেন না।',
  },
  hi: {
    subject: 'आपका ट्रांसफ़र अनुरोध प्राप्त हो गया है',
    greeting: (name) => `नमस्ते ${name},`,
    intro: (hotel) => `हमसे संपर्क करने के लिए धन्यवाद — हमें ${hotel} के लिए आपका ट्रांसफ़र अनुरोध प्राप्त हो गया है। आपके द्वारा भेजी गई जानकारी का संक्षिप्त सारांश यहाँ है:`,
    arrival: 'आगमन', departure: 'प्रस्थान', route: 'मार्ग', date: 'तारीख़', time: 'समय', pax: 'व्यक्ति', bags: 'सामान',
    price: 'अनुमानित कीमत', priceNote: 'सटीक राशि की पुष्टि संपत्ति द्वारा की जाएगी।',
    room: 'कमरा नंबर', booking: 'बुकिंग नंबर', notes: 'नोट्स',
    footer: 'आपको जल्द ही भुगतान के तरीके, रद्दीकरण नीति और निर्देशों से जुड़े पूरे विवरण के साथ आपकी बुकिंग की पुष्टि प्राप्त होगी।',
    urgentContact: 'क्या आपको तुरंत संपत्ति से संपर्क करने की आवश्यकता है?',
    noReply: 'यह एक स्वचालित संदेश है — कृपया इस ईमेल का उत्तर न दें।',
  },
  ar: {
    subject: 'تم استلام طلب النقل الخاص بك',
    greeting: (name) => `مرحبًا ${name}،`,
    intro: (hotel) => `شكرًا لتواصلك معنا — لقد استلمنا طلب النقل الخاص بك إلى ${hotel}. إليك ملخصًا سريعًا لما أرسلته:`,
    arrival: 'الوصول', departure: 'المغادرة', route: 'المسار', date: 'التاريخ', time: 'الوقت', pax: 'عدد الأشخاص', bags: 'الأمتعة',
    price: 'السعر التقديري', priceNote: 'سيتم تأكيد المبلغ الدقيق من قبل المنشأة.',
    room: 'رقم الغرفة', booking: 'رقم الحجز', notes: 'ملاحظات',
    footer: 'ستصلك قريبًا رسالة تأكيد الحجز تتضمن كافة التفاصيل المتعلقة بطريقة الدفع وسياسة الإلغاء والتعليمات.',
    urgentContact: 'هل تحتاج إلى التواصل مع المنشأة بشكل عاجل؟',
    noReply: 'هذه رسالة آلية — يُرجى عدم الرد على هذا البريد الإلكتروني.',
  },
  zh: {
    subject: '已收到您的接送请求',
    greeting: (name) => `您好 ${name}，`,
    intro: (hotel) => `感谢您的联系——我们已收到您前往 ${hotel} 的接送请求。以下是您提交信息的简要摘要：`,
    arrival: '抵达', departure: '离开', route: '路线', date: '日期', time: '时间', pax: '人数', bags: '行李',
    price: '预估价格', priceNote: '确切金额将由酒店确认。',
    room: '房间号', booking: '预订号', notes: '备注',
    footer: '您很快将收到包含付款方式、取消政策及相关说明的完整预订确认信息。',
    urgentContact: '需要紧急联系酒店吗？',
    noReply: '这是一封自动发送的邮件，请勿回复。',
  },
  ru: {
    subject: 'Ваш запрос на трансфер получен',
    greeting: (name) => `Здравствуйте, ${name},`,
    intro: (hotel) => `благодарим за обращение — мы получили ваш запрос на трансфер для ${hotel}. Вот краткая сводка отправленных данных:`,
    arrival: 'Прибытие', departure: 'Отъезд', route: 'Маршрут', date: 'Дата', time: 'Время', pax: 'Пассажиры', bags: 'Багаж',
    price: 'Ориентировочная цена', priceNote: 'Точная сумма будет подтверждена отелем.',
    room: 'Номер комнаты', booking: 'Номер бронирования', notes: 'Примечания',
    footer: 'Вскоре вы получите подтверждение бронирования с полной информацией о способе оплаты, политике отмены и инструкциями.',
    urgentContact: 'Нужно срочно связаться с отелем?',
    noReply: 'Это автоматическое сообщение — пожалуйста, не отвечайте на это письмо.',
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
    const hotelName = hotel?.name ?? 'the property'
    const { data: mapping } = await admin.from('legacy_property_mapping').select('platform_property_id').eq('legacy_hotel_id', hotelId).maybeSingle()
    const { data: property } = mapping?.platform_property_id
      ? await admin.from('properties').select('id, settings, timezone').eq('id', mapping.platform_property_id).maybeSingle()
      : { data: null }
    const settings = (property?.settings ?? {}) as Record<string, unknown>
    const brandColor = isHexColor(settings.brandColor) ? (settings.brandColor as string) : '#9c4fc7'
    const logoUpdatedAt = typeof settings.logoUpdatedAt === 'string' ? settings.logoUpdatedAt : null
    const logoUrl = property?.id && logoUpdatedAt
      ? `${admin.storage.from('property-logos').getPublicUrl(`${property.id}/logo.png`).data.publicUrl}?v=${encodeURIComponent(logoUpdatedAt)}`
      : null
    const timezone = (property as { timezone?: string } | null)?.timezone || 'UTC'
    const hotelPhone = typeof settings.phone === 'string' && settings.phone.trim() ? settings.phone.trim() : null
    const hotelEmail = typeof settings.publicEmail === 'string' && settings.publicEmail.trim() ? settings.publicEmail.trim() : null

    // Defaults to English, not Italian -- most of this product's guests are
    // not Italian, and a locale a caller never set (or set to something this
    // function doesn't recognize) shouldn't silently read as "this guest
    // speaks Italian".
    const locale = isLocale(record?.locale) ? record.locale : 'en'
    const s = STRINGS[locale]

    const guestName = [record?.guest_first_name, record?.guest_last_name].filter((part) => typeof part === 'string' && part.trim()).join(' ').trim() || guestEmail
    const direction = record?.direction === 'departure' ? s.departure : s.arrival
    const routeFrom = typeof record?.route_from === 'string' ? record.route_from : ''
    const routeTo = typeof record?.route_to === 'string' ? record.route_to : ''
    const isoDate = typeof record?.transfer_date === 'string' ? record.transfer_date : ''
    const date = isoDate ? formatDateDDMMYY(isoDate) : ''
    const rawTime = typeof record?.transfer_time === 'string' ? record.transfer_time.slice(0, 5) : ''
    // transfer_time is already the hotel's own local wall-clock time (the
    // guest picks "14:30" meaning 2:30pm at the hotel, never their own
    // device's time zone) -- the only thing missing for the guest to read
    // it unambiguously is which zone that is, so it's labelled here rather
    // than converted.
    const time = rawTime ? `${rawTime} (${timezoneAbbreviation(timezone, isoDate || new Date().toISOString().slice(0, 10))})` : ''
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

    const contactLine = hotelPhone || hotelEmail
      ? `${s.urgentContact} ${[hotelPhone, hotelEmail].filter(Boolean).join(' · ')}`
      : null

    const text = [
      s.greeting(guestName),
      '',
      s.intro(hotelName),
      '',
      ...rows.map(([label, value]) => `${label}: ${value}`),
      price != null ? `\n${s.priceNote}` : '',
      '',
      s.footer,
      contactLine ? `\n${contactLine}` : '',
      '',
      s.noReply,
    ].filter((line) => line !== '').join('\n')

    const html = buildBrandedEmailHtml({
      hotelName, brandColor, logoUrl,
      greeting: s.greeting(guestName), intro: s.intro(hotelName), rows,
      priceNote: price != null ? s.priceNote : null, footer: s.footer,
      contactLine, noReply: s.noReply,
    })

    // The underlying address stays the one verified with the email
    // provider (EMAIL_FROM, shared across every transactional email this
    // project sends) -- only the display name changes, so the guest sees
    // their own hotel's name in the inbox instead of a generic "Homisuite".
    await sendTransactionalEmail({ from: buildFromHeader(emailFrom, hotelName), to: guestEmail, subject: s.subject, text, html })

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

// EMAIL_FROM is one shared secret for every transactional email this
// project sends (invite-team-member included) -- its address is what's
// actually verified with the provider, but its display name doesn't have
// to be fixed: Resend (like any sender) reads "Display Name <address>" and
// only the angle-bracket part needs to match a verified identity, so the
// name in front of it can be rebuilt per email. Falls back to using
// emailFrom verbatim if it isn't in that shape.
function buildFromHeader(emailFrom: string, hotelName: string): string {
  const match = /<([^>]+)>/.exec(emailFrom)
  if (!match) return emailFrom
  return `"${hotelName} via Homisuite" <${match[1]}>`
}

// transfer_date comes out of Postgres as 'YYYY-MM-DD'; requested format is
// DD/MM/YY regardless of the guest's own locale.
function formatDateDDMMYY(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate)
  if (!match) return isoDate
  const [, year, month, day] = match
  return `${day}/${month}/${year.slice(2)}`
}

// Short zone label (e.g. "GMT+1", or "CET" where the runtime's ICU data
// names it) for the hotel's own IANA zone, resolved for the transfer's own
// date so it reflects DST correctly instead of hardcoding an offset.
function timezoneAbbreviation(ianaZone: string, isoDate: string): string {
  try {
    const anchor = new Date(`${isoDate}T12:00:00Z`)
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: ianaZone, timeZoneName: 'short' }).formatToParts(anchor)
    return parts.find((part) => part.type === 'timeZoneName')?.value ?? ianaZone
  } catch {
    return ianaZone
  }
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

// Same two faces and fallback stacks as apps/guest's own CSS variables
// (--font-sans / --font-head, housekeeping-theme.css) -- Public Sans for
// body copy, Manrope for the hotel-name heading in the coloured band.
const FONT_STACK = "'Public Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif"
const FONT_HEAD = "'Manrope',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif"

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
  contactLine: string | null
  noReply: string
}): string {
  const headerTextColor = relativeLuminance(input.brandColor) > 0.45 ? '#201d12' : '#ffffff'
  const rowDivider = mixWithWhite(input.brandColor, 0.08)
  // Logo (if the hotel has one) on the left, hotel name as text on the
  // right -- a two-cell header row rather than one or the other, so the
  // hotel is named even when its logo is small or hard to read at this size.
  const headerContent = `
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
          <tr>
            <td align="left" style="vertical-align:middle;">${input.logoUrl ? `<img src="${input.logoUrl}" alt="${escapeHtml(input.hotelName)}" height="36" style="display:block;max-height:36px;border:0;">` : ''}</td>
            <td align="right" style="vertical-align:middle;font-family:${FONT_HEAD};font-size:18px;font-weight:800;color:${headerTextColor};letter-spacing:.01em;">${escapeHtml(input.hotelName)}</td>
          </tr>
        </table>`
  const rowsHtml = input.rows.map(([label, value]) => `
      <tr>
        <td style="padding:7px 0;border-bottom:1px solid ${rowDivider};font-size:13px;color:#817c6a;width:42%;vertical-align:top;font-family:${FONT_STACK};">${escapeHtml(label)}</td>
        <td style="padding:7px 0;border-bottom:1px solid ${rowDivider};font-size:14px;color:#2c2a22;font-weight:600;vertical-align:top;font-family:${FONT_STACK};">${escapeHtml(value)}</td>
      </tr>`).join('')

  return `
<style>
  /* Progressive enhancement only -- Homisuite's own display/body faces
     (see apps/guest's index.css). Clients that ignore @import (Outlook's
     Word renderer chief among them) fall back to each font-family's own
     system-font stack below, so nothing depends on this loading. */
  @import url('https://fonts.googleapis.com/css2?family=Manrope:wght@700;800&family=Public+Sans:wght@400;500;600;700&display=swap');
</style>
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
            <p style="margin:0 0 14px;font-size:13.5px;line-height:1.5;color:#4a4636;border-top:1px solid #f0eee6;padding-top:16px;font-family:${FONT_STACK};">${escapeHtml(input.footer)}</p>
            ${input.contactLine ? `<p style="margin:0;font-size:13px;line-height:1.5;color:#4a4636;font-family:${FONT_STACK};">${escapeHtml(input.contactLine)}</p>` : ''}
          </td>
        </tr>
      </table>
      <table role="presentation" width="100%" style="max-width:560px;" cellpadding="0" cellspacing="0">
        <tr>
          <td align="center" style="padding:16px 8px 4px;font-size:11.5px;color:#a6a18d;font-family:${FONT_STACK};">${escapeHtml(input.noReply)}</td>
        </tr>
        <tr>
          <td align="center" style="padding:10px 8px 0;">
            <a href="https://www.homisuite.com" style="text-decoration:none;color:#a6a18d;font-size:11.5px;font-family:${FONT_STACK};">
              <img src="https://guest.homisuite.com/icon-192.png" alt="" width="14" height="14" style="display:inline-block;vertical-align:middle;border-radius:3px;border:0;margin-right:5px;">
              <span style="vertical-align:middle;">Powered by Homisuite &copy;</span>
            </a>
          </td>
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
