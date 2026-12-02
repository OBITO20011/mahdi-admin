import React from 'react';
import {receiptLineDescription,receiptMoney,type ReceiptDocumentData} from './commercialReceipt';
import {exchangeFundingLines} from './exchangeFunding';
import {formatExactMinorJod} from './exactMoney';

/** One stateless template for POS, order-history reprints and token-authorized public receipts. */
export function ReceiptDocument({receipt}:{receipt:ReceiptDocumentData}){
  return <article dir="rtl" data-testid="sale-receipt-document" className="pos-receipt-print" style={{background:'#fff',color:'#111827',padding:'12px',fontFamily:'Arial,Tahoma,sans-serif',fontSize:'12px',lineHeight:1.8,overflowWrap:'anywhere'}}>
    <header style={{textAlign:'center',borderBottom:'1px dashed #9ca3af',paddingBottom:8}}>
      <img src="/nawasrah-receipt-logo.png" alt="" width="96" height="96" style={{display:'block',objectFit:'contain',margin:'0 auto 4px'}}/>
      <h2 style={{fontSize:15,fontWeight:800,margin:0}}>{receipt.businessName}</h2>
      {receipt.branch.name&&<p style={{margin:0}}>{receipt.branch.name}</p>}
      {(receipt.branch.address||receipt.branch.phone)&&<p style={{margin:0}}>{[receipt.branch.address,receipt.branch.phone].filter(Boolean).join(' | ')}</p>}
      <p style={{margin:0}}>رقم الفاتورة: <bdi dir="ltr">{receipt.number}</bdi></p>
      <p style={{margin:0}}>{receipt.createdAt?new Date(receipt.createdAt).toLocaleString('ar-JO-u-nu-latn'):'التاريخ في الإيصال المحفوظ'}</p>
    </header>
    {receipt.customerName&&<p>العميل: {receipt.customerName}</p>}
    <ul aria-label="أصناف الوصل" style={{padding:0,margin:'8px 0',listStyle:'none'}}>
      {receipt.lines.map(line=><li key={line.key} data-receipt-line style={{display:'flex',alignItems:'start',justifyContent:'space-between',gap:12,padding:'6px 0',borderBottom:'1px dashed #d1d5db'}}>
        <span><strong>{line.name}</strong><br/><span data-receipt-line-description>{receiptLineDescription(line)}</span></span>
        <bdi dir="ltr" style={{whiteSpace:'nowrap'}}>{line.totalInMinorUnitsExact?formatExactMinorJod(line.totalInMinorUnitsExact):receiptMoney(line.totalInMinorUnits)}</bdi>
      </li>)}
    </ul>
    <dl style={{margin:0}}>
      {receipt.exchangeFunding?<ReceiptExactAmount label="المجموع الفرعي" amount={receipt.exchangeFunding.newTotalInMinorUnits}/>:<ReceiptAmount label="المجموع الفرعي" amount={receipt.subtotalInMinorUnits}/>}
      {receipt.discountInMinorUnits>0&&<ReceiptAmount label="الخصم" amount={receipt.discountInMinorUnits}/>}
      {receipt.deliveryInMinorUnits>0&&<ReceiptAmount label="التوصيل" amount={receipt.deliveryInMinorUnits}/>}
      {receipt.exchangeFunding?<ReceiptExactAmount label="الإجمالي" amount={receipt.exchangeFunding.newTotalInMinorUnits}/>:<ReceiptAmount label="الإجمالي" amount={receipt.totalInMinorUnits}/>}
      <div style={{display:'flex',justifyContent:'space-between',gap:12}}><dt>طريقة الدفع</dt><dd style={{margin:0}}>{receipt.paymentLabel}</dd></div>
      {receipt.exchangeFunding&&<div aria-label="مقابل التبديل وفرق المال" style={{margin:'8px 0',borderTop:'1px dashed #9ca3af',paddingTop:6}}>
        <dt>تفصيل التبديل</dt><dd style={{margin:0}}>{exchangeFundingLines(receipt.exchangeFunding).map(line=><p key={line} style={{margin:0,fontWeight:700}}>{line}</p>)}</dd>
      </div>}
      {receipt.paidInMinorUnits!==undefined&&<ReceiptAmount label="المدفوع" amount={receipt.paidInMinorUnits}/>}
      {(receipt.remainingInMinorUnits??0)>0&&<ReceiptAmount label={receipt.balanceLabel??'المتبقي على العميل'} amount={receipt.remainingInMinorUnits!}/>}
      {(receipt.changeInMinorUnits??0)>0&&<ReceiptAmount label="الباقي للزبون" amount={receipt.changeInMinorUnits!}/>}
    </dl>
    <footer style={{textAlign:'center',borderTop:'1px dashed #9ca3af',marginTop:8,paddingTop:8}}>شكراً لتعاملكم معنا</footer>
  </article>;
}
function ReceiptAmount({label,amount}:{label:string;amount:number}){
  return <div style={{display:'flex',justifyContent:'space-between',gap:12}}><dt>{label}</dt><dd style={{margin:0,fontWeight:700}}><bdi dir="ltr">{receiptMoney(amount)}</bdi></dd></div>;
}
function ReceiptExactAmount({label,amount}:{label:string;amount:string}){
 return <div style={{display:'flex',justifyContent:'space-between',gap:12}}><dt>{label}</dt><dd style={{margin:0,fontWeight:700}}><bdi dir="ltr">{formatExactMinorJod(amount)}</bdi></dd></div>;
}
export function ReceiptPrintStyle(){return <style>{`@media print {
  @page { size:80mm auto; margin:4mm; background:#fff; }
  html,body { color-scheme:light!important;background:#fff!important;color:#111827!important; }
  body * { visibility:hidden!important; }
  .pos-receipt-print,.pos-receipt-print * { visibility:visible!important; }
  .pos-receipt-print { position:absolute!important;inset:0!important;width:72mm!important;margin:0 auto!important;padding:3mm!important;border:0!important;box-shadow:none!important;color:#111827!important;background:#fff!important;direction:rtl!important; }
}`}</style>;}
