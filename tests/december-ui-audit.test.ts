import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {ReceiptDocument} from '../customer-web/src/receipts/ReceiptDocument';
import {receiptDocumentShareText, receiptLineDescription} from '../customer-web/src/receipts/commercialReceipt';
import {publicReceiptDocument} from '../customer-web/src/receipts/publicReceipt';
import {invoiceReceipt, orderReceipt} from '../src/features/receipts/saleReceipt';
import {buildReceiptShareText} from '../src/utils/receipt';
import {supplierCancellationErrorMessage} from '../src/utils/supplierCancellationPreview';
import {trialDOrder, trialDItems} from '../e2e/trial-d-receipt.fixture';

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
