import {expect,test} from './isolated-test';

test('branch selection survives reload per user and invalid preferences fall back to the go-live main branch', async ({page}) => {
  const first = {id:'local-amman', name_ar:'فرع عمان الرئيسي', code:'BR-RAMTHA-01'};
  const second = {id:'local-shop', name_ar:'فرع اليوم الكامل', code:'BR-SHOP-01'};
  let branches = [first,second];
  let configuredMain = second.id;
  let mainReads = 0;
  const financeReads: string[] = [];
  let releasePreviousRead: () => void = () => undefined;
  const previousRead = new Promise<void>(resolve => { releasePreviousRead = resolve; });
  await page.route('**/rest/v1/branches?*',route => route.fulfill({json:branches}));
  await page.route('**/rest/v1/rpc/get_go_live_setup_status_v1',route => {
    mainReads += 1;
    return route.fulfill({json:{mainBranchId:configuredMain}});
  });
  await page.route('**/rest/v1/rpc/get_expense_shift_center',async route => {
    const branch = route.request().postDataJSON().p_branch_id;
    financeReads.push(branch);
    if (financeReads.length === 1) await previousRead;
    return route.fulfill({json:{success:true, expenses:[], recentShifts:[],
      currentShift:{id:'shift-'+branch, branchId:branch, shiftNumber:'SHIFT-'+branch},
    }});
  });
  await page.goto('/e2e/ui-audit-branch-harness.html');
  const selector = page.getByRole('button',{name:'اختيار الفرع'});
  const shiftBranch = page.getByTestId('current-shift-branch');
  await expect(selector).toContainText(second.name_ar);
  await expect.poll(() => financeReads).toEqual([second.id]);
  expect(mainReads).toBe(1);

  await selector.click();
  await page.getByRole('button',{name:first.name_ar}).click();
  await expect(shiftBranch).toHaveText(first.id);
  const oldResponse = page.waitForResponse(response => response.url().endsWith('get_expense_shift_center')
    && response.request().postDataJSON().p_branch_id === second.id);
  releasePreviousRead();
  await oldResponse;
  await expect(shiftBranch).toHaveText(first.id);
  const beforeReload = financeReads.length;
  await page.reload();
  await expect(selector).toContainText(first.name_ar);
  await expect(shiftBranch).toHaveText(first.id);
  expect(mainReads).toBe(1);
  expect(financeReads.slice(beforeReload)).toEqual([first.id]);

  await page.goto('/e2e/ui-audit-branch-harness.html?user=other');
  await expect(selector).toContainText(second.name_ar);
  await expect(shiftBranch).toHaveText(second.id);
  expect(mainReads).toBe(2);

  branches = [second,{id:'local-third',name_ar:'الفرع الثالث',code:'THIRD'}];
  configuredMain = second.id;
  await page.goto('/e2e/ui-audit-branch-harness.html');
  await expect(selector).toContainText(second.name_ar);
  await expect(shiftBranch).toHaveText(second.id);
  expect(mainReads).toBe(3);
});
