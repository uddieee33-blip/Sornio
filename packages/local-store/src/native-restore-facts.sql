-- Read-only, independent of replication outbox payloads.
-- All amounts are integer paise, all quantities integer milliscale.
WITH ledger AS (
  SELECT invoice_id,
         MAX(CASE WHEN account='cash' THEN amount_paise END) AS cash,
         MAX(CASE WHEN account='receivables' THEN amount_paise END) AS credit,
         SUM(amount_paise) AS net
    FROM local_billing_ledger GROUP BY invoice_id
), payments AS (
  SELECT invoice_id,
         SUM(CASE WHEN method='cash' THEN amount ELSE 0 END) AS cash,
         SUM(CASE WHEN method IN ('upi','card') THEN amount ELSE 0 END) AS digital,
         SUM(CASE WHEN method='credit' THEN amount ELSE 0 END) AS credit,
         COUNT(*) AS parts
    FROM local_retail_payments GROUP BY invoice_id
), balances AS (
  SELECT customer_id,SUM(amount_paise) AS outstanding FROM local_credit_entries GROUP BY customer_id
), invoice_totals AS (
  SELECT i.id,
         json_extract(i.payload,'$.tender') AS tender,
         json_extract(i.payload,'$.totalPaise') AS total,
         COALESCE(json_extract(i.payload,'$.customerId'),'') AS customer_id,
         l.cash AS ledger_cash,l.credit AS ledger_credit,l.net AS ledger_net,
         COALESCE(p.cash,0) AS part_cash,COALESCE(p.digital,0) AS part_digital,
         COALESCE(p.credit,0) AS part_credit,COALESCE(p.parts,0) AS parts
    FROM local_invoices i
    LEFT JOIN ledger l ON l.invoice_id=i.id
    LEFT JOIN payments p ON p.invoice_id=i.id
), facts AS (
  SELECT 'invoice' AS kind, id,
    CASE
      WHEN typeof(total)<>'integer' OR total NOT BETWEEN 1 AND 9000000000000 OR ledger_net IS NOT 0 THEN NULL
      WHEN tender='cash' AND ledger_cash=total AND ledger_credit IS NULL AND parts>0 AND part_cash=total AND part_digital=0 AND part_credit=0
        THEN json_array('invoice',id,CAST(total AS TEXT),CAST(total AS TEXT),'0','0',tender,customer_id)
      WHEN tender='credit' AND ledger_credit=total AND ledger_cash IS NULL AND parts>0 AND part_cash=0 AND part_digital=0 AND part_credit=total
        THEN json_array('invoice',id,CAST(total AS TEXT),'0','0',CAST(total AS TEXT),tender,customer_id)
      WHEN tender='retail' AND ledger_credit=total AND ledger_cash IS NULL AND parts>0
           AND part_cash+part_digital+part_credit=total
        THEN json_array('invoice',id,CAST(total AS TEXT),CAST(part_cash AS TEXT),
                        CAST(part_digital AS TEXT),CAST(part_credit AS TEXT),tender,customer_id)
      ELSE NULL
    END AS fact
  FROM invoice_totals
  UNION ALL
  SELECT 'stock',id,
         CASE WHEN typeof(stock_milli)='integer' AND stock_milli BETWEEN 0 AND 9000000000000
              THEN json_array('stock',id,CAST(stock_milli AS TEXT)) END
    FROM local_products
  UNION ALL
  SELECT 'customer',c.id,
         json_array('customer',c.id,CAST(COALESCE(b.outstanding,0) AS TEXT))
    FROM local_customers c LEFT JOIN balances b ON b.customer_id=c.id
)
SELECT fact FROM facts ORDER BY kind COLLATE BINARY,id COLLATE BINARY LIMIT 10001
