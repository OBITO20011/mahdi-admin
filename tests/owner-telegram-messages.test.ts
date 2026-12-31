import assert from 'node:assert/strict';
import test from 'node:test';
import {formatOwnerMessage, ownerInlineKeyboard, type OwnerEvent, type OwnerPayload} from '../supabase/functions/_shared/owner-telegram-format';
import {formatOwnerBusinessMessage, ownerBusinessKeyboard} from '../supabase/functions/_shared/owner-telegram-messages';

const line = '\u200f' + '━'.repeat(14);
const id = '10000000-0000-4000-8000-000000000001';
const text = (eventType: string, payload: OwnerPayload = {}) => formatOwnerBusinessMessage({eventType, entityId: id, payload});
const day: OwnerPayload = {
  period: {dateFrom: '2026-12-29', dateTo: '2026-12-29'},
  sales: {grossSalesInMinorUnits: 1250000, returnEntitlementInMinorUnits: 35500, netSalesInMinorUnits: 1214500, netProfitInMinorUnits: 185750},
  cashFlow: {cashCollectedInMinorUnits: 850000, cliqCollectedInMinorUnits: 240000, cashRefundedInMinorUnits: 1000, cliqRefundedInMinorUnits: 0},
  expenses: {totalInMinorUnits: 32000}, inventory: {outOfStockCount: 3, lowStockCount: 7},
  balances: {customerDueInMinorUnits: 2450000, supplierDueInMinorUnits: 1800000},
};

test('daily summary shows the approved wording and the exact saved figures', () => {
  assert.equal(text('business_daily_summary', day), `<b>🏪 النواصرة | حصاد اليوم</b>
📅 الثلاثاء، 29 ديسمبر 2026

${line}
<b>💰 صافي الربح</b>
185.750 د.أ 🟢

<b>📊 المبيعات</b>
▪️ إجمالي المبيعات: 1,250.000 د.أ
▪️ المرتجعات: 35.500 د.أ
▪️ صافي المبيعات: 1,214.500 د.أ

<b>💵 المبالغ المقبوضة</b>
▪️ نقدًا: 850.000 د.أ
▪️ كليك: 240.000 د.أ

<b>🧾 مصاريف اليوم</b>
▪️ 32.000 د.أ

${line}
<b>📒 الذمم الحالية</b>
▪️ لنا على الزبائن: 2,450.000 د.أ
▪️ علينا للموردين: 1,800.000 د.أ

<b>📦 حالة المخزون</b>
🔴 نفد 3 أصناف
🟠 قارب على النفاد: 7 أصناف

${line}
<b>📌 للمتابعة غدًا</b>
• شراء الأصناف النافدة.
• مراجعة الكميات المنخفضة.`);
  const loss = text('business_daily_summary', {...day, sales: {...day.sales, netProfitInMinorUnits: -12500}, inventory: {outOfStockCount: 0, lowStockCount: 0}});
  assert.match(loss, /−12\.500 د\.أ 🔴/u); assert.match(loss, /✅ لا يوجد نقص/u); assert.doesNotMatch(loss, /للمتابعة/u);
  assert.match(text('business_daily_summary', {...day, sales: {...day.sales, netProfitInMinorUnits: 0}}), /صافي الربح<\/b>\n0\.000 د\.أ\n/u);
  // The saved net is displayed even when it differs from gross minus returns.
  assert.match(text('business_daily_summary', {...day, sales: {...day.sales, netSalesInMinorUnits: 7777}}), /صافي المبيعات: 7\.777 د\.أ/u);
  for (const [count, expected] of [[1, 'صنف واحد'], [2, 'صنفان'], [10, '10 أصناف'], [11, '11 صنفًا'], [100, '100 صنف'], [103, '103 أصناف'], [1192, '1,192 صنفًا']] as const)
    assert.ok(text('business_daily_summary', {...day, inventory: {outOfStockCount: count, lowStockCount: 0}}).includes('🔴 نفد ' + expected + '\n'), expected);
});

test('while accounting is off no profit, supplier or stock figure is shown', () => {
  for (const type of ['business_daily_summary', 'business_weekly_summary']) {
    const message = text(type, {...day, accountingTracked: false, contractVersion: 'lite220-business-summary-v1'});
    assert.doesNotMatch(message, /ربح|علينا|المخزون|185\.750|1,800\.000/u); assert.match(message, /1,214\.500/u);
  }
  assert.match(text('business_daily_summary', {...day, accountingTracked: false}), /المبالغ المعادة<\/b>\n▪️ نقدًا: 1\.000 د\.أ/u);
});

test('weekly summary names the best day only from saved daily sales', () => {
  const week = {...day, period: {dateFrom: '2026-12-21', dateTo: '2026-12-27'}, dailyBreakdown: [
    {date: '2026-12-21', grossSalesInMinorUnits: 100}, {date: '2026-12-24', grossSalesInMinorUnits: '900000'}, {date: '2026-12-25', grossSalesInMinorUnits: 5000}]};
  assert.equal(text('business_weekly_summary', week), `<b>📈 النواصرة | حصاد الأسبوع</b>
📅 21 – 27 ديسمبر 2026

<b>💰 صافي الربح:</b> 185.750 د.أ 🟢

🛒 المبيعات: 1,250.000 د.أ
↩️ المرتجعات: 35.500 د.أ
📊 صافي المبيعات: 1,214.500 د.أ
🧾 المصاريف: 32.000 د.أ

<b>📅 أفضل يوم مبيعات:</b> الخميس (900.000 د.أ)

<b>📒 الذمم</b>
▪️ لنا: 2,450.000 د.أ
▪️ علينا: 1,800.000 د.أ`);
  assert.doesNotMatch(text('business_weekly_summary', {...week, dailyBreakdown: [{date: '2026-12-21', grossSalesInMinorUnits: 0}]}), /أفضل يوم/u);
  assert.match(text('business_weekly_summary', {...week, period: {dateFrom: '2026-12-28', dateTo: '2027-01-03'}}), /28 ديسمبر 2026 – 3 يناير 2027/u);
  assert.match(text('business_weekly_summary', {...week, period: {dateFrom: '2026-11-30', dateTo: '2026-12-06'}}), /30 نوفمبر – 6 ديسمبر 2026/u);
});

test('closed shift says clearly whether the drawer matches', () => {
  const shift = {shiftNumber: 'SHF-1', closedAt: '2026-12-29T19:30:00.123+00:00', expectedCashInMinorUnits: 850000, actualCashInMinorUnits: 850000, cashDiscrepancyAbsoluteInMinorUnits: 0, cashDiscrepancyDirection: 'balanced'};
  assert.equal(text('shift_closed', shift), `<b>🔐 تم إغلاق الوردية</b>

🔖 رقم الوردية: SHF-1
🕐 وقت الإغلاق: 10:30 مساءً

<b>💵 مطابقة الصندوق</b>
▪️ المتوقع: 850.000 د.أ
▪️ الفعلي: 850.000 د.أ
▪️ الفرق: 0.000 د.أ

✅ الصندوق مطابق بالكامل`);
  assert.match(text('shift_closed', {...shift, cashDiscrepancyAbsoluteInMinorUnits: 5000, cashDiscrepancyDirection: 'shortage'}), /🔴 يوجد عجز في الصندوق بمقدار 5\.000 د\.أ/u);
  assert.match(text('shift_closed', {...shift, cashDiscrepancyAbsoluteInMinorUnits: 500, cashDiscrepancyDirection: 'surplus'}), /🟠 توجد زيادة في الصندوق بمقدار 0\.500 د\.أ/u);
  for (const [closedAt, expected] of [['2026-12-29T21:05:00Z', '12:05 صباحًا'], ['2026-12-29T09:00:00Z', '12:00 مساءً'], ['bad', 'غير متاح']]) assert.ok(text('shift_closed', {...shift, closedAt}).includes('وقت الإغلاق: ' + expected));
  assert.doesNotMatch(text('shift_closed'), /مطابق بالكامل|بمقدار/u);
});

test('new order splits goods and delivery only from exact saved amounts', () => {
  const order = {orderNumber: 'ORD-20261229-00125', deliveryZone: 'inside_ramtha', paymentMethod: 'cash_on_delivery', totalInMinorUnits: 25500, deliveryFeeInMinorUnits: 1000, customerPhone: 'HIDDEN'};
  assert.equal(text('new_order', order), `<b>🛍️ وصلك طلب جديد</b>

🔖 رقم الطلب: ORD-20261229-00125
📍 المنطقة: داخل الرمثا
💳 الدفع: نقدًا عند الاستلام

🧾 المنتجات: 24.500 د.أ
🚚 التوصيل: 1.000 د.أ

<b>💰 الإجمالي: 25.500 د.أ</b>

🟠 بانتظار التأكيد`);
  assert.match(text('new_order', {...order, totalInMinorUnits: '9007199254741993'}), /المنتجات: 9,007,199,254,740\.993 د\.أ/u);
  for (const deliveryFeeInMinorUnits of [undefined, 'x', -1, 26000]) assert.doesNotMatch(text('new_order', {...order, deliveryFeeInMinorUnits}), /المنتجات|التوصيل/u);
});

test('stock alerts show supplied quantities and never invent a unit', () => {
  const stock = {productId: id, productName: '<كندر> & "بوينو"', availableQuantity: 5, thresholdQuantity: 12, warehouseName: 'الرئيسي'};
  assert.equal(text('low_stock', stock), `<b>⚠️ مخزون منخفض</b>

<b>📦 &lt;كندر&gt; &amp; &quot;بوينو&quot;</b>

▪️ المتبقي: 5
▪️ حد التنبيه: 12
▪️ المستودع: الرئيسي

يرجى مراجعة الكمية قبل نفادها.`);
  assert.match(text('out_of_stock', {...stock, availableQuantity: 0, unitName: 'باكيت'}), /🔴 نفد المخزون[^]*المتبقي: 0 باكيت\n▪️ حد التنبيه: 12 باكيت/u);
  assert.doesNotMatch(text('low_stock', {...stock, quantitySource: 'sales_only_counter', accountingTracked: false}), /المستودع/u);
});

test('buttons open only the known screens of the fixed admin site', () => {
  const urls = (eventType: string, payload: OwnerPayload = {}, entityId: string | undefined = id) => ownerBusinessKeyboard({eventType, entityId, payload}).inline_keyboard.flat().map(button => button.url);
  const base = 'https://admin.alnawasreh.com/';
  assert.deepEqual(urls('business_daily_summary', day), [base + '?screen=reports', base + '?screen=inventory']);
  assert.deepEqual(urls('business_daily_summary', {accountingTracked: false}), [base + '?screen=reports']);
  assert.deepEqual(urls('business_weekly_summary'), [base + '?screen=reports']);
  assert.deepEqual(urls('shift_closed'), [base + '?screen=shifts']);
  assert.deepEqual(urls('new_order'), [base + '?screen=orders&order=' + id]);
  assert.deepEqual(urls('low_stock', {productId: id}), [base + '?screen=inventory']);
  for (const bad of ['', '<script>', 'https://evil.example', id + '&x=y']) {
    for (const type of ['new_order', 'shift_closed', 'business_daily_summary', 'business_weekly_summary']) assert.deepEqual(urls(type, {}, bad), []);
    assert.deepEqual(urls('out_of_stock', {productId: bad}), []);
  }
});

test('other events keep the reviewed format and unsafe input stays bounded', () => {
  for (const [eventType, payload] of [['order_expired', {orderNumber: 'ORD-2'}], ['cheque_due', {trackingNumber: 'C', amountInMinorUnits: 1, dueDate: '2026-12-29'}], ['business_alert_recovery', {resolvedAlertType: 'low_stock'}]] as const) {
    const event: OwnerEvent = {eventType, entityId: id, payload};
    assert.equal(formatOwnerBusinessMessage(event), formatOwnerMessage(event)); assert.deepEqual(ownerBusinessKeyboard(event), ownerInlineKeyboard(event));
  }
  for (const type of ['business_integrity_warning', 'backup_failure', 'constructor', '']) assert.throws(() => text(type), /OWNER_BUSINESS_EVENT_NOT_ALLOWED/u);
  const huge = '9'.repeat(80), long = '&'.repeat(10_000);
  for (const type of ['business_daily_summary', 'business_weekly_summary', 'shift_closed', 'new_order', 'low_stock', 'out_of_stock']) {
    assert.match(text(type), /غير متاح/u);
    const message = text(type, {
      ...Object.fromEntries(['totalInMinorUnits', 'expectedCashInMinorUnits', 'actualCashInMinorUnits', 'cashDiscrepancyInMinorUnits', 'availableQuantity', 'thresholdQuantity'].map(key => [key, huge])),
      orderNumber: long, shiftNumber: long, productName: long, warehouseName: long, unitName: long, cost: 'HIDDEN_COST',
      sales: Object.fromEntries(Object.keys(day.sales).map(key => [key, huge])), inventory: {outOfStockCount: huge, lowStockCount: huge},
    });
    assert.ok(message.length < 4096, type); assert.doesNotMatch(message, /HIDDEN|&(?!amp;|lt;|gt;|quot;|#39;)/u);
  }
});

test('step 227 details: opener and times, item count, morning list and the untouched order', () => {
  const shift = text('shift_closed', {shiftNumber: 'S-1', openedByName: 'صاحب <المحل>', openedAt: '2026-12-29T05:00:00Z', closedAt: '2026-12-29T19:30:00Z',
    expectedCashInMinorUnits: 850000, actualCashInMinorUnits: 850000, cashDiscrepancyInMinorUnits: 0});
  assert.match(shift, /🔖 رقم الوردية: S-1\n👤 المسؤول: صاحب &lt;المحل&gt;\n🕐 من 08:00 صباحًا إلى 10:30 مساءً/u);
  assert.match(text('shift_closed', {shiftNumber: 'S-1', closedAt: '2026-12-29T19:30:00Z'}), /رقم الوردية: S-1\n🕐 وقت الإغلاق: 10:30 مساءً/u);
  const order = {orderNumber: 'ORD-1', deliveryZone: 'inside_ramtha', paymentMethod: 'cash_on_delivery', totalInMinorUnits: 25500, deliveryFeeInMinorUnits: 1000};
  assert.match(text('new_order', {...order, itemCount: 6}), /📍 المنطقة: داخل الرمثا\n📦 عدد الأصناف: 6\n💳 الدفع/u);
  for (const itemCount of [undefined, 0, 'x']) assert.doesNotMatch(text('new_order', {...order, itemCount}), /عدد الأصناف/u);

  const items = Array.from({length: 15}, (_, index) => ({productName: 'صنف ' + index, availableQuantity: 5, thresholdQuantity: 12, baseUnitName: 'باكيت'}));
  const list = text('low_stock_digest', {date: '2026-12-29', totalCount: 18, items});
  assert.match(list, /أصناف قاربت على النفاد<\/b>\n📅 الثلاثاء، 29 ديسمبر 2026/u); assert.match(list, /▪️ صنف 0\n {5}المتبقي: 5 باكيت \| الحد: 12 باكيت/u);
  assert.match(list, /وأيضًا 3 أصناف\. القائمة كاملة/u); assert.doesNotMatch(text('low_stock_digest', {date: '2026-12-29', totalCount: 15, items}), /وأيضًا/u);
  const long = text('low_stock_digest', {date: '2026-12-29', totalCount: 15, items: items.map(item => ({...item, productName: '&'.repeat(80)}))});
  const shown = long.split('▪️').length - 1;
  assert.ok(long.length < 4096 && shown > 1 && shown < 15); assert.match(long, new RegExp(`وأيضًا (?:${15 - shown} |صنف|صنفان)`, 'u'));
  assert.deepEqual(ownerBusinessKeyboard({eventType: 'low_stock_digest', entityId: id, payload: {}}).inline_keyboard.flat().map(button => button.url), ['https://admin.alnawasreh.com/?screen=inventory']);

  assert.match(text('order_unprocessed', {orderNumber: 'ORD-1', createdAt: '2026-12-29T10:00:00Z', status: 'new', thresholdMinutes: 10}), /🔖 رقم الطلب: ORD-1\n🕐 وقت الطلب: 01:00 مساءً\n\nلم يتم تأكيده منذ أكثر من 10 دقائق\./u);
  assert.match(text('order_unprocessed', {orderNumber: 'ORD-1', status: 'preparing', thresholdMinutes: 120}), /لم يكتمل الطلب حتى الآن/u);
});
