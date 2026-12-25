import assert from 'node:assert/strict';

// Independent oracle for the acknowledged-history fixture, not a restore path.
// Fold stock and customer journals in cursor order and batch-join billing and
// retail by invoice ID. No application projector, SQL delta writer, hydrator,
// restore digest, or stored projection rows are inputs to this derivation.
function replay(businessId, history) {
  const billing = new Map(), receipts = new Map(), stock = new Map(), customers = new Map();
  const statements = [];
  const lineCounts = new Map();
  for (const event of history) {
    const { payload, occurred_at: at } = event;
    switch (event.event_type) {
      case 'product.saved': {
        const { id, name, sku, stockMilli, reorderMilli } = payload.product;
        stock.set(id, { product_id: id, name, sku, quantity_milli: String(stockMilli), reorder_milli: String(reorderMilli), updated_at: at });
        break;
      }
      case 'invoice.posted': {
        const invoice = payload.invoice;
        assert.ok(!billing.has(invoice.id));
        assert.equal(invoice.lines.reduce((sum, line) => sum + line.totalPaise, 0), invoice.totalPaise);
        billing.set(invoice.id, event);
        for (const line of invoice.lines) {
          const item = stock.get(line.productId);
          const remaining = BigInt(item.quantity_milli) - BigInt(line.quantityMilli);
          assert.ok(remaining >= 0n);
          item.quantity_milli = String(remaining);
          item.updated_at = at;
        }
        break;
      }
      case 'retail.sale': {
        const data = payload.receipt.data;
        assert.ok(!receipts.has(data.invoice.id));
        receipts.set(data.invoice.id, event);
        break;
      }
      case 'customer.saved': {
        const { id, name, phone, balancePaise, creditLimitPaise } = payload.value;
        customers.set(id, { customer_id: id, name, phone, outstanding_paise: balancePaise, credit_limit_paise: String(creditLimitPaise), last_activity_at: at });
        break;
      }
      case 'credit.linked':
      case 'credit.posted': {
        const { customerId, amountPaise, kind, balancePaise } = payload.value;
        assert.ok(['sale', 'repayment'].includes(kind), `unmodeled fixture journal kind: ${kind}`);
        const customer = customers.get(customerId);
        const amount = BigInt(amountPaise);
        const sign = kind === 'repayment' ? -1n : 1n;
        customer.outstanding_paise = String(BigInt(customer.outstanding_paise) + sign * amount);
        assert.equal(customer.outstanding_paise, balancePaise, 'native balance agrees with the signed journal');
        customer.last_activity_at = at;
        const number = (lineCounts.get(customerId) ?? 0) + 1;
        lineCounts.set(customerId, number);
        statements.push({ customer_id: customerId, line_id: `${customerId}-stmt-${number}`, occurred_at: at,
          narrative: kind, amount_paise: String(amount), direction: sign < 0n ? 'credit' : 'debit' });
        break;
      }
      default: assert.fail(`unmodeled acknowledged fixture event: ${event.event_type}`);
    }
  }

  const invoices = Array.from(billing, ([id, event]) => {
    const invoice = event.payload.invoice;
    const receipt = receipts.get(id);
    const amounts = { cash: 0n, upi: 0n, card: 0n, credit: 0n };
    const total = BigInt(invoice.totalPaise);
    const posted = invoice.tender !== 'retail' || !!receipt;
    if (receipt) {
      const data = receipt.payload.receipt.data;
      assert.equal(invoice.tender, 'retail');
      assert.equal(data.invoice.customerId, invoice.customerId);
      assert.equal(data.invoice.totalPaise, invoice.totalPaise);
      for (const { method, amountPaise } of data.payments) amounts[method] += BigInt(amountPaise);
      assert.equal(amounts.credit > 0n, invoice.customerId !== null);
    } else if (invoice.tender !== 'retail') {
      amounts[invoice.tender] = total;
    }
    const digital = amounts.upi + amounts.card;
    assert.equal(amounts.cash + digital + amounts.credit, posted ? total : 0n);
    return { invoice_id: id, billing_operation_id: event.operation_id, retail_operation_id: receipt?.operation_id ?? null,
      occurred_at: event.occurred_at, counterparty: invoice.customerName, customer_id: invoice.customerId, tender: invoice.tender,
      total_paise: String(total), cash_paise: String(amounts.cash), digital_paise: String(digital), customer_credit_paise: String(amounts.credit),
      allocation_status: posted ? 'posted' : 'pending' };
  });
  const pending = Array.from(receipts, ([id, event]) => ({ invoice_id: id, retail_operation_id: event.operation_id,
    payload: event.payload.receipt.data.payments, payload_sha256: event.payload_sha256, occurred_at: event.occurred_at }))
    .filter(row => !billing.has(row.invoice_id));
  return Object.fromEntries(Object.entries({ invoices, pending_retail: pending, inventory: [...stock.values()],
    customers: [...customers.values()], customer_statements: statements })
    .map(([table, rows]) => [table, rows.map(row => ({ business_id: businessId, ...row }))]));
}

const keys = {
  invoices: ['invoice_id'], pending_retail: ['invoice_id'], inventory: ['product_id'],
  customers: ['customer_id'], customer_statements: ['customer_id', 'line_id'], stream_heads: ['stream'],
};
const normalize = row => Object.fromEntries(Object.entries(row).map(([key, value]) =>
  [key, value instanceof Date ? value.toISOString() : value]));
function index(rows, keyFields) {
  const keyed = new Map(rows.map(row => [JSON.stringify(keyFields.map(key => row[key])), row]));
  assert.equal(keyed.size, rows.length, 'projection keys must be unique');
  return keyed;
}

export async function verifyAcknowledgedReplay(client, principal, expectedAcks) {
  const { businessId, restoreGeneration } = principal;
  const scope = [businessId];
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try {
    // Full join exposes orphan events and orphan acks. Do not filter out a wrong
    // generation or sort by timestamp/stream/lexicographic cursor.
    const result = await client.query(`SELECT a.cursor, e.business_id, e.device_id, e.restore_generation, e.stream,
      e.stream_sequence, e.operation_id, e.event_type, e.payload, e.payload_sha256, e.occurred_at
      FROM native_replication.events e FULL JOIN native_replication.acks a USING (business_id, restore_generation, stream, operation_id)
      WHERE COALESCE(e.business_id, a.business_id) = $1 ORDER BY a.cursor::numeric`, scope);
    const events = result.rows.map(normalize);
    assert.equal(events.length, expectedAcks.length);
    const heads = new Map();
    for (const [i, event] of events.entries()) {
      assert.equal(event.cursor, String(i + 1));
      const { envelope, ack } = expectedAcks[i];
      assert.deepEqual(event, { cursor: ack.cursor, business_id: businessId, device_id: principal.deviceId,
        restore_generation: restoreGeneration, stream: envelope.stream, stream_sequence: envelope.streamSequence,
        operation_id: envelope.operationId, event_type: envelope.eventType, payload: envelope.payload,
        payload_sha256: envelope.payloadSha256, occurred_at: envelope.occurredAtIso });
      const sequence = (heads.get(event.stream) ?? 0) + 1;
      assert.equal(event.stream_sequence, String(sequence));
      heads.set(event.stream, sequence);
    }
    const cursor = await client.query('SELECT restore_generation, cursor FROM native_replication.projection_cursor WHERE business_id = $1', scope);
    assert.deepEqual(cursor.rows, [{ restore_generation: restoreGeneration, cursor: String(events.length) }]);
    const expected = replay(businessId, events);
    expected.stream_heads = Array.from(heads, ([stream, sequence]) => ({ business_id: businessId,
      restore_generation: restoreGeneration, stream, last_sequence: String(sequence) }));
    const projections = {};
    for (const [table, keyFields] of Object.entries(keys)) {
      const result = await client.query(`SELECT * FROM native_replication.${table} WHERE business_id = $1`, scope);
      projections[table] = result.rows.map(normalize);
      assert.deepEqual(index(projections[table], keyFields), index(expected[table], keyFields), `${businessId}: ${table} differs from fresh replay`);
    }
    const posted = await client.query('SELECT * FROM native_replication.posted_invoices WHERE business_id = $1', scope);
    assert.deepEqual(index(posted.rows.map(normalize), keys.invoices),
      index(expected.invoices.filter(row => row.allocation_status === 'posted'), keys.invoices), 'pending invoices never enter posted totals');
    return projections;
  } finally {
    await client.query('ROLLBACK');
  }
}
