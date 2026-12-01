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
import {CheckoutReceiptPanel} from '../customer-web/src/components/CheckoutReceiptPanel';
import {buildWhatsAppOrderMessage} from '../customer-web/src/utils/checkout';
import {driverPaidDeliveryMessage} from '../customer-web/src/utils/ownerCheckoutRules';
import type {GuestOrderReceipt} from '../customer-web/src/types/checkout';

const source = (file: string) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');

test('a saved parcel with the base unit as its package label has one correct description on every receipt', () => {
  const item = {...trialDItems[0], productName:'نكهة أ', salePackage:'باكيت', unit:'باكيت',
    quantity:1, baseQuantity:5, baseUnitName:'باكيت', unitPrice:5, totalPrice:5};
  const order = {...trialDOrder, items:[item], subtotal:5, discount:0, totalAmount:5, amountPaid:5};
  const pos = invoiceReceipt({
    id:order.id, invoiceNumber:order.orderNumber, customerName:order.customerName,
    items:[item], subtotal:5, discount:0, taxAmount:0, totalAmount:5, paidAmount:5, remainingAmount:0,
    paymentMethod:'cash', status:'posted', branchId:order.branchId, createdById:'owner', createdByName:'المالك',
    createdAt:order.createdAt,
  });
  const drawer = orderReceipt(order);
  const sharedLink = publicReceiptDocument({
    orderNumber:order.orderNumber, createdAt:order.createdAt, status:'completed', paymentStatus:'paid',
    paymentMethod:'cash', subtotalInMinorUnits:5000, discountInMinorUnits:0, totalInMinorUnits:5000,
    branch:{name:'فرع التجربة', address:'', phone:''}, items:[{
      productName:item.productName, sku:item.sku, packageQuantity:1, packageName:'باكيت', unitsPerPackage:5,
      packagePriceInMinorUnits:5000, lineTotalInMinorUnits:5000, commercialLineKind:item.commercialLineKind,
      baseQuantity:5, baseUnitName:'باكيت',
    }],
  });
  for (const receipt of [pos, drawer, sharedLink]) {
    const html = renderToStaticMarkup(createElement(ReceiptDocument, {receipt}));
    assert.match(html, /1 طرد \(5 باكيت\)/u);
    assert.match(html, /5\.000/u);
    assert.match(receiptDocumentShareText(receipt), /نكهة أ: 1 طرد \(5 باكيت\) - 5\.000/u);
    assert.equal(receipt.totalInMinorUnits, 5000);
  }
  assert.equal(receiptLineDescription({...pos.lines[0], savedUnitName:'كرتونة'}), '1 كرتونة (5 باكيت)');
  assert.equal(receiptLineDescription({...pos.lines[0], baseQuantity:1}), '1 باكيت');
  assert.match(buildReceiptShareText({
    businessName:'التجربة', branchName:'فرع التجربة', invoiceNumber:order.orderNumber,
    customerName:order.customerName, createdAt:order.createdAt, items:[item], subtotal:5, discount:0,
    totalAmount:5, paymentMethod:'cash', paidAmount:5, remainingAmount:0, changeDue:0,
  }), /نكهة أ: 1 طرد \(5 باكيت\) - 5\.000/u);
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
  const parcel = {...trialDItems[0], productName:'نكهة أ', salePackage:'باكيت', unit:'باكيت',
    quantity:1, baseQuantity:5, baseUnitName:'باكيت', unitPrice:5, totalPrice:5};
  const mixed = {...trialDItems[2], parcelInstances:trialDItems[2].parcelInstances!.map(instance => ({
    ...instance, components:instance.components.map((component, index) => ({
      ...component, name:index === 0 ? 'نكهة أ' : 'نكهة ب', quantity:index === 0 ? 2 : 3,
    })),
  }))};
  const order = {...trialDOrder, source:'website' as const, orderNumber:'ORD-20261201-59627',
    items:[parcel, mixed], subtotal:12, totalAmount:12, discount:0};
  const before = structuredClone(order);
  const html = renderToStaticMarkup(createElement(OrderCommercialSummary, {order}));
  assert.match(html, /1 طرد \(5 باكيت\).*1 × 5\.000/u);
  assert.match(html, /1 طرد مشكّل \(2 نكهة أ \+ 3 نكهة ب\)/u);
  assert.doesNotMatch(html, /1 باكيت \(5 باكيت\)/u);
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
