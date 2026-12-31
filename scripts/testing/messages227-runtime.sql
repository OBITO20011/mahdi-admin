-- Run only inside the isolated 227 test transaction.
SET CONSTRAINTS ALL IMMEDIATE;
SET CONSTRAINTS ALL DEFERRED;
CREATE TEMP TABLE before227 ON COMMIT DROP AS SELECT id FROM public.automation_events;
CREATE FUNCTION pg_temp.sent227(p_type text) RETURNS SETOF jsonb LANGUAGE sql AS
  $$SELECT payload FROM public.automation_events WHERE event_type=p_type AND id NOT IN (SELECT id FROM before227)$$;

INSERT INTO auth.users(id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data)
VALUES ('92722700-0000-4000-8000-000000000001','authenticated','authenticated','messages227-owner@example.test',now(),'{}','{}');
INSERT INTO public.profiles(id,full_name,is_active) VALUES ('92722700-0000-4000-8000-000000000001','مالك الاختبار',true)
ON CONFLICT(id) DO UPDATE SET full_name=EXCLUDED.full_name;
INSERT INTO public.units(id,code,name_ar) VALUES ('92722700-0000-4000-8000-000000000011','TEST227-SINGLE','باكيت الاختبار');
INSERT INTO public.categories(id,code,name_ar,is_active) VALUES ('92722700-0000-4000-8000-000000000012','TEST227','فئة الاختبار',true);
INSERT INTO public.branches(id,code,name_ar,is_active) VALUES ('92722700-0000-4000-8000-000000000020','TEST227','فرع الاختبار',true);
INSERT INTO public.warehouses(id,branch_id,code,name_ar,is_active)
VALUES ('92722700-0000-4000-8000-000000000021','92722700-0000-4000-8000-000000000020','TEST227','مستودع الاختبار',true);

-- The proof writes balances and rows directly. Only unrelated guards are paused,
-- inside this rolled-back transaction; every message trigger stays enabled.
ALTER TABLE public.products DISABLE TRIGGER USER;
ALTER TABLE public.products ENABLE TRIGGER trg_sync_stock_alert_from_product;
ALTER TABLE public.inventory_movements DISABLE TRIGGER USER;
ALTER TABLE public.inventory_balances DISABLE TRIGGER lite1_no_balance_changes;
INSERT INTO public.products(id,sku,name_ar,category_id,unit_id,min_stock_level,is_active)
SELECT ('92722700-0000-4000-8000-0000000001'||n)::uuid,'TEST227-'||n,'صنف الاختبار '||n,
  '92722700-0000-4000-8000-000000000012','92722700-0000-4000-8000-000000000011',10,true FROM unnest(ARRAY['01','02','03']) n;

DO $stock$
DECLARE
  warehouse constant uuid := '92722700-0000-4000-8000-000000000021';
  imported constant uuid := '92722700-0000-4000-8000-000000000101';
  stocked constant uuid := '92722700-0000-4000-8000-000000000102';
  family constant uuid := '92722700-0000-4000-8000-000000000103';
  day constant date := (now() AT TIME ZONE 'Asia/Amman')::date;
  counted integer;
  digest jsonb;
BEGIN
  INSERT INTO public.inventory_balances(product_id,warehouse_id,on_hand_quantity,reserved_quantity) VALUES
    (imported,warehouse,0,0),(stocked,warehouse,24,0),(family,warehouse,0,0);
  IF EXISTS (SELECT 1 FROM pg_temp.sent227('out_of_stock')) OR EXISTS (SELECT 1 FROM pg_temp.sent227('low_stock')) THEN
    RAISE EXCEPTION 'MESSAGES227_IMPORT_MUST_STAY_SILENT';
  END IF;
  IF (SELECT count(*) FROM public.stock_alerts WHERE warehouse_id=warehouse AND status='active' AND product_id=imported) <> 1 THEN
    RAISE EXCEPTION 'MESSAGES227_IMPORTED_PRODUCT_MUST_STILL_BE_LISTED';
  END IF;

  -- A family is not a product on the shelf.
  counted := (public.build_business_summary('daily',day-1,day-1,now())->'inventory'->>'outOfStockCount')::integer;
  UPDATE public.products SET is_flavor_master=true WHERE id=family;
  IF EXISTS (SELECT 1 FROM public.stock_alerts WHERE product_id=family AND status='active')
    OR (public.build_business_summary('daily',day-1,day-1,now())->'inventory'->>'outOfStockCount')::integer <> counted-1 THEN
    RAISE EXCEPTION 'MESSAGES227_FAMILY_MUST_NOT_COUNT';
  END IF;

  INSERT INTO public.inventory_movements(product_id,warehouse_id,movement_type,quantity,balance_before,balance_after)
  VALUES (stocked,warehouse,'opening_balance',24,0,24);
  UPDATE public.inventory_balances SET on_hand_quantity=5 WHERE product_id=stocked AND warehouse_id=warehouse;
  IF EXISTS (SELECT 1 FROM pg_temp.sent227('low_stock')) THEN RAISE EXCEPTION 'MESSAGES227_LOW_STOCK_WAITS_FOR_MORNING'; END IF;
  UPDATE sales_lite1.mode SET full_accounting=true WHERE NOT full_accounting;
  PERFORM public.enqueue_low_stock_digest227_internal((day||' 07:59+03')::timestamptz);
  IF EXISTS (SELECT 1 FROM pg_temp.sent227('low_stock_digest')) THEN RAISE EXCEPTION 'MESSAGES227_DIGEST_TOO_EARLY'; END IF;
  PERFORM public.enqueue_low_stock_digest227_internal((day||' 08:01+03')::timestamptz);
  PERFORM public.enqueue_low_stock_digest227_internal((day||' 08:06+03')::timestamptz);
  SELECT payload INTO STRICT digest FROM pg_temp.sent227('low_stock_digest') payload;
  IF digest->>'date' <> day::text OR (digest->>'totalCount')::integer < 1 OR NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(digest->'items') item WHERE item->>'productName'='صنف الاختبار 02'
      AND item->>'availableQuantity'='5' AND item->>'thresholdQuantity'='10' AND item->>'baseUnitName'='باكيت الاختبار'
  ) AND (digest->>'totalCount')::integer <= 15 THEN
    RAISE EXCEPTION 'MESSAGES227_DIGEST_CONTENT:%',digest;
  END IF;

  UPDATE public.inventory_balances SET on_hand_quantity=0 WHERE product_id=stocked AND warehouse_id=warehouse;
  SELECT payload INTO STRICT digest FROM pg_temp.sent227('out_of_stock') payload;
  IF digest->>'productName' <> 'صنف الاختبار 02' OR digest->>'baseUnitName' <> 'باكيت الاختبار' THEN
    RAISE EXCEPTION 'MESSAGES227_OUT_OF_STOCK_CONTENT:%',digest;
  END IF;
END $stock$;

ALTER TABLE public.orders DISABLE TRIGGER USER;
ALTER TABLE public.orders ENABLE TRIGGER trg_enqueue_order_automation_event;
ALTER TABLE public.order_items DISABLE TRIGGER USER;
DO $order$
DECLARE
  website constant uuid := '92722700-0000-4000-8000-000000000201';
  placed constant timestamptz := now() - interval '1 day';
  saved jsonb;
BEGIN
  INSERT INTO public.orders(id,order_number,source,status,delivery_zone,payment_method,subtotal_in_minor_units,delivery_fee_in_minor_units,total_in_minor_units,created_at)
  VALUES (website,'TEST227-ORDER','website','new','inside_ramtha','cash_on_delivery',3000,1000,4000,placed);
  INSERT INTO public.order_items(order_id,product_id,product_name_snapshot,quantity,unit_price_in_minor_units,line_total_in_minor_units) VALUES
    (website,'92722700-0000-4000-8000-000000000101','صنف 1',2,1000,2000),(website,'92722700-0000-4000-8000-000000000102','صنف 2',1,1000,1000);
  IF EXISTS (SELECT 1 FROM pg_temp.sent227('new_order')) THEN RAISE EXCEPTION 'MESSAGES227_ORDER_MESSAGE_BEFORE_ITS_LINES'; END IF;
  SET CONSTRAINTS ALL IMMEDIATE;
  SELECT payload INTO STRICT saved FROM pg_temp.sent227('new_order') payload;
  IF saved->>'itemCount' <> '2' OR saved->>'orderNumber' <> 'TEST227-ORDER' OR saved->>'totalInMinorUnits' <> '4000' THEN
    RAISE EXCEPTION 'MESSAGES227_ORDER_CONTENT:%',saved;
  END IF;

  PERFORM public.scan_core_business_alerts(placed+interval '9 minutes',100);
  IF EXISTS (SELECT 1 FROM pg_temp.sent227('order_unprocessed') p WHERE p->>'orderNumber'='TEST227-ORDER') THEN RAISE EXCEPTION 'MESSAGES227_LATE_ORDER_TOO_EARLY'; END IF;
  PERFORM public.scan_core_business_alerts(placed+interval '10 minutes',100);
  SELECT payload INTO STRICT saved FROM pg_temp.sent227('order_unprocessed') payload WHERE payload->>'orderNumber'='TEST227-ORDER';
  IF saved->>'thresholdMinutes' <> '10' OR saved->>'status' <> 'new' THEN RAISE EXCEPTION 'MESSAGES227_LATE_ORDER_CONTENT:%',saved; END IF;
END $order$;

ALTER TABLE public.cash_shifts DISABLE TRIGGER USER;
ALTER TABLE public.cash_shifts ENABLE TRIGGER trg_enqueue_closed_shift_automation_event;
ALTER TABLE public.cash_shifts DROP CONSTRAINT cash_shifts_closing_report_snapshot_integrity_check, DROP CONSTRAINT cash_shifts_lifecycle_check;
ALTER TABLE public.deferred_cheques DISABLE TRIGGER USER;
DO $shift$
DECLARE
  owner constant uuid := '92722700-0000-4000-8000-000000000001';
  branch constant uuid := '92722700-0000-4000-8000-000000000020';
  day constant date := (now() AT TIME ZONE 'Asia/Amman')::date;
  saved jsonb;
BEGIN
  INSERT INTO public.cash_shifts(id,shift_number,branch_id,opened_by,opening_cash_in_minor_units,status,opened_at)
  VALUES ('92722700-0000-4000-8000-000000000301','TEST227-SHIFT',branch,owner,10000,'open',now()-interval '3 hours');
  UPDATE public.cash_shifts SET status='closed',closed_at=now(),actual_cash_in_minor_units=10000 WHERE shift_number='TEST227-SHIFT';
  SELECT payload INTO STRICT saved FROM pg_temp.sent227('shift_closed') payload;
  IF saved->>'openedByName' <> 'مالك الاختبار' OR (saved->>'openedAt')::timestamptz <> now()-interval '3 hours' THEN
    RAISE EXCEPTION 'MESSAGES227_SHIFT_CONTENT:%',saved;
  END IF;

  INSERT INTO public.deferred_cheques(tracking_number,direction,cheque_number,bank_name,due_date,amount_in_minor_units,branch_id,created_by,changed_by,supplier_id)
  SELECT 'TEST227-'||days,'outgoing','T227'||days,'بنك الاختبار',day+days,1000,branch,owner,owner,supplier.id
  FROM generate_series(0,2) days CROSS JOIN (SELECT id FROM public.suppliers ORDER BY id LIMIT 1) supplier;
  PERFORM public.scan_deferred_cheque_alerts_internal(now());
  IF (SELECT array_agg(p->>'trackingNumber') FROM pg_temp.sent227('cheque_due') p WHERE p->>'trackingNumber' LIKE 'TEST227-%') IS DISTINCT FROM ARRAY['TEST227-1'] THEN
    RAISE EXCEPTION 'MESSAGES227_CHEQUE_ONE_DAY_BEFORE';
  END IF;
END $shift$;

DO $access$
DECLARE denied text;
BEGIN
  FOREACH denied IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    IF has_function_privilege(denied,'public.enqueue_low_stock_digest227_internal(timestamptz)','EXECUTE') THEN
      RAISE EXCEPTION 'MESSAGES227_DIGEST_MUST_STAY_PRIVATE:%',denied;
    END IF;
  END LOOP;
END $access$;
