import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from './isolated-test';

const customerBaseUrl =
  process.env.CUSTOMER_BASE_URL ?? 'http://127.0.0.1:4174';

const product = {
  id: '00000000-0000-4000-8000-000000000601',
  sku: 'NWS-CHECKOUT-01',
  barcode: '',
  nameAr: 'منتج اختبار إتمام الطلب',
  description: '',
  categoryId: '00000000-0000-4000-8000-000000000010',
  categoryCode: 'CHECKOUT',
  categoryNameAr: 'اختبار',
  brandId: '',
  brandNameAr: '',
  unitId: '00000000-0000-4000-8000-000000000020',
  unitNameAr: 'حبة',
  saleUnitId: '00000000-0000-4000-8000-000000000021',
  saleUnitNameAr: 'كرتونة',
  unitsPerSalePackage: 1,
  salePackagePriceInMinorUnits: 1250,
  salePriceInMinorUnits: 1250,
  availableQuantity: 10,
  availableSalePackages: 10,
  minimumOrderPackages: 1,
  imageUrl: '',
  isAvailable: true,
  createdAt: '2026-08-31T00:00:00Z',
  soldPackagesLast90Days: 0,
  flavorMasterProductId: null,
  flavorNameAr: null,
  isFlavorMaster: false,
  flavorSortOrder: 0,
};

async function mockStorefront(
  page: Page,
  catalog = [product],
  snapshot = () => catalog,
  catalogPage = () => catalog
) {
  await page.route('**/rest/v1/rpc/get_public_storefront_settings', async (route) => {
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        storeNameAr: 'محلات النواصرة', whatsappNumber: '962770000000', cliqAlias: 'nawasrah.cliq',
        ordersEnabled: true, announcementText: '', businessHoursText: '',
        deliveryAreasText: '', deliveryEtaText: '', exchangePolicyText: '',
        minimumOrderInMinorUnits: 0, deliveryFeeInMinorUnits: 0,
        insideRamthaDeliveryFeeInMinorUnits: 1000, outsideRamthaDeliveryFeeInMinorUnits: 2500,
        showNewestProducts: false, showBestSellers: false, showOffers: false,
        showLowStock: false, updatedAt: '2026-08-31T00:00:00Z',
      }),
    });
  });
  await page.route('**/rest/v1/rpc/get_public_storefront_catalog_page', async (route) => {
    const ids = route.request().postDataJSON().p_product_ids as string[] | null;
    const products = ids ? snapshot().filter(item => ids.includes(item.id)) : catalogPage();
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        items: products, categories: [], brands: [], saleUnits: [],
        summary: { availableProducts: 1, availableSalePackages: 10, lowStockProducts: 0 },
        total: products.length, limit: 24, offset: 0,
      }),
    });
  });
  await page.route('**/rest/v1/rpc/get_public_storefront_merchandising', async (route) => {
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ newest: [], bestSellers: [], offers: [], lowStock: [] }) });
  });
  await page.route('**/rest/v1/rpc/get_public_storefront_offers', async (route) => {
    await route.fulfill({ contentType: 'application/json', body: '[]' });
  });
  await page.route('**/rest/v1/rpc/get_public_storefront_catalog_snapshot', async (route) => {
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ items: snapshot() }) });
  });
}

test('promotion preview shows disallowed parcel flavor error in Arabic',async({page})=>{
  await mockStorefront(page);
  await page.route('**/rest/v1/rpc/preview_guest_promotion_v2',route=>route.fulfill({status:400,
    json:{code:'P0001',message:'PARCEL_COMPONENT_NOT_ALLOWED: component no longer allowed'}}));
  await page.goto(`${customerBaseUrl}/#catalog`,{waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:`إضافة ${product.nameAr} إلى السلة`}).click();
  await page.getByRole('button',{name:/فتح السلة/}).click();
  await page.getByRole('button',{name:'إتمام الطلب بدون تسجيل دخول'}).click();
  const checkout=page.getByRole('dialog').filter({has:page.getByRole('heading',{name:'إتمام طلب الجملة'})});
  await checkout.getByLabel('رقم الهاتف*').fill('0791234567');
  await checkout.getByPlaceholder('مثال: WELCOME10').fill('TEST');
  await checkout.getByRole('button',{name:'تطبيق',exact:true}).click();
  await expect(checkout.getByText('إحدى النكهات لم تعد مسموحة لهذا الطرد. حدّث الصفحة وأعد اختيار النكهات.')).toBeVisible();
  await expect(checkout.getByText('PARCEL_COMPONENT_NOT_ALLOWED',{exact:false})).toHaveCount(0);
});

test('checkout keeps all required delivery data while showing one non-duplicated details field', async ({ page }) => {
  await page.addInitScript(() => {
    const testWindow = window as typeof window & {
      turnstile?: {
        render: (
          container: HTMLElement,
          options: { callback: (token: string) => void },
        ) => string;
        reset: () => void;
        remove: () => void;
      };
    };
    testWindow.turnstile = {
      render: (_container, options) => {
        queueMicrotask(() => options.callback('test-security-token'));
        return 'checkout-test-widget';
      },
      reset: () => undefined,
      remove: () => undefined,
    };
  });
  await mockStorefront(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${customerBaseUrl}/#catalog`, { waitUntil: 'domcontentloaded' });

  await page.getByRole('button', { name: `إضافة ${product.nameAr} إلى السلة` }).click();
  await page.getByRole('button', { name: /فتح السلة/ }).click();
  await page.getByRole('button', { name: 'إتمام الطلب بدون تسجيل دخول' }).click();

  const checkout = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'إتمام طلب الجملة' }) });
  await expect(checkout).toBeVisible();
  await expect(checkout.getByText('لا تحتاج حسابًا أو كلمة مرور')).toBeVisible();
  const privacyOpener = checkout.getByRole('button', {name: 'سياسة الخصوصية'});
  await privacyOpener.click();
  await expect(page.getByRole('dialog', {name: /سياسة الخصوصية/})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', {name: /سياسة الخصوصية/})).toHaveCount(0);
  await expect(checkout).toBeVisible();
  await expect(privacyOpener).toBeFocused();
  await expect(checkout.getByLabel('الاسم الكامل*')).toBeVisible();
  await expect(checkout.getByLabel('رقم الهاتف*')).toBeVisible();
  await expect(checkout.getByLabel('المحافظة*')).toBeVisible();
  await expect(checkout.getByLabel('المدينة*')).toBeVisible();
  await expect(checkout.getByLabel('المنطقة أو الحي*')).toBeVisible();
  const deliveryDetails = checkout.getByLabel('تفاصيل العنوان والتوصيل*');
  await expect(deliveryDetails).toBeVisible();
  await expect(
    checkout.getByText(/تفاصيل العنوان والتوصيل\s*\(اختياري\)/),
  ).toHaveCount(0);
  await expect(checkout.getByText('منطقة التوصيل')).toBeVisible();
  await expect(checkout.getByText('موقع التوصيل على الخريطة (اختياري)')).toBeVisible();
  await expect(checkout.getByText('معك رمز خصم؟')).toBeVisible();
  await expect(checkout.getByText('طريقة الدفع')).toBeVisible();
  await expect(checkout.getByText('لا تستخدم هذا الخيار على جهاز مشترك.')).toBeVisible();
  await expect(checkout.getByText('رقم المحل أو المبنى', { exact: true })).toHaveCount(0);
  await expect(checkout.getByText('ملاحظات على العنوان', { exact: true })).toHaveCount(0);
  await expect(checkout.getByText('ملاحظات على الطلب', { exact: true })).toHaveCount(0);

  await expect(deliveryDetails).toHaveAttribute('aria-required', 'true');
  await checkout.getByRole('button', { name: 'مراجعة الطلب قبل الإرسال' }).click();
  const firstInvalid = checkout.getByLabel('الاسم الكامل*');
  await expect(firstInvalid).toHaveAttribute('aria-invalid', 'true');
  await expect(firstInvalid).toBeFocused();
  await firstInvalid.pressSequentially('م');
  await expect(firstInvalid).toBeFocused();
  await expect(deliveryDetails).toHaveAttribute('aria-invalid', 'true');
  const describedBy = await deliveryDetails.getAttribute('aria-describedby');
  expect(describedBy).toBeTruthy();
  expect(await page.evaluate(id => document.getElementById(id!)?.textContent, describedBy)).toBeTruthy();
  await expect(page.getByRole('dialog', {name: 'راجع طلبك قبل الإرسال'})).toHaveCount(0);

  await deliveryDetails.fill(
    'محل 12، بجانب الصيدلية، اتصل قبل الوصول، التوصيل بعد الساعة 4'
  );
  await expect(checkout.getByText(/\/300/)).toBeVisible();
  await checkout.getByLabel('الاسم الكامل*').fill('محمد أحمد');
  await checkout.getByLabel('رقم الهاتف*').fill('0791234567');
  await checkout.getByLabel('المنطقة أو الحي*').fill('الحي الشرقي');
  await checkout.getByRole('button', { name: 'خارج الرمثا أجرة التوصيل 2.500 د.أ' }).click();
  await checkout.getByRole('button', { name: 'CliQ' }).click();
  await checkout.getByRole('button', { name: 'مراجعة الطلب قبل الإرسال' }).click();
  const review = page.getByRole('dialog', { name: 'راجع طلبك قبل الإرسال' });
  await expect(review.getByText('تم التحقق الأمني وجاهز للإرسال.')).toBeVisible();
  await expect(review.getByRole('button', { name: 'تأكيد وحفظ الطلب في الإدارة' })).toBeEnabled();
  const editDetails = review.getByRole('button', { name: 'تعديل البيانات' });
  await expect(editDetails).toBeVisible();
  await editDetails.click();
  await expect(deliveryDetails).toHaveValue(
    'محل 12، بجانب الصيدلية، اتصل قبل الوصول، التوصيل بعد الساعة 4'
  );

  for (const viewport of [
    { width: 360, height: 640 },
    { width: 390, height: 844 },
    { width: 430, height: 932 },
    { width: 1280, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    await expect(page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).resolves.toBe(true);
  }

  const results = await new AxeBuilder({ page })
    .include('[role="dialog"]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    results.violations
      .filter((violation) => violation.impact === 'critical' || violation.impact === 'serious')
      .map((violation) => ({ id: violation.id, nodes: violation.nodes.map((node) => node.target) }))
  ).toEqual([]);
});

test('Turnstile retry requires a fresh token before the submit action is enabled', async ({ page }) => {
  await page.addInitScript(() => {
    const testWindow = window as typeof window & {
      __turnstileRenders?: number;
      turnstile?: {
        render: (_container: HTMLElement, options: {
          callback: (token: string) => void;
          'error-callback': () => void;
        }) => string;
        reset: () => void;
        remove: () => void;
      };
    };
    testWindow.__turnstileRenders = 0;
    testWindow.turnstile = {
      render: (_container, options) => {
        testWindow.__turnstileRenders = (testWindow.__turnstileRenders ?? 0) + 1;
        const attempt = testWindow.__turnstileRenders;
        queueMicrotask(() => {
          // React Strict Mode may mount twice; neither initial render can
          // provide a token. Only an explicit retry creates one.
          if (attempt <= 2) options['error-callback']();
          else options.callback(`fresh-test-token-${attempt}`);
        });
        return `test-widget-${attempt}`;
      },
      reset: () => undefined,
      remove: () => undefined,
    };
  });
  await mockStorefront(page);
  await page.goto(`${customerBaseUrl}/#catalog`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: `إضافة ${product.nameAr} إلى السلة` }).click();
  await page.getByRole('button', { name: /فتح السلة/ }).click();
  await page.getByRole('button', { name: 'إتمام الطلب بدون تسجيل دخول' }).click();

  const checkout = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'إتمام طلب الجملة' }) });
  await checkout.getByLabel('الاسم الكامل*').fill('عميل إعادة تحقق');
  await checkout.getByLabel('رقم الهاتف*').fill('0791234567');
  await checkout.getByLabel('المنطقة أو الحي*').fill('الحي الشرقي');
  await checkout
    .getByLabel('تفاصيل العنوان والتوصيل*')
    .fill('شارع الاختبار، بجانب المتجر');
  await checkout.getByRole('button', { name: 'مراجعة الطلب قبل الإرسال' }).click();

  const review = page.getByRole('dialog', { name: 'راجع طلبك قبل الإرسال' });
  const submit = review.getByRole('button', { name: 'تأكيد وحفظ الطلب في الإدارة' });
  await expect(review.getByRole('alert')).toContainText('تعذر تحميل التحقق الأمني');
  await expect(submit).toBeDisabled();
  await review.getByRole('button', { name: 'إعادة التحقق' }).click();
  await expect(review.getByText('تم التحقق الأمني وجاهز للإرسال.')).toBeVisible();
  await expect(submit).toBeEnabled();
  expect(await page.evaluate(() => (window as typeof window & {
    __turnstileRenders?: number;
  }).__turnstileRenders)).toBeGreaterThanOrEqual(3);
});

const checkoutDialog = (page: Page) => page.getByRole('dialog').filter({
  has: page.getByRole('heading', { name: 'إتمام طلب الجملة' }),
});

async function browseToCheckout(page: Page, name: string) {
  await page.getByRole('button', { name: 'إضافة ' + name + ' إلى السلة' }).click();
  await page.getByRole('button', { name: /فتح السلة/ }).click();
  await page.getByRole('button', { name: 'إتمام الطلب بدون تسجيل دخول' }).click();
  await expect(checkoutDialog(page)).toBeVisible();
}

async function mockCheckoutSubmission(page: Page) {
  await page.addInitScript({ content: `
    let notifyTurnstile;
    window.turnstile = {
      render: (_container, options) => {
        notifyTurnstile = options.callback;
        queueMicrotask(() => notifyTurnstile('XXXX.DUMMY.TOKEN.XXXX'));
        return 'isolated-checkout-widget';
      },
      reset: () => queueMicrotask(() => notifyTurnstile?.('XXXX.DUMMY.TOKEN.XXXX')),
      remove: () => {},
    };
    window.open = () => null;
  ` });
  await page.route('**/rest/v1/rpc/preview_guest_promotion_v2', route => route.fulfill({ json: {
    success: true, contractVersion: 'phase3-customer-promotion-preview-v2',
    merchandiseSubtotalInMinorUnits: 1250, promotionDiscountInMinorUnits: 0,
    finalMerchandiseTotalInMinorUnits: 1250,
  } }));
}

async function reviewCheckout(page: Page) {
  const checkout = checkoutDialog(page);
  await checkout.getByLabel('الاسم الكامل*').fill('عميل الاختبار');
  await checkout.getByLabel('رقم الهاتف*').fill('0791234567');
  await checkout.getByLabel('المحافظة*').selectOption({label:'إربد'});
  await checkout.getByLabel('المدينة*').fill('الرمثا');
  await checkout.getByLabel('المنطقة أو الحي*').fill('الحي الشرقي');
  await checkout.getByLabel('تفاصيل العنوان والتوصيل*').fill('الشارع الرئيسي بجانب المتجر');
  await checkout.getByRole('button', { name: 'مراجعة الطلب قبل الإرسال' }).click();
  const review = page.getByRole('dialog', { name: 'راجع طلبك قبل الإرسال' });
  await expect(review.getByText('تم التحقق الأمني وجاهز للإرسال.')).toBeVisible();
  return review;
}

test('a fresh cart after reload creates a new receipt; interrupted delivery of the reply retains one request identity', async ({ page }) => {
  const second = { ...product, id: '00000000-0000-4000-8000-000000000602', sku: 'NWS-CHECKOUT-02', nameAr: 'صنف جديد بعد الطلب' };
  await mockStorefront(page, [product, second]);
  await mockCheckoutSubmission(page);
  const accepted = new Map<string, { order_number: string; order_id: string }>();
  const submitted: { key: string; productId: string }[] = [];
  await page.route('**/functions/v1/submit-guest-order', async route => {
    const body = route.request().postDataJSON();
    const key = String(body.idempotencyKey);
    submitted.push({ key, productId: body.items[0].product_id });
    const previous = accepted.get(key);
    const order = previous ?? {
      order_number: 'ORD-20261202-0000' + (accepted.size + 1),
      order_id: '00000000-0000-4000-8000-00000000100' + (accepted.size + 1),
    };
    accepted.set(key, order);
    if (submitted.length === 1) return route.abort('failed');
    await route.fulfill({ json: {
      success: true, ...order, idempotent_replay: Boolean(previous),
      customer_id: '00000000-0000-4000-8000-000000001010',
      customer_address_id: '00000000-0000-4000-8000-000000001011',
      subtotal: 1250, discount: 0, delivery_fee: 1000, total: 2250, payment_method: 'cash_on_delivery',
    } });
  });

  await page.goto(customerBaseUrl + '/#catalog');
  await browseToCheckout(page, product.nameAr);
  const review = await reviewCheckout(page);
  await review.getByRole('button', { name: 'تأكيد وحفظ الطلب في الإدارة' }).click();
  await review.getByRole('button', { name: 'التحقق من نفس الطلب' }).click();
  await expect(page.getByRole('heading', { name: 'تم تسجيل طلبك' })).toBeVisible();
  await expect(page.getByText('ORD-20261202-00001', { exact: true })).toBeVisible();
  expect(submitted).toHaveLength(2);
  expect(submitted[1]).toEqual(submitted[0]);
  await expect.poll(() => page.evaluate(() => {
    const attempt = JSON.parse(localStorage.getItem('nawasrah-checkout-attempt-v1') || 'null');
    return attempt?.reconciliationState;
  })).toBe('APPLIED');

  await page.reload({waitUntil:'domcontentloaded'});
  await browseToCheckout(page, second.nameAr);
  await expect(page.getByRole('heading', { name: 'تم تسجيل طلبك' })).toHaveCount(0);
  const newReview = await reviewCheckout(page);
  const confirm = newReview.getByRole('button', { name: 'تأكيد وحفظ الطلب في الإدارة' });
  await confirm.dblclick();
  await expect(page.getByRole('heading', { name: 'تم تسجيل طلبك' })).toBeVisible();
  await expect(page.getByText('ORD-20261202-00002', { exact: true })).toBeVisible();
  await expect(page.getByText('ORD-20261202-00001', { exact: true })).toHaveCount(0);
  expect(submitted).toHaveLength(3);
  expect(submitted[2].key).not.toBe(submitted[0].key);
  expect(submitted[2].productId).toBe(second.id);
  expect(accepted.size).toBe(2);
});

test('anonymous order rejection uses the current cart snapshot to explain depleted stock', async ({ page }) => {
  let inventory = [product];
  await mockStorefront(page, [product], () => inventory);
  await mockCheckoutSubmission(page);
  await page.route('**/functions/v1/submit-guest-order', route => {
    inventory = [];
    return route.fulfill({ status: 400, json: {
      code: 'order_rejected', error: 'تعذر إكمال الطلب بهذه البيانات. راجع الكميات وحاول مرة أخرى.',
    } });
  });
  await page.goto(customerBaseUrl + '/#catalog');
  await browseToCheckout(page, product.nameAr);
  const review = await reviewCheckout(page);
  await review.getByRole('button', { name: 'تأكيد وحفظ الطلب في الإدارة' }).click();
  await expect(review.getByText('الكمية المطلوبة لم تعد متوفرة. حدّث السلة وحاول مرة أخرى.')).toBeVisible();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('nawasrah-wholesale-cart-v1') || 'null'));
  expect(saved.items).toEqual([]);
});

const partialStockProduct = {
  ...product,
  nameAr: 'عصير فحص',
  unitNameAr: 'باكيت',
  salePackagePriceInMinorUnits: 900,
  salePriceInMinorUnits: 900,
  availableQuantity: 4,
  availableSalePackages: 4,
};

async function reviewFourPackets(page: Page) {
  await page.goto(customerBaseUrl + '/#catalog');
  await page.getByRole('button', { name: 'إضافة عصير فحص إلى السلة' }).click();
  await page.getByRole('button', { name: /فتح السلة/ }).click();
  const increase = page.getByRole('button', { name: 'زيادة كمية عصير فحص' });
  for (let quantity = 2; quantity <= 4; quantity++) await increase.click();
  await page.getByRole('button', { name: 'إتمام الطلب بدون تسجيل دخول' }).click();
  const review = await reviewCheckout(page);
  await expect(review.getByText('4 باكيت', { exact: true })).toBeVisible();
  await expect(review.getByText('4.600 د.أ', { exact: true })).toBeVisible();
  return review;
}

test('catalog refresh before confirmation explains a partial stock change and requires a new review', async ({ page }) => {
  let inventory = [partialStockProduct];
  await mockStorefront(page, inventory, () => inventory, () => inventory);
  await mockCheckoutSubmission(page);
  const sentQuantities: number[] = [];
  await page.route('**/functions/v1/submit-guest-order', route => {
    sentQuantities.push(route.request().postDataJSON().items[0].parcel_quantity);
    return route.fulfill({ status: 400, json: { code: 'order_rejected', error: 'تعذر إكمال الطلب بهذه البيانات.' } });
  });

  await page.clock.install();
  const review = await reviewFourPackets(page);
  inventory = [{ ...partialStockProduct, availableQuantity: 2, availableSalePackages: 2 }];
  await page.clock.fastForward(91_000);
  await expect(review.getByText('2 باكيت', { exact: true })).toBeVisible();
  await expect(review.getByText('2.800 د.أ', { exact: true })).toBeVisible();
  await expect(review.getByRole('alert')).toContainText('تغيّرت السلة أثناء المراجعة');
  const confirm = review.getByRole('button', { name: 'تأكيد وحفظ الطلب في الإدارة' });
  await expect(confirm).toBeDisabled();
  expect(sentQuantities).toEqual([]);

  await review.getByRole('button', { name: 'مراجعة السلة المحدّثة' }).click();
  await checkoutDialog(page).getByRole('button', { name: 'مراجعة الطلب قبل الإرسال' }).click();
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(review.getByRole('alert')).toContainText('تعذر إكمال الطلب بهذه البيانات.');
  expect(sentQuantities).toEqual([2]);
});

test('partial stock rejection compares the submitted four packets when the current cart already shows two', async ({ page }) => {
  let inventory = [partialStockProduct];
  await mockStorefront(page, inventory, () => inventory);
  await mockCheckoutSubmission(page);
  await page.addInitScript(() => {
    // Model a cart refresh becoming visible at the rejection boundary, before
    // the caller reads the updated cart. The persisted attempt still holds 4.
    const reflectNewStock = () => {
      const attempt = JSON.parse(localStorage.getItem('nawasrah-checkout-attempt-v1') || 'null');
      if (attempt?.serverState !== 'REJECTED') return;
      const cartKey = 'nawasrah-wholesale-cart-v1';
      const cart = JSON.parse(localStorage.getItem(cartKey) || 'null');
      if (cart?.items[0]?.quantity !== 4) return;
      cart.items[0].quantity = 2;
      cart.items[0].maxAvailablePackages = 2;
      cart.revision += 1;
      localStorage.setItem(cartKey, JSON.stringify(cart));
      window.removeEventListener('nawasrah-commerce-state', reflectNewStock);
    };
    window.addEventListener('nawasrah-commerce-state', reflectNewStock);
  });
  let sentQuantity = 0;
  await page.route('**/functions/v1/submit-guest-order', route => {
    sentQuantity = route.request().postDataJSON().items[0].parcel_quantity;
    inventory = [{ ...partialStockProduct, availableQuantity: 2, availableSalePackages: 2 }];
    return route.fulfill({ status: 400, json: {
      code: 'order_rejected', error: 'تعذر إكمال الطلب بهذه البيانات. راجع الكميات وحاول مرة أخرى.',
    } });
  });
  const review = await reviewFourPackets(page);
  await review.getByRole('button', { name: 'تأكيد وحفظ الطلب في الإدارة' }).click();
  await expect(review.getByText('2 باكيت', { exact: true })).toBeVisible();
  await expect(review.getByText('الكمية المطلوبة لم تعد متوفرة. حدّث السلة وحاول مرة أخرى.')).toBeVisible();
  expect(sentQuantity).toBe(4);
});

test('promotion refusal explains repeat use and keeps the ambiguous reason in Arabic', async ({page}) => {
  await mockStorefront(page);
  await page.route('**/rest/v1/rpc/preview_guest_promotion_v2', route => route.fulfill({status:400,
    json:{code:'P0001',message:route.request().postDataJSON().p_promotion_code==='USED'
      ?'PHASE3_CUSTOMER_PROMOTION_INVALID: Promotion is unavailable for this customer.'
      :'PHASE3_CUSTOMER_PROMOTION_INVALID: Promotion is unavailable.'}}));
  await page.goto(customerBaseUrl + '/#catalog');
  await browseToCheckout(page, product.nameAr);
  const checkout=checkoutDialog(page);
  await checkout.getByLabel('رقم الهاتف*').fill('0791234567');
  const input=checkout.getByPlaceholder('مثال: WELCOME10');
  for (const [code,message] of [['LOW','هذا الرمز غير متاح لهذا الطلب.'],['USED','استخدمت هذا الرمز من قبل.']]) {
    await input.fill(code);
    await checkout.getByRole('button',{name:'تطبيق',exact:true}).click();
    await expect(checkout.getByText(message,{exact:true})).toBeVisible();
    await expect(checkout.getByText(/PHASE3_CUSTOMER_PROMOTION_INVALID|Promotion is unavailable/u)).toHaveCount(0);
  }
});
