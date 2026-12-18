import React, { useEffect, useMemo, useRef, useState, useId } from 'react';
import { Banknote, CheckCircle2, ChevronLeft, ChevronRight, Loader2, ReceiptText, Search } from 'lucide-react';
import { CURRENCY } from '../../constants';
import {
  CustomerOutstandingOrder,
  fetchCustomerOutstandingOrders,
  recordCustomerOrderPayment,
} from '../../services/supabase/customerAccounts.service';
import { useAppStoreActions } from '../../stores/useAppStore';
import {businessErrorMessage} from '../../utils/businessError';
import {cliqReferenceForServer} from '../../utils/cliqReference';

interface RecordCustomerPaymentModalProps {
  initialOrder?: CustomerOutstandingOrder | null;
  onClose: () => void;
  onSuccess?: () => void;
}

const createPaymentIdempotencyKey = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `customer-payment-${Date.now()}-${Math.random().toString(36).slice(2)}`;

export const RecordCustomerPaymentModal: React.FC<
  RecordCustomerPaymentModalProps
> = ({ initialOrder, onClose, onSuccess }) => {
  const fieldId = useId();
  const { setToast } = useAppStoreActions();
  const [orders, setOrders] = useState<CustomerOutstandingOrder[]>([]);
  const [orderId, setOrderId] = useState(initialOrder?.id || '');
  const [amount, setAmount] = useState(
    initialOrder ? String(initialOrder.amountDue) : ''
  );
  const [paymentMethod, setPaymentMethod] = useState<
    'cash' | 'cliq'
  >('cash');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [orderSearch, setOrderSearch] = useState('');
  const [orderPage, setOrderPage] = useState(1);
  const [orderTotalPages, setOrderTotalPages] = useState(1);
  const paymentIdempotencyKey = useRef(createPaymentIdempotencyKey());
  const savingRef = useRef(false);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    setError(null);
    fetchCustomerOutstandingOrders({
      page: orderPage,
      pageSize: 25,
      search: initialOrder ? undefined : orderSearch,
    }).then((result) => {
      if (!mounted) return;
      if (result.success) {
        setOrders(result.orders);
        setOrderTotalPages(result.totalPages);
        if (!initialOrder && result.orders[0]) {
          setOrderId(result.orders[0].id);
          setAmount(String(result.orders[0].amountDue));
        }
      } else {
        setError(businessErrorMessage(result.error || 'تعذر تحميل الذمم.'));
      }
    }).catch(error => {
      if (mounted) setError(businessErrorMessage(error));
    }).finally(() => {
      if (mounted) { setLoading(false); setHasLoaded(true); }
    });
    return () => { mounted = false; };
  }, [initialOrder, orderPage, orderSearch]);

  const selectedOrder = useMemo(
    () =>
      orders.find((order) => order.id === orderId) ||
      (initialOrder?.id === orderId ? initialOrder : null),
    [initialOrder, orderId, orders]
  );

  const handleOrderChange = (nextOrderId: string) => {
    setOrderId(nextOrderId);
    const order = orders.find((item) => item.id === nextOrderId);
    setAmount(order ? String(order.amountDue) : '');
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (savingRef.current || saving) return;
    const numericAmount = Number(amount);
    if (!selectedOrder) {
      setError('اختر طلبًا عليه مبلغ مستحق.');
      return;
    }
    if (
      !Number.isFinite(numericAmount) ||
      numericAmount <= 0 ||
      numericAmount > selectedOrder.amountDue
    ) {
      setError(
        `الدفعة يجب أن تكون بين 0.001 و${selectedOrder.amountDue.toFixed(
          3
        )} ${CURRENCY}.`
      );
      return;
    }

    savingRef.current = true;
    setSaving(true);
    try {
      setError(null);
      const result = await recordCustomerOrderPayment({
        orderId: selectedOrder.id,
        amount: numericAmount,
        paymentMethod,
        referenceNumber: cliqReferenceForServer(paymentMethod, referenceNumber) ?? '',
        notes: notes.trim(),
        idempotencyKey: paymentIdempotencyKey.current,
      });


      if (!result.success) {
        setError(businessErrorMessage(result.error || 'تعذر تسجيل الدفعة.'));
        return;
      }

      setToast(
        `تم حفظ سند القبض ${result.paymentNumber || ''} بنجاح.`,
        'success'
      );
      onSuccess?.();
      onClose();

    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  if (loading && !hasLoaded) {
    return (
      <div className="flex items-center justify-center gap-2 py-10 text-xs font-bold text-nw-muted">
        <Loader2 className="h-5 w-5 animate-spin text-nw-ok" />
        جاري تحميل الذمم الحقيقية...
      </div>
    );
  }

  if (!loading && !error && orders.length === 0 && !initialOrder && !orderSearch.trim()) {
    return (
      <div className="rounded-2xl border border-nw-ok bg-nw-ok-bg p-6 text-center">
        <CheckCircle2 className="mx-auto mb-2 h-9 w-9 text-nw-ok" />
        <h3 className="text-sm font-black text-nw-text">{orderSearch.trim() ? 'لا توجد نتائج لهذا البحث' : 'لا توجد ذمم مستحقة'}</h3>
        <p className="mt-1 text-[11px] text-nw-muted">
          {orderSearch.trim() ? 'غيّر رقم الطلب أو اسم العميل أو الهاتف، أو امسح البحث.' : 'لا توجد مبالغ مستحقة ضمن الطلبات المتاحة لك.'}
        </p>
        {orderSearch.trim() && <button type="button" onClick={() => { setOrderSearch(''); setOrderPage(1); }} className="mt-3 rounded-xl border border-nw-border px-3 py-2 text-nw-text">مسح البحث</button>}
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} aria-busy={saving} className="space-y-3 text-xs">
      {loading && <p className="text-nw-muted">جاري تحديث الذمم...</p>}
      {!loading && !error && orders.length === 0 && orderSearch.trim() && (
        <div className="rounded-xl border border-nw-border p-3">
          <h3 className="font-bold">لا توجد نتائج لهذا البحث</h3>
          <p>غيّر رقم الطلب أو اسم العميل أو الهاتف، أو امسح البحث.</p>
          <button type="button" onClick={() => {setOrderSearch(''); setOrderPage(1);}} className="mt-2 underline">مسح البحث</button>
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-nw-bad bg-nw-bad-bg p-3 text-nw-bad">
          {error}
        </div>
      )}

      <div>
        {!initialOrder && (
          <label className="mb-2 flex items-center gap-2 rounded-xl border border-nw-border bg-nw-surface-2 px-3 py-2 text-nw-muted">
            <Search className="h-3.5 w-3.5" />
            <input
              aria-label="البحث عن طلب أو عميل أو هاتف"
              value={orderSearch}
              onChange={(event) => {
                setOrderSearch(event.target.value);
                setOrderPage(1);
              }}
              placeholder="ابحث برقم الطلب أو العميل أو الهاتف"
              className="w-full bg-transparent text-xs text-nw-text outline-none placeholder:text-nw-muted"
            />
          </label>
        )}
        <label htmlFor={`${fieldId}-order`} className="mb-1 block font-bold text-nw-text">
          الطلب والعميل *
        </label>
        <select
          id={`${fieldId}-order`}
          value={orderId}
          onChange={(event) => handleOrderChange(event.target.value)}
          disabled={Boolean(initialOrder)}
          className="w-full rounded-xl border border-nw-border bg-nw-surface-2 p-2.5 text-nw-text disabled:opacity-70"
        >
          <option value="">اختر الطلب</option>
          {(initialOrder
            ? [initialOrder]
            : orders
          ).map((order) => (
            <option key={order.id} value={order.id}>
              {order.orderNumber} — {order.customerName} — متبقي{' '}
              {order.amountDue.toFixed(3)} {CURRENCY}
            </option>
          ))}
        </select>
        {!initialOrder && orderTotalPages > 1 && (
          <div className="mt-2 flex items-center justify-between text-[10px] text-nw-muted">
            <button type="button" onClick={() => setOrderPage((current) => Math.max(1, current - 1))} disabled={orderPage <= 1} className="rounded-lg border border-nw-border px-2 py-1 disabled:opacity-40">
              <ChevronRight className="inline h-3 w-3" /> السابق
            </button>
            <span>{orderPage} / {orderTotalPages}</span>
            <button type="button" onClick={() => setOrderPage((current) => Math.min(orderTotalPages, current + 1))} disabled={orderPage >= orderTotalPages} className="rounded-lg border border-nw-border px-2 py-1 disabled:opacity-40">
              التالي <ChevronLeft className="inline h-3 w-3" />
            </button>
          </div>
        )}
      </div>

      {selectedOrder && (
        <div className="grid grid-cols-3 gap-2 rounded-2xl border border-nw-border bg-nw-surface-2 p-3 text-center">
          <div>
            <span className="block text-[10px] text-nw-muted">الإجمالي</span>
            <strong className="text-nw-text">
              {selectedOrder.totalAmount.toFixed(3)}
            </strong>
          </div>
          <div>
            <span className="block text-[10px] text-nw-muted">المدفوع</span>
            <strong className="text-nw-ok">
              {selectedOrder.amountPaid.toFixed(3)}
            </strong>
          </div>
          <div>
            <span className="block text-[10px] text-nw-muted">المتبقي</span>
            <strong className="text-nw-bad">
              {selectedOrder.amountDue.toFixed(3)}
            </strong>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label htmlFor={`${fieldId}-amount`} className="mb-1 block font-bold text-nw-text">
            مبلغ الدفعة ({CURRENCY}) *
          </label>
          <input inputMode="decimal" enterKeyHint="next"
            id={`${fieldId}-amount`}
            type="number"
            min="0.001"
            step="0.001"
            max={selectedOrder?.amountDue}
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            className="w-full rounded-xl border border-nw-border bg-nw-surface-2 p-2.5 font-bold text-nw-ok"
            required
          />
        </div>
        <div>
          <label htmlFor={`${fieldId}-method`} className="mb-1 block font-bold text-nw-text">
            طريقة الدفع *
          </label>
          <select
            id={`${fieldId}-method`}
            value={paymentMethod}
            onChange={(event) =>
              setPaymentMethod(event.target.value as typeof paymentMethod)
            }
            className="w-full rounded-xl border border-nw-border bg-nw-surface-2 p-2.5 text-nw-text"
          >
            <option value="cash">نقدي</option>
            <option value="cliq">CliQ</option>
          </select>
        </div>
      </div>

      <div>
        <label htmlFor={`${fieldId}-reference`} className="mb-1 block font-bold text-nw-text">
          {paymentMethod === 'cliq' ? 'رقم مرجع CliQ (اختياري)' : 'رقم المرجع (اختياري)'}
        </label>
        <input
          id={`${fieldId}-reference`}
          value={referenceNumber}
          onChange={(event) => setReferenceNumber(event.target.value)}
          placeholder={paymentMethod === 'cliq' ? 'رقم مرجع CliQ' : 'مرجع داخلي إن وجد'}
          className="w-full rounded-xl border border-nw-border bg-nw-surface-2 p-2.5 text-nw-text"
        />
      </div>

      <div>
        <label htmlFor={`${fieldId}-notes`} className="mb-1 block font-bold text-nw-text">
          ملاحظات (اختياري)
        </label>
        <textarea
          id={`${fieldId}-notes`}
          rows={2}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          className="w-full resize-none rounded-xl border border-nw-border bg-nw-surface-2 p-2.5 text-nw-text"
        />
      </div>

      <button
        type="submit"
        disabled={saving || loading || !selectedOrder}
        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-nw-accent py-3 font-bold text-nw-on-accent transition hover:brightness-105 disabled:opacity-60"
      >
        {saving ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <ReceiptText className="h-4 w-4" />
        )}
        {saving ? 'جاري حفظ السند...' : 'حفظ سند القبض وتحديث الذمة'}
      </button>

      <p className="flex items-center gap-1 text-[10px] text-nw-muted">
        <Banknote className="h-3 w-3" />
        تُربط الدفعة بالطلب وتُحدّث الذمة تلقائيًا من قاعدة البيانات.
      </p>
    </form>
  );
};
