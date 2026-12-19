import {replyLegacy219MissingRpc} from './legacy219-rpc';
import AxeBuilder from '@axe-core/playwright';
import {analyzePackageFAccessibility} from './package-f-accessibility';
import {checkLayout} from './package-f-layout';
import {expect,test,type Page} from './isolated-test';
import {customersFixture} from './package-f-customers.fixture';

import {cashIds} from './package-f-cash.fixture';

const PRIMARY_CUSTOMER_FILTERS=new Set(['كل العملاء','عليهم دين','متأخرون']);
async function pickCustomerFilter(page:Page,label:string){
  if(PRIMARY_CUSTOMER_FILTERS.has(label))await page.getByRole('tab',{name:label,exact:true}).click();
  else await page.getByRole('combobox',{name:'فلاتر أخرى'}).selectOption({label});
}

const url=(query='')=>`http://127.0.0.1:4173/e2e/package-f-customers-harness.html?${query}`;
const shellRequests = [
  {name:'get_operational_orders_page',args:{p_page:1,p_page_size:1,p_filter:'action',p_search:null,p_sort:'newest'}},
  {name:'get_stock_alert_notifications',args:{p_include_resolved:false,p_limit:100}},
];

for(const role of ['owner','cashier'])test(`Cash ${role} harness keeps exact shell reads plus only its authorized withdrawals read without Customers`,async({page})=>{
  const calls:Array<{name:string;args:Record<string,unknown>}>=[];
  await page.route('**/rest/v1/rpc/**',async route=>{
    if(await replyLegacy219MissingRpc(route))return;
    calls.push({name:route.request().url().split('/').at(-1)!,args:route.request().postDataJSON()});
    return route.fulfill({json:{items:[],unreadCount:0}});
  });
  await page.goto(`http://127.0.0.1:4173/e2e/package-f-cash-harness.html?theme=light${role==='cashier'?'&cashier=1':''}`);
  await expect(page.getByTestId('cash-scroll')).toBeVisible();
  const expected=role==='owner'?[...shellRequests,{name:'get_shift_owner_withdrawals_v1',args:{p_shift_id:cashIds.shift}}]:shellRequests;
  await expect.poll(()=>[...calls].sort((a,b)=>a.name.localeCompare(b.name))).toEqual([...expected].sort((a,b)=>a.name.localeCompare(b.name)));
});
async function audit(page:Page) {
  await checkLayout(page,page.getByTestId('customers-workbench'));
  await page.evaluate(()=>document.fonts.ready);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await expect(page.getByTestId('customers-workbench')).not.toContainText(/[٠-٩]/u);
  const result=await analyzePackageFAccessibility(page,new AxeBuilder({page}));
  expect(result.violations.filter(row=>row.impact==='serious'||row.impact==='critical')).toEqual([]);
  const escaped=await page.getByTestId('customers-workbench').evaluate(root=>{
    const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT),failures:string[]=[];
    while(walker.nextNode()) {
      const node=walker.currentNode,parent=node.parentElement;
      if(!node.textContent?.trim()||!parent||parent.closest('.sr-only')||!parent.getClientRects().length||parent.closest('option'))continue;
      // Tables may scroll inside their shell, but text must stay inside its cell.
      const box=parent.closest('p,h1,h2,h3,button,td,th,figcaption,div')??parent;
      const bounds=box.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(node);
      for(const rect of range.getClientRects())if(rect.width&&(rect.left<bounds.left-1||rect.right>bounds.right+1))failures.push(node.textContent.trim());
    }
    return failures;
  });
  expect(escaped).toEqual([]);
}
for(const theme of ['light','dark'])for(const width of [390,820,1440]) {
  test(`Customers ${theme} ${width}: real controller,aging,Latin digits,containment and axe`,async({page})=>{
    await page.setViewportSize({width,height:900});await page.goto(url(`theme=${theme}`));
    await expect(page.getByRole('heading',{name:'العملاء والذمم',exact:true})).toBeVisible();
    await expect(page.getByTestId('customer-aging-summary')).toContainText('5,611.000');
    await expect(page.getByRole('tab',{name:'كل العملاء',exact:true})).toBeVisible();
    // Owner UX batch F: three chips; the rarer groups sit in one «المزيد» list.
    await expect(page.getByRole('tablist',{name:'فئات العملاء'}).getByRole('tab')).toHaveText(['كل العملاء','عليهم دين','متأخرون']);
    await expect(page.getByRole('combobox',{name:'فلاتر أخرى'}).locator('option')).toHaveText(['المزيد','النشطون','VIP','غير النشطين','المحظورون','تجاوز الحد','جملة']);
    await expect(page.getByTestId('customers-workbench')).toContainText('8 عملاء');
    await expect(page.getByTestId('customers-workbench')).toContainText('يومان');
    await expect(page.getByTestId('customers-workbench')).not.toContainText('البيانات والعناوين والطلبات من Supabase');
    if(width===390){
      const add=page.getByRole('button',{name:'إضافة عميل',exact:true});
      expect(await add.evaluate(button=>{const walker=document.createTreeWalker(button,NodeFilter.SHOW_TEXT),tops:number[]=[];
        while(walker.nextNode())if(walker.currentNode.textContent?.trim()){const range=document.createRange();range.selectNodeContents(walker.currentNode);for(const box of range.getClientRects())tops.push(box.top);}
        return new Set(tops).size;})).toBe(1);
    }
    if(width===820){
      const actions=page.locator('[data-customer-actions]').filter({visible:true}).first();
      const positions=await actions.locator('a,button').filter({visible:true}).evaluateAll(nodes=>nodes.map(node=>{const box=node.getBoundingClientRect();return {top:box.top,width:box.width,height:box.height,label:node.getAttribute('aria-label')};}));
      expect(positions).toHaveLength(3);expect(new Set(positions.map(row=>row.top)).size).toBe(1);
      expect(positions.map(row=>row.label)).toEqual(['اتصال سوبرماركت الأمل','واتساب سوبرماركت الأمل','إجراءات سوبرماركت الأمل']);
      for(const row of positions){expect(row.width).toBeGreaterThanOrEqual(44);expect(row.height).toBeGreaterThanOrEqual(44);expect(row.label).toBeTruthy();}
    }
    await audit(page);
    await page.getByRole('button',{name:'فتح ملف بقالة أبو خالد',exact:true}).filter({visible:true}).click();
    await expect(page.getByTestId('customer-detail')).toContainText('860.500');
    await expect(page.getByTestId('customer-detail')).toContainText('4,500.000');
    if(width<1024)await page.getByRole('tablist',{name:'تفاصيل العميل'}).getByRole('tab',{name:'الطلبات',exact:true}).click();
    await expect(page.getByTestId('customer-detail')).toContainText('1,000.000');
    await expect(page.getByTestId('customer-detail')).toContainText('9 تشرين الأول 2026');
    if(width<1024)await page.getByRole('tablist',{name:'تفاصيل العميل'}).getByRole('tab',{name:'الملخص',exact:true}).click();
    await expect(page.getByTestId('customer-aging-detail')).toContainText('عمر غير متاح');
    await expect(page.getByTestId('customer-aging-detail')).toContainText('50.000');
    if(width===390) {
      await expect(page.getByTestId('customer-detail')).toBeInViewport();
      await expect(page.getByTestId('customer-payment-sticky')).toBeInViewport();
    }
    await audit(page);
    await page.getByRole('button',{name:'رجوع للعملاء',exact:true}).click();
    await expect(page.getByTestId('customer-detail')).toHaveCount(0);
    await expect(page.getByRole('button',{name:'فتح ملف بقالة أبو خالد',exact:true}).filter({visible:true})).toBeVisible();
  });
}

test('existing real CRM adapter preserves every status/search/sort/page request;136 is the only new RPC',async({page})=>{
  const calls:Array<{name:string;args:Record<string,unknown>}>=[];
  await page.route('**/rest/v1/rpc/**',async route=>{
    if(await replyLegacy219MissingRpc(route))return;
    const name=route.request().url().split('/').at(-1)!;
    const args=route.request().postDataJSON();calls.push({name,args});
    const data=name==='get_crm_customer_page'?{customers:customersFixture,total_count:24}
      :name==='get_customer_debt_aging'?{total_in_minor_units:0,days_0_7_in_minor_units:0,days_8_30_in_minor_units:0,days_over_30_in_minor_units:0,age_unavailable_in_minor_units:0,overdue_customer_count:0,over_limit_customer_count:0}:{};
    return route.fulfill({json:data});
  });
  await page.goto(url('live'));
  await expect.poll(()=>calls.filter(row=>row.name==='get_crm_customer_page').length).toBe(1);
  for(const [label,value] of [['النشطون','active'],['VIP','vip'],['غير النشطين','inactive'],['المحظورون','blocked'],['كل العملاء','all']]) {
    await pickCustomerFilter(page,label);
    await expect.poll(()=>calls.filter(row=>row.name==='get_crm_customer_page').at(-1)?.args.p_status).toBe(value);
  }
  await page.getByRole('searchbox',{name:'البحث في العملاء'}).fill('079');
  await expect.poll(()=>calls.filter(row=>row.name==='get_crm_customer_page').at(-1)?.args.p_search).toBe('079');
  await page.getByRole('combobox',{name:'ترتيب العملاء'}).selectOption('most_orders');
  await expect.poll(()=>calls.filter(row=>row.name==='get_crm_customer_page').at(-1)?.args).toEqual({p_page:1,p_page_size:8,p_search:'079',p_status:'all',p_sort:'most_orders'});
  await page.getByRole('button',{name:'التالي',exact:true}).click();
  await expect.poll(()=>calls.filter(row=>row.name==='get_crm_customer_page').at(-1)?.args.p_page).toBe(2);
  await expect.poll(()=>[...new Set(calls.map(row=>row.name))].sort()).toEqual([
    'get_crm_customer_page','get_customer_debt_aging','get_operational_orders_page','get_stock_alert_notifications',
  ]);
  expect(calls.filter(row=>shellRequests.some(shell=>shell.name===row.name)).sort((a,b)=>a.name.localeCompare(b.name))).toEqual(shellRequests);
});

test('four financial chips use the existing RPC,server total and off-page identities,not visible-page filtering',async({page})=>{
  const calls:Array<{name:string;args:Record<string,unknown>}>=[];
  const financial=[['عليهم دين','has_debt'],['متأخرون','overdue'],['تجاوز الحد','over_limit'],['جملة','wholesale']] as const;
  const serverName=(status:string,index:number)=>`نتيجة ${status} خارج الصفحة ${index}`;
  await page.route('**/rest/v1/rpc/**',async route=>{
    if(await replyLegacy219MissingRpc(route))return;
    const name=route.request().url().split('/').at(-1)!,args=route.request().postDataJSON();calls.push({name,args});
    if(name==='get_crm_customer_page'){
      if(!financial.some(([,status])=>status===args.p_status))return route.fulfill({json:{customers:customersFixture,total_count:8}});
      const offset=(Number(args.p_page)-1)*8,total=args.p_search?1:17;
      const rows=Array.from({length:Math.min(8,Math.max(0,total-offset))},(_,n)=>({...customersFixture[0],
        id:`fb000000-0000-4000-8000-${String(offset+n+1).padStart(12,'0')}`,full_name:serverName(String(args.p_status),offset+n+1),
        current_balance_in_minor_units:201000,credit_limit_in_minor_units:200000,customer_type:'wholesale'}));
      return route.fulfill({json:{customers:rows,total_count:total}});
    }
    if(name==='get_customer_debt_aging')return route.fulfill({json:null}); // unavailable,not invented age evidence.
    return route.fulfill({json:{items:[],unreadCount:0}});
  });
  await page.setViewportSize({width:390,height:900});await page.goto(url('live&theme=dark'));
  await expect(page.getByRole('button',{name:'فتح ملف سوبرماركت الأمل',exact:true}).filter({visible:true})).toBeVisible();
  for(const [label,status] of financial){
    await pickCustomerFilter(page,label);
    await expect.poll(()=>calls.filter(row=>row.name==='get_crm_customer_page').at(-1)?.args).toEqual({p_page:1,p_page_size:8,p_search:null,p_status:status,p_sort:'latest'});
    await expect(page.getByRole('button',{name:`فتح ملف ${serverName(status,1)}`,exact:true}).filter({visible:true})).toBeVisible();
    await expect(page.getByTestId('customers-workbench')).toContainText('17 عميلاً');
    await page.getByRole('button',{name:'التالي',exact:true}).click();
    await expect.poll(()=>calls.filter(row=>row.name==='get_crm_customer_page').at(-1)?.args).toEqual({p_page:2,p_page_size:8,p_search:null,p_status:status,p_sort:'latest'});
    await expect(page.getByRole('button',{name:`فتح ملف ${serverName(status,9)}`,exact:true}).filter({visible:true})).toBeVisible();
    await expect(page.getByRole('button',{name:`فتح ملف ${serverName(status,1)}`,exact:true})).toHaveCount(0);
  }
  await page.getByRole('searchbox',{name:'البحث في العملاء'}).fill('079-special');
  await expect.poll(()=>calls.filter(row=>row.name==='get_crm_customer_page').at(-1)?.args).toEqual({p_page:1,p_page_size:8,p_search:'079-special',p_status:'wholesale',p_sort:'latest'});
  await expect(page.getByTestId('customers-workbench')).toContainText('عميل واحد');
  await page.getByRole('combobox',{name:'ترتيب العملاء'}).selectOption('highest_spending');
  await expect.poll(()=>calls.filter(row=>row.name==='get_crm_customer_page').at(-1)?.args).toEqual({p_page:1,p_page_size:8,p_search:'079-special',p_status:'wholesale',p_sort:'highest_spending'});
  expect([...new Set(calls.map(row=>row.name))].sort()).toEqual(['get_crm_customer_page','get_customer_debt_aging','get_operational_orders_page','get_stock_alert_notifications']);
});

for(const theme of ['light','dark'])test(`phone ${theme}: payment sits12px above safe bottom,opaque footer and last content stays uncovered`,async({page})=>{
  await page.setViewportSize({width:390,height:900});await page.goto(url(`theme=${theme}`));
  await page.getByRole('button',{name:'فتح ملف بقالة أبو خالد',exact:true}).filter({visible:true}).click();
  const dialog=page.getByRole('dialog',{name:'ملف العميل',exact:true}),footer=page.getByTestId('customer-payment-footer'),bar=page.getByTestId('customer-payment-sticky');
  await expect(bar).toBeInViewport();
  const before=await bar.boundingBox();expect(before).not.toBeNull();
  const placement=await footer.evaluate(element=>{const bar=element.querySelector('[data-testid="customer-payment-sticky"]')!,style=getComputedStyle(element),panel=element.closest('[data-customer-detail]')!;
    return {gap:innerHeight-bar.getBoundingClientRect().bottom,padding:parseFloat(style.paddingBottom),bottom:element.getBoundingClientRect().bottom,
      covered:element.contains(document.elementFromPoint(innerWidth/2,innerHeight-1)),background:style.backgroundColor,panelBackground:getComputedStyle(panel).backgroundColor};});
  expect(placement.gap).toBeCloseTo(placement.padding,1);expect(placement.padding).toBeGreaterThanOrEqual(12);
  expect(placement.gap).toBeLessThan(40);expect(placement.bottom).toBe(900);expect(placement.covered).toBe(true);expect(placement.background).toBe(placement.panelBackground);
  await page.getByRole('tablist',{name:'تفاصيل العميل'}).getByRole('tab',{name:'الطلبات',exact:true}).click();
  await dialog.evaluate(element=>element.scrollTo({top:element.scrollHeight,behavior:'instant'}));
  const last=page.getByTestId('customer-detail').locator('section').filter({visible:true}).last();await expect(last).toContainText('سجل طلبات المتجر');await expect(last).toBeInViewport();
  await expect.poll(async()=>{const end=await last.boundingBox(),bottom=await footer.boundingBox();return Boolean(end&&bottom&&end.y+end.height<=bottom.y);}).toBe(true);
  expect((await bar.boundingBox())!.y).toBeCloseTo(before!.y,1);
  const padding=await page.getByTestId('customer-detail').evaluate(element=>parseFloat(getComputedStyle(element).paddingBottom));
  expect(padding).toBeGreaterThanOrEqual((await footer.boundingBox())!.height);
  await audit(page);
});

test('missing or incoherent aging is unavailable,never a zero balance or invented age',async({page})=>{
  await page.goto(url('unavailable'));
  await expect(page.getByTestId('customer-aging-summary')).toContainText('عمر الديون غير متاح');
  await expect(page.getByTestId('customer-aging-summary')).not.toContainText('0.000');
  await page.getByRole('button',{name:'فتح ملف بقالة أبو خالد',exact:true}).filter({visible:true}).click();
  await expect(page.getByTestId('customer-aging-detail')).toContainText('عمر الدين غير متاح');
  await expect(page.getByTestId('customer-detail')).toContainText('860.500');
});

test('profile «تحصيل من الزبون» previews oldest-first allocation and sends one idempotent collection',async({page})=>{
  const writes:Array<Record<string,unknown>>=[];
  let releasePayment:()=>void=()=>{};
  const paymentGate=new Promise<void>(resolve=>{releasePayment=resolve;});
  const orderId='fa100000-0000-4000-8000-000000000001',openingId='fa200000-0000-4000-8000-000000000001';
  await page.route('**/rest/v1/rpc/**',async route=>{
    const name=route.request().url().split('/').at(-1);
    if(name==='get_customer_collections_v1')return route.fulfill({json:{success:true,operations:[]}});
    if(name==='preview_customer_collection_v1'){
      const amount=Number(route.request().postDataJSON().p_amount_in_minor_units);
      const opening=Math.min(amount,30000),order=Math.max(Math.min(amount-opening,500000),0);
      return route.fulfill({json:{success:true,totalOutstandingInMinorUnits:530000,openingOutstandingInMinorUnits:30000,
        ordersOutstandingInMinorUnits:500000,exceedsBalance:amount>530000,parts:[
          {kind:'opening',id:openingId,reference:'COB-001001',debtAt:'2025-01-10T00:00:00+02:00',outstandingInMinorUnits:30000,
            allocateInMinorUnits:opening,remainingAfterInMinorUnits:30000-opening},
          {kind:'order',id:orderId,reference:'W-10479',debtAt:'2026-10-09T10:18:00Z',outstandingInMinorUnits:500000,
            allocateInMinorUnits:order,remainingAfterInMinorUnits:500000-order}]}});
    }
    if(name==='collect_customer_balance_v1'){
      writes.push(route.request().postDataJSON());await paymentGate;
      return route.fulfill({json:{success:true,operationId:'op',operationNumber:'COL-001001',amountInMinorUnits:45123,parts:[]}});
    }
    return route.fulfill({json:{items:[],unreadCount:0}});
  });
  try{
    await page.setViewportSize({width:390,height:900});await page.goto(url('theme=light'));
    await page.getByRole('button',{name:'فتح ملف بقالة أبو خالد',exact:true}).filter({visible:true}).click();
    await page.getByTestId('customer-payment-sticky').getByRole('button',{name:'تحصيل من الزبون'}).click();
    const dialog=page.getByRole('dialog',{name:'تحصيل من الزبون',exact:true});
    await expect(dialog).toHaveAttribute('data-state','open');
    const save=dialog.getByRole('button',{name:'حفظ التحصيل'});
    await dialog.getByLabel('المبلغ المقبوض (د.أ) *').fill('45.123');
    await dialog.getByLabel('طريقة الدفع *').selectOption('cliq');
    await expect(save).toBeDisabled(); // no save before the allocation preview
    await dialog.getByRole('button',{name:'معاينة التوزيع'}).click();
    const preview=dialog.getByTestId('customer-collection-preview');
    await expect(preview).toContainText('رصيد سابق قبل النظام');
    await expect(preview).toContainText('30.000');await expect(preview).toContainText('15.123');
    // Owner 2026-11-20: the CliQ reference is optional; a typed one is still sent trimmed.
    await dialog.getByLabel('رقم مرجع CliQ (اختياري)').fill(' REF-45 ');
    await dialog.getByLabel('ملاحظات (اختياري)').fill(' دفعة جزئية ');
    await save.evaluate((button:HTMLButtonElement)=>{button.click();button.click();});await expect.poll(()=>writes.length).toBe(1);
    await expect(dialog.getByRole('button',{name:'جارٍ الحفظ…'})).toBeDisabled();
    expect(Object.keys(writes[0])).toContain('p_branch_id'); // active branch for an opening part in cash/CliQ
    const {p_branch_id:_branch,...payload}=writes[0];
    expect(payload).toEqual({p_customer_id:customersFixture[2].id,p_amount_in_minor_units:45123,p_payment_method:'cliq',
      p_reference_number:'REF-45',p_notes:'دفعة جزئية',
      p_idempotency_key:expect.stringMatching(/^collect-[0-9a-f-]{36}$/u)});
    releasePayment();await expect(dialog).toHaveCount(0);expect(writes).toHaveLength(1);
  }finally{releasePayment();}
});
