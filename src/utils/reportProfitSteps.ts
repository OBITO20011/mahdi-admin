import type {OperationalBusinessReport} from '../types/reports';

export const RESTOCK_RECOVERY_LABEL = 'تكلفة البضاعة المرتجعة إلى المخزون';

export interface ReportProfitStep {
  key: 'gross' | 'returns' | 'cost' | 'restock' | 'replacement' | 'damage' | 'adjustments' | 'expenses' | 'profit';
  label: string;
  amount: number;
  sign: '+' | '−' | '=';
}

const fils = (value: number) => Math.round(value * 1000);

type ProfitInputs = Pick<OperationalBusinessReport['sales'],
  'grossSales' | 'returnEntitlement' | 'cogs' | 'restockRecovery' | 'replacementCost' | 'damageLosses' | 'netProfit'>;

export function reportProfitSteps(sales: ProfitInputs, expensesTotal: number): ReportProfitStep[] | null {
  const damage = sales.damageLosses?.additional ?? 0;
  const values = [sales.grossSales, sales.returnEntitlement, sales.cogs,
    sales.restockRecovery, sales.replacementCost, damage, expensesTotal, sales.netProfit];
  if (!values.every(Number.isFinite)) return null;

  // Display the server's components and reconcile any unexplained remainder to its published profit.
  const [gross, returns, cost, restock, replacement, damageCost, expenses, profit] = values.map(fils);
  const adjustments = profit - (gross - returns - cost + restock - replacement - damageCost - expenses);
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
  addEffect('damage', 'أثر التلف على الربح', -damageCost);
  addEffect('adjustments', 'تسويات أخرى (صافي)', adjustments);
  steps.push(
    {key:'expenses', label:'المصاريف', amount:expensesTotal, sign:'−'},
    {key:'profit', label:'صافي الربح', amount:sales.netProfit, sign:'='},
  );
  return steps;
}
