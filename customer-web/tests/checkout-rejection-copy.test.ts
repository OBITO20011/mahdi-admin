import assert from 'node:assert/strict';
import test from 'node:test';
import { checkoutErrorMessage, promotionErrorMessage, CHECKOUT_STOCK_UNAVAILABLE } from '../src/utils/checkoutErrorMessage';

const unavailable = 'PHASE3_CUSTOMER_PROMOTION_INVALID: Promotion is unavailable.';
const used = 'PHASE3_CUSTOMER_PROMOTION_INVALID: Promotion is unavailable for this customer.';

test('promotion messages use the exact refusal and a displayed minimum only when known', () => {
  assert.equal(promotionErrorMessage(unavailable,5000,4999), 'الحد الأدنى للطلب لاستخدام هذا الرمز 5.000 د.أ.');
  assert.equal(promotionErrorMessage(unavailable), 'هذا الرمز غير متاح لهذا الطلب.');
  assert.equal(promotionErrorMessage(unavailable,5000,5000), 'هذا الرمز غير متاح لهذا الطلب.');
  assert.equal(promotionErrorMessage(used,5000,4999), 'استخدمت هذا الرمز من قبل.');
  assert.equal(checkoutErrorMessage(used,true), 'استخدمت هذا الرمز من قبل.');
  assert.equal(promotionErrorMessage('خطأ من Backend'), 'هذا الرمز غير متاح لهذا الطلب.');
});

test('known stock rejection explains the shortage without exposing the internal code', () => {
  assert.equal(checkoutErrorMessage('PHASE3_CUSTOMER_INSUFFICIENT_INVENTORY: Component inventory is unavailable.',true), CHECKOUT_STOCK_UNAVAILABLE);
});
