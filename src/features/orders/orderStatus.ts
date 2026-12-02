import type {SalesHistoryItem} from '../../utils/salesHistory';
import type { OrderStatus } from '../../types';
import type { OperationalOrderListItem } from '../../services/supabase/orders.service';
import type { UiTone } from '../../components/ui';
export function salesHistoryPaymentLabel(
  row: Pick<SalesHistoryItem, 'source' | 'paymentStatus' | 'paymentMethod'>,
  missingLabel = 'غير مسجّلة',
): string {
  if (row.source === 'website' && row.paymentMethod === 'debt' && row.paymentStatus === 'partially_paid') return 'مدفوع جزئياً';
  return row.paymentMethod ? PAYMENT_METHOD_LABELS[row.paymentMethod] ?? row.paymentMethod : missingLabel;
}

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
