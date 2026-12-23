import {DISPLAY_LOCALE} from '../utils/displayLocale';
import {storefrontCartUnit} from '../utils/storefrontUnits';
import {cartUnitPresentation} from '../utils/cartUnitPresentation';
import {
  AlertTriangle,
  BadgePercent,
  CheckCircle2,
  ClipboardCheck,
  ClipboardPaste,
  ExternalLink,
  LoaderCircle,
  LockKeyhole,
  LocateFixed,
  MapPin,
  MapPinned,
  PackageCheck,
  ReceiptText,
  ShieldCheck,
  ShoppingBag,
  UserRoundCheck,
  X,
  Banknote,
  Smartphone,
  Save,
  Trash2,
  Truck,
} from 'lucide-react';
import { FormEvent, useEffect, useMemo, useState, useId, useRef, isValidElement, cloneElement, Children } from 'react';
import {useDialogFocus} from '../hooks/useDialogFocus';
import {
  previewGuestPromotionV2,
} from '../services/orders.service';
import { CheckoutRecoveryCoordinator } from '../services/checkoutRecoveryCoordinator';
import { CartItem, type CatalogProduct } from '../types/catalog';
import {
  CheckoutErrors,
  CheckoutField,
  DeliveryZone,
  GuestCheckoutForm,
  GuestOrderReceipt,
  GuestPaymentMethod,
  GuestPromotionQuoteV2,
  PersistedCheckoutAttemptV2,
} from '../types/checkout';
import {
  EMPTY_GUEST_CHECKOUT_FORM,
  buildGoogleMapsUrl,
  buildGuestOrderV2Lines,
  buildWhatsAppOrderMessage,
  buildWhatsAppUrl,
  createPromotionContextKey,
  MAX_GUEST_ORDER_LINE_ITEMS,
  MAX_GUEST_DELIVERY_DETAILS_LENGTH,
  getOrCreateGuestOrderSessionId,
  extractGoogleMapsCoordinates,
  isSupportedGoogleMapsUrl,
  normalizePromotionCode,
  readSavedGuestCustomer,
  saveGuestCustomer,
  clearSavedGuestCustomer,
  saveLastGuestOrder,
  validateGuestCheckout,
} from '../utils/checkout';
import {driverPaidDeliveryMessage, hasDeliveryMapLocation, withMapLocationAddress} from '../utils/ownerCheckoutRules';
import {
  formatCartQuantitySummary,
  calculateCartSubtotal,
} from '../utils/cart';
import { formatJod } from '../utils/money';
import {checkoutErrorMessage, promotionErrorMessage, CHECKOUT_STOCK_UNAVAILABLE} from '../utils/checkoutErrorMessage';
import type { StorefrontOffer } from '../types/offers';
import { CheckoutProgress } from './CheckoutProgress';
import { CheckoutReceiptPanel } from './CheckoutReceiptPanel';
import { TurnstileWidget } from './TurnstileWidget';
import type { TurnstileStatus } from './TurnstileWidget';
import { PublicStorefrontSettings } from '../types/storefront';

interface CheckoutModalProps {
  isOpen: boolean;
  items: CartItem[];
  presentationProducts?: CatalogProduct[];
  storeWhatsAppNumber: string;
  storefrontSettings: PublicStorefrontSettings;
  settingsUnavailable: boolean;
  initialPromotionCode?: string;
  promotionOffers?: StorefrontOffer[];
  onRefreshAvailability: (attemptId: string) => Promise<boolean>;
  coordinator: CheckoutRecoveryCoordinator;
  onClose: () => void;
  onReadCurrentSettings: () => Promise<PublicStorefrontSettings | null>;
  onRetryStorefrontSettings: () => void;
  onOpenPrivacyPolicy: () => void;
  onOrderCreated: (
    receipt: GuestOrderReceipt,
    items: CartItem[]
  ) => void;
  onTrackOrder: (receipt: GuestOrderReceipt) => void;
}

const GOVERNORATES = [
  'إربد',
  'المفرق',
  'جرش',
  'عجلون',
  'الزرقاء',
  'عمان',
  'البلقاء',
  'مادبا',
  'الكرك',
  'الطفيلة',
  'معان',
  'العقبة',
];

interface FieldProps {
  label: string;
  required?: boolean;
  error?: string;
  children: React.ReactNode;
}

function Field({ label, required, error, children }: FieldProps) {
  const fieldId = useId();
  const errorId = `${fieldId}-error`;
  let controlId: string | undefined;
  const decorate = (nodes: React.ReactNode): React.ReactNode => Children.map(nodes, child => {
    if (!isValidElement<{id?: string; children?: React.ReactNode; 'aria-describedby'?: string}>(child)) return child;
    if (typeof child.type === 'string' && ['input', 'select', 'textarea'].includes(child.type)) {
      const id = child.props.id || fieldId;
      controlId ||= id;
      return cloneElement(child, {id,
        ...{'aria-required': required || undefined, 'aria-invalid': error ? true : undefined,
          'aria-describedby': [child.props['aria-describedby'], error ? errorId : null].filter(Boolean).join(' ') || undefined},
      });
    }
    return typeof child.type === 'string' && child.props.children
      ? cloneElement(child, {}, decorate(child.props.children)) : child;
  });
  const content = decorate(children);
  return (
    <div className="block">
      <label htmlFor={controlId} className="mb-2 block text-[11px] font-extrabold text-slate-700">
        {label}
        {required && <span className="mr-1 text-rose-500">*</span>}
      </label>
      {content}
      {error && (
        <span id={errorId} role="alert" className="mt-1.5 block text-[10px] font-bold text-rose-600">
          {error}
        </span>
      )}
    </div>
  );
}

const CHECKOUT_REVIEW_CHANGED = 'تغيّرت السلة أثناء المراجعة. راجع الكميات والأسعار المحدّثة قبل الإرسال.';
const DELIVERY_FEE_CHANGED = 'تغيّرت أجرة التوصيل. راجع الإجمالي المحدّث ثم أرسل الطلب.';
const inputClassName =
  'w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:bg-white focus:ring-4 focus:ring-blue-100';

export function CheckoutModal({
  isOpen,
  items,
  presentationProducts = [],
  storeWhatsAppNumber,
  storefrontSettings,
  settingsUnavailable,
  initialPromotionCode = '',
  promotionOffers = [],
  onRefreshAvailability,
  coordinator,
  onClose,
  onReadCurrentSettings,
  onRetryStorefrontSettings,
  onOpenPrivacyPolicy,
  onOrderCreated,
  onTrackOrder,
}: CheckoutModalProps) {
  const [form, setForm] = useState<GuestCheckoutForm>(
    EMPTY_GUEST_CHECKOUT_FORM
  );
  const [errors, setErrors] = useState<CheckoutErrors>({});
  const mapLocation = hasDeliveryMapLocation(form);
  const focusValidationError = useRef(false);
  const [submitError, setSubmitError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<GuestOrderReceipt | null>(null);
  const [submittedItems, setSubmittedItems] = useState<CartItem[]>([]);
  const [isLocating, setIsLocating] = useState(false);
  const [locationMessage, setLocationMessage] = useState('');
  const [showLocationFallback, setShowLocationFallback] = useState(false);
  const [locationMode, setLocationMode] = useState<'current' | 'different'>(
    'current'
  );
  const [isPastingLocation, setIsPastingLocation] = useState(false);
  const [promotionInput, setPromotionInput] = useState('');
  const [promotionQuote, setPromotionQuote] =
    useState<GuestPromotionQuoteV2 | null>(null);
  const [promotionContextKey, setPromotionContextKey] = useState('');
  const [promotionError, setPromotionError] = useState('');
  const [isApplyingPromotion, setIsApplyingPromotion] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<GuestPaymentMethod>('cash_on_delivery');
  const [deliveryZone, setDeliveryZone] = useState<DeliveryZone>('inside_ramtha');
  const [saveCustomerDetails, setSaveCustomerDetails] = useState(false);
  const [isReviewing, setIsReviewing] = useState(false);
  const [reviewedLineSignature, setReviewedLineSignature] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);
  const [turnstileStatus, setTurnstileStatus] = useState<TurnstileStatus>('loading');
  const [pendingAttempt, setPendingAttempt] = useState<PersistedCheckoutAttemptV2 | null>(
    () => {
      const snapshot = coordinator.read();
      return snapshot.attempt.status === 'VALID' ? snapshot.attempt.attempt : null;
    }
  );

  const currentLineSignature = useMemo(() => JSON.stringify(buildGuestOrderV2Lines(items)), [items]);
  const reviewChanged = isReviewing && pendingAttempt?.serverState !== 'UNKNOWN' &&
    reviewedLineSignature !== null && currentLineSignature !== reviewedLineSignature;

  const displayedItems = receipt || pendingAttempt?.serverState === 'UNKNOWN'
    ? submittedItems
    : items;
  // Past/pending transactions retain their snapshots; current catalog labels
  // are used only for the live cart's presentation, never for submission.
  const presentationItems = receipt || pendingAttempt?.serverState === 'UNKNOWN'
    ? displayedItems : cartUnitPresentation(displayedItems, presentationProducts);
  const presentationById = new Map(presentationItems.map(item => [item.localLineId, item]));
  const quantitySummary = formatCartQuantitySummary(presentationItems);
  const subtotal = calculateCartSubtotal(displayedItems);
  const currentPromotionContextKey = useMemo(
    () => createPromotionContextKey(form.phone, items),
    [form.phone, items]
  );
  const activePromotionQuote =
    promotionQuote && promotionContextKey === currentPromotionContextKey
      ? promotionQuote
      : null;
  const checkoutBeforeDelivery = pendingAttempt?.serverState === 'UNKNOWN'
    ? (pendingAttempt.request.expectedQuote?.subtotalInMinorUnits ?? subtotal) -
      (pendingAttempt.request.expectedQuote?.discountInMinorUnits ?? 0)
    : activePromotionQuote?.totalInMinorUnits ?? subtotal;
  const selectedDeliveryFee = pendingAttempt?.serverState === 'UNKNOWN'
    ? pendingAttempt.request.expectedQuote?.deliveryFeeInMinorUnits ?? 0
    : deliveryZone === 'inside_ramtha'
      ? storefrontSettings.insideRamthaDeliveryFeeInMinorUnits
      : storefrontSettings.outsideRamthaDeliveryFeeInMinorUnits;
  const checkoutTotal = checkoutBeforeDelivery + selectedDeliveryFee;
  // Owner 2026-11-20: a zero shop fee means the customer pays the driver directly,
  // outside the shop invoice (no total, debt, revenue, drawer or return effect).
  const driverPaysDelivery = selectedDeliveryFee === 0;
  const driverFeeNote = storefrontSettings.deliveryAreasText.trim();
  const whatsappUrl = useMemo(() => {
    if (!receipt) return '';
    return buildWhatsAppUrl(
      storeWhatsAppNumber,
      driverPaidDeliveryMessage(buildWhatsAppOrderMessage({
        receipt,
        items: displayedItems,
        paymentMethod,
      }), receipt.deliveryFeeInMinorUnits)
    );
  }, [displayedItems, paymentMethod, receipt, storeWhatsAppNumber]);

  useEffect(() => {
    if (!isOpen || receipt) return;
    let active = true;
    void coordinator.resume().then((outcome) => {
      if (!active) return;
      const snapshot = coordinator.read();
      const attempt = snapshot.attempt.status === 'VALID' ? snapshot.attempt.attempt : null;
      setPendingAttempt(attempt);
      if (snapshot.reviewReason) {
        setSubmitError('تحتاج حالة الحفظ المحلية إلى مراجعة قبل إرسال أي طلب جديد.');
        return;
      }
      if (!attempt) return;
      if (attempt.reviewRequired) {
        setSubmitError(attempt.reviewRequired.message);
        return;
      }
      if (attempt.serverState === 'SUCCEEDED' && attempt.receipt) {
        setSubmittedItems(attempt.submittedItems);
        setReceipt(attempt.receipt);
        if (outcome?.status === 'RECONCILED') {
          setSubmitError('');
          onOrderCreated(attempt.receipt, attempt.submittedItems);
        } else {
          setSubmitError(
            outcome?.status === 'BLOCKED_CART'
              ? 'تم تسجيل الطلب، لكن السلة المحفوظة تحتاج معالجة صريحة قبل إكمال تسويتها محليًا.'
              : 'تم تسجيل الطلب، لكن تسوية السلة ما زالت معلقة محليًا. لن يُعاد إرسال الطلب.'
          );
        }
        return;
      }
      if (attempt.serverState === 'UNKNOWN') {
        setForm(attempt.request.customer);
        setPaymentMethod(attempt.request.paymentMethod);
        setDeliveryZone(attempt.request.deliveryZone);
        setPromotionInput(attempt.request.promotionCode || '');
        setSubmittedItems(attempt.submittedItems);
        setReviewedLineSignature(JSON.stringify(buildGuestOrderV2Lines(attempt.submittedItems)));
        setIsReviewing(true);
        setSubmitError(
          'حالة محاولة سابقة غير معروفة. أعد التحقق الأمني ثم اضغط «التحقق من نفس الطلب»؛ لن ننشئ مفتاحًا جديدًا.'
        );
      }
    }).catch((error: unknown) => {
      if (!active) return;
      setSubmitError(error instanceof Error ? error.message : 'تعذر استرداد محاولة الطلب بأمان.');
    });
    return () => { active = false; };
  }, [coordinator, isOpen, onOrderCreated, receipt]);

  useEffect(() => {
    if (!isOpen || receipt || pendingAttempt?.serverState === 'UNKNOWN') return;
    const saved = readSavedGuestCustomer(window.localStorage);
    if (saved) {
      setForm(saved);
      setDeliveryZone(
        `${saved.city} ${saved.area}`.includes('الرمثا')
          ? 'inside_ramtha'
          : 'outside_ramtha'
      );
      setSaveCustomerDetails(true);
      setLocationMode(
        saved.latitude !== null && saved.longitude !== null
          ? 'current'
          : saved.googleMapsUrl
            ? 'different'
            : 'current'
      );
    }
  }, [isOpen, pendingAttempt?.serverState, receipt]);

  useEffect(() => {
    if (!settingsUnavailable || receipt) return;
    setIsReviewing(false);
    setTurnstileToken('');
    setSubmitError('تعذر التحقق من إعدادات الطلب والتوصيل. حاول مرة أخرى.');
  }, [receipt, settingsUnavailable]);

  useEffect(() => {
    if (!isOpen || receipt || !initialPromotionCode.trim()) return;
    const normalizedCode = normalizePromotionCode(initialPromotionCode);
    if (!normalizedCode) return;
    setPromotionInput(normalizedCode);
    setPromotionQuote(null);
    setPromotionContextKey('');
    setPromotionError('اضغط «تطبيق» بعد إدخال رقم الهاتف لتثبيت الخصم.');
  }, [initialPromotionCode, isOpen, receipt]);

  useEffect(() => {
    if (
      promotionQuote &&
      promotionContextKey &&
      promotionContextKey !== currentPromotionContextKey
    ) {
      setPromotionQuote(null);
      setPromotionContextKey('');
      setPromotionError(
        'تغير رقم الهاتف أو محتوى السلة؛ أعد تطبيق الرمز لحساب صحيح.'
      );
    }
  }, [
    currentPromotionContextKey,
    promotionContextKey,
    promotionQuote,
  ]);

  const setField = (field: CheckoutField, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
    setSubmitError('');
  };

  const handleMapUrlChange = (value: string) => {
    const coordinates = extractGoogleMapsCoordinates(value);
    setForm((current) => ({
      ...current,
      googleMapsUrl: value,
      latitude: coordinates?.latitude ?? null,
      longitude: coordinates?.longitude ?? null,
    }));
    setErrors((current) => ({
      ...current,
      googleMapsUrl: undefined,
    }));
    setLocationMessage('');
    setShowLocationFallback(false);
    setSubmitError('');
  };

  const handleLocationModeChange = (mode: 'current' | 'different') => {
    setLocationMode(mode);
    setForm((current) => ({
      ...current,
      googleMapsUrl: '',
      latitude: null,
      longitude: null,
    }));
    setErrors((current) => ({
      ...current,
      googleMapsUrl: undefined,
    }));
    setLocationMessage('');
    setShowLocationFallback(false);
    setSubmitError('');
  };

  const handlePasteMapUrl = async () => {
    if (!navigator.clipboard?.readText) {
      setErrors((current) => ({
        ...current,
        googleMapsUrl:
          'الصق رابط خرائط Google يدويًا في الخانة أدناه.',
      }));
      return;
    }

    setIsPastingLocation(true);
    try {
      const value = (await navigator.clipboard.readText()).trim();
      if (!isSupportedGoogleMapsUrl(value)) {
        setErrors((current) => ({
          ...current,
          googleMapsUrl:
            'الحافظة لا تحتوي رابط مشاركة صحيحًا من خرائط Google.',
        }));
        setLocationMessage('');
        return;
      }
      const coordinates = extractGoogleMapsCoordinates(value);
      handleMapUrlChange(value);
      setLocationMessage(
        coordinates
          ? 'تم لصق موقع التوصيل واستخراج الإحداثيات وتأكيدها.'
          : 'تم لصق رابط الموقع. الروابط المختصرة تبقى قابلة للفتح وتحتاج مراجعة الدبوس.'
      );
    } catch {
      setErrors((current) => ({
        ...current,
        googleMapsUrl:
          'تعذر قراءة الحافظة. الصق الرابط يدويًا في الخانة.',
      }));
    } finally {
      setIsPastingLocation(false);
    }
  };

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setErrors((current) => ({
        ...current,
        googleMapsUrl: 'تحديد الموقع غير مدعوم على هذا الجهاز.',
      }));
      setShowLocationFallback(true);
      return;
    }

    setIsLocating(true);
    setLocationMessage('جارٍ تحديد موقعك بدقة...');
    setShowLocationFallback(false);
    setErrors((current) => ({
      ...current,
      googleMapsUrl: undefined,
    }));

    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const latitude = Number(coords.latitude.toFixed(6));
        const longitude = Number(coords.longitude.toFixed(6));
        setForm((current) => ({
          ...current,
          latitude,
          longitude,
          googleMapsUrl: buildGoogleMapsUrl(latitude, longitude),
        }));
        setLocationMode('current');
        setLocationMessage('تم تحديد موقعك وإرفاق رابط الخرائط بالطلب.');
        setShowLocationFallback(false);
        setIsLocating(false);
      },
      (error) => {
        const message =
          error.code === error.PERMISSION_DENIED
            ? 'إذن الموقع مرفوض في هذا المتصفح. فعّله من إعدادات الموقع ثم أعد المحاولة.'
            : error.code === error.TIMEOUT
            ? 'استغرق تحديد الموقع وقتًا طويلًا. حاول مرة أخرى.'
            : 'تعذر تحديد الموقع الحالي. ألصق رابط الخرائط يدويًا.';
        setErrors((current) => ({
          ...current,
          googleMapsUrl: message,
        }));
        setLocationMessage('');
        setShowLocationFallback(true);
        setIsLocating(false);
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 60000,
      }
    );
  };

  const handlePromotionChange = (value: string) => {
    setPromotionInput(value.toUpperCase());
    setPromotionQuote(null);
    setPromotionError('');
    setSubmitError('');
  };

  const handleApplyPromotion = async () => {
    const code = normalizePromotionCode(promotionInput);
    if (!/^[A-Z0-9_-]{3,32}$/.test(code)) {
      setPromotionError('اكتب رمزًا صحيحًا ثم اضغط تطبيق.');
      return;
    }

    setIsApplyingPromotion(true);
    setPromotionError('');
    try {
      const quote = await previewGuestPromotionV2(
        buildGuestOrderV2Lines(items),
        code,
        form.phone
      );
      setPromotionInput(quote.code);
      setPromotionQuote(quote);
      setPromotionContextKey(currentPromotionContextKey);
    } catch (error) {
      setPromotionQuote(null);
      setPromotionError(
        error instanceof Error
          ? error.message
          : 'تعذر التحقق من رمز الخصم.'
      );
    } finally {
      setIsApplyingPromotion(false);
    }
  };

  const handleRemovePromotion = () => {
    setPromotionInput('');
    setPromotionQuote(null);
    setPromotionContextKey('');
    setPromotionError('');
  };

  const validateForReview = () => {
    setSubmitError('');
    if (isSubmitting || receipt) return;
    if (settingsUnavailable) {
      setSubmitError('تعذر التحقق من إعدادات الطلب والتوصيل. حاول مرة أخرى.');
      return false;
    }
    if (items.length === 0) {
      setSubmitError('السلة فارغة. أضف صنفًا قبل إرسال الطلب.');
      return false;
    }

    if (items.length > MAX_GUEST_ORDER_LINE_ITEMS) {
      setSubmitError(
        `الحد الأقصى للطلب هو ${MAX_GUEST_ORDER_LINE_ITEMS} صنفًا. احذف ${items.length - MAX_GUEST_ORDER_LINE_ITEMS} صنفًا على الأقل ثم حاول مرة أخرى.`
      );
      return false;
    }

    if (!storefrontSettings.ordersEnabled) {
      setSubmitError('الطلبات متوقفة مؤقتًا من إدارة المتجر. يمكنك التواصل معنا عبر واتساب.');
      return false;
    }

    if (subtotal < storefrontSettings.minimumOrderInMinorUnits) {
      setSubmitError(`الحد الأدنى للطلب هو ${formatJod(storefrontSettings.minimumOrderInMinorUnits)}. أضف أصنافًا أخرى للمتابعة.`);
      return false;
    }

    if (normalizePromotionCode(promotionInput) && !activePromotionQuote) {
      setPromotionError('اضغط «تطبيق» للتحقق من الرمز قبل إرسال الطلب.');
      return false;
    }

    const validationErrors = validateGuestCheckout(withMapLocationAddress(form));
    if (Object.keys(validationErrors).length > 0) {
      focusValidationError.current = true;
      setErrors(validationErrors);
      setSubmitError('راجع الحقول المطلوبة قبل إرسال الطلب.');
      return false;
    }

    if (
      deliveryZone === 'inside_ramtha' &&
      !`${form.governorate} ${form.city} ${form.area}`.includes('الرمثا')
    ) {
      focusValidationError.current = true;
      setErrors((current) => ({
        ...current,
        city: 'اكتب الرمثا أو اختر «خارج الرمثا» لحساب أجرة التوصيل الصحيحة.',
      }));
      setSubmitError('منطقة التوصيل لا تتطابق مع المدينة المدخلة.');
      return false;
    }

    return true;
  };

  const handleReview = (event: FormEvent) => {
    event.preventDefault();
    if (!validateForReview()) return;
    setReviewedLineSignature(currentLineSignature);
    setIsReviewing(true);
  };

  const handleSubmit = async () => {
    const recoveryAttempt = pendingAttempt?.serverState === 'UNKNOWN' ? pendingAttempt : null;
    if (!recoveryAttempt && (reviewChanged || !validateForReview())) return;
    if (!turnstileToken) {
      setSubmitError('أكمل التحقق الأمني قبل إرسال الطلب.');
      return;
    }

    setIsSubmitting(true);
    setSubmitError('');
    let attempt: PersistedCheckoutAttemptV2 | null = recoveryAttempt;
    try {
      if (!attempt) {
        const currentSettings = await onReadCurrentSettings();
        if (currentSettings && selectedDeliveryFee !== (deliveryZone === 'inside_ramtha'
          ? currentSettings.insideRamthaDeliveryFeeInMinorUnits
          : currentSettings.outsideRamthaDeliveryFeeInMinorUnits)) {
          setSubmitError(DELIVERY_FEE_CHANGED);
          return;
        }
        const lines = buildGuestOrderV2Lines(items);
        const authoritativeQuote = await previewGuestPromotionV2(
          lines,
          activePromotionQuote?.code,
          form.phone
        );
        // A catalog response may change the cart while the quote is in flight.
        const currentCart = coordinator.read().cart.envelope;
        if (!currentCart || JSON.stringify(buildGuestOrderV2Lines(currentCart.items)) !== reviewedLineSignature) {
          setSubmitError(CHECKOUT_REVIEW_CHANGED);
          return;
        }
        const request = {
          contractVersion: 'phase3-customer-reservation-v2' as const,
          idempotencyKey: crypto.randomUUID(),
          clientSessionId: getOrCreateGuestOrderSessionId(window.sessionStorage),
          customer: structuredClone(withMapLocationAddress(form)),
          items: lines,
          promotionCode: authoritativeQuote.code || undefined,
          paymentMethod,
          deliveryZone,
          expectedQuote: {
            subtotalInMinorUnits: authoritativeQuote.subtotalInMinorUnits,
            discountInMinorUnits: authoritativeQuote.discountInMinorUnits,
            deliveryFeeInMinorUnits: selectedDeliveryFee,
            totalInMinorUnits: authoritativeQuote.totalInMinorUnits + selectedDeliveryFee,
          },
        };
        attempt = await coordinator.prepare(request, currentCart.items);
        setPendingAttempt(attempt);
      }
      const outcome = await coordinator.submit(attempt.attemptId, turnstileToken);
      const latest = coordinator.read();
      const latestAttempt = latest.attempt.status === 'VALID' ? latest.attempt.attempt : null;
      setPendingAttempt(latestAttempt);
      const result = 'receipt' in outcome ? outcome.receipt : undefined;
      if (result) {
        try {
          if (saveCustomerDetails) saveGuestCustomer(window.localStorage, form);
          else clearSavedGuestCustomer(window.localStorage);
          saveLastGuestOrder(
            window.localStorage,
            result.orderNumber,
            attempt.submittedItems
          );
        } catch {
          // Durable server-success evidence remains authoritative.
        }
        setSubmittedItems(attempt.submittedItems);
        setReceipt(result);
        if (outcome.status === 'RECONCILED') {
          onOrderCreated(result, attempt.submittedItems);
          setSubmitError('');
        } else {
          setSubmitError(
            outcome.status === 'BLOCKED_CART'
              ? 'تم تسجيل الطلب، لكن السلة المحفوظة تحتاج معالجة صريحة قبل إكمال تسويتها محليًا.'
              : outcome.status === 'SERVER_SUCCESS_MEMORY_ONLY'
                ? outcome.message
                : 'تم تسجيل الطلب، لكن تسوية السلة ما زالت معلقة محليًا. لن يُعاد إرسال الطلب.'
          );
        }

        const popup = window.open(
          buildWhatsAppUrl(
            storeWhatsAppNumber,
            driverPaidDeliveryMessage(buildWhatsAppOrderMessage({
              receipt: result,
              items: attempt.submittedItems,
              paymentMethod: attempt.request.paymentMethod,
            }), result.deliveryFeeInMinorUnits)
          ),
          '_blank',
          'noopener,noreferrer'
        );
        if (popup) popup.opener = null;
        return;
      }
      setTurnstileToken('');
      setTurnstileResetSignal((current) => current + 1);
      setSubmitError(
        outcome.status === 'REJECTED' && outcome.rejectionCode === 'quantity_unavailable'
          ? CHECKOUT_STOCK_UNAVAILABLE
          : outcome.status === 'UNKNOWN' || outcome.status === 'REJECTED'
          ? outcome.message
          : 'تحتاج محاولة الطلب إلى مراجعة قبل المتابعة.'
      );
      if (outcome.status === 'REJECTED' && outcome.rejectionCode === 'quote_changed') await onReadCurrentSettings();
      if (outcome.status === 'REJECTED' &&
        ['order_rejected', 'quantity_unavailable'].includes(outcome.rejectionCode ?? '')) {
        if (await onRefreshAvailability(attempt.attemptId)) setSubmitError(CHECKOUT_STOCK_UNAVAILABLE);
      }
    } catch (error) {
      const latest = coordinator.read();
      setPendingAttempt(latest.attempt.status === 'VALID' ? latest.attempt.attempt : null);
      setTurnstileToken('');
      setTurnstileResetSignal((current) => current + 1);
      setSubmitError(
        error instanceof Error
          ? error.message
          : 'تعذر إرسال الطلب. حاول مرة أخرى.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleClose = () => {
    if (isSubmitting) return;
    onClose();
    setIsReviewing(false);
    setTurnstileToken('');
    setTurnstileResetSignal((current) => current + 1);
    if (receipt) {
      const resolvedAttempt = coordinator.read().attempt;
      if (resolvedAttempt.status === 'VALID' && resolvedAttempt.attempt.receipt?.id === receipt.id) {
        void coordinator.dismissResolved(resolvedAttempt.attempt.attemptId);
      }
      setPendingAttempt(null);
      setReceipt(null);
      setForm(EMPTY_GUEST_CHECKOUT_FORM);
      setSubmittedItems([]);
      setErrors({});
      setSubmitError('');
      setPromotionInput('');
      setPromotionQuote(null);
      setPromotionContextKey('');
      setPromotionError('');
      setLocationMessage('');
      setPaymentMethod('cash_on_delivery');
      setDeliveryZone('inside_ramtha');
    }
  };

  const panel = useDialogFocus(isOpen, handleClose);
  useEffect(() => {
    if (isOpen && focusValidationError.current) {
      focusValidationError.current = false;
      panel.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }
  }, [errors, isOpen, panel]);

  return (
    <div
      className={`fixed inset-0 z-[60] transition ${
        isOpen ? 'pointer-events-auto' : 'pointer-events-none'
      }`}
      aria-hidden={!isOpen}
      inert={!isOpen}
    >
      <button
        type="button"
        aria-label="إغلاق إتمام الطلب"
        onClick={handleClose}
        className={`absolute inset-0 bg-slate-950/65 backdrop-blur-sm transition-opacity ${
          isOpen ? 'opacity-100' : 'opacity-0'
        }`}
      />

      <section
        ref={panel}
        tabIndex={-1}
        aria-busy={isSubmitting}
        role="dialog"
        aria-modal="true"
        aria-labelledby="checkout-title"
        className={`absolute inset-x-3 top-1/2 mx-auto flex max-h-[94vh] max-w-3xl -translate-y-1/2 flex-col overflow-hidden rounded-[2rem] bg-white shadow-2xl transition duration-300 sm:inset-x-6 ${
          isOpen ? 'scale-100 opacity-100' : 'scale-95 opacity-0'
        }`}
      >
        <header className="flex items-center justify-between border-b border-slate-100 px-5 py-4 sm:px-7">
          <div className="flex items-center gap-3">
            <div className="grid h-11 w-11 place-items-center rounded-2xl bg-blue-100 text-blue-700">
              {receipt ? (
                <ReceiptText className="h-5 w-5" />
              ) : isReviewing ? (
                <ClipboardCheck className="h-5 w-5" />
              ) : (
                <UserRoundCheck className="h-5 w-5" />
              )}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="checkout-title"
                  className="font-black text-slate-950"
                >
                  {receipt
                    ? 'تم تسجيل طلبك'
                    : isReviewing
                      ? 'راجع طلبك قبل الإرسال'
                      : 'إتمام طلب الجملة'}
                </h2>
                <span className="rounded-full bg-emerald-100 px-2 py-1 text-[9px] font-black text-emerald-700">
                  بدون تسجيل دخول
                </span>
              </div>
              <p className="mt-1 text-[10px] font-bold text-slate-500">
                {settingsUnavailable && !receipt
                  ? 'إعدادات الطلب غير متاحة مؤقتًا'
                  : `${quantitySummary} • ${formatJod(receipt?.totalInMinorUnits ?? checkoutTotal)}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={isSubmitting}
            aria-label="إغلاق"
            className="grid h-9 w-9 place-items-center rounded-xl bg-slate-100 text-slate-500 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="border-b border-slate-100 bg-gradient-to-b from-white to-slate-50">
          <CheckoutProgress currentStep={receipt ? 4 : isReviewing ? 3 : 2} />
        </div>

        {receipt ? (
          <CheckoutReceiptPanel
            receipt={receipt}
            whatsappUrl={whatsappUrl}
            storeWhatsAppNumber={storeWhatsAppNumber}
            onClose={handleClose}
            onTrackOrder={onTrackOrder}
            reconciliationNotice={submitError ? checkoutErrorMessage(submitError, pendingAttempt !== null) : undefined}
          />
        ) : settingsUnavailable ? (
          <div className="p-6 text-center sm:p-10">
            <div className="mx-auto grid h-16 w-16 place-items-center rounded-[1.5rem] bg-amber-100 text-amber-700">
              <AlertTriangle className="h-8 w-8" />
            </div>
            <h3 className="mt-5 text-lg font-black text-slate-950">تعذر التحقق من إعدادات الطلب</h3>
            <p className="mx-auto mt-2 max-w-md text-xs leading-6 text-slate-500">لن نعرض رسوم توصيل أو حدًا أدنى غير موثوقين. أعد المحاولة ثم أكمل طلبك.</p>
            <div className="mx-auto mt-6 flex max-w-sm flex-col gap-3 sm:flex-row">
              <button type="button" onClick={onRetryStorefrontSettings} className="flex-1 rounded-2xl bg-blue-700 px-5 py-3.5 text-xs font-black text-white">إعادة المحاولة</button>
              <button type="button" onClick={handleClose} className="flex-1 rounded-2xl border border-slate-200 bg-white px-5 py-3.5 text-xs font-black text-slate-700">العودة إلى السلة</button>
            </div>
          </div>
        ) : isReviewing ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-7">
              {reviewChanged && (
                <p role="alert" className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-sm font-bold text-amber-900">
                  {CHECKOUT_REVIEW_CHANGED}
                </p>
              )}
              <div className="grid gap-5 lg:grid-cols-[1fr_0.9fr]">
                <section className="rounded-3xl border border-slate-200 bg-white p-4 sm:p-5">
                  <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-4">
                    <div>
                      <p className="text-[10px] font-bold text-slate-400">المرحلة 3 من 4</p>
                      <h3 className="mt-1 text-base font-black text-slate-950">مراجعة الأصناف والمبلغ</h3>
                    </div>
                    <span className="rounded-2xl bg-blue-100 px-3 py-2 text-[10px] font-black text-blue-800">
                      {quantitySummary}
                    </span>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {displayedItems.map((item) => (
                      <div key={item.localLineId} className="flex items-center justify-between gap-3 py-3">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-black text-slate-900">{item.nameAr}</p>
                          <p className="mt-1 text-[10px] font-bold text-slate-500">
                            {item.quantity.toLocaleString(DISPLAY_LOCALE)} {storefrontCartUnit(presentationById.get(item.localLineId) ?? item)} × {formatJod(item.unitPriceInMinorUnits)}
                          </p>
                        </div>
                        <strong className="shrink-0 text-xs font-black text-orange-700">
                          {formatJod(item.quantity * item.unitPriceInMinorUnits)}
                        </strong>
                      </div>
                    ))}
                  </div>

                  <div className="mt-3 space-y-2 rounded-2xl bg-slate-50 p-4 text-xs font-bold text-slate-600">
                    <div className="flex justify-between"><span>المجموع الفرعي</span><strong>{formatJod(subtotal)}</strong></div>
                    {activePromotionQuote && (
                      <div className="flex justify-between text-emerald-700"><span>خصم {activePromotionQuote.code}</span><strong>- {formatJod(activePromotionQuote.discountInMinorUnits)}</strong></div>
                    )}
                    <div className="flex justify-between"><span>التوصيل ({deliveryZone === 'inside_ramtha' ? 'داخل الرمثا' : 'خارج الرمثا'})</span><strong>{driverPaysDelivery ? 'تُدفع لعامل التوصيل' : formatJod(selectedDeliveryFee)}</strong></div>
                    <div className="flex justify-between border-t border-slate-200 pt-3 text-base font-black text-blue-900"><span>{driverPaysDelivery ? 'إجمالي فاتورة المحل' : 'الإجمالي النهائي'}</span><strong>{formatJod(checkoutTotal)}</strong></div>
                    {driverPaysDelivery && <p data-testid="checkout-driver-fee-note" className="text-[10px] leading-5 text-slate-500">أجرة التوصيل خارج فاتورة المحل وتُدفع لعامل التوصيل مباشرة.{driverFeeNote ? ` ${driverFeeNote}` : ''}</p>}
                  </div>
                </section>

                <section className="space-y-3">
                  <div className="rounded-3xl border border-blue-100 bg-blue-50 p-5">
                    <p className="text-[10px] font-bold text-blue-500">العميل المستلم</p>
                    <p className="mt-1 text-sm font-black text-blue-950">{form.fullName}</p>
                    <p className="mt-2 text-xs font-bold text-blue-800" dir="ltr">{form.phone}</p>
                  </div>
                  <div className="rounded-3xl border border-slate-200 bg-white p-5">
                    <p className="text-[10px] font-bold text-slate-400">عنوان التوصيل</p>
                    <p className="mt-1 text-xs font-black text-blue-700">{deliveryZone === 'inside_ramtha' ? 'داخل الرمثا' : 'خارج الرمثا'} • {driverPaysDelivery ? 'أجرة التوصيل لعامل التوصيل' : formatJod(selectedDeliveryFee)}</p>
                    <p className="mt-2 text-xs font-black leading-6 text-slate-800">
                      {[form.governorate, form.city, form.area, form.street, form.building].filter(Boolean).join(' - ')}
                    </p>
                    {form.googleMapsUrl && isSupportedGoogleMapsUrl(form.googleMapsUrl) && (
                      <a href={form.googleMapsUrl} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1.5 text-[10px] font-black text-emerald-700">
                        <MapPin className="h-3.5 w-3.5" /> فتح الموقع المرفق
                      </a>
                    )}
                  </div>
                  <div className="rounded-3xl border border-amber-200 bg-amber-50 p-5">
                    <p className="text-[10px] font-bold text-amber-700">طريقة الدفع المختارة</p>
                    <p className="mt-1 text-sm font-black text-amber-950">
                      {paymentMethod === 'cliq' ? 'الدفع عبر CliQ' : 'كاش عند الاستلام'}
                    </p>
                  </div>
                  <div className="flex items-start gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-[10px] font-bold leading-5 text-emerald-800">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                    عند التأكيد سيُحفظ الطلب في نظام الإدارة أولًا، وبعد نجاح الحفظ فقط سيفتح ملخص واتساب.
                  </div>
                  <TurnstileWidget
                    resetSignal={turnstileResetSignal}
                    onTokenChange={(token) => {
                      setTurnstileToken(token);
                    }}
                    onStatusChange={setTurnstileStatus}
                  />
                </section>
              </div>

              {submitError && !(reviewChanged && submitError === CHECKOUT_REVIEW_CHANGED) && (
                <div role="alert" className="mt-5 flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 p-3 text-[11px] font-bold leading-5 text-rose-700">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span className="whitespace-pre-line">{checkoutErrorMessage(submitError, pendingAttempt !== null)}</span>
                </div>
              )}
            </div>

            <footer className="grid gap-3 border-t border-slate-100 bg-slate-50 p-5 sm:grid-cols-[0.6fr_1.4fr] sm:px-7">
              <button type="button" onClick={() => setIsReviewing(false)} disabled={isSubmitting || pendingAttempt?.serverState === 'UNKNOWN'} className="rounded-2xl border border-slate-200 bg-white px-5 py-4 text-xs font-black text-slate-700 disabled:opacity-50">
                {pendingAttempt?.serverState === 'UNKNOWN' ? 'البيانات مقفلة لهذه المحاولة' : reviewChanged ? 'مراجعة السلة المحدّثة' : 'تعديل البيانات'}
              </button>
              <button type="button" onClick={() => void handleSubmit()} disabled={isSubmitting || reviewChanged || !turnstileToken || turnstileStatus !== 'verified'} className="flex items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 py-4 text-sm font-black text-white shadow-lg shadow-emerald-900/20 transition hover:bg-emerald-700 disabled:bg-slate-300">
                {isSubmitting ? <><LoaderCircle className="h-5 w-5 animate-spin" /> جارٍ التحقق من الطلب...</> : turnstileStatus === 'loading' || turnstileStatus === 'waiting' ? <><LoaderCircle className="h-5 w-5 animate-spin" /> جارٍ تجهيز التحقق الأمني...</> : <><CheckCircle2 className="h-5 w-5" /> {pendingAttempt?.serverState === 'UNKNOWN' ? 'التحقق من نفس الطلب' : 'تأكيد وحفظ الطلب في الإدارة'}</>}
              </button>
            </footer>
          </div>
        ) : (
          <form
            onSubmit={handleReview}
            className="flex min-h-0 flex-1 flex-col"
          >
            <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-7">
              <div className="mb-5 flex items-start gap-3 rounded-3xl border border-blue-100 bg-blue-50 p-4">
                <LockKeyhole className="mt-0.5 h-5 w-5 shrink-0 text-blue-700" />
                <div>
                  <p className="text-xs font-black text-blue-900">
                    لا تحتاج حسابًا أو كلمة مرور
                  </p>
                  <p className="mt-1 text-[10px] font-bold leading-5 text-blue-800">
                    نستخدم رقم هاتفك فقط لربط طلباتك بملف عميل واحد والتواصل
                    معك بخصوص التوصيل.
                  </p>
                </div>
              </div>

              <details
                open
                className="mb-5 overflow-hidden rounded-3xl border border-slate-200 bg-white"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 bg-slate-50 px-4 py-3">
                  <span className="flex items-center gap-2 text-xs font-black text-slate-900">
                    <ShoppingBag className="h-4 w-4 text-blue-700" />
                    مراجعة الطلب
                  </span>
                  <span className="text-[10px] font-black text-blue-700">
                    {quantitySummary} •{' '}
                    {formatJod(checkoutTotal)}
                  </span>
                </summary>
                <div className="divide-y divide-slate-100 px-4">
                  {displayedItems.map((item) => (
                    <div
                      key={item.localLineId}
                      className="flex items-center justify-between gap-3 py-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-[11px] font-black text-slate-900">
                          {item.nameAr}
                        </p>
                        <p className="mt-1 text-[9px] font-bold text-slate-500">
                          {item.quantity.toLocaleString(DISPLAY_LOCALE)}{' '}
                          {storefrontCartUnit(presentationById.get(item.localLineId) ?? item)} ×{' '}
                          {formatJod(item.unitPriceInMinorUnits)}
                        </p>
                      </div>
                      <strong className="shrink-0 text-[11px] font-black text-orange-700">
                        {formatJod(
                          item.quantity * item.unitPriceInMinorUnits
                        )}
                      </strong>
                    </div>
                  ))}
                </div>
              </details>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label="الاسم الكامل"
                  required
                  error={errors.fullName}
                >
                  <input
                    autoComplete="name"
                    value={form.fullName}
                    onChange={(event) =>
                      setField('fullName', event.target.value)
                    }
                    placeholder="مثال: محمد أحمد"
                    className={inputClassName}
                  />
                </Field>

                <Field
                  label="رقم الهاتف"
                  required
                  error={errors.phone}
                >
                  <input
                    type="tel"
                    dir="ltr"
                    inputMode="tel"
                    autoComplete="tel"
                    value={form.phone}
                    onChange={(event) =>
                      setField('phone', event.target.value)
                    }
                    placeholder="0791234567"
                    className={`${inputClassName} text-right`}
                  />
                </Field>

                <Field
                  label="المحافظة"
                  required
                  error={errors.governorate}
                >
                  <select
                    value={form.governorate}
                    onChange={(event) =>
                      setField('governorate', event.target.value)
                    }
                    className={inputClassName}
                  >
                    {GOVERNORATES.map((governorate) => (
                      <option key={governorate} value={governorate}>
                        {governorate}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="المدينة" required error={errors.city}>
                  <input
                    autoComplete="address-level2"
                    value={form.city}
                    onChange={(event) =>
                      setField('city', event.target.value)
                    }
                    placeholder="الرمثا"
                    className={inputClassName}
                  />
                </Field>

                <Field
                  label={mapLocation ? 'المنطقة أو الحي (اختياري مع الموقع)' : 'المنطقة أو الحي'}
                  required={!mapLocation}
                  error={errors.area}
                >
                  <input
                    autoComplete="address-level3"
                    value={form.area}
                    onChange={(event) =>
                      setField('area', event.target.value)
                    }
                    placeholder="اسم الحي أو المنطقة"
                    className={inputClassName}
                  />
                </Field>

                <div className="sm:col-span-2">
                  <Field
                    label="تفاصيل العنوان والتوصيل"
                    required={!mapLocation}
                    error={errors.street}
                  >
                    <textarea
                      autoComplete="street-address"
                      value={form.street}
                      onChange={(event) =>
                        setField('street', event.target.value)
                      }
                      maxLength={MAX_GUEST_DELIVERY_DETAILS_LENGTH}
                      placeholder="رقم المحل أو المبنى، الشارع، أقرب معلم، وقت التوصيل أو أي ملاحظة مهمة..."
                      rows={3}
                      className={`${inputClassName} resize-none`}
                    />
                    <p className="mt-1.5 text-[10px] font-bold text-slate-500">
                      {mapLocation ? 'موقعك على الخريطة يكفي؛ أضف تفاصيل فقط إذا كانت تساعد السائق.' : 'اكتب الشارع أو رقم المبنى أو أقرب معلم ليسهل الوصول إليك، أو حدّد موقعك على الخريطة.'} {form.street.length}/{MAX_GUEST_DELIVERY_DETAILS_LENGTH}
                    </p>
                  </Field>
                </div>

                <div className="sm:col-span-2">
                  <Field
                    label="موقع التوصيل على الخريطة (اختياري)"
                    error={errors.googleMapsUrl}
                  >
                    <div className="rounded-3xl border border-emerald-200 bg-emerald-50/70 p-3 sm:p-4">
                      <p className="mb-3 text-[10px] font-bold leading-5 text-emerald-900">
                        اختر أين تريد استلام الطلب؛ ليس شرطًا أن يكون موقعك الحالي.
                      </p>

                      <div className="grid grid-cols-2 gap-2 rounded-2xl bg-white p-1.5 shadow-sm">
                        <button
                          type="button"
                          onClick={() => handleLocationModeChange('current')}
                          aria-pressed={locationMode === 'current'}
                          className={`flex items-center justify-center gap-2 rounded-xl px-2 py-2.5 text-[10px] font-black transition ${
                            locationMode === 'current'
                              ? 'bg-emerald-600 text-white shadow'
                              : 'text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          <LocateFixed className="h-4 w-4" />
                          أنا في موقع التوصيل
                        </button>
                        <button
                          type="button"
                          onClick={() => handleLocationModeChange('different')}
                          aria-pressed={locationMode === 'different'}
                          className={`flex items-center justify-center gap-2 rounded-xl px-2 py-2.5 text-[10px] font-black transition ${
                            locationMode === 'different'
                              ? 'bg-blue-600 text-white shadow'
                              : 'text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          <MapPinned className="h-4 w-4" />
                          موقع التوصيل مختلف
                        </button>
                      </div>

                      {locationMode === 'current' ? (
                        <div className="mt-3 space-y-2">
                          <button
                            type="button"
                            onClick={handleUseCurrentLocation}
                            disabled={isLocating}
                            className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-4 py-3 text-xs font-black text-white transition hover:bg-emerald-700 disabled:cursor-wait disabled:bg-emerald-300"
                          >
                            {isLocating ? (
                              <LoaderCircle className="h-4 w-4 animate-spin" />
                            ) : (
                              <LocateFixed className="h-4 w-4" />
                            )}
                            {isLocating
                              ? 'جارٍ تحديد الموقع...'
                              : 'استخدام موقعي الحالي للتوصيل'}
                          </button>
                          {showLocationFallback && (
                            <button
                              type="button"
                              onClick={() =>
                                handleLocationModeChange('different')
                              }
                              className="w-full rounded-xl border border-amber-300 bg-white px-3 py-2 text-[10px] font-black text-amber-900"
                            >
                              الموقع مختلف أو تعذر تحديده؟ اختره من الخرائط
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="mt-3 space-y-3">
                          <div className="rounded-2xl border border-blue-200 bg-blue-50 p-3 text-[10px] font-bold leading-5 text-blue-950">
                            <strong className="block text-xs">
                              كيف تحدد محلًا أو منزلًا آخر؟
                            </strong>
                            <span className="mt-1 block">
                              1. افتح خرائط Google وحدد المكان المطلوب.
                              <br />
                              2. اضغط «مشاركة» ثم «نسخ الرابط».
                              <br />
                              3. ارجع للموقع واضغط «لصق رابط الموقع».
                            </span>
                          </div>

                          <div className="grid gap-2 sm:grid-cols-2">
                            <a
                              href="https://maps.google.com/"
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center justify-center gap-2 rounded-2xl bg-blue-600 px-3 py-3 text-[10px] font-black text-white transition hover:bg-blue-700"
                            >
                              <ExternalLink className="h-4 w-4" />
                              فتح خرائط Google واختيار المكان
                            </a>
                            <button
                              type="button"
                              onClick={() => void handlePasteMapUrl()}
                              disabled={isPastingLocation}
                              className="inline-flex items-center justify-center gap-2 rounded-2xl border border-blue-300 bg-white px-3 py-3 text-[10px] font-black text-blue-800 transition hover:bg-blue-50 disabled:opacity-50"
                            >
                              {isPastingLocation ? (
                                <LoaderCircle className="h-4 w-4 animate-spin" />
                              ) : (
                                <ClipboardPaste className="h-4 w-4" />
                              )}
                              لصق رابط الموقع
                            </button>
                          </div>

                          <div className="relative">
                            <MapPin className="absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-blue-600" />
                            <input
                              dir="ltr"
                              type="url"
                              value={form.googleMapsUrl}
                              onChange={(event) =>
                                handleMapUrlChange(event.target.value)
                              }
                              placeholder="ألصق رابط المشاركة من خرائط Google"
                              className={`${inputClassName} pr-11 text-left`}
                            />
                          </div>
                        </div>
                      )}

                      {locationMessage && (
                        <span className="mt-3 flex items-center gap-1.5 text-[10px] font-bold text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {locationMessage}
                        </span>
                      )}
                      {form.googleMapsUrl &&
                        isSupportedGoogleMapsUrl(form.googleMapsUrl) && (
                          <a
                            href={form.googleMapsUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-3 inline-flex items-center gap-1.5 text-[10px] font-black text-blue-700 underline"
                          >
                            <MapPin className="h-3.5 w-3.5" />
                            مراجعة موقع التوصيل المختار
                          </a>
                        )}
                    </div>
                  </Field>
                </div>

              </div>

              <section className="mb-5 rounded-3xl border border-sky-200 bg-gradient-to-br from-sky-50 to-white p-4">
                <div className="mb-3 flex items-start gap-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-sky-600 text-white"><Truck className="h-5 w-5" /></span>
                  <div>
                    <p className="text-xs font-black text-sky-950">منطقة التوصيل</p>
                    <p className="mt-1 text-[10px] font-bold leading-5 text-sky-700">{driverPaysDelivery ? 'أجرة التوصيل تُدفع لعامل التوصيل مباشرة، ولا تُحسب في فاتورة المحل.' : 'اختر المنطقة ليظهر المجموع النهائي شامل أجرة التوصيل.'}</p>
                    {driverPaysDelivery && driverFeeNote && <p data-testid="checkout-driver-fee-areas" className="mt-1 text-[10px] font-bold leading-5 text-sky-900">{driverFeeNote}</p>}
                  </div>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {([
                    ['inside_ramtha', 'داخل الرمثا', storefrontSettings.insideRamthaDeliveryFeeInMinorUnits],
                    ['outside_ramtha', 'خارج الرمثا', storefrontSettings.outsideRamthaDeliveryFeeInMinorUnits],
                  ] as const).map(([zone, label, fee]) => (
                    <button
                      key={zone}
                      type="button"
                      aria-pressed={deliveryZone === zone}
                      onClick={() => {
                        setDeliveryZone(zone);
                        setSubmitError('');
                        if (zone === 'inside_ramtha') {
                          setForm((current) => ({ ...current, governorate: 'إربد', city: 'الرمثا' }));
                          setErrors((current) => ({ ...current, governorate: undefined, city: undefined }));
                        }
                      }}
                      className={`flex items-center justify-between rounded-2xl border px-4 py-3 text-right transition ${deliveryZone === zone ? 'border-sky-600 bg-sky-600 text-white shadow-lg shadow-sky-900/15' : 'border-slate-200 bg-white text-slate-800 hover:border-sky-300'}`}
                    >
                      <span><strong className="block text-xs font-black">{label}</strong><span className={`mt-1 block text-[9px] font-bold ${deliveryZone === zone ? 'text-sky-100' : 'text-slate-400'}`}>أجرة التوصيل</span></span>
                      <strong className="text-sm font-black">{fee === 0 ? 'للسائق' : formatJod(fee)}</strong>
                    </button>
                  ))}
                </div>
                <div className="mt-3 flex items-center justify-between rounded-2xl bg-slate-950 px-4 py-3 text-white">
                  <span className="text-[10px] font-bold text-slate-300">{driverPaysDelivery ? 'إجمالي فاتورة المحل (بدون أجرة التوصيل)' : 'الإجمالي شامل التوصيل'}</span>
                  <strong className="text-base font-black text-emerald-300">{formatJod(checkoutTotal)}</strong>
                </div>
              </section>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2 rounded-3xl border border-violet-200 bg-violet-50 p-4">
                  <div className="mb-3 flex items-start gap-2">
                    <BadgePercent className="mt-0.5 h-5 w-5 shrink-0 text-violet-700" />
                    <div>
                      <p className="text-xs font-black text-violet-950">
                        معك رمز خصم؟
                      </p>
                      <p className="mt-1 text-[10px] font-bold text-violet-700/80">
                        الخصم يُحسب ويُثبت من نظام الإدارة، وليس من المتصفح.
                      </p>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <input
                      dir="ltr"
                      value={promotionInput}
                      onChange={(event) =>
                        handlePromotionChange(event.target.value)
                      }
                      maxLength={32}
                      placeholder="مثال: WELCOME10"
                      className={`${inputClassName} min-w-0 flex-1 text-left uppercase`}
                    />
                    {activePromotionQuote ? (
                      <button
                        type="button"
                        onClick={handleRemovePromotion}
                        className="shrink-0 rounded-2xl border border-violet-300 bg-white px-4 text-xs font-black text-violet-700"
                      >
                        إزالة
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleApplyPromotion()}
                        disabled={isApplyingPromotion}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-2xl bg-violet-700 px-4 text-xs font-black text-white disabled:bg-violet-300"
                      >
                        {isApplyingPromotion && (
                          <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                        )}
                        تطبيق
                      </button>
                    )}
                  </div>
                  {promotionError && (
                    <p className="mt-2 text-[10px] font-bold text-rose-600">
                      {promotionErrorMessage(
                        promotionError,
                        promotionOffers.find(offer => offer.code === normalizePromotionCode(promotionInput))?.minimumSubtotalInMinorUnits,
                        subtotal
                      )}
                    </p>
                  )}
                  {activePromotionQuote && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-[10px] font-bold text-emerald-800">
                      <span>
                        تم تطبيق {activePromotionQuote.code}
                        {activePromotionQuote.description
                          ? ` — ${activePromotionQuote.description}`
                          : ''}
                      </span>
                      <strong>
                        وفّرت{' '}
                        {formatJod(
                          activePromotionQuote.discountInMinorUnits
                        )}
                      </strong>
                    </div>
                  )}
                </div>

                <div className="sm:col-span-2 rounded-3xl border border-blue-200 bg-blue-50 p-4">
                  <p className="text-xs font-black text-blue-950">طريقة الدفع</p>
                  <p className="mt-1 text-[10px] font-bold text-blue-700/80">اختر الطريقة التي تريد تثبيتها مع الطلب.</p>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {([
                      { value: 'cash_on_delivery', label: 'كاش عند الاستلام', icon: Banknote },
                      { value: 'cliq', label: 'CliQ', icon: Smartphone },
                    ] as const).map((option) => {
                      const Icon = option.icon;
                      return <button type="button" key={option.value} onClick={() => setPaymentMethod(option.value)} aria-pressed={paymentMethod === option.value} className={`flex items-center justify-center gap-2 rounded-2xl border px-3 py-3 text-xs font-black transition ${paymentMethod === option.value ? 'border-blue-700 bg-blue-700 text-white' : 'border-blue-200 bg-white text-blue-800'}`}><Icon className="h-4 w-4" />{option.label}</button>;
                    })}
                  </div>
                  {paymentMethod === 'cliq' && <p className="mt-3 rounded-2xl bg-white p-3 text-[10px] font-bold leading-5 text-slate-600">{storefrontSettings.cliqAlias ? <>حوّل عبر CliQ إلى <strong dir="ltr" className="text-blue-800">{storefrontSettings.cliqAlias}</strong>، وسيؤكد الفريق استلام التحويل قبل التجهيز.</> : 'سيؤكد فريق المتجر بيانات تحويل CliQ واستلامه قبل تجهيز الطلب.'}</p>}
                </div>

                <div className="sm:col-span-2 rounded-3xl border border-emerald-200 bg-emerald-50 p-4">
                  <label className="flex cursor-pointer items-start gap-3"><input type="checkbox" checked={saveCustomerDetails} onChange={(event) => { const enabled = event.target.checked; setSaveCustomerDetails(enabled); if (!enabled) clearSavedGuestCustomer(window.localStorage); }} className="mt-1 h-4 w-4 accent-emerald-600" /><span><span className="flex items-center gap-1.5 text-xs font-black text-emerald-950"><Save className="h-4 w-4" />حفظ بياناتي على هذا الجهاز</span><span className="mt-1 block text-[10px] font-bold leading-5 text-emerald-800/80">اختياري لتعبئة الاسم والهاتف والعنوان تلقائيًا في الطلب القادم.</span><span className="mt-1 block text-[10px] font-bold leading-5 text-emerald-800/80">لا تستخدم هذا الخيار على جهاز مشترك.</span></span></label>
                  {readSavedGuestCustomer(window.localStorage) && <button type="button" onClick={() => { clearSavedGuestCustomer(window.localStorage); setSaveCustomerDetails(false); setForm(EMPTY_GUEST_CHECKOUT_FORM); }} className="mt-3 inline-flex items-center gap-1.5 text-[10px] font-black text-rose-600"><Trash2 className="h-3.5 w-3.5" />مسح البيانات المحفوظة</button>}
                  <button type="button" onClick={onOpenPrivacyPolicy} className="mt-3 block text-[10px] font-black text-blue-700 underline-offset-4 hover:underline">كيف نستخدم ونحمي بياناتك؟ اقرأ سياسة الخصوصية</button>
                </div>

              </div>

              {submitError && (
                <div
                  role="alert"
                  className="mt-5 flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 p-3 text-[11px] font-bold leading-5 text-rose-700"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span className="whitespace-pre-line">{checkoutErrorMessage(submitError, pendingAttempt !== null)}</span>
                </div>
              )}
            </div>

            <footer className="border-t border-slate-100 bg-slate-50 p-5 sm:px-7">
              <div className="mb-4 flex items-end justify-between gap-3">
                <div className="flex items-center gap-2 text-[10px] font-bold text-slate-500">
                  <PackageCheck className="h-4 w-4 text-emerald-600" />
                  {paymentMethod === 'cliq' ? 'الدفع عبر CliQ ويُراجع مع الإدارة' : 'الدفع كاش عند الاستلام'}
                </div>
                <div className="text-left">
                  {activePromotionQuote && (
                    <p className="text-[10px] font-bold text-slate-400 line-through">
                      {formatJod(subtotal)}
                    </p>
                  )}
                  {activePromotionQuote && (
                    <p className="text-[10px] font-black text-emerald-600">
                      خصم -
                      {formatJod(
                        activePromotionQuote.discountInMinorUnits
                      )}
                    </p>
                  )}
                  <strong className="text-lg font-black text-slate-950">
                    {formatJod(checkoutTotal)}
                  </strong>
                </div>
              </div>
              <button
                type="submit"
                disabled={
                  isSubmitting ||
                  isApplyingPromotion ||
                  items.length === 0
                  || !storefrontSettings.ordersEnabled
                  || subtotal < storefrontSettings.minimumOrderInMinorUnits
                }
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-blue-700 px-5 py-4 text-sm font-black text-white shadow-lg shadow-blue-900/20 transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:shadow-none"
              >
                {isSubmitting ? (
                  <>
                    <LoaderCircle className="h-5 w-5 animate-spin" />
                    جارٍ تسجيل الطلب مرة واحدة...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-5 w-5" />
                    مراجعة الطلب قبل الإرسال
                  </>
                )}
              </button>
            </footer>
          </form>
        )}
      </section>
    </div>
  );
}
