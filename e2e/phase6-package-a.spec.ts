import {test, expect} from './isolated-test';

// UI presentation only. Financial truth is proven separately by the real 001-130/131 RPC runner.
const report = {
  success: true, generatedAt: '2026-10-06T08:00:00Z',
  period: {dateFrom: '2026-10-06', dateTo: '2026-10-06', branchId: 'phase6-branch', branchName: 'فرع الاختبار'},
  sales: {grossSalesInMinorUnits: 11000, returnEntitlementInMinorUnits: 5000,
    netSalesInMinorUnits: 6000, refundsInMinorUnits: 1000, debtReductionInMinorUnits: 4000,
    replacementCostInMinorUnits: 2333, restockRecoveryInMinorUnits: 2000,
    aftercareAdjustedMarginInMinorUnits: -333, cogsInMinorUnits: 6000,
    grossProfitInMinorUnits: 4000, netProfitInMinorUnits: -333,
    collectedInMinorUnits: 6000, outstandingInMinorUnits: 1000, discountInMinorUnits: 0},
  cashFlow: {cashCollectedInMinorUnits: 0, cliqCollectedInMinorUnits: 6000,
    cashRefundedInMinorUnits: 1000, cliqRefundedInMinorUnits: 0,
    cashNetFlowInMinorUnits: -1000, cliqNetFlowInMinorUnits: 6000},
  balances: {customerDueInMinorUnits: 1000}, expenses: {totalInMinorUnits: 0}, inventory: {}, purchases: {}, inventoryMovements: {},
};
const debtOrder = {id: 'debt-order', order_number: 'P6-001', customer_name: 'عميل الاختبار',
  total_in_minor_units: 11000, amount_paid_in_minor_units: 6000, amount_due_in_minor_units: 1000};

test('التقرير يحذر من أدلة فاشلة أو متقادمة دون تغيير أرقام التقرير', async ({page}) => {
  await page.route('**/rest/v1/rpc/get_operational_business_report', route => route.fulfill({json: report}));
  let status='healthy', checkedAt=new Date().toISOString();
  await page.route('**/rest/v1/rpc/get_aftercare_integrity_status', route => route.fulfill({json: {status,checkedAt}}));
  await page.goto('/e2e/phase6-package-a-harness.html');
  await expect(page.locator('main')).toBeVisible();
  await expect(page.getByTestId('aftercare-integrity-warning')).toHaveCount(0);
  status='critical';
  await page.reload();
  await expect(page.getByTestId('aftercare-integrity-warning')).toContainText('لم ينجح');
  // The warning must leave the plain summary (owner design A, 2026-11-20) intact.
  await expect(page.getByTestId('report-plain-net-sales').getByText('صافي المبيعات', {exact:true})).toBeVisible();
  status='healthy';checkedAt=new Date(Date.now()-25*60*60*1000).toISOString();
  await page.reload();
  await expect(page.getByTestId('aftercare-integrity-warning')).toContainText('24 ساعة');
});

test('التقرير بسيط، والتكلفة في تفاصيل؛ الدقة ثلاثية والربح السالب محفوظ', async ({page}) => {
  await page.route('**/rest/v1/rpc/get_operational_business_report', route => route.fulfill({json: report}));
  await page.goto('/e2e/phase6-package-a-harness.html');
  const main = page.locator('main');
  // Owner design A: profit first, four plain numbers and how the profit was made; the accountant cards fold away.
  const signed = (-0.333).toLocaleString('en-US', {minimumFractionDigits: 3, maximumFractionDigits: 3});
  await expect(page.getByTestId('report-plain-net-profit')).toContainText(signed);
  for (const key of ['net-sales', 'customers', 'cash', 'cliq']) await expect(page.getByTestId('report-plain-' + key)).toBeVisible();
  await expect(page.getByTestId('report-profit-step-profit')).toContainText(signed);
  const details = page.getByTestId('report-details');
  await expect(details).not.toHaveAttribute('open', '');
  const cards = details.locator(':scope > section').first().locator(':scope > article');
  await expect(cards).toHaveCount(9);
  await expect(cards.first()).not.toBeVisible();
  await expect(main.getByText('تكلفة الاستبدال', {exact: true})).not.toBeVisible();
  await details.locator('summary').click();
  for (const label of ['المبيعات', 'المرتجعات', 'صافي المبيعات', 'المقبوض — كاش', 'المقبوض — CliQ', 'المبالغ المُعادة', 'الذمم', 'المصاريف', 'الربح']) {
    await expect(cards.getByText(label, {exact: true})).toBeVisible();
  }
  await expect(cards.filter({has: page.getByText('الربح', {exact: true})})).toContainText(signed);
  await expect(main.getByText('تكلفة الاستبدال', {exact: true})).toBeVisible();
  await expect(main.getByText('تكلفة البضاعة المرتجعة إلى المخزون', {exact: true})).toBeVisible();
  await expect(main.getByText('ذمم الموردين', {exact: true})).toBeVisible();
});

test('التلف في المحل ظاهر منفصلاً عن إعادة التصنيف وصافي الربح يبقى 2.200', async ({page}) => {
  const reason = (code:string, amount:number, included:number) => ({
    code, count:1, quantity:1, amountInMinorUnits:amount, alreadyIncludedInMinorUnits:included,
    grossInMinorUnits:Math.max(amount,0), recoveredInMinorUnits:Math.max(-amount,0),
  });
  const damageLosses = {contractVersion:215, grossInMinorUnits:1637, recoveredInMinorUnits:873,
    totalInMinorUnits:764, alreadyIncludedInMinorUnits:873, additionalInMinorUnits:-109, reasons:[
      reason('shop_breakage',764,0), reason('customer_return_final',873,873),
      reason('customer_return_supplier_hold',-873,0),
    ]};
  const auditedReport = {...report, sales:{...report.sales, grossSalesInMinorUnits:10000,
    netSalesInMinorUnits:6182, returnEntitlementInMinorUnits:3818, cogsInMinorUnits:8000,
    grossProfitInMinorUnits:2000, replacementCostInMinorUnits:0, restockRecoveryInMinorUnits:4909,
    aftercareAdjustedMarginInMinorUnits:3091, netProfitInMinorUnits:2200, damageLosses},
    expenses:{totalInMinorUnits:1000},
  };
  await page.route('**/rest/v1/rpc/get_operational_business_report', route => route.fulfill({json:auditedReport}));
  await page.goto('/e2e/phase6-package-a-harness.html');
  const expected = [
    ['restock','+ تكلفة البضاعة المرتجعة إلى المخزون','4.909'],
    ['shop-breakage','− تلف في المحل','0.764'],
    ['supplier-hold','+ إعادة تصنيف بضاعة معيبة لدى المورد','0.873'],
  ];
  for (const [key,label,amount] of expected) {
    const row = page.getByTestId('report-profit-step-' + key);
    await expect(row.locator('dt')).toHaveText(label);
    await expect(row.locator('dd')).toContainText(amount);
  }
  await expect(page.getByTestId('report-profit-step-adjustments')).toHaveCount(0);
  await expect(page.getByTestId('report-profit-step-profit')).toContainText('2.200');
  const card = page.getByTestId('report-damage-plain');
  await expect(card.locator('p').first()).toContainText('تلف في المحل: 0.764');
  await expect(card.locator('p').nth(1)).toContainText('صافي تسويات التلف بعد الاسترداد وإعادة التصنيف');
  await expect(card.locator('p').nth(1)).toContainText('0.109');
  await expect(card).not.toContainText('زاد الربح');
});

test('لا يعرض التقرير القديم الناقص كأرقام صحيحة', async ({page}) => {
  await page.route('**/rest/v1/rpc/get_operational_business_report', route => route.fulfill({json: {...report, cashFlow: undefined}}));
  await page.goto('/e2e/phase6-package-a-harness.html');
  await expect(page.getByText(/بيانات التقرير غير مكتملة/)).toBeVisible();
  await expect(page.locator('main')).toHaveCount(0);
});

test('سند القبض Cash/CliQ فقط ومرجع CliQ اختياري يُرسل «بدون مرجع»؛ البحث الخالي ليس ذممًا صفرًا', async ({page}) => {
  let submitted = 0;
  await page.route('**/rest/v1/rpc/record_customer_order_payment_once', route => { submitted++; return route.fulfill({json: {success: true}}); });
  await page.route('**/rest/v1/rpc/get_customer_outstanding_orders_page', route => {
    const search = route.request().postDataJSON().p_search;
    return route.fulfill({json: {orders: search ? [] : [debtOrder], total_count: search ? 0 : 1}});
  });
  await page.goto('/e2e/phase6-package-a-harness.html?kind=payments');
  const method = page.locator('select').nth(1);
  await expect(method.locator('option')).toHaveCount(2);
  expect(await method.locator('option').evaluateAll(options => options.map(o => (o as HTMLOptionElement).value))).toEqual(['cash', 'cliq']);
  await method.selectOption('cliq');
  await expect(page.getByPlaceholder('رقم مرجع CliQ')).not.toHaveAttribute('required', '');
  await expect(page.getByText('رقم مرجع CliQ (اختياري)', {exact: true})).toBeVisible();
  expect(submitted).toBe(0);
  await page.getByPlaceholder('ابحث برقم الطلب أو العميل أو الهاتف').fill('غير موجود');
  await expect(page.getByText('لا توجد نتائج لهذا البحث', {exact: true})).toBeVisible();
  await expect(page.getByText('لا توجد ذمم مستحقة', {exact: true})).not.toBeVisible();
  await page.getByRole('button', {name: 'مسح البحث'}).click();
  await expect(method).toBeVisible();
});

test('customer order receipt double submit reaches the existing writer once', async ({page}) => {
  const sent:unknown[]=[];
  let release!:()=>void;
  const held=new Promise<void>(resolve=>{release=resolve;});
  await page.route('**/rest/v1/rpc/record_customer_order_payment_once',async route=>{
    sent.push(route.request().postDataJSON());await held;
    await route.fulfill({status:400,json:{message:'TEST_PAYMENT_REJECTED',code:'P0001'}});
  });
  await page.route('**/rest/v1/rpc/get_customer_outstanding_orders_page',route=>route.fulfill({json:{orders:[debtOrder],total_count:1}}));
  await page.goto('/e2e/phase6-package-a-harness.html?kind=payments');
  const save=page.getByRole('button',{name:'حفظ سند القبض وتحديث الذمة'});
  await expect(save).toBeEnabled();
  await save.evaluate((button:HTMLButtonElement)=>{button.click();button.click();});
  await expect.poll(()=>sent.length).toBeGreaterThanOrEqual(1);
  release();
  await expect(save).toBeEnabled();
  expect(sent).toHaveLength(1);
});

test('حالة المنتجات لا تدّعي التحديث قبل انتهاء القراءة', async ({page}) => {
  let release!: () => void;
  const held = new Promise<void>(resolve => {release = resolve;});
  await page.route('**/rest/v1/rpc/get_admin_product_page', async route => {
    await held;
    await route.fulfill({json: {products: [], total_count: 0, page: 1, page_size: 24, metrics: {}}});
  });
  await page.goto('/e2e/phase6-package-a-harness.html?kind=products');
  await expect(page.getByText('جاري تحديث المنتجات…', {exact: true})).toBeVisible();
  await expect(page.getByText('محدّث الآن', {exact: true})).not.toBeVisible();
  release();
  await expect(page.getByText('محدّث الآن', {exact: true})).toBeVisible();
});

test('تفصيل الإغلاق يعرض كميات مختلطة دون نسبة مال المرتجع كله للتلف', async ({page}) => {
  await page.route('**/rest/v1/rpc/get_cash_shift_closing_report', route => route.fulfill({json: {
    success: true, shift: {shiftNumber: 'P6-SHIFT', status: 'open'},
    sales: {}, collections: {}, outflows: {cashRefundsInMinorUnits: 1000}, reconciliation: {},
    returnBreakdown: [{refundMethod: 'cash', stockDisposition: 'damaged', count: 1, amountInMinorUnits: 1000}],
    returnQuantityBreakdown: [{eventId: 'event', productId: 'product', productName: 'المكوّن المختلط',
      sellableQuantity: 1, defectQuantity: 2, customerDamageQuantity: 3}],
  }}));
  await page.goto('/e2e/phase6-package-a-harness.html?kind=closing');
  await expect(page.getByText('تفصيل كميات المرتجعات', {exact: true})).toBeVisible();
  await expect(page.getByText('قابل للبيع: 1 · عيب/غير قابل للبيع: 2 · ضرر عميل: 3', {exact: true})).toBeVisible();
  // Event-level refund money stays visible next to the quantity detail.
  await expect(page.getByText('كاش • تالفة (1)', {exact: true})).toBeVisible();
  await expect(page.getByText(/المبلغ المسترد محسوب لكل مرتجع/)).toBeVisible();
});
