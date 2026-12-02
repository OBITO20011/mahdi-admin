import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import React, {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {ReceiptDocument} from '../customer-web/src/receipts/ReceiptDocument';
import {receiptDocumentShareText, receiptLineDescription} from '../customer-web/src/receipts/commercialReceipt';
import {publicReceiptDocument} from '../customer-web/src/receipts/publicReceipt';
import {invoiceReceipt, orderReceipt} from '../src/features/receipts/saleReceipt';
import {buildReceiptShareText} from '../src/utils/receipt';
import {supplierCancellationErrorMessage} from '../src/utils/supplierCancellationPreview';
import {trialDOrder, trialDItems} from '../e2e/trial-d-receipt.fixture';
import {OrderCommercialSummary} from '../src/features/orders/OrderCommercialSummary';
import {DamageLossReportSection} from '../src/features/reports/DamageLossReportSection';
import {damageProfitEffects, reportProfitSteps} from '../src/utils/reportProfitSteps';
import type {DamageLosses} from '../src/types/reports';
import {orderStatusNote} from '../src/features/orders/orderStatus';
import {orderActionMessage} from '../src/utils/orderActionMessage';
import {CheckoutReceiptPanel} from '../customer-web/src/components/CheckoutReceiptPanel';
import {buildWhatsAppOrderMessage} from '../customer-web/src/utils/checkout';
import {driverPaidDeliveryMessage} from '../customer-web/src/utils/ownerCheckoutRules';
import type {GuestOrderReceipt} from '../customer-web/src/types/checkout';

const source = (file: string) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');

const savedParcel = {...trialDItems[0], productName:'نكهة أ', salePackage:'طرد', unit:'طرد',
  quantity:1, baseQuantity:12, unitsPerSalePackage:12, baseUnitName:'باكيت', unitPrice:5, totalPrice:5};
const receiptCases = [
  {item:savedParcel, expected:'1 طرد (12 باكيت)'},
  {item:{...savedParcel, commercialLineKind:'base_unit', salePackage:'باكيت', unit:'باكيت', baseQuantity:1,
    unitsPerSalePackage:1}, expected:'1 باكيت'},
  {item:trialDItems[2], expected:'1 طرد مشكّل (5 توت + 1 برتقال)'},
  {item:{...savedParcel, salePackage:'باكيت', unit:'باكيت', baseQuantity:5, unitsPerSalePackage:5},
    expected:'1 باكيت (5 باكيت)'},
];

for (const {item, expected} of receiptCases) {
  test(`saved sale unit is consistent on all receipt surfaces: ${expected}`, () => {
    const total = item.totalPrice;
    const minor = Math.round(total * 1000);
    const order = {...trialDOrder, items:[item], subtotal:total, discount:0, totalAmount:total, amountPaid:total};
    const pos = invoiceReceipt({
      id:order.id, invoiceNumber:order.orderNumber, customerName:order.customerName,
      items:[item], subtotal:total, discount:0, taxAmount:0, totalAmount:total, paidAmount:total, remainingAmount:0,
      paymentMethod:'cash', status:'posted', branchId:order.branchId, createdById:'owner', createdByName:'المالك',
      createdAt:order.createdAt,
    });
    const drawer = orderReceipt(order);
    const sharedLink = publicReceiptDocument({
      orderNumber:order.orderNumber, createdAt:order.createdAt, status:'completed', paymentStatus:'paid',
      paymentMethod:'cash', subtotalInMinorUnits:minor, discountInMinorUnits:0, totalInMinorUnits:minor,
      branch:{name:'فرع التجربة', address:'', phone:''}, items:[{
        productName:item.productName, sku:item.sku, packageQuantity:item.quantity, packageName:item.salePackage ?? item.unit,
        unitsPerPackage:item.unitsPerSalePackage ?? item.baseQuantity!, packagePriceInMinorUnits:minor,
        lineTotalInMinorUnits:minor, commercialLineKind:item.commercialLineKind,
        baseQuantity:item.baseQuantity, baseUnitName:item.baseUnitName, parcelInstances:drawer.lines[0].parcels,
      }],
    });
    for (const receipt of [pos, drawer, sharedLink]) {
      assert.equal(receiptLineDescription(receipt.lines[0]), expected);
      const html = renderToStaticMarkup(createElement(ReceiptDocument, {receipt}));
      assert.ok(html.includes(`data-receipt-line-description="true">${expected}</span>`));
      assert.ok(receiptDocumentShareText(receipt).includes(`${item.productName}: ${expected} - ${total.toFixed(3)}`));
      assert.equal(receipt.totalInMinorUnits, minor);
    }
    assert.ok(buildReceiptShareText({
      businessName:'التجربة', branchName:'فرع التجربة', invoiceNumber:order.orderNumber,
      customerName:order.customerName, createdAt:order.createdAt, items:[item], subtotal:total, discount:0,
      totalAmount:total, paymentMethod:'cash', paidAmount:total, remainingAmount:0, changeDue:0,
    }).includes(`${item.productName}: ${expected} - ${total.toFixed(3)}`));
  });
}

test('the receipt dialog and public page both print the tested receipt document', () => {
  for (const file of ['src/features/receipts/SaleReceiptDialog.tsx', 'customer-web/src/components/PublicPosReceiptPage.tsx']) {
    assert.match(source(file), /<ReceiptDocument receipt=\{/u);
    assert.match(source(file), /window\.print\(\)/u);
  }
});

test('receipt reversal refusal uses simple Arabic and retains other errors', () => {
  assert.equal(supplierCancellationErrorMessage(
    'PHASE2_RECEIPT_REVERSAL_UNSAFE: تحرك المخزون أو تغير WAC بعد السند؛ يلزم مسار تصحيحي مستقل.'),
  'لا يمكن إلغاء السند. تغيّر المخزون أو تكلفة البضاعة بعد الاستلام.');
  assert.equal(supplierCancellationErrorMessage('سند الاستلام غير موجود.'), 'سند الاستلام غير موجود.');
  assert.match(source('src/features/directReceiving/CancelSupplierReceiptDialog.tsx'),
    /supplierCancellationErrorMessage\(result.error \?\? ''\)/u);
});

test('customer metrics say they cover website orders while balance still uses the complete receivable', () => {
  const view = source('src/features/crm/CustomerDetailView.tsx');
  assert.match(view, /كل طلبات الموقع<\/span>\s*<b[^>]*>\{stats.totalOrders\}/u);
  assert.match(view, /قيمة طلبات الموقع المكتملة<\/span>\s*<b[^>]*>\s*<MoneyText amount=\{stats.totalSpending\}/u);
  assert.match(view, /الذمة الحالية<\/span>[\s\S]*?<MoneyText amount=\{stats.outstandingBalance\}/u);
});

test('website order drawer keeps the saved parcel and mixed parcel descriptions and prices', () => {
  const mixed = {...trialDItems[2], parcelInstances:trialDItems[2].parcelInstances!.map(instance => ({
    ...instance, components:instance.components.map((component, index) => ({
      ...component, name:index === 0 ? 'نكهة أ' : 'نكهة ب', quantity:index === 0 ? 2 : 3,
    })),
  }))};
  const order = {...trialDOrder, source:'website' as const, orderNumber:'ORD-20261201-59627',
    items:[savedParcel, mixed], subtotal:12, totalAmount:12, discount:0};
  const before = structuredClone(order);
  const html = renderToStaticMarkup(createElement(OrderCommercialSummary, {order}));
  assert.match(html, /1 طرد \(12 باكيت\).*1 × 5\.000/u);
  assert.match(html, /1 طرد مشكّل \(2 نكهة أ \+ 3 نكهة ب\)/u);
  assert.doesNotMatch(html, /1 باكيت \(12 باكيت\)/u);
  assert.deepEqual(order, before);
});

test('shop breakage and supplier reclassification remain separate and reconcile to the server profit in fils', () => {
  const losses: DamageLosses = {contractVersion:215, total:0.764, additional:-0.109, alreadyIncluded:0.873,
    gross:1.637, recovered:0.873, reasons:[
      {code:'shop_breakage', count:1, quantity:1, amount:0.764, alreadyIncluded:0},
      {code:'customer_return_final', count:1, quantity:1, amount:0.873, alreadyIncluded:0.873},
      {code:'customer_return_supplier_hold', count:1, quantity:1, amount:-0.873, alreadyIncluded:0},
    ]};
  const sales = {grossSales:10, returnEntitlement:3.818, cogs:8, restockRecovery:4.909,
    replacementCost:0, damageLosses:losses, netProfit:2.2};
  const steps = reportProfitSteps(sales, 1)!;
  assert.deepEqual(steps.slice(3,6), [
    {key:'restock', label:'تكلفة البضاعة المرتجعة إلى المخزون', sign:'+', amount:4.909},
    {key:'shop-breakage', label:'تلف في المحل', sign:'−', amount:0.764},
    {key:'supplier-hold', label:'إعادة تصنيف بضاعة معيبة لدى المورد', sign:'+', amount:0.873},
  ]);
  assert.ok(!steps.some(step => step.key === 'adjustments' || step.key === 'damage'));
  assert.equal(steps.slice(0,-1).reduce((sum,step) => sum + Math.round(step.amount * 1000) * (step.sign === '−' ? -1 : 1), 0), 2200);
  assert.equal(steps.at(-1)!.amount, 2.2);

  const card = renderToStaticMarkup(createElement(DamageLossReportSection, {losses}));
  assert.match(card, /تلف في المحل:.*0\.764.*صافي تسويات التلف بعد الاسترداد وإعادة التصنيف:.*\+.*0\.109/u);
  assert.doesNotMatch(card, /زاد الربح/u);
  assert.deepEqual(damageProfitEffects({...losses, reasons:losses.reasons.slice(0,1)}),
    {total:109, shopBreakage:0, supplierHold:0, other:109});
});

test('the status history translates only known technical notes and preserves operator comments', () => {
  assert.equal(orderStatusNote('بيع POS V2 مكتمل وخصم ذري للوحدات الأساسية'), 'تم البيع من الكاشير وخُصم المخزون');
  assert.equal(orderStatusNote('إنشاء طلب عميل V2 وحجز المكونات ذريًا'), 'وصل طلب من الموقع وحُجزت الكمية');
  assert.equal(orderStatusNote('إكمال طلب V2 واستهلاك الحجز ذريًا'), 'تم تسليم الطلب وخُصمت الكمية المحجوزة');
  assert.equal(orderStatusNote(' اتصل بالقسم V2 عند الوصول '), ' اتصل بالقسم V2 عند الوصول ');
  assert.match(source('src/features/orders/OrderDetailModal.tsx'), /orderStatusNote\(entry.reason\)/u);
});

test('order and point-of-sale notifications show Arabic copy without internal server vocabulary', () => {
  const fallback = 'تعذر إتمام الإجراء. راجع حالة الطلب.';
  const cases = [
    ['تم إلغاء طلب V2 وتحرير الحجز.', 'تم إلغاء الطلب وفك حجز الكمية.'],
    ['تم إكمال طلب V2 واستهلاك مكوناته وتجميد تكلفته مرة واحدة.', 'تم تسليم الطلب وتسجيل الحساب.'],
    ['PARCEL_FINALIZATION_REQUIRES_INTERNAL_PROTOCOL: استخدم مسار الإكمال الذري المحمي.', 'أكمل هذا الطلب من زر التسليم وتسجيل الحساب.'],
    ['ADMIN_LIFECYCLE_RESPONSE_INVALID: وصل رد غير مكتمل.', 'لم يصل رد كامل. تحقق من حالة الطلب قبل المحاولة مجدداً.'],
    ['PHASE3_CUSTOMER_SETTLEMENT_INVALID: CliQ reference is required.', 'أدخل رقم مرجع CliQ.'],
    ['Order is not Customer V2.', fallback],
    ['Unexpected error: فشل تسجيل العملية', fallback],
    ['تعذر إكمال التسجيل الذري', fallback],
    ['تعذر تجميد التكلفة', fallback],
    ['راجع بيانات التوصيل.', 'راجع بيانات التوصيل.'],
    ['مرجع CliQ مطلوب.', 'مرجع CliQ مطلوب.'],
  ];
  for (const [serverMessage, expected] of cases) {
    const displayed = orderActionMessage(serverMessage, fallback);
    assert.equal(displayed, expected);
    assert.doesNotMatch(displayed, /V2|ذري|تجميد/u);
  }
  const store = source('src/stores/useAppStore.ts');
  assert.match(store, /cancelOrderInSupabase\(orderId, reason\)[\s\S]*?setToast\(orderActionMessage\(res\.message, 'تم إلغاء الطلب\.'\)\)/u);
  assert.match(store, /setToast\(orderActionMessage\(result\.error, 'تعذر تأكيد التسليم/u);
  const pos = source('src/features/pos/PosView.tsx');
  assert.ok(pos.includes('تم حفظ البيع: ${result.data.orderNumber}'));
  assert.doesNotMatch(pos, /تم حفظ البيع V2/u);
  const orders = source('src/services/supabase/orders.service.ts');
  assert.ok(orders.includes("error: 'أكمل هذا الطلب من زر التسليم وتسجيل الحساب.'"));
  assert.doesNotMatch(orders, /error: '[^'\n]*V2/u);
});

test('guest order success, tracking and WhatsApp use an order total rather than a product subtotal', () => {
  const receipt: GuestOrderReceipt = {
    success:true, id:'order', orderNumber:'ORD-TEST', customerId:'customer', customerAddressId:'address',
    customerReused:false, idempotentReplay:false, subtotalInMinorUnits:6000, discountInMinorUnits:0,
    totalInMinorUnits:7000, deliveryFeeInMinorUnits:1000, deliveryZone:'inside_ramtha',
    promotionCode:'', status:'new', paymentMethod:'cash_on_delivery', message:'',
  };
  const render = (receipt: GuestOrderReceipt) => {
    Object.defineProperty(globalThis,'React',{value:React,configurable:true});
    try {
      return renderToStaticMarkup(createElement(CheckoutReceiptPanel, {
        receipt, whatsappUrl:'#', storeWhatsAppNumber:'', onClose:() => undefined, onTrackOrder:() => undefined,
      }));
    } finally {
      Reflect.deleteProperty(globalThis,'React');
    }
  };
  const saved = render(receipt);
  assert.match(saved, /الإجمالي مع التوصيل<\/p><p[^>]*>[\s\S]*?7\.000/u);
  assert.doesNotMatch(saved, /إجمالي المنتجات/u);
  const direct = {...receipt, totalInMinorUnits:6000, deliveryFeeInMinorUnits:0};
  assert.match(render(direct), /إجمالي فاتورة المحل<\/p><p[^>]*>[\s\S]*?6\.000/u);
  const message = (receipt: GuestOrderReceipt) => driverPaidDeliveryMessage(
    buildWhatsAppOrderMessage({receipt,items:[],paymentMethod:receipt.paymentMethod}), receipt.deliveryFeeInMinorUnits,
  );
  assert.match(message(receipt), /أجرة التوصيل: .*1\.000/u);
  assert.match(message(receipt), /الإجمالي المطلوب: .*7\.000/u);
  assert.match(message(direct), /تُدفع لعامل التوصيل مباشرة/u);
  assert.match(message(direct), /إجمالي فاتورة المحل: .*6\.000/u);
  assert.match(source('customer-web/src/components/OrderTrackingModal.tsx'), /إجمالي الطلب: <b>\{formatJod\(result.totalInMinorUnits\)\}/u);
});
