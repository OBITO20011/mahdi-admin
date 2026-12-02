import type { OrderStatus } from '../../types';
import type { OperationalOrderListItem } from '../../services/supabase/orders.service';
import type { UiTone } from '../../components/ui';
export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: 'نقدي', cash_on_delivery: 'نقدي عند الاستلام', cliq: 'CliQ', card: 'بطاقة',
  bank_transfer: 'تحويل بنكي', cheque:'شيك', debt: 'على الحساب', mixed: 'مختلط',
  exchange_credit:'تبديل · مقابل داخلي',
};
export function getPaymentLabel(order: OperationalOrderListItem): { label: string; tone: UiTone } {
  if (order.status === 'cancelled' || order.status === 'expired') return { label: 'لا مبلغ للتحصيل', tone: 'mute' };
  if (order.paymentStatus === 'refunded') return { label: 'تم رد المبلغ', tone: 'warn' };
  if (order.paymentStatus === 'paid') return { label: 'مدفوع', tone: 'ok' };
  if (order.paymentStatus === 'partially_paid') return { label: `متبقي ${(order.amountDue || 0).toFixed(3)}`, tone: 'warn' };
  return { label: 'غير مدفوع', tone: 'bad' };
}
/** Translate known system notes at display time, leaving operator notes intact. */
const systemStatusNotes = new Map([
  ['بيع POS V2 مكتمل وخصم ذري للوحدات الأساسية', 'تم البيع من الكاشير وخُصم المخزون'],
  ['إنشاء طلب عميل V2 وحجز المكونات ذريًا', 'وصل طلب من الموقع وحُجزت الكمية'],
  ['إكمال طلب V2 واستهلاك الحجز ذريًا', 'تم تسليم الطلب وخُصمت الكمية المحجوزة'],
  ['انتهت صلاحية طلب V2 وتم تحرير الحجز.', 'انتهت مهلة الطلب وأُلغي حجز الكمية'],
  ['تم إلغاء طلب V2 وتحرير الحجز.', 'أُلغي الطلب وأُلغي حجز الكمية'],
  ['طلب دون تتبع مخزون', 'وصل طلب من الموقع دون تتبع المخزون'],
  ['تسليم دون تتبع مخزون', 'تم تسليم الطلب دون تتبع المخزون'],
]);
export const orderStatusNote = (note: string) => systemStatusNotes.get(note.trim()) ?? note;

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
  const known = orderActionMessages.get(text) ?? systemStatusNotes.get(text) ??
    orderActionMessages.get(text.split(':', 1)[0]);
  if (known) return known;

  // CliQ is the payment name displayed in the form. Other English transport
  // text and internal implementation terms are replaced by action-specific copy.
  const words = text.replace(/\bCliQ\b/gu, '');
  return /[A-Za-z]|ذري|تجميد/u.test(words) ? fallback : text;
}

export const orderSourceLabel = (source?: string) => source === 'pos' ? 'نقطة البيع' : source === 'website' ? 'المتجر' : source || 'غير مسجّل';
export function getOrderStatus(status: OrderStatus | string): { label: string; tone: UiTone; border: string } {
  const badges: Record<string, { label: string; tone: UiTone; border: string }> = {
    new: { label: 'جديد', tone: 'info', border: 'border-s-nw-info' },
    confirmed: { label: 'مؤكد', tone: 'warn', border: 'border-s-nw-warn' },
    preparing: { label: 'قيد التجهيز', tone: 'warn', border: 'border-s-nw-warn' },
    processing: { label: 'قيد التجهيز', tone: 'warn', border: 'border-s-nw-warn' },
    ready: { label: 'جاهز', tone: 'ok', border: 'border-s-nw-ok' },
    out_for_delivery: { label: 'خرج للتوصيل', tone: 'info', border: 'border-s-nw-info' },
    delivered: { label: 'مكتمل', tone: 'ok', border: 'border-s-nw-ok' },
    completed: { label: 'مكتمل', tone: 'ok', border: 'border-s-nw-ok' },
    returned: { label: 'مرتجع', tone: 'warn', border: 'border-s-nw-warn' },
    cancelled: { label: 'ملغي', tone: 'mute', border: 'border-s-nw-muted' },
    expired: { label: 'انتهت مهلة الحجز', tone: 'mute', border: 'border-s-nw-muted' },
  };
  return badges[status] ?? { label: status, tone: 'mute', border: 'border-s-nw-muted' };
}
