import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {reportProfitSteps} from '../src/utils/reportProfitSteps';
import {RECENT_RETURNED_ORDERS_LIMIT,matchesReturnedOrderSearch} from '../src/utils/returnedOrdersSearch';

const source=(path:string)=>readFileSync(new URL(`../${path}`,import.meta.url),'utf8').replaceAll('\r\n','\n');
const fils=(value:number)=>Math.round(value*1000);
const signed=(step:{amount:number;sign:string})=>step.sign==='+'||step.sign==='='?fils(step.amount):-fils(step.amount);

test('review A: the profit explanation displays recovery, replacement and the signed damage effect separately', () => {
  const sales={grossSales:10,returnEntitlement:1,cogs:4,restockRecovery:1.636,replacementCost:0.5,netProfit:4.536,
    damageLosses:{total:0.6,additional:0.6,alreadyIncluded:0,reasons:[]}};
  const steps=reportProfitSteps(sales,1)!;
  assert.deepEqual(steps.slice(2,6),[
    {key:'cost',label:'تكلفة البضاعة المباعة',amount:4,sign:'−'},
    {key:'restock',label:'تكلفة البضاعة المرتجعة إلى المخزون',amount:1.636,sign:'+'},
    {key:'replacement',label:'تكلفة الاستبدال',amount:0.5,sign:'−'},
    {key:'damage',label:'أثر التلف على الربح',amount:0.6,sign:'−'},
  ]);
  assert.ok(!steps.some(step=>step.key==='adjustments'));
  const reverse=reportProfitSteps({...sales,netProfit:5.737,damageLosses:{...sales.damageLosses,additional:-0.6}},1)!;
  assert.deepEqual(reverse.find(step=>step.key==='damage'),{key:'damage',label:'أثر التلف على الربح',amount:0.6,sign:'+'});
  assert.deepEqual(reverse.find(step=>step.key==='adjustments'),{key:'adjustments',label:'تسويات أخرى (صافي)',amount:0.001,sign:'+'});
  for(const rows of [steps,reverse]){
    assert.equal(rows.slice(0,-1).reduce((sum,step)=>sum+signed(step),0),fils(rows.at(-1)!.amount));
  }

  const view=source('src/features/reports/ReportsCenterView.tsx');
  assert.match(view,/reportProfitSteps\(report\.sales, report\.expenses\.total\)/);
  assert.match(view,/RESTOCK_RECOVERY_LABEL\} value=\{money\(report\.sales\.restockRecovery\)\}/);
  assert.match(view,/window\.print\(\)/);
  assert.doesNotMatch(source('src/features/shifts/ShiftClosingReportModal.tsx'),/التلف والاستبدال|استرجاع التكلفة/u);
});

test('review B: shift profit is labelled as the whole day and re-read with the shift report', () => {
  const summary=source('src/features/shifts/ShiftOwnerSummary.tsx');
  assert.match(summary,/ربح يوم الوردية/);
  assert.doesNotMatch(summary,/>ربح الوردية</);
  assert.match(summary,/وليس هذه الوردية وحدها/);
  assert.match(summary,/أكثر الأصناف ربحاً في يوم الوردية/);
  assert.match(summary,/\},\[shift\.id,shift\.branchId,days\.from,days\.to,report\.generatedAt\]\);/);
});

test('review C + E: sales history net box states it ignores filters, in general Arabic', () => {
  const line=source('src/features/salesHistory/SalesReturnsLine.tsx');
  assert.match(line,/ولا تتأثر بالفلاتر أو البحث/);
  assert.match(line,/filtered\?'font-bold text-nw-warn':'text-nw-muted'/);
  for(const colloquial of ['انعمل','بهالأيام','حسب تقرير نفس الأيام'])assert.ok(!line.includes(colloquial),colloquial);
  const history=source('src/features/salesHistory/SalesHistoryView.tsx');
  assert.match(history,/filtered=\{method!=='all'\|\|source!=='all'\|\|customer\.trim\(\)!==''\|\|number\.trim\(\)!==''\}/);
});

test('review D: returned tab states its latest-30 limit and follows the search', () => {
  const row={orderNumber:'NW-2026-0042',customerName:'محمد أحمد'};
  assert.equal(matchesReturnedOrderSearch(row,''),true);
  assert.equal(matchesReturnedOrderSearch(row,'  nw-2026-0042 '),true);
  assert.equal(matchesReturnedOrderSearch(row,'أحمد'),true);
  assert.equal(matchesReturnedOrderSearch(row,'0099'),false);
  const badge=source('src/features/orders/OrderReturnBadge.tsx');
  assert.match(badge,/تعرض آخر \{RECENT_RETURNED_ORDERS_LIMIT\} فاتورة فقط/);
  assert.match(badge,/للفاتورة الأقدم ابحث برقمها في «كل الطلبات»/);
  assert.match(badge,/rows\.filter\(\(row\) => matchesReturnedOrderSearch\(row, searchQuery\)\)/);
  assert.match(badge,/fetchRecentReturnedOrders\(RECENT_RETURNED_ORDERS_LIMIT\)/);
  // The screen's stated limit is the service default; the read itself is unchanged.
  assert.equal(RECENT_RETURNED_ORDERS_LIMIT,30);
  assert.match(source('src/services/supabase/orderReturnStates.service.ts'),/fetchRecentReturnedOrders\(limit = 30\)/);
  assert.match(source('src/features/orders/OrdersCenterView.tsx'),/<ReturnedAfterSaleOrders onOpen=\{openOrderDetails\} refreshKey=\{listLoadVersion\} searchQuery=\{debouncedSearchQuery\} \/>/);
});
