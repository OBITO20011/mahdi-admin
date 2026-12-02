import {DISPLAY_LOCALE} from '../utils/displayLocale';
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock3,
  Copy,
  LoaderCircle,
  MessageCircle,
  PackageSearch,
  Phone,
  RefreshCw,
  Truck,
  X,
} from 'lucide-react';
import {
  trackGuestOrder,
  trackGuestOrderByToken,
} from '../services/orders.service';
import type { GuestOrderTracking } from '../types/checkout';
import { formatJod } from '../utils/money';
import {useDialogFocus} from '../hooks/useDialogFocus';
import { OrderTrackingTimeline } from './OrderTrackingTimeline';
import { getPublicStorefrontUrl } from '../config/publicSite';
import {
  formatTrackingDateTime,
  ORDER_STATUS_LABELS,
} from './orderTrackingPresentation';

type TrackingLookup = { orderNumber: string; phone: string };

interface OrderTrackingModalProps {
  isOpen: boolean;
  onClose: () => void;
  trackingToken?: string;
}

function calculateRemainingMinutes(value?: string): number | null {
  if (!value) return null;
  const timestamp = new Date(value).getTime();
  if (Number.isNaN(timestamp)) return null;
  return Math.max(0, Math.ceil((timestamp - Date.now()) / 60_000));
}

function buildJordanWhatsAppPhone(value: string): string {
  const digits = value.replace(/\D/g, '');
  if (digits.startsWith('962')) return digits;
  return digits.startsWith('0') ? `962${digits.slice(1)}` : `962${digits}`;
}

export function OrderTrackingModal({
  isOpen,
  onClose,
  trackingToken = '',
}: OrderTrackingModalProps) {
  const [orderNumber, setOrderNumber] = useState('');
  const [phone, setPhone] = useState('');
  const [result, setResult] = useState<GuestOrderTracking | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [lastRefreshAt, setLastRefreshAt] = useState<Date | null>(null);
  const [copied, setCopied] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const panel = useDialogFocus(isOpen, () => { if (!loading && !isRefreshing) onClose(); });
  const lastLookupRef = useRef<TrackingLookup | null>(null);
  const secureToken = trackingToken.trim();

  const loadByToken = useCallback(
    async (isManualRefresh = false) => {
      if (!secureToken) return;
      if (isManualRefresh) setIsRefreshing(true);
      else setLoading(true);
      setError('');
      try {
        const nextResult = await trackGuestOrderByToken(secureToken);
        setResult(nextResult);
        setLastRefreshAt(new Date());
      } catch (caught) {
        setError(
          caught instanceof Error
            ? caught.message
            : 'تعذر فتح رابط متابعة الطلب.'
        );
      } finally {
        if (isManualRefresh) setIsRefreshing(false);
        else setLoading(false);
      }
    },
    [secureToken]
  );

  const loadByLookup = useCallback(
    async (lookup: TrackingLookup, isManualRefresh = false) => {
      if (isManualRefresh) setIsRefreshing(true);
      else setLoading(true);
      setError('');
      try {
        const nextResult = await trackGuestOrder(
          lookup.orderNumber,
          lookup.phone
        );
        setResult(nextResult);
        setLastRefreshAt(new Date());
      } catch (caught) {
        setError(
          caught instanceof Error ? caught.message : 'تعذر متابعة الطلب.'
        );
      } finally {
        if (isManualRefresh) setIsRefreshing(false);
        else setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!isOpen) return;
    if (secureToken) {
      setResult(null);
      void loadByToken();
      return;
    }
    if (lastLookupRef.current) {
      void loadByLookup(lastLookupRef.current);
    }
  }, [isOpen, loadByLookup, loadByToken, secureToken]);

  const remainingMinutes = useMemo(
    () => calculateRemainingMinutes(result?.estimatedArrivalAt),
    [result?.estimatedArrivalAt]
  );

  const visibleTimeline = useMemo(() => {
    if (!result) return [];
    const timeline = result.timeline.filter(
      (entry) => Boolean(ORDER_STATUS_LABELS[entry.status]) && entry.createdAt
    );
    if (timeline.some((entry) => entry.status === result.status)) {
      return timeline;
    }
    return [
      ...timeline,
      {
        status: result.status,
        createdAt: result.updatedAt || result.createdAt,
      },
    ];
  }, [result]);

  if (!isOpen) return null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setResult(null);
    const lookup = { orderNumber, phone };
    lastLookupRef.current = lookup;
    await loadByLookup(lookup);
  };

  const refreshTracking = () => {
    if (secureToken) {
      void loadByToken(true);
      return;
    }
    if (lastLookupRef.current) {
      void loadByLookup(lastLookupRef.current, true);
    }
  };

  const copyTrackingLink = async () => {
    const token = result?.trackingToken || secureToken;
    if (!token) return;
    const url = getPublicStorefrontUrl(
      `${window.location.pathname}#track=${encodeURIComponent(token)}`,
    );
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('تعذر نسخ الرابط تلقائيًا.');
    }
  };

  const isExceptionalStatus = result
    ? result.status === 'cancelled' || result.status === 'returned' || result.status === 'expired'
    : false;

  return (
    <div className="fixed inset-0 z-[70]" dir="rtl">
      <button
        type="button"
        aria-label="إغلاق متابعة الطلب"
        onClick={onClose}
        className="absolute inset-0 bg-slate-950/65 backdrop-blur-sm"
      />
      <section
        ref={panel as React.RefObject<HTMLElement>}
        tabIndex={-1}
        aria-busy={loading || isRefreshing}
        role="dialog"
        aria-modal="true"
        aria-labelledby="order-tracking-title"
        className="absolute inset-x-3 top-1/2 mx-auto max-h-[92vh] max-w-xl -translate-y-1/2 overflow-y-auto rounded-[2rem] bg-white p-5 shadow-2xl sm:p-7"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-black text-blue-600">
              متابعة آمنة بدون تسجيل دخول
            </p>
            <h2
              id="order-tracking-title"
              className="mt-1 text-xl font-black text-slate-950"
            >
              أين وصل طلبك؟
            </h2>
            <p className="mt-2 text-[10px] font-bold leading-5 text-slate-500">
              نعرض أحدث حالة عند الفتح أو عند الضغط على تحديث الحالة.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-slate-100 text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {!secureToken && !result && (
          <form onSubmit={submit} className="mt-5 space-y-3">
            <p className="text-[10px] font-bold leading-5 text-slate-500">
              أدخل رقم الطلب ورقم الهاتف نفسه المستخدم عند الطلب.
            </p>
            <input
              required
              dir="ltr"
              value={orderNumber}
              onChange={(event) => setOrderNumber(event.target.value)}
              placeholder="ORD-2026..."
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-left text-sm font-bold outline-none focus:border-blue-400"
            />
            <input
              required
              dir="ltr"
              type="tel"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="0791234567"
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-left text-sm font-bold outline-none focus:border-blue-400"
            />
            <button
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-blue-700 px-4 py-3.5 text-sm font-black text-white disabled:bg-slate-300"
            >
              {loading ? (
                <LoaderCircle className="h-4 w-4 animate-spin" />
              ) : (
                <PackageSearch className="h-4 w-4" />
              )}
              عرض حالة الطلب
            </button>
          </form>
        )}

        {loading && secureToken && !result && (
          <div className="mt-8 flex flex-col items-center gap-3 py-8 text-slate-500">
            <LoaderCircle className="h-8 w-8 animate-spin text-blue-600" />
            <p className="text-xs font-black">جاري تحميل حالة طلبك...</p>
          </div>
        )}

        {error && (
          <p
            role="alert"
            className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 p-3 text-[11px] font-bold text-rose-700"
          >
            {error}
          </p>
        )}

        {result && (
          <div className="mt-5 space-y-4">
            <div
              className={`rounded-3xl border p-4 ${
                isExceptionalStatus
                  ? 'border-rose-200 bg-rose-50'
                  : 'border-emerald-200 bg-emerald-50'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div
                  className={`flex items-center gap-2 ${
                    isExceptionalStatus
                      ? 'text-rose-800'
                      : 'text-emerald-800'
                  }`}
                >
                  {result.status === 'out_for_delivery' ? (
                    <Truck className="h-5 w-5" />
                  ) : (
                    <CheckCircle2 className="h-5 w-5" />
                  )}
                  <strong className="text-sm font-black">
                    {ORDER_STATUS_LABELS[result.status] || result.status}
                  </strong>
                </div>
                {(result.trackingToken || secureToken) && (
                  <button
                    type="button"
                    onClick={copyTrackingLink}
                    className="flex items-center gap-1 rounded-xl bg-white/80 px-2.5 py-1.5 text-[9px] font-black text-slate-700 shadow-sm"
                  >
                    {copied ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copied ? 'تم النسخ' : 'نسخ الرابط'}
                  </button>
                )}
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[10px] font-bold text-slate-600">
                <span>
                  آخر تحديث للطلب:{' '}
                  <b>{formatTrackingDateTime(result.updatedAt)}</b>
                </span>
                <button
                  type="button"
                  onClick={refreshTracking}
                  disabled={isRefreshing}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-slate-200 bg-white/85 px-3 text-[10px] font-black text-blue-800 shadow-sm disabled:opacity-60"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
                  />
                  تحديث الحالة
                </button>
              </div>

              {result.status === 'cancelled' && (
                <p className="mt-3 rounded-2xl border border-rose-200 bg-white/80 p-3 text-[11px] font-bold leading-5 text-rose-800">
                  تم إلغاء هذا الطلب. إذا احتجت مساعدة، تواصل مع المتجر مع ذكر رقم الطلب.
                </p>
              )}

              {result.status === 'returned' && (
                <p className="mt-3 rounded-2xl border border-orange-200 bg-white/80 p-3 text-[11px] font-bold leading-5 text-orange-800">
                  تم تسجيل إرجاع هذا الطلب. تواصل مع المتجر إذا احتجت تفاصيل إضافية.
                </p>
              )}

              {result.status === 'expired' && (
                <p className="mt-3 rounded-2xl border border-slate-200 bg-white/80 p-3 text-[11px] font-bold leading-5 text-slate-700">
                  لم يتم تأكيد الطلب خلال مهلة الحجز، لذلك أُعيدت الكميات إلى المخزون. يمكنك إنشاء طلب جديد عند الحاجة.
                </p>
              )}

              {result.status === 'out_for_delivery' &&
                result.estimatedArrivalAt && (
                  <div className="mt-4 rounded-2xl bg-white/85 p-4 shadow-sm">
                    <div className="flex items-center gap-2 text-blue-800">
                      <Clock3 className="h-5 w-5" />
                      <span className="text-xs font-black">
                        الوصول المتوقع{' '}
                        {formatTrackingDateTime(result.estimatedArrivalAt)}
                      </span>
                    </div>
                    <p className="mt-2 text-[11px] font-bold text-slate-600">
                      {remainingMinutes === null
                        ? 'يتم تحديث وقت الوصول من الإدارة.'
                        : remainingMinutes > 0
                          ? `متبقي تقريبًا ${remainingMinutes} دقيقة`
                          : 'موعد الوصول المتوقع الآن؛ قد يصل المندوب خلال لحظات.'}
                    </p>
                  </div>
                )}

              {result.status === 'out_for_delivery' && result.driverPhone && (
                <div className="mt-3 rounded-2xl border border-blue-100 bg-white/85 p-4 shadow-sm">
                  <p className="text-[10px] font-black text-slate-500">
                    رقم السائق المسؤول عن توصيل طلبك
                  </p>
                  <strong
                    dir="ltr"
                    className="mt-1 block font-mono text-base font-black text-slate-900"
                  >
                    {result.driverPhone}
                  </strong>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <a
                      href={`tel:${result.driverPhone}`}
                      className="flex items-center justify-center gap-1.5 rounded-xl bg-blue-700 px-3 py-2.5 text-[10px] font-black text-white"
                    >
                      <Phone className="h-3.5 w-3.5" />
                      اتصال بالسائق
                    </a>
                    <a
                      href={`https://wa.me/${buildJordanWhatsAppPhone(
                        result.driverPhone
                      )}`}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2.5 text-[10px] font-black text-white"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      واتساب السائق
                    </a>
                  </div>
                </div>
              )}

              <div className="mt-4 grid grid-cols-2 gap-2 text-[10px] font-bold text-slate-600">
                <span>
                  الطلب: <b dir="ltr">{result.orderNumber}</b>
                </span>
                <span>
                  إجمالي الطلب: <b>{formatJod(result.totalInMinorUnits)}</b>
                </span>
                <span>
                  الأصناف: <b>{result.itemCount}</b>
                </span>
                <span>
                  الدفع:{' '}
                  <b>{result.paymentMethod === 'cliq' ? 'CliQ' : 'كاش'}</b>
                </span>
                <span>
                  التوصيل: <b>إلى العنوان المسجل</b>
                </span>
              </div>
            </div>

            <OrderTrackingTimeline entries={visibleTimeline} />

            {lastRefreshAt && (
              <p className="text-center text-[9px] font-bold text-slate-400">
                تم جلب الحالة: {lastRefreshAt.toLocaleTimeString(DISPLAY_LOCALE)}
              </p>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
