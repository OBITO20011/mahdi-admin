import { formatJod } from './money';

export const CHECKOUT_STOCK_UNAVAILABLE = 'الكمية المطلوبة لم تعد متوفرة. حدّث السلة وحاول مرة أخرى.';
const PROMOTION_INVALID = 'PHASE3_CUSTOMER_PROMOTION_INVALID:';

export function promotionErrorMessage(message: string, minimum?: number, subtotal?: number): string {
  if (message.includes('PARCEL_COMPONENT_NOT_ALLOWED')) return checkoutErrorMessage(message);
  if (message.includes(PROMOTION_INVALID + ' Promotion is unavailable for this customer.')) {
    return 'استخدمت هذا الرمز من قبل.';
  }
  if (message.includes(PROMOTION_INVALID + ' Promotion is unavailable.') &&
    minimum !== undefined && subtotal !== undefined && subtotal < minimum) {
    return `الحد الأدنى للطلب لاستخدام هذا الرمز ${formatJod(minimum)}.`;
  }
  if (message.includes('Customer phone is required for promotion eligibility.')) {
    return 'أدخل رقم هاتف صحيحاً للتحقق من رمز الخصم.';
  }
  if (!/[\u0600-\u06ff]/u.test(message) || /[A-Za-z]/u.test(message)) {
    return 'هذا الرمز غير متاح لهذا الطلب.';
  }
  return message;
}

/** Presentation only: recovery classification stays in CheckoutRecoveryCoordinator. */
export function checkoutErrorMessage(message: string, hasAttempt = false): string {
  if (/PARCEL_COMPONENT_NOT_ALLOWED/u.test(message)) {
    return 'إحدى النكهات لم تعد مسموحة لهذا الطرد. حدّث الصفحة وأعد اختيار النكهات.';
  }
  if (message.includes(PROMOTION_INVALID)) return promotionErrorMessage(message);
  if (/IDEMPOTENCY.*(CONFLICT|MISMATCH)|REVIEW_REQUIRED/u.test(message)) {
    return hasAttempt ? 'تفاصيل المحاولة المحفوظة تحتاج مراجعة. لا تبدأ طلبًا جديدًا قبل التحقق من المحاولة السابقة.'
      : 'تعذر إتمام الطلب. راجع البيانات وحاول مجددًا.';
  }
  if (/OUTCOME_UNKNOWN|timeout|network|failed to fetch/iu.test(message)) {
    return hasAttempt ? 'لم نتأكد من نتيجة الطلب بسبب الاتصال. استعد نفس المحاولة للتحقق؛ لا تنشئ طلبًا جديدًا.'
      : 'تعذر الاتصال قبل إنشاء محاولة طلب. تحقق من الاتصال ثم حاول مجددًا.';
  }
  if (/STOCK.*(INSUFFICIENT|UNAVAILABLE)|INSUFFICIENT.*(?:STOCK|INVENTORY)/u.test(message)) return CHECKOUT_STOCK_UNAVAILABLE;
  if (message && (!/[\u0600-\u06ff]/u.test(message) || /[A-Z][A-Z0-9]+_[A-Z0-9_]+/u.test(message))) {
    const code = message.match(/\b[A-Z][A-Z0-9]+(?:_[A-Z0-9]+)+\b/u)?.[0] || 'UNKNOWN';
    return `${hasAttempt ? 'تعذر إتمام الطلب. راجع البيانات ونتيجة المحاولة المحفوظة قبل إعادة الإرسال.' : 'تعذر إتمام الطلب. راجع البيانات وحاول مجددًا.'}\nرمز: ${code}`;
  }
  return message;
}
