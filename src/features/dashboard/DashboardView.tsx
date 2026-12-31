import {fetchAccountingHome} from '../../services/supabase/reportingDispatch.service';
import type {SalesOnlyHomeData} from '../../services/supabase/salesOnlyHome.service';
import type {OperatingMode} from '../../services/supabase/operatingMode.service';
import {SalesOnlyDashboardView} from './SalesOnlyDashboardView';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { Card, UiButton } from '../../components/ui';
import { subscribeToDashboardRealtime } from '../../services/supabase/dashboard.service';
import { fetchInventoryProductPageFromSupabase } from '../../services/supabase/inventory.service';
import { useAppStoreActions, useAppStoreSelector } from '../../stores/useAppStore';
import type { HomeDashboardData } from '../../types/dashboard';
import {useAuthStore} from '../../stores/useAuthStore';
import {useSalesHistory} from '../../hooks/useSalesHistory';
import {canReadSalesHistory} from '../../utils/salesHistory';
import {SalesInvoiceDialog} from '../salesHistory/SalesInvoiceDialog';
import { DashboardHome } from './DashboardHome';

export const DashboardView:React.FC<{operatingMode?:OperatingMode}>=({operatingMode='full'})=>{const {user}=useAuthStore(),actor=user?.id??'',branch=useAppStoreSelector(s=>s.activeBranch.id);return operatingMode==='sales-only'?<SalesOnlyDashboardView/>:<FullDashboardView key={actor+':'+branch}/>;};
const FullDashboardView: React.FC = () => {
  const branchId=useAppStoreSelector(state=>state.activeBranch.id);
  const currentUserName = useAppStoreSelector((state) => state.currentUser.name);
  const currentShift = useAppStoreSelector((state) => state.currentShift);
  const { openModal, setActiveTab } = useAppStoreActions();
  const {roles,roleName,user}=useAuthStore();
  const canReadSales=canReadSalesHistory(roles,roleName);
  const salesHistory=useSalesHistory({page:1,pageSize:5,period:'day',salesOnly:true},canReadSales,user?.id);
  const [invoiceId,setInvoiceId]=useState<string|null>(null);
  useEffect(()=>{setInvoiceId(null);},[user?.id,canReadSales]);
  const [data, setData] = useState<HomeDashboardData|SalesOnlyHomeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const [stockAlertCount, setStockAlertCount] = useState<number|null>(null);
  const refreshPromiseRef = useRef<Promise<void> | null>(null);
  const queuedRefreshRef = useRef(false);
  const mountedRef = useRef(true);

  // The dashboard payload also counts products sold by a single unit as stock
  // issues, so the alert reads the inventory screen's own low/out counts.
  const loadStockAlerts = useCallback(async () => {
    try {
      const {metrics} = await fetchInventoryProductPageFromSupabase({page: 1, pageSize: 1});
      if (mountedRef.current) setStockAlertCount(metrics.lowStock + metrics.outOfStock);
    } catch {
      if (mountedRef.current) setStockAlertCount(null);
    }
  }, []);

  const loadDashboard = useCallback(async (silent = false) => {
    if (refreshPromiseRef.current) {
      queuedRefreshRef.current = true;
      return refreshPromiseRef.current;
    }
    const refresh = async () => {
      if (!silent && mountedRef.current) setLoading(true);
      if (mountedRef.current) setError(null);
      do {
        queuedRefreshRef.current = false;
        try{const result=await fetchAccountingHome(branchId);if(!mountedRef.current)return;setData(result);setError(null);void loadStockAlerts();}catch{if(!mountedRef.current)return;setData(null);setError('تعذر التحقق من مركز اليوم. أعد القراءة؛ لا تعتمد أرقاماً ناقصة. (REPORTING-01)');}
      } while (queuedRefreshRef.current && mountedRef.current);
      if (!silent && mountedRef.current) setLoading(false);
    };
    const promise = refresh().finally(() => { refreshPromiseRef.current = null; });
    refreshPromiseRef.current = promise;
    return promise;
  }, [branchId, loadStockAlerts]);

  useEffect(() => {
    mountedRef.current = true;
    void loadDashboard();
    const unsubscribe = subscribeToDashboardRealtime(() => void loadDashboard(true), setRealtimeConnected);
    return () => {
      mountedRef.current = false;
      queuedRefreshRef.current = false;
      unsubscribe();
    };
  }, [loadDashboard]);

  if (loading && !data) return <div dir="rtl" role="status" aria-label="جاري تحميل الرئيسية" className="space-y-4 p-4 lg:p-8"><div className="h-32 animate-pulse rounded-2xl bg-nw-surface" /><div className="h-64 animate-pulse rounded-2xl bg-nw-surface" /></div>;
  if (error && !data) return <div dir="rtl" className="p-4 lg:p-8"><Card role="alert" className="text-center"><AlertCircle className="mx-auto h-7 w-7 text-nw-bad" aria-hidden="true" /><h1 className="mt-3 font-bold">تعذر تحميل مركز اليوم</h1><p className="mt-2 text-sm text-nw-muted">{error}</p><UiButton className="mt-5" onClick={() => void loadDashboard()}><RefreshCw className="h-4 w-4" aria-hidden="true" />إعادة المحاولة</UiButton></Card></div>;
  if (!data) return null;
  return <><DashboardHome salesHistory={canReadSales?salesHistory:undefined} onSalesHistory={()=>setActiveTab('sales_history')} onInvoice={setInvoiceId} data={data} currentUserName={currentUserName} currentShift={currentShift} loading={loading} error={error} realtimeConnected={realtimeConnected} stockAlertCount={stockAlertCount}
    onRefresh={() => {void loadDashboard();void salesHistory.reload();}} onOrders={() => setActiveTab('orders')} onAccounts={() => setActiveTab('accounts')}
    onInventory={() => setActiveTab('inventory')} onProducts={() => setActiveTab('products')} onShift={() => setActiveTab('shifts')}
    onSell={() => setActiveTab('pos')} onReceive={(productId) => openModal('receive_goods', productId ? { productId } : undefined)} onExpense={() => openModal('add_expense')} onCheques={()=>setActiveTab('cheques')} />{invoiceId&&canReadSales&&<SalesInvoiceDialog orderId={invoiceId} onClose={()=>setInvoiceId(null)} onChanged={async()=>{await loadDashboard(true);await salesHistory.reload();}}/>}</>;
};
