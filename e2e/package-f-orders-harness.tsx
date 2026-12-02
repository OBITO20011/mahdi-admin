import {supabase} from '../src/lib/supabase';
import {startOrUpdateOrderDeliveryInSupabase} from '../src/services/supabase/orders.service';
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/ibm-plex-sans-arabic/400.css';
import '@fontsource/ibm-plex-sans-arabic/500.css';
import '@fontsource/ibm-plex-sans-arabic/600.css';
import '@fontsource/ibm-plex-sans-arabic/700.css';
import '../src/index.css';
import { OrdersCenterView, OrdersWorkbench } from '../src/features/orders/OrdersCenterView';
import { OrderDetailModal } from '../src/features/orders/OrderDetailModal';
import { AdminToast } from '../src/components/layout/AdminToast';
import { useAppStoreSelector } from '../src/stores/useAppStore';
import { SideNav } from '../src/components/layout/SideNav';
import { Header } from '../src/components/common/Header';
import { BottomTabs } from '../src/components/layout/BottomTabs';
import { authStoreEngine, type AuthState } from '../src/stores/useAuthStore';
import { storeEngine, type AppState } from '../src/stores/useAppStore';
import { matchesOperationalOrderFilter, type OperationalOrderFilter } from '../src/utils/orderCalculations';
import type { OperationalOrdersSort } from '../src/services/supabase/orders.service';
import { orderListFixture, ordersFixture } from './package-f-orders.fixture';
import {wizard215Scenario} from './aftercare215-wizard.fixture';

const params = new URLSearchParams(location.search);
const theme = params.get('theme') === 'dark' ? 'dark' : 'light';
document.documentElement.dataset.theme = theme;
document.documentElement.classList.toggle('theme-light', theme === 'light');
document.documentElement.classList.toggle('theme-dark', theme === 'dark');
const auth = authStoreEngine as unknown as { state: AuthState; getState: () => AuthState; initAuth: () => Promise<void> };
auth.state = { ...auth.getState(), roleName: 'owner', roles: ['owner'], isAuthenticated: true, isLoading: false };
auth.initAuth = async () => undefined;
storeEngine.setCurrentUser({ id: 'orders-fixture-user', name: 'مهدي النواصرة', role: 'Owner', themeMode: theme, avatarUrl: '' });
const engine = storeEngine as unknown as { state: AppState; refreshOrdersFromSupabase: () => Promise<void>; refreshStockNotificationsFromSupabase: () => Promise<[]> };
engine.state.activeBranch = { id: 'orders-branch', name: 'الفرع الرئيسي', address: '', city: 'الرمثا', phone: '', isMain: true };
engine.state.branches = [engine.state.activeBranch];
engine.state.notifications = [];
engine.state.newOrdersCount = 1;
engine.refreshOrdersFromSupabase = async () => undefined;
engine.refreshStockNotificationsFromSupabase = async () => [];
storeEngine.setActiveTab('orders');
const fixture = structuredClone(ordersFixture);
const list = structuredClone(orderListFixture);
if(params.has('liteRecipient')){
 fixture[1].accountingTracked=false;fixture[1].status=list[1].status='new';fixture[1].customerName=list[1].customerName='مستلم الطلب المقترح';
 fixture[1].recipientProposal={proposed:true,recipient:{fullName:'مستلم الطلب المقترح',governorate:'إربد',city:'الرمثا',area:'حي التوصيل',street:'شارع التوصيل'},customerCard:{fullName:'اسم البطاقة المحفوظ',governorate:null,defaultAddress:'عنوان البطاقة المحفوظ'}};
 fixture[1].items.forEach(item=>{item.accountingTracked=false;item.costPrice=null;});
}
if (params.has('long')) {
  fixture[1].customerName = list[1].customerName = 'سوبرماركت الحي الكبير للمواد التموينية والمنتجات الغذائية والمشروبات';
  fixture[1].items[0].productName = 'عصير البرتقال الطبيعي عبوة عائلية طويلة الاسم للمراجعة على الشاشات الصغيرة';
}
if(params.has('liteDelivery')){const actor='92600000-0000-4000-8000-000000000001';auth.state.user={id:actor} as AuthState['user'];fixture[1].accountingTracked=false;fixture[1].items.forEach(item=>{item.accountingTracked=false;item.costPrice=null;});if(!supabase)throw Error('LOCAL_CLIENT_REQUIRED');supabase.auth.getUser=async()=>({data:{user:{id:actor} as NonNullable<AuthState['user']>},error:null});}
if(params.has('liteReceipt')){
 fixture[1].accountingTracked=false;fixture[1].publicReceiptUrl='http://127.0.0.1:4174/#receipt=92600000-0000-4000-8000-000000000935';
 fixture[1].items.forEach(item=>{item.accountingTracked=false;item.costPrice=null;});
}
// Owner item 5 (2026-11-20): completed invoice with the returns panel, for laptop-width overflow checks.
if(params.has('aftercare')){const {order}=wizard215Scenario('cash');fixture[1]=structuredClone(order);Object.assign(list[1],{id:order.id,status:order.status,orderNumber:order.orderNumber});
 if(supabase)supabase.auth.getUser=async()=>({data:{user:{id:'92600000-0000-4000-8000-000000000070'}},error:null}) as Awaited<ReturnType<NonNullable<typeof supabase>['auth']['getUser']>>;}
const Harness = () => {
  const [filter, setFilter] = useState<OperationalOrderFilter>('all');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<OperationalOrdersSort>('newest');
  const [selected, setSelected] = useState<string | null>(params.has('select') || innerWidth >= 1024 ? fixture[1].id : null);
  const [action, setAction] = useState('');
  const toast = useAppStoreSelector(state => state.toast);
  // Presentation fixture only; real reader and action contracts are exercised separately.
  const actions = storeEngine as unknown as Record<string, unknown>;
  for (const method of params.has('live') ? [] : ['confirmOrder', 'cancelOrder', 'advanceOrderStatus', 'startOrUpdateOrderDelivery', 'completeWebsiteOrderWithSettlement', 'openCustomerProfile']) {
    if (method === 'completeWebsiteOrderWithSettlement' && params.has('settlementCopy')) continue;
    actions[method] = async (...args: unknown[]) => { setAction(JSON.stringify({ method, args })); return method === 'startOrUpdateOrderDelivery' ? { success: true, trackingUrl: '/#track=fixture', driverPhone: '0791234567' } : true; };
  }
  if(params.has('liteDelivery'))actions.startOrUpdateOrderDelivery=async(orderId:string,eta:number,phone:string,notes?:string)=>{const result=await startOrUpdateOrderDeliveryInSupabase(orderId,eta,phone,notes);if(!result.success)storeEngine.setToast(result.error??'تعذر التوصيل','error');return result;};
  const rows = list.filter((order) => matchesOperationalOrderFilter(order.status, filter) && `${order.orderNumber} ${order.customerName} ${order.customerPhone}`.includes(search));
  if (sort === 'oldest') rows.reverse();
  const current = fixture.find((order) => order.id === selected);
  const counts = Object.fromEntries((['all', 'action', 'active', 'completed', 'returned', 'cancelled'] as OperationalOrderFilter[]).map((value) => [value, list.filter((order) => matchesOperationalOrderFilter(order.status, value)).length]));
  return <div dir="rtl" className="flex h-[100dvh] bg-nw-bg font-sans text-nw-text">
    <SideNav /><div className="flex min-w-0 flex-1 flex-col"><Header />
      <main data-testid="orders-scroll" className="min-h-0 flex-1 overflow-y-auto">
        {params.has('live') ? <OrdersCenterView /> : <OrdersWorkbench orders={rows} activeFilter={filter} counts={counts} summary={{ review: 1, active: 3, due: 0 }} searchQuery={search} sort={sort} page={1} totalCount={rows.length} totalPages={1} selectedOrderId={selected}
          sourceFor={(id) => fixture.find((order) => order.id === id)?.source} loading={false} refreshing={false} error={null}
          onOpen={setSelected} onFilter={setFilter} onSearch={setSearch} onSort={setSort} onPage={() => undefined} onRefresh={() => setAction('refresh')}
          detail={current && <OrderDetailModal key={current.id} embedded order={current} onClose={() => setSelected(null)} onOrderChanged={async () => setAction((value) => `${value}|changed`)} />} />}
        {params.has('settlementCopy') && <AdminToast toast={toast}/>}
        <output data-testid="orders-action" className="sr-only">{action}</output>
      </main><div className="lg:hidden"><BottomTabs /></div>
    </div>
  </div>;
};
createRoot(document.getElementById('root')!).render(<Harness />);
