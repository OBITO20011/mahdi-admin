import React, { useRef, useState } from 'react';
import { AlertTriangle, Banknote, Smartphone } from 'lucide-react';
import {
  useAppStoreActions,
  useAppStoreSelector,
} from '../../stores/useAppStore';
import {FormFields, UiButton, formatUiTime} from '../../components/ui';
import { useDrawerShortfallConfirm } from '../../hooks/useDrawerShortfallConfirm';
import {cliqReferenceForServer} from '../../utils/cliqReference';

interface ExpenseFormModalProps {
  onClose: () => void;
}

const EXPENSE_CATEGORIES = [
  'إيجار',
  'كهرباء وماء',
  'رواتب ومكافآت',
  'تسويق وإعلانات',
  'صيانة',
  'نقل ومحروقات',
  'مصروفات أخرى',
];

export const ExpenseFormModal: React.FC<ExpenseFormModalProps> = ({
  onClose,
}) => {
  const currentShift = useAppStoreSelector((state) => state.currentShift);
  const drawer = useDrawerShortfallConfirm();
  const expenses = useAppStoreSelector((state) => state.expenses);
  const { addExpense, refreshExpenseShiftCenterFromSupabase, setActiveTab } = useAppStoreActions();
  const [category, setCategory] = useState('');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'cliq'>('cash');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const savingRef = useRef(false);
  // A lost response may hide a saved expense; the operator checks before a new write.
  const [isChecking, setIsChecking] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState<'unread' | 'read' | null>(null);

  const numericAmount = Number(amount);
  const isValid =
    Boolean(currentShift) &&
    EXPENSE_CATEGORIES.includes(category) &&
    Number.isFinite(numericAmount) &&
    numericAmount > 0 &&
    description.trim().length >= 2;

  if (!currentShift) {
    return (
      <FormFields className="space-y-4 text-center text-xs nw-batch4-fields">
        <div className="rounded-2xl border border-nw-border bg-nw-warn-bg p-5">
          <AlertTriangle className="mx-auto mb-2 h-8 w-8 text-nw-warn" />
          <h3 className="font-black text-nw-warn">افتح وردية الصندوق أولًا</h3>
          <p className="mt-1 leading-5 text-nw-muted">
            كل مصروف يجب أن يرتبط بالوردية المفتوحة حتى تبقى حركة الكاش وCliQ
            قابلة للمراجعة.
          </p>
        </div>
        <UiButton variant="primary"
          type="button"
          onClick={() => {
            onClose();
            setActiveTab('shifts');
          }}
          className="w-full text-xs"
        >
          الانتقال إلى الورديات
        </UiButton>
      </FormFields>
    );
  }

  const latestExpenses = expenses
    .filter((expense) => expense.shiftId === currentShift.id && !expense.isReversed)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, 5);

  const readLatestExpenses = async () => {
    try {
      await refreshExpenseShiftCenterFromSupabase();
      setUnconfirmed('read');
    } catch {
      setUnconfirmed('unread');
    }
  };

  const handleRecheck = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setIsChecking(true);
    try {
      await readLatestExpenses();
    } finally {
      savingRef.current = false;
      setIsChecking(false);
    }
  };

  const handleSubmit = async () => {
    if (!isValid || isSaving || savingRef.current) return;
    if (!drawer.confirmCash(numericAmount, paymentMethod === 'cash', currentShift.branchId)) return;
    savingRef.current = true;
    setIsSaving(true);
    try {
      const result = await addExpense(
        category,
        numericAmount,
        description.trim(),
        paymentMethod,
        cliqReferenceForServer(paymentMethod, referenceNumber) ?? ''
      );

      if (result === 'unknown') await readLatestExpenses();
      else {
        setUnconfirmed(null);
        if (result) onClose();
      }

    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  return (
    <FormFields aria-busy={isSaving} className="nw-batch4-fields space-y-4 text-sm text-nw-text">
      <div className="rounded-xl border border-nw-border bg-nw-ok-bg px-3 py-2 text-nw-ok">
        سيرتبط المصروف بالوردية <b>{currentShift.shiftNumber}</b> تلقائيًا.
      </div>

      <div>
        <label htmlFor="expense-category" className="mb-1 block font-bold text-nw-muted">فئة المصروف</label>
        <select
          id="expense-category"
          value={category}
          onChange={(event) => setCategory(event.target.value)}
          required
          aria-describedby={category === '' ? 'expense-category-help' : undefined}
          className="w-full rounded-xl border border-nw-border bg-nw-surface-2 p-2.5 text-nw-text"
        >
          <option value="">اختر الفئة</option>
          {EXPENSE_CATEGORIES.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
        {category === '' && <p id="expense-category-help" className="mt-1 text-xs text-nw-muted">اختر فئة المصروف قبل التسجيل.</p>}
      </div>

      <div>
        <label htmlFor="expense-amount" className="mb-1 block font-bold text-nw-muted">المبلغ (د.أ) *</label>
        <input inputMode="decimal" enterKeyHint="next"
          id="expense-amount"
          type="number"
          min="0.001"
          step="0.001"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          placeholder="0.000"
          className="w-full rounded-xl border border-nw-border bg-nw-surface-2 p-2.5 font-bold text-nw-warn"
        />
      </div>

      <div>
        <label className="mb-1 block font-bold text-nw-muted">طريقة الدفع *</label>
        <div className="grid grid-cols-2 gap-2">
          {([
            ['cash', 'كاش', Banknote],
            ['cliq', 'CliQ', Smartphone],
          ] as const).map(([value, label, Icon]) => (
            <UiButton variant="plain"
              aria-pressed={paymentMethod === value}
              key={value}
              type="button"
              onClick={() => setPaymentMethod(value)}
              className={`flex items-center justify-center gap-2 rounded-xl border p-2.5 font-black transition ${
                paymentMethod === value
                  ? 'border-nw-border bg-nw-ok-bg text-nw-ok'
                  : 'border-nw-border bg-nw-surface-2 text-nw-muted'
              }`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </UiButton>
          ))}
        </div>
      </div>

      {paymentMethod === 'cliq' && (
        <div>
          <label htmlFor="expense-reference" className="mb-1 block font-bold text-nw-muted">
            رقم مرجع CliQ (اختياري)
          </label>
          <input
            id="expense-reference"
            type="text"
            value={referenceNumber}
            onChange={(event) => setReferenceNumber(event.target.value)}
            placeholder="رقم الحركة أو المرجع"
            className="w-full rounded-xl border border-nw-border bg-nw-surface-2 p-2.5 text-nw-text"
          />
        </div>
      )}

      <div>
        <label htmlFor="expense-description" className="mb-1 block font-bold text-nw-muted">البيان / الوصف *</label>
        <input
          id="expense-description"
          type="text"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="مثال: فاتورة كهرباء الفرع"
          className="w-full rounded-xl border border-nw-border bg-nw-surface-2 p-2.5 text-nw-text"
        />
      </div>

      {unconfirmed && <section role="alert" data-testid="expense-unconfirmed" className="space-y-2 rounded-xl border border-nw-border bg-nw-warn-bg p-3 text-nw-text">
        <p className="m-0 font-bold text-nw-warn">انقطع الاتصال ولم نتأكد من تسجيل المصروف.</p>
        {unconfirmed === 'unread' ? <p className="m-0">تعذر تحميل المصروفات المسجلة. تحقق من الاتصال ثم أعد التحقق قبل التسجيل مجدداً.</p> : <>
          <p className="m-0">آخر المصروفات المسجلة في هذه الوردية:</p>
          <ul className="m-0 list-none space-y-1 p-0">
            {latestExpenses.length === 0 && <li>لا توجد مصروفات مسجلة.</li>}
            {latestExpenses.map((expense) => <li key={expense.id}>
              {expense.category} · {expense.amount.toFixed(3)} د.أ · {expense.description} · <bdi dir="ltr">{formatUiTime(expense.createdAt)}</bdi>
            </li>)}
          </ul>
          <p className="m-0">إذا كان المصروف في القائمة فأغلق النافذة. إذا لم يكن فيها فسجّله من جديد.</p>
        </>}
        <div className="flex flex-wrap gap-2">
          <UiButton type="button" disabled={isSaving || isChecking} onClick={() => void handleRecheck()}>إعادة التحقق</UiButton>
          <UiButton type="button" disabled={isSaving || isChecking} onClick={onClose}>المصروف مسجّل، إغلاق</UiButton>
        </div>
      </section>}
      {drawer.warningNode}
      <UiButton variant="accent"
        type="button"
        disabled={!isValid || isSaving || isChecking || unconfirmed === 'unread'}
        onClick={() => void handleSubmit()}
        className="sticky bottom-0 z-10 w-full text-sm shadow-lg"
      >
        {isSaving ? 'جاري تسجيل المصروف...' : unconfirmed ? 'غير مسجّل، سجّله الآن' : 'اعتماد وتسجيل المصروف'}
      </UiButton>
    </FormFields>
  );
};
