const orderActionMessages = new Map([
  ['تم إلغاء طلب V2 وتحرير الحجز.', 'تم إلغاء الطلب وفك حجز الكمية.'],
  ['تم إكمال طلب V2 واستهلاك مكوناته وتجميد تكلفته مرة واحدة.', 'تم تسليم الطلب وتسجيل الحساب.'],
  ['تم إنشاء طلب V2 وحجز مكوناته بدقة.', 'تم تسجيل الطلب وحجز الكمية.'],
  ['ADMIN_LIFECYCLE_REVIEW_REQUIRED', 'راجع حالة الطلب قبل بدء أي إجراء جديد.'],
  ['ADMIN_LIFECYCLE_RESPONSE_INVALID', 'لم يصل رد كامل. تحقق من حالة الطلب قبل المحاولة مجدداً.'],
  ['ADMIN_LIFECYCLE_LOCK_WAIT_TIMEOUT', 'هناك عملية قيد التنفيذ. انتظر قليلاً، ثم أعد المحاولة بالبيانات نفسها.'],
  ['ADMIN_LIFECYCLE_LOCK_UNSUPPORTED', 'استخدم متصفحاً محدّثاً للمتابعة بأمان.'],
  ['PHASE3_CUSTOMER_OPEN_SHIFT_REQUIRED', 'افتح وردية الصندوق أولاً.'],
  ['PHASE3_CUSTOMER_SETTLEMENT_INVALID: CliQ reference is required.', 'أدخل رقم مرجع CliQ.'],
  ['PHASE3_CUSTOMER_SETTLEMENT_INVALID: Registered customer is required for debt.', 'اختر عميلاً مسجّلاً لحفظ المبلغ على حسابه.'],
  ['PHASE3_CUSTOMER_SETTLEMENT_INVALID', 'راجع المبلغ المقبوض وطريقة الدفع.'],
  ['PHASE3_CUSTOMER_LIFECYCLE_INVALID', 'لا تسمح حالة الطلب الحالية بهذا الإجراء. حدّث الطلب وراجع حالته.'],
  ['PHASE3_CUSTOMER_ORDER_NOT_FOUND', 'لم يعد الطلب موجوداً في القائمة. حدّث القائمة وحاول فتحه من جديد.'],
  ['PHASE3_CUSTOMER_LIFECYCLE_CONTRACT_MISMATCH', 'تعذر تنفيذ الإجراء لهذا الطلب. حدّث الطلب وراجع حالته.'],
  ['PHASE3_CUSTOMER_RESERVATION_TERMINAL', 'تغيّرت حالة الكمية المحجوزة. حدّث الطلب وراجع حالته.'],
  ['PHASE3_CUSTOMER_RESERVATION_MISMATCH', 'تغيّرت حالة الكمية المحجوزة. حدّث الطلب وراجع حالته.'],
  ['PHASE3_IDEMPOTENCY_CONFLICT', 'راجع حالة المحاولة السابقة قبل بدء إجراء جديد.'],
  ['PARCEL_FINALIZATION_REQUIRES_INTERNAL_PROTOCOL', 'أكمل هذا الطلب من زر التسليم وتسجيل الحساب.'],
]);

/** Display known server and recovery messages as plain Arabic order notifications. */
export function orderActionMessage(message: unknown, fallback: string): string {
  if (typeof message !== 'string' || !message.trim()) return fallback;
  const text = message.trim();
  const known = orderActionMessages.get(text) ??
    orderActionMessages.get(text.split(':', 1)[0]);
  if (known) return known;

  // CliQ is the payment name displayed in the form. Other English transport
  // text and internal implementation terms are replaced by action-specific copy.
  const words = text.replace(/\bCliQ\b/gu, '');
  return /[A-Za-z]|ذري|تجميد/u.test(words) ? fallback : text;
}
