import React from 'react';
import {createRoot} from 'react-dom/client';
import '../src/index.css';
import {Header} from '../src/components/common/Header';
import {storeEngine, useAppStoreSelector} from '../src/stores/useAppStore';

if (new URL(import.meta.env.VITE_SUPABASE_URL ?? "").origin !== 'http://127.0.0.1:4176') {
  throw new Error('Branch harness requires the isolated loopback API.');
}

const user = new URLSearchParams(location.search).get('user') === 'other' ? 'branch-user-other' : 'branch-user-first';
storeEngine.setCurrentUser({id:user, role:'Owner', themeMode:'light', name:'اختبار الفرع'});
void storeEngine.refreshReferenceDataFromSupabase();

function Harness() {
  const shift = useAppStoreSelector(state => state.currentShift);
  return <><Header /><output data-testid="current-shift-branch">{shift?.branchId ?? ''}</output></>;
}
createRoot(document.getElementById('root')!).render(<Harness />);
