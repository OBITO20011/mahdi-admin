import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from './isolated-test';
import { inventoryProducts } from './package-f-inventory.fixture';

const adminBaseUrl =
  process.env.ADMIN_BASE_URL ?? 'http://127.0.0.1:4173';

test('phone purchase sections remain visible without horizontal scrolling', async ({page}) => {
  await page.setViewportSize({width:360,height:740});
  await page.goto(`${adminBaseUrl}/e2e/package-f-purchasing-harness.html?view=purchases&theme=light`);
  const tabs=page.locator('.nw-purchase-sections');
  await expect(tabs.getByRole('button')).toHaveCount(5);
  expect(await tabs.evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBe(true);
  await tabs.getByRole('button',{name:/تقارير المشتريات/}).click();
  await expect(tabs.getByRole('button',{pressed:true})).toHaveText(/تقارير المشتريات/);
  await expectNoOverflow(page);
});

test('phone quantity shortcuts respect parcel capacity and manual shortages', async ({page}) => {
  await page.setViewportSize({width:360,height:740});
  await page.goto(`${adminBaseUrl}/e2e/package-f-pos-harness.html?theme=light`);
  await page.getByRole('button',{name:'تركيب طرد: طرد شيبس مشكّل'}).click();
  const dialog=page.getByRole('dialog');
  const qty=dialog.getByRole('spinbutton',{name:'كمية عينة'});
  const plus=dialog.getByRole('button',{name:'زيادة كمية عينة'});
  const add=dialog.getByRole('button',{name:'إضافة الطرد المكتمل'});
  await plus.click();
  await expect(qty).toHaveValue('1');
  await expect(dialog.getByText('المتبقي للطرد: 29')).toBeVisible();
  await dialog.getByRole('spinbutton',{name:'كمية شطة'}).fill('29');
  await expect(plus).toBeDisabled();
  await expect(add).toBeEnabled();
  await dialog.getByRole('button',{name:'إنقاص كمية عينة'}).click();
  await expect(add).toBeDisabled();
  await qty.fill('49');
  await expect(dialog.getByText(/المتاح من عينة 48 فقط/)).toBeVisible();
  await expect(add).toBeDisabled();
  await expectNoOverflow(page);
});

test('phone count needs an actual observation and distinguishes zero from blank', async ({page}) => {
  await page.setViewportSize({width:360,height:740});
  await page.route('**/rest/v1/rpc/search_admin_products',route=>route.fulfill({json:[inventoryProducts[0]]}));
  await page.goto(`${adminBaseUrl}/e2e/package-f-navigation206-harness.html?theme=light`);
  await page.evaluate(async()=>{
    // @ts-expect-error Isolated Vite module.
    const {storeEngine}=await import('/src/stores/useAppStore.ts');
    storeEngine.openModal('stock_count');
  });
  const dialog=page.getByRole('dialog').first();
  const count=dialog.getByRole('spinbutton',{name:/الجرد الفعلي/});
  const submit=dialog.getByRole('button',{name:'اعتماد وتسوية الجرد'});
  await expect(count).toBeEnabled();
  await expect(count).toHaveValue('');
  await expect(submit).toBeDisabled();
  await expect(dialog.getByText(/بانتظار العدّ/)).toBeVisible();
  await count.fill('0');
  await expect(dialog.getByText(/نقص في الجرد المخزني \(-100/)).toBeVisible();
  await expect(submit).toBeEnabled();
  await count.fill('99');
  await dialog.getByRole('button',{name:'زيادة العدّ'}).click();
  await expect(dialog.getByText(/مطابق للمخزون/)).toBeVisible();
  await count.clear();
  await expect(submit).toBeDisabled();
  await expect(dialog.getByText(/مطابق للمخزون/)).toHaveCount(0);
  await expectNoOverflow(page);
});

test('phone staff lookup and login icons leave room for the typed text', async ({page}) => {
  await page.setViewportSize({width:360,height:740});
  await page.goto(`${adminBaseUrl}/e2e/package-f-administration-harness.html?theme=light&view=users`);
  const search=page.getByLabel('البحث عن الموظفين');
  await search.fill('سارة');
  const role=page.getByLabel('تصفية حسب الدور');
  await expect(role).toBeVisible();
  const box=await search.boundingBox();
  expect(box!.width).toBeGreaterThan(250);
  expect((await role.boundingBox())!.y).toBeGreaterThanOrEqual(box!.y+box!.height);
  await expectNoOverflow(page);
  for(const view of ['login','lock']){
    await page.goto(`${adminBaseUrl}/e2e/package-f-auth-assistant-harness.html?theme=light&view=${view}`);
    const prefix=view==='lock'?'unlock':'login';
    await expect(page.locator('#'+prefix+'-email')).toHaveCSS('padding-left','40px');
    await expect(page.locator('#'+prefix+'-password')).toHaveCSS('padding-left','52px');
    await expectNoOverflow(page);
  }
});

for (const theme of ['light','dark']) test(`phone amounts remain readable in stock and customer totals · ${theme}`, async ({page}) => {
  await page.setViewportSize({width:360,height:740});
  for (const [name,selector,amount] of [
    ['inventory','.nw-stock-metrics','18,642.300'],
    ['customers','[data-testid="customer-aging-summary"]','5,611.000'],
  ]){
    await page.goto(`${adminBaseUrl}/e2e/package-f-${name}-harness.html?theme=${theme}&view=list`);
    const value=page.locator(selector+' .nw-admin-kpi > .nw-num').first();
    await expect(value).toContainText(amount);
    expect(await value.evaluate(e=>e.scrollWidth<=e.clientWidth+1 && e.scrollHeight<=e.clientHeight+1)).toBe(true);
    await expectNoOverflow(page);
  }
});

test('mobile POS keeps the server-bound payment split visible at keyboard height', async ({page}) => {
  await page.setViewportSize({width:360,height:740});
  await page.goto(`${adminBaseUrl}/e2e/package-f-pos-harness.html?theme=light`);
  await page.getByRole('button',{name:'إضافة باكيت من عصير برتقال 250مل',exact:true}).click();
  await page.getByRole('button',{name:'مراجعة السلة والعميل'}).click();
  await page.getByRole('radio',{name:'دين / دفع جزئي'}).click();
  const paid=page.getByLabel('المدفوع الآن',{exact:true});
  await paid.fill('0.400');
  await page.setViewportSize({width:360,height:415});
  const split=page.locator('.nw-pos-payment-summary');
  await expect(split).toBeInViewport({ratio:1});
  await expect(split.locator('strong')).toHaveText(['0.900','0.400','0.500']);
  await paid.fill('1.000');
  await expect(split.locator('strong')).toHaveText(['0.900','—','—']);
  await expect(page.locator('#pos-initial-paid-help')).toHaveAttribute('role','alert');
  await expectNoOverflow(page);
});

test('phone receiving pairs price and quantity and respects the pending amount', async ({page}) => {
  await page.setViewportSize({width:360,height:740});
  await page.goto(`${adminBaseUrl}/e2e/package-f-purchasing-harness.html?theme=light&view=receive&receivingUnits`);
  const quantity=page.getByLabel('كم شوال؟',{exact:true}).first();
  const price=page.getByLabel('سعر شوال',{exact:true}).first();
  await expect(quantity).toHaveValue('36');
  await expect(price).toHaveValue('20');
  await expect(price).toBeInViewport({ratio:1});
  await expect(quantity).toBeInViewport({ratio:1});
  const plus=page.getByRole('button',{name:'زيادة كمية شوال'}).first();
  await expect(plus).toBeDisabled();
  await page.getByRole('button',{name:'إنقاص كمية شوال'}).first().click();
  await expect(quantity).toHaveValue('35');
  await plus.click();
  await expect(quantity).toHaveValue('36');
  await expect(price).toHaveValue('20');
  await expectNoOverflow(page);
});

test('return progress follows forward and back without a write', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await page.goto(`${adminBaseUrl}/e2e/aftercare215-wizard-harness.html?theme=light`);
  await page.getByRole('button',{name:'إرجاع أو استبدال',exact:true}).click();
  const progress=page.getByRole('progressbar',{name:'تقدّم خطوات المرتجع'});
  await expect(progress).toHaveAttribute('value','1');
  await page.getByRole('button',{name:'يرجّع ويسترد'}).click();
  await page.getByRole('button',{name:'التالي',exact:true}).click();
  await expect(progress).toHaveAttribute('value','2');
  await page.getByRole('button',{name:'رجوع',exact:true}).click();
  await expect(progress).toHaveAttribute('value','1');
});

async function expectNoOverflow(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth
      )
    )
    .toBe(true);
}

async function expectNoSeriousAccessibilityViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();

  expect(
    results.violations
      .filter(
        (violation) =>
          violation.impact === 'critical' || violation.impact === 'serious'
      )
      .map((violation) => ({
        id: violation.id,
        targets: violation.nodes.map((node) => node.target.join(' ')),
      }))
  ).toEqual([]);
}

for (const viewport of [
  { width: 360, height: 640 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
  { width: 768, height: 1024 },
  { width: 1280, height: 900 },
]) {
  test(`inventory remains compact without overflow at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto(`${adminBaseUrl}/e2e/admin-mobile-ux-harness.html`, {
      waitUntil: 'domcontentloaded',
    });

    const cards = page.locator('[data-inventory-product-card]:visible, [data-inventory-product-row]:visible');
    await expect(cards).toHaveCount(4);
    const card = cards.first();
    await expect(card.getByRole('meter')).toBeVisible();
    await expect(card.getByRole('meter')).toHaveAttribute('aria-valuenow','157');
    await expectNoOverflow(page);

    if (viewport.width <= 430) {
      const firstBox = await cards.nth(0).boundingBox();
      const secondBox = await cards.nth(1).boundingBox();
      expect(firstBox).not.toBeNull();
      expect(secondBox).not.toBeNull();
      expect(secondBox!.y).toBeGreaterThan(firstBox!.y + firstBox!.height);
      expect(firstBox!.width).toBeGreaterThan(viewport.width * 0.85);
    }

    await card.getByRole('button').click();
    for (const label of ['استلام', 'جرد']) {
      const box = await page.getByTestId('inventory-detail-panel').getByRole('button', { name: label,exact:true }).boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
  });
}

for (const viewport of [
  { width: 360, height: 640 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
]) {
  test(`product catalog uses two compact columns at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto(
      `${adminBaseUrl}/e2e/admin-mobile-ux-harness.html?view=products`,
      { waitUntil: 'domcontentloaded' }
    );

    const cards = page.locator('[data-product-catalog-card]');
    await expect(cards).toHaveCount(4);
    const row = await cards.first().boundingBox();
    expect(row?.width ?? 0).toBeGreaterThan(viewport.width * 0.8);
    await expectNoOverflow(page);
    await page.getByRole('button', {name: 'عرض عمودين'}).click();
    await expect(page.getByRole('button', {name: 'عرض القائمة'})).toBeVisible();
    const firstBox = await cards.nth(0).boundingBox();
    const secondBox = await cards.nth(1).boundingBox();
    expect(firstBox).not.toBeNull();
    expect(secondBox).not.toBeNull();
    expect(Math.abs((firstBox?.y ?? 0) - (secondBox?.y ?? 0))).toBeLessThan(2);
    expect(firstBox?.width ?? viewport.width).toBeLessThan(viewport.width / 2);
    await expectNoOverflow(page);

    for (const label of ['التفاصيل', 'تعديل']) {
      const box = await cards.nth(0).getByRole('button', { name: label }).boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
  });
}

test('compact product cards preserve actions and accessibility', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(
    `${adminBaseUrl}/e2e/admin-mobile-ux-harness.html?view=products`,
    { waitUntil: 'domcontentloaded' }
  );

  const firstCard = page.locator('[data-product-catalog-card]').first();
  await firstCard.getByRole('button', { name: 'تعديل' }).click();
  await expect.poll(() => page.evaluate(() => window.__ADMIN_MOBILE_UX_MODAL__())).toBe('edit_product');
  await expectNoSeriousAccessibilityViolations(page);
});

test('flavor master shows a compact read-only family stock summary', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(
    `${adminBaseUrl}/e2e/admin-mobile-ux-harness.html?view=products`,
    { waitUntil: 'domcontentloaded' }
  );

  const familyCard = page.locator(
    '[data-product-catalog-card="product-flavor-master-mobile-ux"]'
  );
  await expect(familyCard.getByText('إجمالي المتاح في النكهات')).toBeVisible();
  await expect(familyCard.getByText(/8 طرود/)).toBeVisible();
  await familyCard.getByRole('button', { name: /2 نكهات/ }).click();
  await expect(familyCard.getByText(/تفاح/)).toBeVisible();
  await expect(familyCard.getByText(/فراولة/)).toBeVisible();
  await expectNoOverflow(page);
  await expectNoSeriousAccessibilityViolations(page);
});

test('flavor details separate on-hand, reserved and available family totals', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(
    `${adminBaseUrl}/e2e/admin-mobile-ux-harness.html?view=flavor-detail`,
    { waitUntil: 'domcontentloaded' }
  );

  await expect(page.getByText('إجمالي مخزون النكهات')).toBeVisible();
  await expect(page.getByText('محسوب للعرض فقط من أرصدة النكهات المستقلة')).toBeVisible();
  const stockSummary = page.locator('[data-flavor-family-stock-summary="true"]');
  await expect(stockSummary.getByText(/10 طرود/)).toBeVisible();
  await expect(stockSummary.getByText(/2 طرد/)).toBeVisible();
  await expect(stockSummary.getByText(/8 طرود/)).toBeVisible();
  await expectNoOverflow(page);
  await expectNoSeriousAccessibilityViolations(page);
});

test('inventory secondary data and actions stay reachable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${adminBaseUrl}/e2e/admin-mobile-ux-harness.html`, {
    waitUntil: 'domcontentloaded',
  });

  const card = page.locator('[data-inventory-product-card]').first();
  const compactBox = await card.boundingBox();
  await card.getByRole('button').click();
  const panel=page.getByTestId('inventory-detail-panel');
  const expandedBox = await panel.boundingBox();
  expect(expandedBox!.width).toBe(390);
  expect(expandedBox!.height).toBe(844);
  expect(expandedBox!.height).toBeGreaterThan(compactBox!.height);
  await expect(panel.getByText(/6251234567890/)).toBeVisible();
  await expect(panel.getByText(/طرد الشراء: طرد × 30/)).toBeVisible();
  await expect(panel.getByText(/طرد البيع: طرد × 6/)).toBeVisible();

  await expect(panel.getByRole('button', { name: /سجل الحركات/ })).toBeVisible();
  await expect(panel.getByRole('button', { name: /حذف الرصيد/ })).toBeVisible();
  await expectNoSeriousAccessibilityViolations(page);
});

test('orders lead with historical product contents and keep the reference secondary', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(
    `${adminBaseUrl}/e2e/admin-mobile-ux-harness.html?view=orders`,
    { waitUntil: 'domcontentloaded' }
  );

  await expect(page.locator('[data-order-card]')).toHaveCount(2);
  await expect(page.getByText('عصير فراولة طبيعي + صنفان إضافيان')).toBeVisible();
  await expect(page.getByText('بيبسي 1 لتر')).toBeVisible();
  await expect(page.getByText('ORD-20260909-80582')).toBeVisible();
  await expectNoOverflow(page);
  await expectNoSeriousAccessibilityViolations(page);
});
