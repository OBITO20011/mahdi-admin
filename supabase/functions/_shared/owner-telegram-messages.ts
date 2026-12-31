import {formatOwnerMessage, ownerInlineKeyboard, type OwnerEvent} from './owner-telegram-format.ts';

// Owner-approved wording (2026-12-31) for the messages he reads most.
// Display only: every figure comes from the saved event. Other events keep the
// reviewed format. A value the event does not carry is never guessed.
type InlineKeyboard = ReturnType<typeof ownerInlineKeyboard>;
type Json = Record<string, unknown>;

const missing = 'غير متاح';
const line = '\u200f━━━━━━━━━━━━━━'; // the mark keeps the rule on the right, like the Arabic text
const adminUrl = 'https://admin.alnawasreh.com/';
const zero = BigInt(0);
const weekdays: Record<string, string> = {Sun: 'الأحد', Mon: 'الإثنين', Tue: 'الثلاثاء', Wed: 'الأربعاء', Thu: 'الخميس', Fri: 'الجمعة', Sat: 'السبت'};
const months = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

const record = (value: unknown): Json => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Json : {};
const isUuid = (value: unknown): value is string => typeof value === 'string'
  && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

function plain(value: unknown, limit = 80): string {
  if (!['string', 'number', 'bigint'].includes(typeof value)) return missing;
  // Control and direction characters could reorder the numbers around them.
  // eslint-disable-next-line no-control-regex
  const text = String(value).replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').trim();
  return text ? Array.from(text).slice(0, limit).join('') : missing;
}
const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const safe = (value: unknown, limit = 80) => escape(plain(value, limit));

function integer(value: unknown): bigint | null {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) return null;
  if (!['string', 'number', 'bigint'].includes(typeof value)) return null;
  const text = String(value).trim();
  return /^-?\d{1,80}$/.test(text) ? BigInt(text) : null;
}
const grouped = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
function money(value: unknown): string {
  const amount = integer(value);
  if (amount === null) return missing;
  const absolute = amount < zero ? -amount : amount;
  return (amount < zero ? '−' : '') + grouped(String(absolute / BigInt(1000))) + '.' + String(absolute % BigInt(1000)).padStart(3, '0') + ' د.أ';
}
function quantity(value: unknown, unit?: unknown): string {
  if (typeof value === 'number' && (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER)) return missing;
  if (!['string', 'number', 'bigint'].includes(typeof value)) return missing;
  const text = String(value).trim();
  if (!/^-?\d{1,80}(?:\.\d{1,6})?$/.test(text)) return missing;
  const [whole, fraction] = text.replace('-', '').split('.');
  return escape((text.startsWith('-') ? '−' : '') + grouped(whole) + (fraction ? '.' + fraction : '') + (unit ? ' ' + plain(unit) : ''));
}
/** Arabic count of products: صنف واحد، صنفان، 3 أصناف، 11 صنفًا، 100 صنف. */
function products(count: bigint): string {
  if (count === BigInt(1)) return 'صنف واحد';
  if (count === BigInt(2)) return 'صنفان';
  const rest = count % BigInt(100);
  const noun = rest >= BigInt(3) && rest <= BigInt(10) ? 'أصناف' : rest >= BigInt(11) ? 'صنفًا' : 'صنف';
  return grouped(String(count)) + ' ' + noun;
}

type DateParts = {weekday: string; day: string; month: string; year: string; time: string};
function dateParts(value: unknown): DateParts | null {
  if (typeof value !== 'string') return null;
  const dayOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  if (!dayOnly && !/^\d{4}-\d{2}-\d{2}T[\d:.]+(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return null;
  const date = new Date(dayOnly ? value + 'T12:00:00Z' : value);
  if (!Number.isFinite(date.getTime()) || dayOnly && date.toISOString().slice(0, 10) !== value) return null;
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Amman', weekday: 'short', day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).map(part => [part.type, part.value]));
  const hour = Number(parts.hour);
  return {
    weekday: weekdays[parts.weekday], day: parts.day, month: months[Number(parts.month) - 1], year: parts.year,
    time: String(hour % 12 || 12).padStart(2, '0') + ':' + parts.minute + (hour < 12 ? ' صباحًا' : ' مساءً'),
  };
}
function weekText(from: unknown, to: unknown): string {
  const first = dateParts(from), last = dateParts(to);
  if (!first || !last) return missing;
  if (first.year !== last.year) return `${first.day} ${first.month} ${first.year} – ${last.day} ${last.month} ${last.year}`;
  if (first.month !== last.month) return `${first.day} ${first.month} – ${last.day} ${last.month} ${last.year}`;
  return `${first.day} – ${last.day} ${last.month} ${last.year}`;
}

const row = (label: string, value: string) => `▪️ ${label}: ${value}`;
const block = (title: string, ...rows: string[]) => [`<b>${title}</b>`, ...rows].join('\n');
function profitText(value: unknown): string {
  const amount = integer(value);
  return money(value) + (amount === null || amount === zero ? '' : amount > zero ? ' 🟢' : ' 🔴');
}

function dailySummary(p: Json): string {
  const sales = record(p.sales), cash = record(p.cashFlow), balances = record(p.balances), stock = record(p.inventory);
  const day = dateParts(record(p.period).dateFrom);
  // While accounting is off there is no cost, so no profit, supplier or stock block.
  const accounting = p.accountingTracked !== false;
  const out = integer(stock.outOfStockCount), low = integer(stock.lowStockCount);
  const parts = [
    `<b>🏪 النواصرة | حصاد اليوم</b>\n📅 ${day ? `${day.weekday}، ${day.day} ${day.month} ${day.year}` : missing}`,
    line + '\n' + [
      ...(accounting ? [block('💰 صافي الربح', profitText(sales.netProfitInMinorUnits))] : []),
      block('📊 المبيعات', row('إجمالي المبيعات', money(sales.grossSalesInMinorUnits)),
        row('المرتجعات', money(sales.returnEntitlementInMinorUnits ?? sales.refundsInMinorUnits)), row('صافي المبيعات', money(sales.netSalesInMinorUnits))),
      block('💵 المبالغ المقبوضة', row('نقدًا', money(cash.cashCollectedInMinorUnits)), row('كليك', money(cash.cliqCollectedInMinorUnits))),
      ...(accounting ? [] : [block('↩️ المبالغ المعادة', row('نقدًا', money(cash.cashRefundedInMinorUnits)), row('كليك', money(cash.cliqRefundedInMinorUnits)))]),
      block('🧾 مصاريف اليوم', '▪️ ' + money(record(p.expenses).totalInMinorUnits)),
    ].join('\n\n'),
    line + '\n' + block('📒 الذمم الحالية', row('لنا على الزبائن', money(balances.customerDueInMinorUnits)),
      ...(accounting ? [row('علينا للموردين', money(balances.supplierDueInMinorUnits))] : [])),
  ];
  if (!accounting) return parts.join('\n\n');
  const stockRows = [
    ...(out !== null && out > zero ? ['🔴 نفد ' + products(out)] : []),
    ...(low !== null && low > zero ? ['🟠 قارب على النفاد: ' + products(low)] : []),
  ];
  parts.push(block('📦 حالة المخزون', ...(out === null || low === null ? [missing] : stockRows.length ? stockRows : ['✅ لا يوجد نقص'])));
  const next = [...(out !== null && out > zero ? ['• شراء الأصناف النافدة.'] : []), ...(low !== null && low > zero ? ['• مراجعة الكميات المنخفضة.'] : [])];
  if (next.length) parts.push(line + '\n' + block('📌 للمتابعة غدًا', ...next));
  return parts.join('\n\n');
}

function bestDay(value: unknown): string | null {
  let best: {weekday: string; amount: bigint} | null = null;
  for (const item of Array.isArray(value) ? value.slice(0, 7) : []) {
    const amount = integer(record(item).grossSalesInMinorUnits), day = dateParts(record(item).date);
    if (amount !== null && day && amount > (best?.amount ?? zero)) best = {weekday: day.weekday, amount};
  }
  return best && `${best.weekday} (${money(best.amount)})`;
}
function weeklySummary(p: Json): string {
  const sales = record(p.sales), balances = record(p.balances), period = record(p.period), best = bestDay(p.dailyBreakdown);
  const accounting = p.accountingTracked !== false;
  return [
    `<b>📈 النواصرة | حصاد الأسبوع</b>\n📅 ${weekText(period.dateFrom, period.dateTo)}`,
    ...(accounting ? [`<b>💰 صافي الربح:</b> ${profitText(sales.netProfitInMinorUnits)}`] : []),
    [`🛒 المبيعات: ${money(sales.grossSalesInMinorUnits)}`,
      `↩️ المرتجعات: ${money(sales.returnEntitlementInMinorUnits ?? sales.refundsInMinorUnits)}`,
      `📊 صافي المبيعات: ${money(sales.netSalesInMinorUnits)}`,
      `🧾 المصاريف: ${money(record(p.expenses).totalInMinorUnits)}`].join('\n'),
    ...(best ? [`<b>📅 أفضل يوم مبيعات:</b> ${best}`] : []),
    block('📒 الذمم', row('لنا', money(balances.customerDueInMinorUnits)), ...(accounting ? [row('علينا', money(balances.supplierDueInMinorUnits))] : [])),
  ].join('\n\n');
}

function closedShift(p: Json): string {
  const raw = integer(p.cashDiscrepancyAbsoluteInMinorUnits ?? p.cashDiscrepancyInMinorUnits);
  const difference = raw === null ? null : raw < zero ? -raw : raw;
  const shortage = p.cashDiscrepancyDirection === 'shortage', surplus = p.cashDiscrepancyDirection === 'surplus';
  const result = difference === null ? 'تعذرت قراءة فرق الصندوق. يرجى مراجعة الوردية.'
    : difference === zero ? '✅ الصندوق مطابق بالكامل'
      : `<b>${shortage ? '🔴 يوجد عجز' : surplus ? '🟠 توجد زيادة' : '🟠 يوجد فرق'} في الصندوق بمقدار ${money(difference)}</b>\nيرجى مراجعة حركات الوردية.`;
  // Shifts closed before the name and opening time were saved show the closing time only.
  const opened = dateParts(p.openedAt)?.time, closed = dateParts(p.closedAt)?.time ?? missing;
  return [
    '<b>🔐 تم إغلاق الوردية</b>',
    [`🔖 رقم الوردية: ${safe(p.shiftNumber)}`, ...(p.openedByName ? [`👤 المسؤول: ${safe(p.openedByName)}`] : []),
      opened ? `🕐 من ${opened} إلى ${closed}` : `🕐 وقت الإغلاق: ${closed}`].join('\n'),
    block('💵 مطابقة الصندوق', row('المتوقع', money(p.expectedCashInMinorUnits)), row('الفعلي', money(p.actualCashInMinorUnits)), row('الفرق', money(difference))),
    result,
  ].join('\n\n');
}

function newOrder(p: Json): string {
  const total = integer(p.totalInMinorUnits), delivery = integer(p.deliveryFeeInMinorUnits);
  const goods = total !== null && delivery !== null && delivery >= zero && total >= delivery ? total - delivery : null;
  const zone = p.deliveryZone === 'inside_ramtha' ? 'داخل الرمثا' : p.deliveryZone === 'outside_ramtha' ? 'خارج الرمثا' : missing;
  const count = integer(p.itemCount);
  const payment = p.paymentMethod === 'cliq' ? 'كليك' : p.paymentMethod === 'cash_on_delivery' ? 'نقدًا عند الاستلام' : missing;
  return [
    '<b>🛍️ وصلك طلب جديد</b>',
    `🔖 رقم الطلب: ${safe(p.orderNumber)}\n📍 المنطقة: ${zone}\n${count !== null && count > zero ? `📦 عدد الأصناف: ${count}\n` : ''}💳 الدفع: ${payment}`,
    ...(goods === null ? [] : [`🧾 المنتجات: ${money(goods)}\n🚚 التوصيل: ${money(delivery)}`]),
    `<b>💰 الإجمالي: ${money(total)}</b>`,
    '🟠 بانتظار التأكيد',
  ].join('\n\n');
}

function stockAlert(p: Json, out: boolean): string {
  const unit = p.unitName || p.baseUnitName, counter = p.quantitySource === 'sales_only_counter' && p.accountingTracked === false;
  return [
    out ? '<b>🔴 نفد المخزون</b>' : '<b>⚠️ مخزون منخفض</b>',
    `<b>📦 ${safe(p.productName)}</b>`,
    [row('المتبقي', quantity(p.availableQuantity, unit)), row('حد التنبيه', quantity(p.thresholdQuantity, unit)),
      ...(counter ? [] : [row('المستودع', safe(p.warehouseName))])].join('\n'),
    out ? 'يرجى شراء كمية جديدة.' : 'يرجى مراجعة الكمية قبل نفادها.',
  ].join('\n\n');
}

function lowStockDigest(p: Json, limit = 15): string {
  const items = Array.isArray(p.items) ? p.items.slice(0, limit).map(record) : [], total = integer(p.totalCount), day = dateParts(p.date);
  const more = total === null ? zero : total - BigInt(items.length);
  const message = [
    `<b>🟠 أصناف قاربت على النفاد</b>\n📅 ${day ? `${day.weekday}، ${day.day} ${day.month} ${day.year}` : missing}`,
    items.map(item => `▪️ ${safe(item.productName)}\n     المتبقي: ${quantity(item.availableQuantity, item.baseUnitName)} | الحد: ${quantity(item.thresholdQuantity, item.baseUnitName)}`).join('\n') || missing,
    ...(more > zero ? [`وأيضًا ${products(more)}. القائمة كاملة في شاشة المخزون.`] : []),
    'يرجى مراجعة الكميات قبل نفادها.',
  ].join('\n\n');
  // Long names list fewer products; the rest are counted in the line above.
  return message.length >= 4096 && limit > 1 ? lowStockDigest(p, limit - 1) : message;
}

function lateOrder(p: Json): string {
  const minutes = integer(p.thresholdMinutes);
  return [
    '<b>⏳ طلب بانتظار المتابعة</b>',
    `🔖 رقم الطلب: ${safe(p.orderNumber)}\n🕐 وقت الطلب: ${dateParts(p.createdAt)?.time ?? missing}`,
    p.status === 'new' && minutes !== null && minutes > zero ? `لم يتم تأكيده منذ أكثر من ${minutes} دقائق.` : 'لم يكتمل الطلب حتى الآن. يرجى متابعته.',
  ].join('\n\n');
}

export function formatOwnerBusinessMessage(event: OwnerEvent): string {
  const p = record(event.payload);
  let text: string;
  switch (event.eventType) {
    case 'business_daily_summary': text = dailySummary(p); break;
    case 'business_weekly_summary': text = weeklySummary(p); break;
    case 'shift_closed': text = closedShift(p); break;
    case 'new_order': text = newOrder(p); break;
    case 'low_stock': case 'out_of_stock': text = stockAlert(p, event.eventType === 'out_of_stock'); break;
    case 'low_stock_digest': text = lowStockDigest(p); break;
    case 'order_unprocessed': text = lateOrder(p); break;
    default: return formatOwnerMessage(event); // also refuses unknown and technical events
  }
  if (text.length >= 4096) throw new Error('OWNER_MESSAGE_TOO_LONG');
  return text;
}

export function ownerBusinessKeyboard(event: OwnerEvent): InlineKeyboard {
  const p = record(event.payload), button = (text: string, path: string) => [{text, url: adminUrl + path}];
  const entity = isUuid(event.entityId);
  switch (event.eventType) {
    case 'business_daily_summary': return {inline_keyboard: entity ? [button('📊 فتح التقرير الكامل', '?screen=reports'),
      ...(p.accountingTracked === false ? [] : [button('📦 مراجعة المخزون', '?screen=inventory')])] : []};
    case 'business_weekly_summary': return {inline_keyboard: entity ? [button('📈 فتح التقارير', '?screen=reports')] : []};
    case 'shift_closed': return {inline_keyboard: entity ? [button('🔐 عرض الورديات', '?screen=shifts')] : []};
    case 'new_order': return {inline_keyboard: entity ? [button('🛍️ فتح الطلب', '?screen=orders&order=' + encodeURIComponent(String(event.entityId)))] : []};
    case 'low_stock_digest': return {inline_keyboard: entity ? [button('📦 فتح المخزون', '?screen=inventory')] : []};
    case 'low_stock': case 'out_of_stock':
      if (!isUuid(p.productId)) return {inline_keyboard: []};
      return {inline_keyboard: [p.quantitySource === 'sales_only_counter' && p.accountingTracked === false
        ? button('📦 فتح الإدارة', '') : button('📦 فتح المخزون', '?screen=inventory')]};
    default: return ownerInlineKeyboard(event);
  }
}
