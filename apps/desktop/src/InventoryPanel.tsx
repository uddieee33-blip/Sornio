import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { invoke } from './native';
import { parseFixedDecimal } from '../../../packages/business-domain/src/fixed-decimal';
import { errorCode, errorMessage } from './access';
import { formatPaiseInput, money, quantity } from './billing-types';
import type { Product } from './billing-types';
import { parseProductCatalogCsv } from './csv-import';
import { StockWorkspace, type StockTab } from './StockWorkspace';
import { useI18n } from './i18n';
import type { GstConfig, ProductTax, ProductTaxInput } from './finance-types';
import type {
  ImportCatalogReceipt,
  ImportCatalogRequest,
  ProductDetails,
} from './shop-types';

type AddProduct = {
  operationId: string;
  name: string;
  sku: string;
  unit: string;
  unitPricePaise: number;
  openingStockMilli: number;
  category?: string;
  purchasePricePaise?: number;
  tax?: ProductTaxInput;
};
type AdjustStock = { operationId: string; productId: string; expectedRevision: number; deltaMilli: number; reason: string };
type Pending = { command: 'add_local_product'; request: AddProduct } | { command: 'adjust_local_stock'; request: AdjustStock };
type TaxDraft = {
  productId: string; hsnSac: string; classification: ProductTax['classification'];
  ratePercent: string; cessPercent: string; cessFixedRupees: string; revision: number;
};
type TaxSave = {
  productId: string; expectedRevision: number; hsnSac: string;
  classification: ProductTax['classification']; rateBps: number; cessBps: number; cessFixedPaise: number;
};
const taxClassifications: [ProductTax['classification'], string][] = [
  ['taxable', 'Taxable'], ['exempt', 'Exempt'], ['nil', 'Nil rated'],
  ['zero_rated', 'Zero rated'], ['non_gst', 'Outside GST'],
];
type ItemForm = {
  name: string;
  sku: string;
  category: string;
  unit: string;
  costPrice: string;
  price: string;
  quantity: string;
  taxEnabled: boolean;
  hsnSac: string;
  taxClassification: ProductTax['classification'];
  taxRate: string;
  cessRate: string;
  cessFixed: string;
};

const empty: ItemForm = {
  name: '', sku: '', category: '', unit: 'pcs', costPrice: '', price: '', quantity: '',
  taxEnabled: false, hsnSac: '', taxClassification: 'taxable', taxRate: '', cessRate: '', cessFixed: '',
};

/** Percentages are basis points in the database; '' means an explicit zero. */
function draftFromRow(productId: string, row: ProductTax | undefined): TaxDraft {
  return {
    productId,
    hsnSac: row?.hsnSac ?? '',
    classification: row?.classification ?? 'taxable',
    ratePercent: row ? String(row.rateBps / 100) : '',
    cessPercent: row ? String(row.cessBps / 100) : '',
    // Pre-populate an explicit zero, not a blank: saveTax requires a parseable
    // explicit zero (parseFixedDecimal('') is null), so a saved row whose fixed
    // cess is 0 must round-trip through the editor without the operator re-typing
    // "0". rate/cess already render "0" via String(.../100); fixed cess used
    // formatPaiseInput's blank-for-zero default and failed its own validation.
    cessFixedRupees: row ? formatPaiseInput(row.cessFixedPaise, '0') : '',
    revision: row?.revision ?? 0,
  };
}

const SAMPLE_INDIAN_RETAIL_CSV = [
  'name,sku,category,unit,purchase_price_rupees,price_rupees,opening_stock,hsn_sac,tax_classification,gst_rate,cess_rate,cess_fixed_rupees',
  'Tata Salt 1kg,8904043901015,Staples,pcs,22.50,28.00,48,,,,,',
  'Aashirvaad Shudh Chakki Atta 5kg,8901725121747,Flour & Grains,pcs,238.00,265.00,20,,,,,',
  'Loose Basmati Rice,RICE-BAS-LOOSE,Staples,kg,92.00,115.00,75.500,,,,,',
  'Amul Taaza Toned Milk 1L,8901262150118,Dairy,litre,66.00,72.00,30,,,,,',
].join('\n');

export function InventoryPanel({ canAdd, canCorrect, canManageGst, disabled, onLocked, onDirtyChange, onBusyChange, refreshToken, onSaved, onCountChange }: {
  canAdd: boolean; canCorrect: boolean; canManageGst: boolean; refreshToken: number; onSaved: () => void; disabled: boolean; onLocked: () => void; onDirtyChange: (dirty: boolean) => void; onBusyChange: (busy: boolean) => void; onCountChange?: (count: number, outOfStock: number) => void;
}) {
  const { t } = useI18n();
  const [products, setProducts] = useState<Product[]>([]);
  const [detailsByProduct, setDetailsByProduct] = useState<Record<string, ProductDetails>>({});
  const [form, setForm] = useState(empty);
  const [selection, setSelection] = useState('');
  const [delta, setDelta] = useState('');
  const [reason, setReason] = useState('');
  const [search, setSearch] = useState('');
  /** Which group of item work is open. All four panels stay the same code. */
  const [tab, setTab] = useState<StockTab>('items');
  const [csvText, setCsvText] = useState('');
  const [csvStatus, setCsvStatus] = useState('');
  const [taxRows, setTaxRows] = useState<ProductTax[] | null>(null);
  const [gstConfig, setGstConfig] = useState<GstConfig | null>(null);
  const [taxSelection, setTaxSelection] = useState('');
  const [taxForm, setTaxForm] = useState<TaxDraft | null>(null);
  const [taxFormSource, setTaxFormSource] = useState('');
  const [taxMessage, setTaxMessage] = useState('');
  const [taxFailed, setTaxFailed] = useState(false);
  const [taxConflict, setTaxConflict] = useState(false);
  const taxSaving = useRef(false);
  const [ready, setReady] = useState(false);
  const [openedToken, setOpenedToken] = useState(-1);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [savedInventory, setSavedInventory] = useState<Product | null>(null);
  const generation = useRef(0);
  const [message, setMessage] = useState('Opening items on this PC…');
  const [failed, setFailed] = useState(false);
  const [reloadFailed, setReloadFailed] = useState(false);
  const submitting = useRef(false);
  const current = useRef(true);
  const dirty =
    form.name !== '' ||
    form.sku !== '' ||
    form.category !== '' ||
    form.costPrice !== '' ||
    form.price !== '' ||
    form.quantity !== '' ||
    form.taxEnabled ||
    form.hsnSac !== '' ||
    form.taxRate !== '' ||
    form.cessRate !== '' ||
    form.cessFixed !== '' ||
    delta !== '' ||
    reason !== '' ||
    pending !== null;
  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);

  function indexDetails(rows: ProductDetails[]): Record<string, ProductDetails> {
    const map: Record<string, ProductDetails> = {};
    for (const row of rows) map[row.productId] = row;
    return map;
  }

  useEffect(() => {
    current.current = true;
    let active = true;
    const read = ++generation.current;
    Promise.all([
      invoke<Product[]>('list_local_products'),
      invoke<(Pending & { product: Product }) | null>('pending_local_inventory'),
      invoke<ProductDetails[]>('list_local_product_details').catch(() => [] as ProductDetails[]),
    ]).then(([items, receipt, detailRows]) => {
      if (active && read === generation.current) {
        setProducts(items);
        setDetailsByProduct(indexDetails(detailRows));
        setReady(true);
        setOpenedToken(refreshToken);
        setFailed(false);
        setPending(receipt ? { command: receipt.command, request: receipt.request } as Pending : null);
        setSavedInventory(receipt?.product ?? null);
        setMessage(receipt ? 'Recovered a saved item change. Acknowledge it before recording another delivery.' : 'Items and counts are saved only on this PC.');
      }
    }).catch((error: unknown) => {
      if (!active || read !== generation.current) return;
      if (errorCode(error) === 'locked') { onLocked(); return; }
      setFailed(true); setMessage(errorMessage(error, 'Items could not be opened. Retry loading your items.'));
    });
    return () => { active = false; current.current = false; };
  }, [onLocked, refreshToken]);

  // Tax configuration is read with the finance read boundary and saved under
  // Settings. A refusal leaves both null, which simply hides the editor; no
  // extra permission is requested just to display it.
  const taxGeneration = useRef(0);
  useEffect(() => {
    let active = true;
    const read = ++taxGeneration.current;
    void Promise.all([
      invoke<ProductTax[]>('list_product_tax').catch(() => null),
      invoke<GstConfig>('read_gst_config').catch(() => null),
    ]).then(([rows, config]) => {
      if (!active || read !== taxGeneration.current) return;
      setTaxRows(rows);
      setGstConfig(config);
    });
    return () => { active = false; };
  }, [refreshToken]);

  const taxByProduct = useMemo(() => {
    const map: Record<string, ProductTax> = {};
    for (const row of taxRows ?? []) map[row.productId] = row;
    return map;
  }, [taxRows]);

  // Re-derive the editor from persisted state whenever the chosen item (or its
  // saved revision) changes. This is the render-phase state adjustment pattern:
  // doing it in an effect would render one stale frame and trips the React
  // hooks lint rule. A late response for a previous item cannot populate the
  // current editor because its source key differs.
  const taxSource = `${taxSelection}\u0000${taxByProduct[taxSelection]?.revision ?? 'new'}`;
  if (taxFormSource !== taxSource) {
    setTaxFormSource(taxSource);
    setTaxForm(taxSelection ? draftFromRow(taxSelection, taxByProduct[taxSelection]) : null);
  }

  async function reloadConflictingTax() {
    const read = ++taxGeneration.current;
    setTaxMessage('GST details changed elsewhere. Loading the latest saved values…');
    try {
      const rows = await invoke<ProductTax[]>('list_product_tax');
      if (!current.current || read !== taxGeneration.current) return;
      setTaxRows(rows);
      setTaxConflict(false);
      setTaxFailed(false);
      setTaxMessage('Latest saved GST values loaded. Review them before saving again.');
    } catch (error: unknown) {
      if (!current.current || read !== taxGeneration.current) return;
      if (errorCode(error) === 'locked') { onLocked(); return; }
      setTaxFailed(true);
      setTaxMessage('GST details changed elsewhere, but the latest values could not be loaded. Retry loading before saving.');
    }
  }

  async function saveTax(event: FormEvent) {
    event.preventDefault();
    if (!taxForm || !canManageGst || taxSaving.current || taxConflict || disabled) return;
    const rate = parseFixedDecimal(taxForm.ratePercent, 2, true);
    const cess = parseFixedDecimal(taxForm.cessPercent, 2, true);
    const fixed = parseFixedDecimal(taxForm.cessFixedRupees, 2, true);
    if (rate === null || cess === null || fixed === null || rate < 0 || cess < 0 || fixed < 0) {
      setTaxFailed(true);
      setTaxMessage('Enter percentages to 2 decimals and the fixed cess in rupees. Use 0 for an explicit zero.');
      return;
    }
    const request: TaxSave = {
      productId: taxForm.productId,
      expectedRevision: taxForm.revision,
      hsnSac: taxForm.hsnSac.trim(),
      classification: taxForm.classification,
      rateBps: rate,
      cessBps: cess,
      cessFixedPaise: fixed,
    };
    taxSaving.current = true; setBusy(true); onBusyChange(true); setTaxFailed(false); setTaxMessage('Saving GST details to this PC…');
    try {
      const saved = await invoke<ProductTax>('save_product_tax', { r: request });
      if (!current.current) return;
      setTaxRows(rows => [...(rows ?? []).filter(row => row.productId !== saved.productId), saved]);
      setTaxFailed(false);
      setTaxMessage(`GST details saved for this item (revision ${saved.revision}).`);
      onSaved();
    } catch (error: unknown) {
      if (!current.current) return;
      if (errorCode(error) === 'locked') { onLocked(); return; }
      const code = errorCode(error);
      // A revision conflict is recoverable: reload the authoritative row and make
      // the operator review the values that actually won before saving again.
      if (code === 'revision_conflict') {
        setTaxFailed(true);
        setTaxConflict(true);
        await reloadConflictingTax();
        return;
      }
      setTaxFailed(true);
      setTaxMessage(code === 'forbidden'
        ? 'This sign-in cannot change GST details. Ask the owner to sign in.'
        : errorMessage(error, 'GST details were not saved. Check HSN/SAC and rates, then retry.'));
    } finally {
      taxSaving.current = false;
      if (current.current) { setBusy(false); onBusyChange(false); }
    }
  }

  async function reload() {
    if (submitting.current) return;
    const read = ++generation.current;
    submitting.current = true; setBusy(true); onBusyChange(true);
    try {
      const [items, receipt, detailRows, latestTax] = await Promise.all([
        invoke<Product[]>('list_local_products'),
        invoke<(Pending & { product: Product }) | null>('pending_local_inventory'),
        invoke<ProductDetails[]>('list_local_product_details').catch(() => [] as ProductDetails[]),
        invoke<ProductTax[]>('list_product_tax').catch(() => null),
      ]);
      if (!current.current || read !== generation.current) return;
      setProducts(items);
      setDetailsByProduct(indexDetails(detailRows));
      if (latestTax) setTaxRows(latestTax);
      setReady(true);
      setOpenedToken(refreshToken);
      setFailed(false);
      setReloadFailed(false);
      setPending(receipt ? { command: receipt.command, request: receipt.request } as Pending : null);
      setSavedInventory(receipt?.product ?? null);
      setMessage(receipt ? 'Recovered a saved item change. Acknowledge it before recording another delivery.' : 'Reopened the latest item counts from this PC.');
    } catch (error: unknown) {
      if (!current.current) return;
      if (errorCode(error) === 'locked') { onLocked(); return; }
      setFailed(true);
      setReloadFailed(true);
      setMessage(errorMessage(error, 'Items could not be reopened. Retry loading your saved items.'));
    } finally { submitting.current = false; if (current.current) { setBusy(false); onBusyChange(false); } }
  }

  async function submit(operation: Pending) {
    if (submitting.current) return;
    generation.current += 1;
    submitting.current = true; setBusy(true); onBusyChange(true); setPending(operation); setFailed(false); setReloadFailed(false); setMessage('Saving item changes to this PC…');
    try {
      const saved = await invoke<Product>(operation.command, { request: operation.request });
      if (!current.current) return;
      // Show the durable response immediately. A subsequent reload is explicit;
      // a failed read must never turn a committed write into a failed save.
      setProducts(items => [...items.filter(item => item.id !== saved.id), saved].sort((a, b) => a.name.localeCompare(b.name)));
      setSavedInventory(saved); onSaved();
      if (operation.command === 'add_local_product') setForm(empty);
      else { setDelta(''); setReason(''); }
      setReady(false);
      setMessage('Saved item changes to this PC. Refreshing counts…');
      try {
        const [items, detailRows, latestTax] = await Promise.all([
          invoke<Product[]>('list_local_products'),
          invoke<ProductDetails[]>('list_local_product_details').catch(() => [] as ProductDetails[]),
          invoke<ProductTax[]>('list_product_tax').catch(() => null),
        ]);
        if (!current.current) return;
        setProducts(items);
        setDetailsByProduct(indexDetails(detailRows));
        if (latestTax) setTaxRows(latestTax);
        setReady(true);
        setOpenedToken(refreshToken);
        setReloadFailed(false);
        setMessage('Saved item changes to this PC.');
      } catch (readError: unknown) {
        if (!current.current) return;
        if (errorCode(readError) === 'locked') { onLocked(); return; }
        // The durable write succeeded. The follow-up read did not, so expose a
        // real retry control instead of claiming the counts were refreshed.
        setFailed(true);
        setReloadFailed(true);
        setMessage('Item changes were saved, but the latest counts could not be opened. Retry loading your saved items before making another change.');
      }
    } catch (error: unknown) {
      if (!current.current) return;
      const code = errorCode(error);
      if (code === 'locked') { onLocked(); return; }
      // Validation/conflict/guard errors definitively refuse the mutation. An unknown
      // transport/database error retains the exact ID and payload for safe retry.
      if (['invalid_product', 'duplicate_sku', 'stock_conflict', 'operation_conflict', 'checkout_active', 'forbidden', 'workspace_mismatch'].includes(code ?? '')) setPending(null);
      setFailed(true); setMessage(errorMessage(error, 'Save could not be confirmed. Retry this same save before editing.'));
    } finally { submitting.current = false; if (current.current) { setBusy(false); onBusyChange(false); } }
  }

  async function acknowledge() {
    if (!pending || !savedInventory || submitting.current || disabled) return;
    submitting.current = true; setBusy(true); onBusyChange(true);
    try {
      await invoke('acknowledge_local_inventory', { operationId: pending.request.operationId });
      if (!current.current) return;
      if (pending.command === 'add_local_product') setForm(empty);
      else { setDelta(''); setReason(''); }
      setPending(null); setSavedInventory(null); setFailed(false); setMessage('Saved item change acknowledged.');
    } catch (error: unknown) {
      if (!current.current) return;
      if (errorCode(error) === 'locked') { onLocked(); return; }
      setFailed(true); setMessage(errorMessage(error, 'Acknowledgement is uncertain. Retry acknowledging the same item save.'));
    } finally { submitting.current = false; if (current.current) { setBusy(false); onBusyChange(false); } }
  }

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (blocked || pending) return;
    const price = parseFixedDecimal(form.price, 2), stock = parseFixedDecimal(form.quantity, 3);
    const costTrimmed = form.costPrice.trim();
    const costPaise = costTrimmed ? parseFixedDecimal(costTrimmed, 2) : null;
    if (price === null || stock === null || !form.name.trim() || (costTrimmed !== '' && costPaise === null)) {
      setFailed(true); setMessage('Enter a name, a price with up to 2 decimals and stock with up to 3 decimals.'); return;
    }
    const request: AddProduct = {
      operationId: crypto.randomUUID(),
      name: form.name,
      sku: form.sku,
      unit: form.unit,
      unitPricePaise: price,
      openingStockMilli: stock,
    };
    const category = form.category.trim();
    if (category) request.category = category;
    if (costPaise !== null) request.purchasePricePaise = costPaise;
    if (canManageGst && form.taxEnabled) {
      const rateBps = parseFixedDecimal(form.taxRate, 2);
      const cessBps = parseFixedDecimal(form.cessRate, 2);
      const cessFixedPaise = parseFixedDecimal(form.cessFixed, 2);
      if (rateBps === null || cessBps === null || cessFixedPaise === null
        || rateBps > 10_000 || cessBps > 10_000) {
        setFailed(true);
        setMessage('Enter GST rate, cess rate and fixed cess with up to 2 decimals. Use 0 for an explicit zero rate; rates are never inferred.');
        return;
      }
      const hsnSac = form.hsnSac.trim();
      if (hsnSac !== '' && (!/^\d+$/.test(hsnSac) || ![4, 6, 8].includes(hsnSac.length))) {
        setFailed(true);
        setMessage('HSN/SAC must be 4, 6 or 8 digits, or blank.');
        return;
      }
      request.tax = {
        hsnSac,
        classification: form.taxClassification,
        rateBps,
        cessBps,
        cessFixedPaise,
      };
    }
    void submit({ command: 'add_local_product', request });
  }

  function adjust(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (blocked || pending) return;
    const item = products.find(product => product.id === selection), amount = parseFixedDecimal(delta, 3, true);
    if (!item || amount === null || amount === 0 || !reason.trim()) {
      setFailed(true); setMessage('Choose an item, enter a non-zero stock change and explain the count.'); return;
    }
    void submit({ command: 'adjust_local_stock', request: { operationId: crypto.randomUUID(), productId: item.id, expectedRevision: item.revision, deltaMilli: amount, reason } });
  }

  const existingSkus = useMemo(
    () => products.map(item => item.sku).filter(Boolean),
    [products],
  );

  const csvPreview = useMemo(() => {
    if (!csvText.trim()) return null;
    return parseProductCatalogCsv(csvText, existingSkus);
  }, [csvText, existingSkus]);

  function onCsvFileSelected(event: ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0];
    if (!picked) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCsvText(reader.result);
        setCsvStatus(`Loaded ${picked.name}. Review the validation preview below before importing.`);
      }
    };
    reader.readAsText(picked);
    event.target.value = '';
  }

  async function importCsv() {
    if (!canAdd || blocked || pending || submitting.current) return;
    const parsed = parseProductCatalogCsv(csvText, existingSkus);
    if (parsed.errors.length > 0) {
      setFailed(true);
      setCsvStatus(`Fix ${parsed.errors.length} CSV error(s) before importing. First: line ${parsed.errors[0].lineNumber} — ${parsed.errors[0].message}`);
      return;
    }
    submitting.current = true; setBusy(true); onBusyChange(true); setFailed(false);
    try {
      const request: ImportCatalogRequest = {
        operationId: crypto.randomUUID(),
        items: parsed.rows.map(row => ({
          itemId: crypto.randomUUID(),
          name: row.name,
          sku: row.sku,
          category: row.category ?? '',
          unit: row.unit,
          purchasePricePaise: row.purchasePricePaise ?? null,
          unitPricePaise: row.unitPricePaise,
          openingStockMilli: row.openingStockMilli,
          ...(row.tax ? { tax: row.tax } : {}),
        })),
      };
      const receipt = await invoke<ImportCatalogReceipt>('import_local_products', { r: request });
      const [items, detailRows] = await Promise.all([
        invoke<Product[]>('list_local_products'),
        invoke<ProductDetails[]>('list_local_product_details').catch(() => [] as ProductDetails[]),
      ]);
      if (!current.current) return;
      setProducts(items);
      setDetailsByProduct(indexDetails(detailRows));
      setReady(true);
      setOpenedToken(refreshToken);
      if (receipt.importedCount > 0) onSaved();
      setCsvText('');
      setCsvStatus(`Imported ${receipt.importedCount} item(s) atomically into this PC's catalog.`);
      setMessage(`Imported ${receipt.importedCount} item(s) from CSV.`);
    } catch (error: unknown) {
      if (!current.current) return;
      if (errorCode(error) === 'locked') { onLocked(); return; }
      setFailed(true);
      const detail = errorMessage(error, 'CSV import was refused safely; no partial rows were written.');
      setCsvStatus(detail);
      setMessage(detail);
    } finally {
      submitting.current = false;
      if (current.current) { setBusy(false); onBusyChange(false); }
    }
  }

  const blocked = disabled || busy || !ready || openedToken !== refreshToken;
  const matching = useMemo(() => {
    const query = search.trim().toLowerCase();
    return query
      ? products.filter(item => {
          const cat = detailsByProduct[item.id]?.category ?? '';
          return `${item.name} ${item.sku} ${cat}`.toLowerCase().includes(query);
        })
      : products;
  }, [detailsByProduct, products, search]);
  const shown = useMemo(() => matching.slice(0, 100), [matching]);
  // The shell shows how big the catalogue is; the count comes from the same
  // native read this panel already performs.
  useEffect(() => {
    onCountChange?.(products.length, products.filter(item => item.stockMilli <= 0).length);
  }, [products, onCountChange]);
  const tabs = [
    ...(canAdd ? [{ id: 'items' as const, label: 'Add an item' }] : []),
    ...(canCorrect ? [{ id: 'receive' as const, label: 'Count or delivery' }] : []),
    ...(canManageGst ? [{ id: 'gst' as const, label: 'GST details' }] : []),
    ...(canAdd ? [{ id: 'import' as const, label: 'Bulk CSV import' }] : []),
  ];
  // A role that may not add items still needs to see the list, so the table is
  // always present and the action tabs follow it.
  const activeTab = tabs.some(entry => entry.id === tab) ? tab : (tabs[0]?.id ?? 'items');
  const selectableProducts = useMemo(() => {
    if (!selection || shown.some(item => item.id === selection)) return shown;
    const selected = products.find(item => item.id === selection);
    return selected ? [selected, ...shown] : shown;
  }, [products, selection, shown]);
  return <StockWorkspace
    itemCount={products.length}
    outOfStockCount={products.filter(item => item.stockMilli <= 0).length}
    search={search}
    onSearch={setSearch}
    tabs={tabs}
    activeTab={activeTab}
    onSelectTab={id => setTab(id)}
  >
    <section className="panel inventory-panel" aria-labelledby="inventory-heading" aria-busy={busy}>
      <div className="panel-heading"><div><p className="eyebrow">LOCAL STOCK REVIEW</p><h2 id="inventory-heading">Items &amp; stock</h2></div><span className="small-chip">{products.length} items</span></div>
      <p className="muted">Add sample items and record counted stock. These records belong to this PC’s review workspace. Use Checkout to record a cash or credit sale.</p>
      <p role={failed ? 'alert' : 'status'} aria-live="polite">{message}</p>
      {reloadFailed ? <div className="pending-stock" role="alert"><p>The item save is durable, but the latest items or counts are not loaded. Retry the read; do not repeat the save.</p><button type="button" disabled={busy || disabled} onClick={() => void reload()}>Retry loading saved items</button></div> : null}
      {pending ? <div className="pending-stock"><p>Item save ID: <span className="operation-id">{pending.request.operationId}</span></p>{savedInventory ? <><p>Item change saved. The receipt remains on this PC until acknowledged.</p><button type="button" disabled={busy || disabled} onClick={() => void acknowledge()}>Acknowledge item save</button></> : <><p>This save is waiting for confirmation. Retry uses the same save ID and values.</p><button type="button" disabled={busy || disabled} onClick={() => void submit(pending)}>Retry item save</button></>}</div> : null}
      <div className="inventory-forms">
        {canAdd && activeTab === 'items' ? <form onSubmit={add} aria-label="Add local item"><fieldset disabled={blocked || pending !== null}>
          <legend>Add an item</legend>
          <label htmlFor="item-name">Item name</label><input id="item-name" maxLength={120} required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })}/>
          <label htmlFor="item-sku">Item code (optional)</label><input id="item-sku" maxLength={80} placeholder="Barcode or SKU" value={form.sku} onChange={e => setForm({ ...form, sku: e.target.value })}/>
          <label htmlFor="item-category">Item category (optional)</label><input id="item-category" maxLength={80} placeholder="Staples, Dairy, Medicines, Accessories" value={form.category} onChange={e => setForm({ ...form, category: e.target.value })}/>
          <label htmlFor="item-unit">Stock unit</label><select id="item-unit" value={form.unit} onChange={e => setForm({ ...form, unit: e.target.value })}><option value="pcs">Pieces</option><option value="kg">Kilograms</option><option value="litre">Litres</option><option value="metre">Metres</option></select>
          <label htmlFor="item-cost">Purchase / cost price (₹, optional)</label><input id="item-cost" inputMode="decimal" maxLength={24} placeholder="0.00" value={form.costPrice} onChange={e => setForm({ ...form, costPrice: e.target.value })}/>
          <label htmlFor="item-price">Unit price (₹)</label><input id="item-price" inputMode="decimal" maxLength={24} required value={form.price} onChange={e => setForm({ ...form, price: e.target.value })}/>
          <label htmlFor="item-stock">Opening stock</label><input id="item-stock" inputMode="decimal" maxLength={24} required value={form.quantity} onChange={e => setForm({ ...form, quantity: e.target.value })}/>
          {canManageGst ? <div className="item-tax-setup">
            <label htmlFor="item-tax-enabled"><input id="item-tax-enabled" type="checkbox" checked={form.taxEnabled} onChange={e => setForm({ ...form, taxEnabled: e.target.checked })}/> Set GST details with this item (otherwise it inherits shop defaults)</label>
            {form.taxEnabled ? <>
              <label htmlFor="item-hsn">HSN / SAC (4, 6 or 8 digits, optional)</label>
              <input id="item-hsn" inputMode="numeric" maxLength={8} placeholder="e.g. 1006" value={form.hsnSac} onChange={e => setForm({ ...form, hsnSac: e.target.value })}/>
              <label htmlFor="item-tax-class">Tax treatment</label>
              <select id="item-tax-class" value={form.taxClassification} onChange={e => setForm({ ...form, taxClassification: e.target.value as ProductTax['classification'] })}>{taxClassifications.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
              <label htmlFor="item-tax-rate">GST rate (%)</label>
              <input id="item-tax-rate" inputMode="decimal" maxLength={8} required placeholder="0 = explicit zero" value={form.taxRate} onChange={e => setForm({ ...form, taxRate: e.target.value })}/>
              <label htmlFor="item-cess-rate">Cess (%)</label>
              <input id="item-cess-rate" inputMode="decimal" maxLength={8} required placeholder="0 = no cess" value={form.cessRate} onChange={e => setForm({ ...form, cessRate: e.target.value })}/>
              <label htmlFor="item-cess-fixed">Fixed cess per unit (₹)</label>
              <input id="item-cess-fixed" inputMode="decimal" maxLength={24} required placeholder="0.00" value={form.cessFixed} onChange={e => setForm({ ...form, cessFixed: e.target.value })}/>
              <p className="muted">These values are saved atomically with the item and opening stock. Rates are never inferred from HSN/SAC.</p>
            </> : null}
          </div> : null}
          <button type="submit">Save item on this PC</button>
        </fieldset></form> : null}
        {canCorrect && activeTab === 'receive' ? <form onSubmit={adjust} aria-label="Adjust local stock"><fieldset disabled={blocked || pending !== null || products.length === 0}>
          <legend>Record a stock change</legend>
          <label htmlFor="stock-item">Item to adjust</label><select id="stock-item" required value={selection} onChange={e => setSelection(e.target.value)}><option value="">Choose an item</option>{selectableProducts.map(item => <option key={item.id} value={item.id}>{item.name} ({quantity(item.stockMilli)} {item.unit})</option>)}</select>
          <label htmlFor="stock-change">Quantity change</label><input id="stock-change" inputMode="text" maxLength={24} required aria-describedby="stock-change-help" value={delta} onChange={e => setDelta(e.target.value)}/>
          <p id="stock-change-help" className="muted">Use a positive count for a delivery or a negative count for damage or a correction. Up to 3 decimals.</p>
          <label htmlFor="stock-reason">Reason for stock change</label><input id="stock-reason" maxLength={200} required value={reason} onChange={e => setReason(e.target.value)}/>
          <button type="submit">Save stock change</button>
        </fieldset></form> : null}
        {canManageGst && activeTab === 'gst' && taxRows && gstConfig ? <form onSubmit={saveTax} aria-label="Item GST settings"><fieldset disabled={blocked || pending !== null || products.length === 0}>
          <legend>Item GST details</legend>
          <p className="muted">Shop pricing is {gstConfig.pricingMode === 'inclusive' ? 'tax-inclusive' : 'tax-exclusive'}. Default rate {gstConfig.defaultRateBps / 100}%{gstConfig.enabled ? '' : ' · GST components are switched off, so saved details are not posted to sales'}. An item with no saved details uses the shop default.</p>
          <label htmlFor="tax-item">Item to configure</label>
          <select id="tax-item" value={taxSelection} onChange={e => setTaxSelection(e.target.value)}><option value="">Choose an item</option>{selectableProducts.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
          {taxForm ? <>
            <p className="muted" aria-live="polite">{taxByProduct[taxForm.productId]
              ? `Saved revision ${taxForm.revision} · ${taxClassifications.find(([id]) => id === taxByProduct[taxForm.productId].classification)?.[1] ?? taxByProduct[taxForm.productId].classification}`
              : 'No saved tax details for this item yet — it currently uses the shop default.'}</p>
            <label htmlFor="tax-hsn">HSN / SAC (4, 6 or 8 digits, optional)</label>
            <input id="tax-hsn" inputMode="numeric" maxLength={8} placeholder="e.g. 1006" value={taxForm.hsnSac} onChange={e => setTaxForm({ ...taxForm, hsnSac: e.target.value })}/>
            <label htmlFor="tax-classification">Tax treatment</label>
            <select id="tax-classification" value={taxForm.classification} onChange={e => setTaxForm({ ...taxForm, classification: e.target.value as ProductTax['classification'] })}>{taxClassifications.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
            <label htmlFor="tax-rate">GST rate (%)</label>
            <input id="tax-rate" inputMode="decimal" maxLength={8} placeholder="0 = explicit zero" value={taxForm.ratePercent} onChange={e => setTaxForm({ ...taxForm, ratePercent: e.target.value })}/>
            <label htmlFor="tax-cess">Cess (%)</label>
            <input id="tax-cess" inputMode="decimal" maxLength={8} placeholder="0 = no cess" value={taxForm.cessPercent} onChange={e => setTaxForm({ ...taxForm, cessPercent: e.target.value })}/>
            <label htmlFor="tax-cess-fixed">Fixed cess per unit (₹)</label>
            <input id="tax-cess-fixed" inputMode="decimal" maxLength={24} placeholder="0.00" value={taxForm.cessFixedRupees} onChange={e => setTaxForm({ ...taxForm, cessFixedRupees: e.target.value })}/>
            <button type="submit" disabled={busy || taxConflict}>Save GST details</button>
            {taxConflict ? <button type="button" disabled={busy} onClick={() => void reloadConflictingTax()}>Retry loading GST details</button> : null}
            <p role={taxFailed ? 'alert' : 'status'} aria-live="polite">{taxMessage}</p>
          </> : null}
        </fieldset></form> : null}
      </div>
      {canAdd && activeTab === 'import' ? <div className="csv-import-panel">
        <h3>Bulk CSV product import</h3>
        <p className="muted">Supports 5-column, 7-column, or tax-aware CSVs. Optional columns are <code>hsn_sac</code>, <code>tax_classification</code>, <code>gst_rate</code>, <code>cess_rate</code>, and <code>cess_fixed_rupees</code> (or a headerless 12-column row in that order). Blank tax cells inherit shop defaults; entering <code>0</code> is an explicit zero-rate override. Rates are never inferred from HSN/SAC. Units like <code>pack</code>, <code>box</code>, <code>gm</code>, and <code>ml</code> normalize automatically, and the entire batch commits atomically inside SQLCipher.</p>
        <div className="csv-toolbar">
          <label htmlFor="csv-file-picker" className="quiet-button csv-file-label">Load .csv file…</label>
          <input id="csv-file-picker" type="file" accept=".csv,text/csv" disabled={blocked || pending !== null} onChange={onCsvFileSelected}/>
          <button
            type="button"
            className="quiet-button"
            disabled={blocked || pending !== null}
            onClick={() => {
              setCsvText(SAMPLE_INDIAN_RETAIL_CSV);
              setCsvStatus('Loaded 4-row Indian kirana sample CSV. Blank tax cells inherit shop defaults; enter an explicit GST rate (0 included) to override an item.');
            }}
          >
            Insert Indian retail sample CSV
          </button>
        </div>
        <label htmlFor="csv-catalog-input">Paste CSV rows</label>
        <textarea id="csv-catalog-input" rows={5} value={csvText} disabled={blocked || pending !== null} placeholder={'name,sku,category,unit,purchase_price_rupees,price_rupees,opening_stock\nTata Salt 1kg,8904043901015,Staples,pcs,22.50,28.00,48'} onChange={e => setCsvText(e.target.value)}/>
        {csvPreview ? (
          <div className="csv-preview-box" aria-label="CSV validation summary">
            <p>
              <strong>Validation preview:</strong> {csvPreview.rows.length} valid row(s)
              {csvPreview.errors.length > 0 ? ` · ${csvPreview.errors.length} error(s) blocking atomic import` : ' · Ready for atomic batch import'}
            </p>
            {csvPreview.errors.length > 0 ? (
              <ul className="csv-error-list">
                {csvPreview.errors.slice(0, 5).map(err => (
                  <li key={`${err.lineNumber}-${err.message}`}>Line {err.lineNumber}: {err.message}</li>
                ))}
              </ul>
            ) : null}
            {csvPreview.rows.length > 0 ? (
              <ul className="csv-preview-rows" aria-label="CSV row tax preview">
                {csvPreview.rows.slice(0, 5).map(row => (
                  <li key={`${row.lineNumber}-${row.name}`}>
                    Line {row.lineNumber}: {row.name} · {row.tax
                      ? `GST override ${row.tax.rateBps / 100}% (${row.tax.classification})${row.tax.hsnSac ? ` · HSN ${row.tax.hsnSac}` : ''}`
                      : 'inherits shop GST defaults'}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
        <div className="form-footer">
          <p role="status" aria-live="polite">{csvStatus || 'Existing items are preserved; duplicate SKUs refuse the batch cleanly with zero partial rows.'}</p>
          <button type="button" disabled={blocked || pending !== null || !csvText.trim()} onClick={() => void importCsv()}>Import CSV rows</button>
        </div>
      </div> : null}
      <div className="inventory-list">
        <div className="inventory-list-head">
          <h3>{t('Items on this PC')}</h3>
          <button className="quiet-button" type="button" disabled={busy || disabled} onClick={() => void reload()}>Reload item counts</button>
        </div>
        {matching.length > shown.length ? <p className="muted">Showing the first 100 matches. Refine your search to find a specific item.</p> : null}
        {shown.length ? <ul aria-label="Saved local items">{shown.map(item => {
          const meta = detailsByProduct[item.id];
          return <li key={item.id}><div><strong>{item.name}</strong><span>{item.sku || 'No item code'}{meta?.category ? ` · ${meta.category}` : ''} · {money(item.unitPricePaise)} / {item.unit}{taxByProduct[item.id] ? ` · GST ${taxByProduct[item.id].rateBps / 100}%${taxByProduct[item.id].hsnSac ? ` (HSN ${taxByProduct[item.id].hsnSac})` : ''}` : ''}{meta?.purchasePricePaise !== null && meta?.purchasePricePaise !== undefined ? ` (Cost ${money(meta.purchasePricePaise)})` : ''}</span></div><div><strong>{quantity(item.stockMilli)} {item.unit}</strong><span>Item revision {item.revision}</span></div></li>;
        })}</ul> : <p className="muted">{products.length ? 'No matching items.' : 'Your saved items will appear here.'}</p>}
      </div>
    </section>
  </StockWorkspace>;
}
