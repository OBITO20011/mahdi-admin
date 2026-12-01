import type {DamageLosses, OperationalBusinessReport} from '../types/reports';

export const RESTOCK_RECOVERY_LABEL = 'تكلفة البضاعة المرتجعة إلى المخزون';

export const SHOP_BREAKAGE_LABEL = 'تلف في المحل';
export const SUPPLIER_HOLD_LABEL = 'إعادة تصنيف بضاعة معيبة لدى المورد';

export interface ReportProfitStep {
  key: 'gross' | 'returns' | 'cost' | 'restock' | 'replacement' | 'shop-breakage' | 'supplier-hold' | 'damage' | 'adjustments' | 'expenses' | 'profit';
  label: string;
  amount: number;
  sign: '+' | '−' | '=';
}

const fils = (value: number) => Math.round(value * 1000);

/** Signed display effects in fils. Costs already included by the report cannot be counted twice. */
export function damageProfitEffects(losses?: DamageLosses) {
  const additional = fils(losses?.additional ?? 0);
  const total = additional === 0 ? 0 : -additional;
  const effects = (losses?.reasons ?? []).map(row => ({
    code: row.code,
    amount: fils(row.alreadyIncluded) - fils(row.amount),
  }));
  const splitIsProven = effects.every(row => Number.isSafeInteger(row.amount))
    && effects.reduce((sum, row) => sum + row.amount, 0) === total;
  if (!splitIsProven) return {total, shopBreakage: 0, supplierHold: 0, other: total};

  const forReason = (code: string) => effects.reduce((sum, row) => sum + (row.code === code ? row.amount : 0), 0);
  const shopBreakage = forReason('shop_breakage');
  const supplierHold = forReason('customer_return_supplier_hold');
  return {total, shopBreakage, supplierHold, other: total - shopBreakage - supplierHold};
}

type ProfitInputs = Pick<OperationalBusinessReport['sales'],
  'grossSales' | 'returnEntitlement' | 'cogs' | 'restockRecovery' | 'replacementCost' | 'damageLosses' | 'netProfit'>;

export function reportProfitSteps(sales: ProfitInputs, expensesTotal: number): ReportProfitStep[] | null {
  const damage = damageProfitEffects(sales.damageLosses);
  const values = [sales.grossSales, sales.returnEntitlement, sales.cogs,
    sales.restockRecovery, sales.replacementCost, expensesTotal, sales.netProfit];
  if (!values.every(Number.isFinite) || !Number.isSafeInteger(damage.total)) return null;

  // Display the server's components and reconcile any unexplained remainder to its published profit.
  const [gross, returns, cost, restock, replacement, expenses, profit] = values.map(fils);
  const adjustments = profit - (gross - returns - cost + restock - replacement + damage.total - expenses);
  const steps: ReportProfitStep[] = [
    {key:'gross', label:'إجمالي المبيعات', amount:sales.grossSales, sign:'+'},
    {key:'returns', label:'المرتجعات', amount:sales.returnEntitlement, sign:'−'},
    {key:'cost', label:'تكلفة البضاعة المباعة', amount:sales.cogs, sign:'−'},
  ];

  const addEffect = (key: ReportProfitStep['key'], label: string, effect: number) => {
    if (effect !== 0) steps.push({key, label, amount:Math.abs(effect) / 1000, sign:effect > 0 ? '+' : '−'});
  };
  addEffect('restock', RESTOCK_RECOVERY_LABEL, restock);
  addEffect('replacement', 'تكلفة الاستبدال', -replacement);
  addEffect('shop-breakage', SHOP_BREAKAGE_LABEL, damage.shopBreakage);
  addEffect('supplier-hold', SUPPLIER_HOLD_LABEL, damage.supplierHold);
  addEffect('damage', damage.shopBreakage || damage.supplierHold ? 'تسويات التلف الأخرى' : 'صافي تسويات التلف', damage.other);
  addEffect('adjustments', 'تسويات أخرى (صافي)', adjustments);
  steps.push(
    {key:'expenses', label:'المصاريف', amount:expensesTotal, sign:'−'},
    {key:'profit', label:'صافي الربح', amount:sales.netProfit, sign:'='},
  );
  return steps;
}
