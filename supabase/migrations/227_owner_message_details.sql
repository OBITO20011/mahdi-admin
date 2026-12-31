-- Owner messages: correct stock counts, no import flood, and the details the
-- approved Telegram wording needs. Reads and message payloads only: no sale,
-- price, cost, cash, balance or permission changes.
BEGIN;

DO $history227$
BEGIN
  IF (SELECT count(*) FROM supabase_migrations.schema_migrations) <> 186
     OR (SELECT max(version::integer) FROM supabase_migrations.schema_migrations) <> 226
     OR EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '221')
  THEN
    RAISE EXCEPTION 'MESSAGES227_EXACT226_HISTORY_REQUIRED';
  END IF;
END;
$history227$;

-- One new message type: the morning list of products that are running low.
ALTER TABLE public.automation_events DROP CONSTRAINT automation_events_event_type_check;
ALTER TABLE public.automation_events ADD CONSTRAINT automation_events_event_type_check CHECK (event_type IN (
  'new_order','low_stock','out_of_stock','shift_closed','order_unprocessed','order_near_expiry','order_expired',
  'shift_close_reminder','shift_close_overdue','purchase_order_overdue','expense_daily_threshold','business_alert_recovery',
  'business_daily_summary','business_weekly_summary','business_integrity_warning','cheque_due','cheque_returned','low_stock_digest'
));

CREATE OR REPLACE FUNCTION public.enqueue_automation_event(p_event_key text, p_event_type text, p_entity_id uuid, p_payload jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_event_id UUID;v_event_key TEXT:=NULLIF(TRIM(p_event_key),'');v_payload JSONB:=COALESCE(p_payload,'{}'::JSONB);
BEGIN
  IF v_event_key IS NULL OR length(v_event_key)>300 THEN RAISE EXCEPTION 'Invalid automation event key.';END IF;
  IF p_event_type NOT IN('new_order','low_stock','out_of_stock','shift_closed','order_unprocessed','order_near_expiry','order_expired',
    'shift_close_reminder','shift_close_overdue','purchase_order_overdue','expense_daily_threshold','business_alert_recovery',
    'business_daily_summary','business_weekly_summary','business_integrity_warning','cheque_due','cheque_returned','low_stock_digest') THEN
    RAISE EXCEPTION 'Invalid automation event type.';
  END IF;
  IF p_entity_id IS NULL THEN RAISE EXCEPTION 'Automation event entity is required.';END IF;
  IF jsonb_typeof(v_payload)<>'object' OR octet_length(v_payload::TEXT)>32768 THEN RAISE EXCEPTION 'Invalid automation event payload.';END IF;
  INSERT INTO public.automation_events(event_key,event_type,entity_id,payload) VALUES(v_event_key,p_event_type,p_entity_id,v_payload)
  ON CONFLICT(event_key) DO NOTHING RETURNING id INTO v_event_id;
  IF v_event_id IS NULL THEN SELECT id INTO v_event_id FROM public.automation_events WHERE event_key=v_event_key;END IF;
  RETURN v_event_id;
END;
$function$;

-- A flavor family holds no stock of its own; only its flavors are counted.
CREATE OR REPLACE FUNCTION public._build_business_summary_before_phase6(p_summary_type text, p_period_start date, p_period_end date, p_generated_at timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_timezone TEXT;
  v_period_start TIMESTAMPTZ;
  v_period_end TIMESTAMPTZ;
  v_result JSONB;
BEGIN
  IF p_summary_type NOT IN ('daily', 'weekly')
    OR p_period_start IS NULL OR p_period_end IS NULL
    OR p_generated_at IS NULL
    OR (p_summary_type = 'daily' AND p_period_start <> p_period_end)
    OR (p_summary_type = 'weekly' AND p_period_end <> p_period_start + 6)
  THEN
    RAISE EXCEPTION 'Invalid Business summary period.';
  END IF;

  SELECT business_timezone INTO STRICT v_timezone
  FROM public.business_alert_settings WHERE id = true;
  v_period_start := p_period_start::TIMESTAMP AT TIME ZONE v_timezone;
  v_period_end := (p_period_end + 1)::TIMESTAMP AT TIME ZONE v_timezone;

  WITH completion_events AS (
    SELECT DISTINCT ON (osh.order_id)
      osh.order_id,
      osh.created_at AS completed_at
    FROM public.order_status_history osh
    JOIN public.orders o ON o.id = osh.order_id
    WHERE osh.new_status = 'completed'
      AND osh.created_at >= v_period_start
      AND osh.created_at < v_period_end
    ORDER BY osh.order_id, osh.created_at
  ),
  completed_orders AS (
    SELECT o.*, ce.completed_at
    FROM completion_events ce
    JOIN public.orders o ON o.id = ce.order_id
    WHERE o.status IN ('completed', 'returned')
  ),
  item_basis AS (
    SELECT
      co.id AS order_id,
      COALESCE(co.discount_in_minor_units, 0)::BIGINT AS order_discount,
      oi.id AS order_item_id,
      COALESCE(oi.line_total_in_minor_units, 0)::BIGINT AS line_total,
      COALESCE(oi.cogs_in_minor_units, 0)::BIGINT AS cogs,
      SUM(COALESCE(oi.line_total_in_minor_units, 0)) OVER (
        PARTITION BY co.id
      )::BIGINT AS lines_subtotal,
      ROW_NUMBER() OVER (
        PARTITION BY co.id ORDER BY oi.created_at NULLS LAST, oi.id
      ) AS allocation_rank
    FROM completed_orders co
    JOIN public.order_items oi ON oi.order_id = co.id
  ),
  base_allocations AS (
    SELECT *,
      CASE
        WHEN order_discount > 0 AND lines_subtotal > 0
          THEN (order_discount * line_total) / lines_subtotal
        ELSE 0
      END::BIGINT AS base_discount
    FROM item_basis
  ),
  discounted_items AS (
    SELECT *,
      (
        base_discount + CASE
          WHEN allocation_rank <= (
            order_discount - SUM(base_discount) OVER (PARTITION BY order_id)
          ) THEN 1 ELSE 0
        END
      )::BIGINT AS allocated_discount
    FROM base_allocations
  ),
  sales AS (
    SELECT
      COUNT(*)::INTEGER AS order_count,
      COALESCE(SUM(total_in_minor_units), 0)::BIGINT AS gross_sales,
      COALESCE(SUM(total_in_minor_units) FILTER (
        WHERE payment_method IN ('cash', 'cash_on_delivery')
      ), 0)::BIGINT AS cash_sales,
      COALESCE(SUM(total_in_minor_units) FILTER (
        WHERE payment_method = 'cliq'
      ), 0)::BIGINT AS cliq_sales,
      COALESCE(SUM(total_in_minor_units) FILTER (
        WHERE payment_method = 'debt'
      ), 0)::BIGINT AS credit_sales,
      COALESCE(SUM(total_in_minor_units) FILTER (
        WHERE COALESCE(payment_method, 'unknown') NOT IN (
          'cash', 'cash_on_delivery', 'cliq', 'debt'
        )
      ), 0)::BIGINT AS other_sales
    FROM completed_orders
  ),
  item_totals AS (
    SELECT
      COALESCE(SUM(cogs), 0)::BIGINT AS cogs,
      COALESCE(SUM(line_total - allocated_discount - cogs), 0)::BIGINT
        AS gross_profit,
      COALESCE(SUM(allocated_discount), 0)::BIGINT AS allocated_discounts
    FROM discounted_items
  ),
  returns AS (
    SELECT
      COUNT(*)::INTEGER AS return_count,
      COALESCE(SUM(sr.refund_amount_in_minor_units), 0)::BIGINT AS refunds,
      COALESCE((
        SELECT SUM(oi.cogs_in_minor_units)
        FROM public.sales_returns restocked_return
        JOIN public.order_items oi ON oi.order_id = restocked_return.order_id
        WHERE restocked_return.stock_disposition = 'restock'
          AND restocked_return.created_at >= v_period_start
          AND restocked_return.created_at < v_period_end
      ), 0)::BIGINT AS recovered_cogs
    FROM public.sales_returns sr
    WHERE sr.created_at >= v_period_start AND sr.created_at < v_period_end
  ),
  expenses AS (
    SELECT
      COUNT(*)::INTEGER AS expense_count,
      COALESCE(SUM(amount_in_minor_units), 0)::BIGINT AS total_expenses,
      COALESCE(SUM(amount_in_minor_units) FILTER (
        WHERE payment_method = 'cash'
      ), 0)::BIGINT AS cash_expenses,
      COALESCE(SUM(amount_in_minor_units) FILTER (
        WHERE payment_method = 'cliq'
      ), 0)::BIGINT AS cliq_expenses
    FROM public.operational_expenses
    WHERE created_at >= v_period_start AND created_at < v_period_end
      AND COALESCE(is_reversed, false) = false
  ),
  purchases AS (
    SELECT
      COUNT(*)::INTEGER AS receipt_count,
      COALESCE(SUM(total_in_minor_units), 0)::BIGINT AS total_purchases,
      COALESCE(SUM(amount_paid_in_minor_units), 0)::BIGINT AS paid,
      COALESCE(SUM(amount_due_in_minor_units), 0)::BIGINT AS due
    FROM public.supplier_receipts
    WHERE status = 'completed'
      AND received_at >= v_period_start AND received_at < v_period_end
  ),
  receivables AS (
    SELECT
      COUNT(*) FILTER (
        WHERE GREATEST(total_in_minor_units - amount_paid_in_minor_units, 0) > 0
      )::INTEGER AS order_count,
      COUNT(DISTINCT customer_id) FILTER (
        WHERE GREATEST(total_in_minor_units - amount_paid_in_minor_units, 0) > 0
      )::INTEGER AS customer_count,
      COALESCE(SUM(
        GREATEST(total_in_minor_units - amount_paid_in_minor_units, 0)
      ), 0)::BIGINT AS due
    FROM public.orders
    WHERE status = 'completed'
      AND payment_status IN ('unpaid', 'partially_paid')
  ),
  payables AS (
    SELECT
      COUNT(*) FILTER (WHERE current_balance_in_minor_units > 0)::INTEGER
        AS supplier_count,
      COALESCE(SUM(current_balance_in_minor_units), 0)::BIGINT AS due
    FROM public.suppliers
    WHERE COALESCE(is_active, true) = true
  ),
  inventory AS (
    SELECT
      COUNT(*) FILTER (
        WHERE p.is_active = true AND ib.available_quantity = 0
      )::INTEGER AS out_of_stock,
      COUNT(*) FILTER (
        WHERE p.is_active = true
          AND ib.available_quantity > 0
          AND ib.available_quantity <= p.min_stock_level
      )::INTEGER AS low_stock
    FROM public.inventory_balances ib
    JOIN public.products p ON p.id = ib.product_id
    JOIN public.warehouses w ON w.id = ib.warehouse_id
    WHERE w.is_active = true
      AND p.is_flavor_master = false
  ),
  shifts AS (
    SELECT
      COUNT(*) FILTER (WHERE status = 'open')::INTEGER AS open_count,
      COUNT(*) FILTER (
        WHERE status = 'closed'
          AND closed_at >= v_period_start AND closed_at < v_period_end
      )::INTEGER AS closed_count,
      COUNT(*) FILTER (
        WHERE status = 'closed'
          AND closed_at >= v_period_start AND closed_at < v_period_end
          AND COALESCE(cash_discrepancy_in_minor_units, 0) <> 0
      )::INTEGER AS discrepancy_count,
      COALESCE(SUM(cash_discrepancy_in_minor_units) FILTER (
        WHERE status = 'closed'
          AND closed_at >= v_period_start AND closed_at < v_period_end
      ), 0)::BIGINT AS net_discrepancy
    FROM public.cash_shifts
  ),
  expired_orders AS (
    SELECT COUNT(DISTINCT osh.order_id)::INTEGER AS expired_count
    FROM public.order_status_history osh
    JOIN public.orders o ON o.id = osh.order_id
    WHERE osh.new_status = 'expired' AND o.source = 'website'
      AND osh.created_at >= v_period_start AND osh.created_at < v_period_end
  ),
  open_incident_rows AS (
    SELECT alert_type, COUNT(*)::INTEGER AS incident_count
    FROM public.business_alert_incidents
    WHERE state = 'open'
    GROUP BY alert_type
  ),
  open_incidents AS (
    SELECT
      COALESCE(SUM(incident_count), 0)::INTEGER AS total,
      COALESCE(jsonb_agg(
        jsonb_build_object('type', alert_type, 'count', incident_count)
        ORDER BY alert_type
      ), '[]'::JSONB) AS by_type
    FROM open_incident_rows
  ),
  daily_rows AS (
    SELECT
      day_value::DATE AS business_date,
      COUNT(co.id)::INTEGER AS order_count,
      COALESCE(SUM(co.total_in_minor_units), 0)::BIGINT AS gross_sales
    FROM generate_series(p_period_start, p_period_end, INTERVAL '1 day') day_value
    LEFT JOIN completed_orders co
      ON (co.completed_at AT TIME ZONE v_timezone)::DATE = day_value::DATE
    GROUP BY day_value::DATE
    ORDER BY day_value::DATE
  ),
  daily_breakdown AS (
    SELECT COALESCE(jsonb_agg(
      jsonb_build_object(
        'date', business_date,
        'completedOrderCount', order_count,
        'grossSalesInMinorUnits', gross_sales
      ) ORDER BY business_date
    ), '[]'::JSONB) AS payload
    FROM daily_rows
  )
  SELECT jsonb_build_object(
    'summaryType', p_summary_type,
    'generatedAt', p_generated_at,
    'period', jsonb_build_object(
      'dateFrom', p_period_start,
      'dateTo', p_period_end,
      'timezone', v_timezone
    ),
    'sales', jsonb_build_object(
      'completedOrderCount', sales.order_count,
      'grossSalesInMinorUnits', sales.gross_sales,
      'refundsInMinorUnits', returns.refunds,
      'netSalesInMinorUnits', sales.gross_sales - returns.refunds,
      'cashSalesInMinorUnits', sales.cash_sales,
      'cliqSalesInMinorUnits', sales.cliq_sales,
      'creditSalesInMinorUnits', sales.credit_sales,
      'otherSalesInMinorUnits', sales.other_sales,
      'cogsInMinorUnits', item_totals.cogs,
      'discountInMinorUnits', item_totals.allocated_discounts,
      'grossProfitInMinorUnits', item_totals.gross_profit,
      'netProfitInMinorUnits',
        item_totals.gross_profit - returns.refunds
        + returns.recovered_cogs - expenses.total_expenses,
      'returnCount', returns.return_count
    ),
    'expenses', jsonb_build_object(
      'count', expenses.expense_count,
      'totalInMinorUnits', expenses.total_expenses,
      'cashInMinorUnits', expenses.cash_expenses,
      'cliqInMinorUnits', expenses.cliq_expenses
    ),
    'inventory', jsonb_build_object(
      'lowStockCount', inventory.low_stock,
      'outOfStockCount', inventory.out_of_stock
    ),
    'balances', jsonb_build_object(
      'customerOrderCount', receivables.order_count,
      'customerCount', receivables.customer_count,
      'customerDueInMinorUnits', receivables.due,
      'supplierCount', payables.supplier_count,
      'supplierDueInMinorUnits', payables.due
    ),
    'purchases', jsonb_build_object(
      'receiptCount', purchases.receipt_count,
      'totalInMinorUnits', purchases.total_purchases,
      'paidInMinorUnits', purchases.paid,
      'dueInMinorUnits', purchases.due
    ),
    'shifts', jsonb_build_object(
      'openCount', shifts.open_count,
      'closedCount', shifts.closed_count,
      'cashDiscrepancyCount', shifts.discrepancy_count,
      'netCashDiscrepancyInMinorUnits', shifts.net_discrepancy
    ),
    'orders', jsonb_build_object(
      'expiredCount', expired_orders.expired_count
    ),
    'openIncidents', jsonb_build_object(
      'total', open_incidents.total,
      'byType', open_incidents.by_type
    ),
    'dailyBreakdown', daily_breakdown.payload
  ) INTO v_result
  FROM sales
  CROSS JOIN item_totals
  CROSS JOIN returns
  CROSS JOIN expenses
  CROSS JOIN purchases
  CROSS JOIN receivables
  CROSS JOIN payables
  CROSS JOIN inventory
  CROSS JOIN shifts
  CROSS JOIN expired_orders
  CROSS JOIN open_incidents
  CROSS JOIN daily_breakdown;

  IF jsonb_typeof(v_result) <> 'object'
    OR octet_length(v_result::TEXT) > 32768
  THEN
    RAISE EXCEPTION 'Business summary payload is invalid or too large.';
  END IF;
  RETURN v_result;
END;
$function$;

-- The same rule for the alert list and the bell.
CREATE OR REPLACE FUNCTION public.sync_stock_alert(p_product_id uuid, p_warehouse_id uuid, p_on_hand_quantity integer, p_reserved_quantity integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_threshold INTEGER;
  v_is_active BOOLEAN;
  v_is_family BOOLEAN;
  v_available INTEGER :=
    COALESCE(p_on_hand_quantity, 0) - COALESCE(p_reserved_quantity, 0);
  v_severity TEXT;
  v_existing_id UUID;
  v_existing_severity TEXT;
BEGIN
  IF sales_lite1.enabled() THEN RETURN;END IF;
  SELECT min_stock_level, is_active, is_flavor_master
  INTO v_threshold, v_is_active, v_is_family
  FROM public.products
  WHERE id = p_product_id;

  IF NOT FOUND OR NOT COALESCE(v_is_active, false) OR v_is_family THEN
    UPDATE public.stock_alerts
    SET
      status = 'resolved',
      resolved_at = NOW(),
      last_updated_at = NOW()
    WHERE product_id = p_product_id
      AND warehouse_id = p_warehouse_id
      AND status = 'active';
    RETURN;
  END IF;

  v_threshold := GREATEST(COALESCE(v_threshold, 0), 0);

  SELECT id, severity
  INTO v_existing_id, v_existing_severity
  FROM public.stock_alerts
  WHERE product_id = p_product_id
    AND warehouse_id = p_warehouse_id
    AND status = 'active'
  FOR UPDATE;

  IF v_available <= v_threshold THEN
    v_severity :=
      CASE WHEN v_available <= 0
        THEN 'out_of_stock'
        ELSE 'low_stock'
      END;

    IF v_existing_id IS NULL THEN
      INSERT INTO public.stock_alerts (
        product_id,
        warehouse_id,
        severity,
        status,
        available_quantity,
        threshold_quantity
      ) VALUES (
        p_product_id,
        p_warehouse_id,
        v_severity,
        'active',
        v_available,
        v_threshold
      );
    ELSE
      UPDATE public.stock_alerts
      SET
        severity = v_severity,
        available_quantity = v_available,
        threshold_quantity = v_threshold,
        last_updated_at = NOW(),
        resolved_at = NULL
      WHERE id = v_existing_id;

      -- A read low-stock alert becomes unread again if the product reaches zero.
      IF v_existing_severity IS DISTINCT FROM v_severity THEN
        DELETE FROM public.stock_alert_reads
        WHERE stock_alert_id = v_existing_id;
      END IF;
    END IF;
  ELSIF v_existing_id IS NOT NULL THEN
    UPDATE public.stock_alerts
    SET
      status = 'resolved',
      available_quantity = v_available,
      threshold_quantity = v_threshold,
      resolved_at = NOW(),
      last_updated_at = NOW()
    WHERE id = v_existing_id;
  END IF;
END;
$function$;

DROP TRIGGER trg_sync_stock_alert_from_product ON public.products;
CREATE TRIGGER trg_sync_stock_alert_from_product
AFTER UPDATE OF min_stock_level, is_active, is_flavor_master ON public.products
FOR EACH ROW EXECUTE FUNCTION public.sync_stock_alert_from_product();

-- Running low goes to the morning list. Out of stock is sent at once, but only
-- for a product that had stock: importing a new product at zero is not news.
CREATE OR REPLACE FUNCTION public.enqueue_stock_automation_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_product_name TEXT;
  v_warehouse_name TEXT;
  v_unit_name TEXT;
  v_should_enqueue BOOLEAN := false;
BEGIN
  IF sales_lite1.enabled() THEN RETURN NEW;END IF;
  IF NEW.status = 'active' THEN
    v_should_enqueue := TG_OP = 'INSERT'
      OR OLD.status IS DISTINCT FROM 'active'
      OR OLD.severity IS DISTINCT FROM NEW.severity;
  END IF;

  IF NOT v_should_enqueue OR NEW.severity IS DISTINCT FROM 'out_of_stock'
    OR NOT EXISTS (
      SELECT 1 FROM public.inventory_movements movement
      WHERE movement.product_id = NEW.product_id
        AND movement.warehouse_id = NEW.warehouse_id
        AND movement.balance_after > 0
    )
  THEN
    RETURN NEW;
  END IF;

  SELECT p.name_ar, unit.name_ar INTO v_product_name, v_unit_name
  FROM public.products p
  LEFT JOIN public.units unit ON unit.id = p.unit_id
  WHERE p.id = NEW.product_id;

  SELECT w.name_ar INTO v_warehouse_name
  FROM public.warehouses w
  WHERE w.id = NEW.warehouse_id;

  PERFORM public.enqueue_automation_event(
    'stock_alert:' || NEW.id::TEXT || ':' || NEW.severity || ':'
      || floor(extract(epoch FROM NEW.last_updated_at))::BIGINT::TEXT,
    'out_of_stock',
    NEW.id,
    jsonb_build_object(
      'stockAlertId', NEW.id,
      'productId', NEW.product_id,
      'productName', COALESCE(v_product_name, 'صنف'),
      'warehouseId', NEW.warehouse_id,
      'warehouseName', COALESCE(v_warehouse_name, 'المستودع'),
      'availableQuantity', NEW.available_quantity,
      'thresholdQuantity', NEW.threshold_quantity,
      'baseUnitName', v_unit_name,
      'severity', NEW.severity,
      'updatedAt', NEW.last_updated_at
    )
  );

  RETURN NEW;
END;
$function$;

CREATE FUNCTION public.enqueue_low_stock_digest227_internal(p_observed_at timestamptz)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_local timestamp := p_observed_at AT TIME ZONE 'Asia/Amman';
  v_key text := 'low_stock_digest:' || (p_observed_at AT TIME ZONE 'Asia/Amman')::date::text;
  v_total integer;
  v_items jsonb;
BEGIN
  -- Morning window only, so a late start never sends yesterday's news at night.
  IF v_local::time < '08:00' OR v_local::time >= '12:00' OR sales_lite1.enabled()
     OR EXISTS (SELECT 1 FROM public.automation_events WHERE event_key = v_key)
  THEN
    RETURN;
  END IF;

  WITH low AS (
    SELECT product.name_ar, unit.name_ar AS unit_name, alert.available_quantity, alert.threshold_quantity,
      row_number() OVER (ORDER BY alert.available_quantity::numeric / alert.threshold_quantity, product.name_ar, alert.id) AS place
    FROM public.stock_alerts alert
    JOIN public.products product ON product.id = alert.product_id
    JOIN public.warehouses warehouse ON warehouse.id = alert.warehouse_id
    LEFT JOIN public.units unit ON unit.id = product.unit_id
    WHERE alert.status = 'active' AND alert.severity = 'low_stock' AND alert.threshold_quantity > 0
      AND product.is_active AND NOT product.is_flavor_master AND warehouse.is_active
  )
  SELECT count(*)::integer, jsonb_agg(jsonb_build_object(
      'productName', left(name_ar, 80), 'availableQuantity', available_quantity,
      'thresholdQuantity', threshold_quantity, 'baseUnitName', unit_name
    ) ORDER BY place) FILTER (WHERE place <= 15)
  INTO v_total, v_items FROM low;

  IF v_total > 0 THEN
    PERFORM public.enqueue_automation_event(v_key, 'low_stock_digest', gen_random_uuid(),
      jsonb_build_object('audience', 'owner', 'date', v_local::date, 'totalCount', v_total, 'items', v_items));
  END IF;
END;
$$;
ALTER FUNCTION public.enqueue_low_stock_digest227_internal(timestamptz) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.enqueue_low_stock_digest227_internal(timestamptz) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.enqueue_closed_shift_automation_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_difference BIGINT := COALESCE(NEW.cash_discrepancy_in_minor_units, 0);
BEGIN
  IF OLD.status = 'open' AND NEW.status = 'closed' THEN
    PERFORM public.enqueue_automation_event(
      'shift_closed:' || NEW.id::TEXT,
      'shift_closed',
      NEW.id,
      jsonb_build_object(
        'shiftId', NEW.id,
        'shiftNumber', NEW.shift_number,
        'expectedCashInMinorUnits', NEW.expected_cash_in_minor_units,
        'actualCashInMinorUnits', NEW.actual_cash_in_minor_units,
        'cashDiscrepancyInMinorUnits', v_difference,
        'cashDiscrepancyAbsoluteInMinorUnits', ABS(v_difference),
        'cashDiscrepancyDetected', v_difference <> 0,
        'cashDiscrepancyDirection', CASE
          WHEN v_difference > 0 THEN 'surplus'
          WHEN v_difference < 0 THEN 'shortage'
          ELSE 'balanced'
        END,
        -- Preserve the legacy payload field for deployed consumers while
        -- changing its meaning to the approved any-non-zero rule.
        'cashDiscrepancyThresholdInMinorUnits', NULL,
        'cashDiscrepancyThresholdExceeded', v_difference <> 0,
        'openedAt', NEW.opened_at,
        'openedByName', (SELECT NULLIF(BTRIM(profile.full_name), '') FROM public.profiles profile WHERE profile.id = NEW.opened_by),
        'closedAt', NEW.closed_at
      )
    );
  END IF;
  RETURN NEW;
END;
$function$;

-- The order row is saved before its lines, so the message is written when the
-- order is complete. The payload can then carry the number of lines.
CREATE OR REPLACE FUNCTION public.enqueue_order_automation_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NEW.source <> 'website'
    OR NEW.status <> 'new'
    OR NEW.delivery_zone IS NULL
    OR (TG_OP = 'UPDATE' AND OLD.delivery_zone IS NOT DISTINCT FROM NEW.delivery_zone)
  THEN
    RETURN NEW;
  END IF;

  PERFORM public.enqueue_automation_event(
    'new_order:' || NEW.id::TEXT,
    'new_order',
    NEW.id,
    jsonb_build_object(
      'orderId', NEW.id,
      'orderNumber', NEW.order_number,
      'deliveryZone', NEW.delivery_zone,
      'deliveryFeeInMinorUnits', NEW.delivery_fee_in_minor_units,
      'totalInMinorUnits', NEW.total_in_minor_units,
      'paymentMethod', NEW.payment_method,
      'itemCount', (SELECT count(*) FROM public.order_items item WHERE item.order_id = NEW.id),
      'source', NEW.source,
      'createdAt', NEW.created_at
    )
  );

  RETURN NEW;
END;
$function$;

DROP TRIGGER trg_enqueue_order_automation_event ON public.orders;
CREATE CONSTRAINT TRIGGER trg_enqueue_order_automation_event
AFTER INSERT OR UPDATE OF delivery_zone ON public.orders
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.enqueue_order_automation_event();

-- A new order nobody has touched is late after 10 minutes. An order already in
-- progress keeps the two-hour rule.
CREATE OR REPLACE FUNCTION public.scan_core_business_alerts(p_observed_at timestamp with time zone DEFAULT now(), p_batch_size integer DEFAULT 100)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_settings public.business_alert_settings%ROWTYPE;
  v_row RECORD;
  v_transition TEXT;
  v_opened INTEGER := 0;
  v_resolved INTEGER := 0;
  v_max_close_at TIMESTAMPTZ;
  v_active BOOLEAN;
BEGIN
  IF p_observed_at IS NULL OR p_batch_size IS NULL
    OR p_batch_size NOT BETWEEN 1 AND 200
  THEN
    RAISE EXCEPTION 'Invalid Business alert scan request.';
  END IF;
  PERFORM set_config('lock_timeout', '3s', true);
  PERFORM set_config('statement_timeout', '25s', true);

  SELECT * INTO STRICT v_settings
  FROM public.business_alert_settings
  WHERE id = true;

  -- Delayed order: untouched for ten minutes, or two hours old and still open.
  FOR v_row IN
    SELECT o.id, o.order_number, o.status, o.created_at
    FROM public.orders o
    WHERE o.status IN ('new', 'confirmed', 'preparing', 'ready', 'out_for_delivery')
      AND o.created_at <= p_observed_at - make_interval(mins =>
        CASE WHEN o.status = 'new' THEN 10 ELSE v_settings.order_unprocessed_after_minutes END)
    ORDER BY o.created_at, o.id
    LIMIT p_batch_size
  LOOP
    v_transition := public._transition_business_alert_incident(
      'order_unprocessed:' || v_row.id::TEXT,
      'order_unprocessed', v_row.id, true, p_observed_at,
      jsonb_build_object(
        'orderNumber', v_row.order_number,
        'createdAt', v_row.created_at,
        'status', v_row.status,
        'thresholdMinutes', CASE WHEN v_row.status = 'new' THEN 10 ELSE v_settings.order_unprocessed_after_minutes END
      )
    );
    v_opened := v_opened + (v_transition = 'opened')::INTEGER;
  END LOOP;

  -- Preserve the separately approved website reservation-expiry warning.
  IF v_settings.order_near_expiry_minutes IS NOT NULL THEN
    FOR v_row IN
      SELECT o.id, o.order_number, o.reservation_expires_at
      FROM public.orders o
      WHERE o.source = 'website' AND o.status = 'new'
        AND o.reservation_expires_at > p_observed_at
        AND o.reservation_expires_at <= p_observed_at
          + make_interval(mins => v_settings.order_near_expiry_minutes)
      ORDER BY o.reservation_expires_at, o.id
      LIMIT p_batch_size
    LOOP
      v_transition := public._transition_business_alert_incident(
        'order_near_expiry:' || v_row.id::TEXT,
        'order_near_expiry', v_row.id, true, p_observed_at,
        jsonb_build_object(
          'orderNumber', v_row.order_number,
          'expiresAt', v_row.reservation_expires_at
        )
      );
      v_opened := v_opened + (v_transition = 'opened')::INTEGER;
    END LOOP;
  END IF;

  IF v_settings.purchase_order_overdue_enabled THEN
    FOR v_row IN
      SELECT po.id, po.purchase_order_number, po.status,
             po.expected_delivery_date, s.company_name AS supplier_name
      FROM public.purchase_orders po
      JOIN public.suppliers s ON s.id = po.supplier_id
      WHERE po.status IN ('sent', 'approved', 'partially_received')
        AND po.expected_delivery_date IS NOT NULL
        AND po.expected_delivery_date < p_observed_at
      ORDER BY po.expected_delivery_date, po.id
      LIMIT p_batch_size
    LOOP
      v_transition := public._transition_business_alert_incident(
        'purchase_order_overdue:' || v_row.id::TEXT,
        'purchase_order_overdue', v_row.id, true, p_observed_at,
        jsonb_build_object(
          'purchaseOrderNumber', v_row.purchase_order_number,
          'supplierName', v_row.supplier_name,
          'expectedDeliveryAt', v_row.expected_delivery_date,
          'status', v_row.status
        )
      );
      v_opened := v_opened + (v_transition = 'opened')::INTEGER;
    END LOOP;
  END IF;

  -- An open shift cannot exceed either 15 elapsed hours or its opening local
  -- calendar day. The earlier absolute instant is authoritative.
  FOR v_row IN
    SELECT cs.id, cs.shift_number, cs.opened_at
    FROM public.cash_shifts cs
    WHERE cs.status = 'open'
    ORDER BY cs.opened_at, cs.id
    LIMIT p_batch_size
  LOOP
    v_max_close_at := LEAST(
      v_row.opened_at + INTERVAL '15 hours',
      (
        (v_row.opened_at AT TIME ZONE v_settings.business_timezone)::DATE + 1
      )::TIMESTAMP AT TIME ZONE v_settings.business_timezone
    );
    v_transition := public._transition_business_alert_incident(
      'shift_close_overdue:' || v_row.id::TEXT,
      'shift_close_overdue', v_row.id,
      p_observed_at >= v_max_close_at, p_observed_at,
      jsonb_build_object(
        'shiftNumber', v_row.shift_number,
        'openedAt', v_row.opened_at,
        'expectedCloseAt', v_max_close_at,
        'maxDurationHours', 15,
        'timezone', v_settings.business_timezone
      )
    );
    v_opened := v_opened + (v_transition = 'opened')::INTEGER;
    v_resolved := v_resolved + (v_transition = 'resolved')::INTEGER;
  END LOOP;

  -- Resolve only incident types owned by this scanner. Legacy shift-reminder
  -- and expense-threshold incidents are closed because those rules are off.
  FOR v_row IN
    SELECT bi.*
    FROM public.business_alert_incidents bi
    WHERE bi.state = 'open'
      AND bi.alert_type IN (
        'order_unprocessed', 'order_near_expiry',
        'shift_close_reminder', 'shift_close_overdue',
        'purchase_order_overdue', 'expense_daily_threshold'
      )
    ORDER BY bi.last_seen_at, bi.incident_key
    LIMIT p_batch_size
  LOOP
    v_active := CASE v_row.alert_type
      WHEN 'order_unprocessed' THEN EXISTS (
        SELECT 1 FROM public.orders o
        WHERE o.id = v_row.entity_id
          AND o.status IN ('new', 'confirmed', 'preparing', 'ready', 'out_for_delivery')
          AND o.created_at <= p_observed_at - make_interval(mins =>
            CASE WHEN o.status = 'new' THEN 10 ELSE v_settings.order_unprocessed_after_minutes END)
      )
      WHEN 'order_near_expiry' THEN
        v_settings.order_near_expiry_minutes IS NOT NULL AND EXISTS (
          SELECT 1 FROM public.orders o
          WHERE o.id = v_row.entity_id AND o.source = 'website' AND o.status = 'new'
            AND o.reservation_expires_at > p_observed_at
            AND o.reservation_expires_at <= p_observed_at
              + make_interval(mins => v_settings.order_near_expiry_minutes)
        )
      WHEN 'purchase_order_overdue' THEN
        v_settings.purchase_order_overdue_enabled AND EXISTS (
          SELECT 1 FROM public.purchase_orders po
          WHERE po.id = v_row.entity_id
            AND po.status IN ('sent', 'approved', 'partially_received')
            AND po.expected_delivery_date IS NOT NULL
            AND po.expected_delivery_date < p_observed_at
        )
      WHEN 'shift_close_overdue' THEN EXISTS (
        SELECT 1
        FROM public.cash_shifts cs
        WHERE cs.id = v_row.entity_id
          AND cs.status = 'open'
          AND p_observed_at >= LEAST(
            cs.opened_at + INTERVAL '15 hours',
            (
              (cs.opened_at AT TIME ZONE v_settings.business_timezone)::DATE + 1
            )::TIMESTAMP AT TIME ZONE v_settings.business_timezone
          )
      )
      WHEN 'shift_close_reminder' THEN false
      WHEN 'expense_daily_threshold' THEN false
      ELSE false
    END;

    IF NOT v_active THEN
      v_transition := public._transition_business_alert_incident(
        v_row.incident_key, v_row.alert_type, v_row.entity_id,
        false, p_observed_at,
        jsonb_build_object('reference', v_row.incident_key)
      );
      v_resolved := v_resolved + (v_transition = 'resolved')::INTEGER;
    END IF;
  END LOOP;

  PERFORM public.scan_deferred_cheque_alerts_internal(p_observed_at);
  PERFORM public.enqueue_low_stock_digest227_internal(p_observed_at);
  RETURN jsonb_build_object(
    'success', true,
    'opened', v_opened,
    'resolved', v_resolved,
    'rules', jsonb_build_object(
      'delayedOrderMinutes', v_settings.order_unprocessed_after_minutes,
      'newOrderMinutes', 10,
      'cashDifference', 'non_zero',
      'dailyExpenseWindow', 'calendar_day',
      'shiftMaxDurationHours', 15,
      'timezone', v_settings.business_timezone
    )
  );
END;
$function$;

-- Remind one day before the cheque is due.
CREATE OR REPLACE FUNCTION public.scan_deferred_cheque_alerts_internal(p_observed_at timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_day DATE:=(p_observed_at AT TIME ZONE 'Asia/Amman')::DATE;v_c public.deferred_cheques%ROWTYPE;
BEGIN
  -- The existing five-minute core scan calls this; no new cron, HTTP or secret.
  -- Incoming endorsed cheques are held by the supplier, not for our deposit.
  FOR v_c IN SELECT * FROM public.deferred_cheques WHERE status='pending' AND due_date=v_day+1 ORDER BY id LOOP
    PERFORM public.enqueue_automation_event('cheque-due:'||v_c.id::TEXT||':'||v_c.due_date::TEXT,'cheque_due',v_c.id,
      jsonb_build_object('trackingNumber',v_c.tracking_number,'direction',v_c.direction,'dueDate',v_c.due_date,
        'amountInMinorUnits',v_c.amount_in_minor_units,'audience','owner','screen','cheques',
        'instruction',CASE WHEN v_c.direction='outgoing' THEN 'تأكد من كفاية الرصيد' ELSE 'تذكير بإيداع الشيك' END));
  END LOOP;
END;
$function$;

COMMIT;
