/* Mocked IPC interaction checks only. Native acceptance is check-native.py. */
/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS loads isolated Playwright through NODE_PATH. */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const baseUrl = process.argv[2] || 'http://127.0.0.1:1420';
(async () => {
 const browser = await chromium.launch({headless:true,...(process.argv[3]?{executablePath:process.argv[3]}:{})});
 try {
  const page = await browser.newPage({viewport:{width:1365,height:1000}});
  const errors=[]; page.on('pageerror',e=>errors.push(e.message));
  await page.goto(baseUrl);
  await page.getByRole('heading',{name:'Installed app required',exact:true}).waitFor();
  assert.equal(await page.getByLabel('Business name',{exact:true}).count(),0);
  assert.equal(await page.getByLabel('Local password',{exact:true}).count(),0);
  assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
  await page.addInitScript(()=>{
   globalThis.isTauri=true;
   globalThis.review={access:{configured:false,unlocked:false},password:'',snapshot:{revision:0,draft:null},copies:[],products:[],productDetails:{},shopProfile:{businessName:'Review store',retailCategory:'kirana_grocery',ownerPhone:'',ownerEmail:'',addressLine:'',city:'',stateName:'',stateCode:'',postalCode:'',gstRegistered:false,gstin:'',currencyCode:'INR',timezone:'Asia/Kolkata',defaultTaxBps:0,onboardingStep:'shop_profile',onboardingCompleted:false,revision:1,updatedAt:'2026-12-01T00:00:00.000Z'},backupConfig:{destinationDir:'',reminderFrequency:'daily',lastBackupAt:null,lastBackupPath:'',lastBackupId:'',lastBackupSha256:'',revision:1,updatedAt:'2026-12-01T00:00:00.000Z'},stockOps:{},stockRequests:[],calls:[],failLock:false,rateLimited:false,failFinanceOverview:false};
   globalThis.__TAURI_INTERNALS__={invoke:async(command,args={})=>{
    await new Promise(r=>setTimeout(r,20)); const s=globalThis.review; s.calls.push(command);
    if(command==='read_local_session')return {scope:{businessId:'review-business',workspaceId:'review-workspace'},businessName:'Review store',principal:{id:'owner',username:'owner',displayName:'Owner',role:'owner',enabled:true,revision:1}};
    if(command==='list_local_staff'||command==='find_local_customers'||command==='find_local_suppliers'||command==='list_local_printers')return [];
    if(command==='pending_local_credit'||command==='read_last_restore')return null;
    if(command==='workspace_access_status')return structuredClone(s.access);
    if(command==='setup_local_access'){
     if(s.access.configured)throw {code:'already_configured',message:'Local access is already configured.'};
     s.password=args.password;s.access={configured:true,unlocked:true};return structuredClone(s.access);
    }
    if(command==='unlock_workspace'){
     if(s.rateLimited)throw {code:'rate_limited',message:'Too many attempts. Wait 60 seconds before trying again.'};
     if(args.password!==s.password)throw {code:'incorrect_password',message:'That password did not unlock this workspace.'};
     s.access.unlocked=true;return structuredClone(s.access);
    }
    if(command==='lock_workspace'){
     if(s.failLock)throw {code:'unavailable',message:'Could not lock this workspace.'};
     s.access.unlocked=false;return null;
    }
    if(!s.access.unlocked)throw {code:'locked',message:'Unlock this workspace to continue.'};
    if(command==='read_workstation_settings')return {receiptLayout:'80mm',receiptLanguage:'en',printerName:'',barcodeSuffix:'enter',cashDrawerMode:'none',backupDestinationNote:'',revision:1,updatedAt:'2026-12-01T00:00:00.000Z'};
    if(command==='read_shop_profile')return structuredClone(s.shopProfile);
    if(command==='save_shop_profile'){
     const r=args.r;
     if(r.expectedRevision!==s.shopProfile.revision)throw {code:'conflict',message:'Shop profile changed.'};
     const gstin=(r.gstin||'').trim().toUpperCase();
     if(r.gstRegistered&&!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin))throw {code:'invalid_shop_profile',message:'Check the shop name, GSTIN, PIN code, phone, email and tax settings.'};
     s.shopProfile={...s.shopProfile,businessName:r.businessName.trim(),retailCategory:r.retailCategory,ownerPhone:r.ownerPhone.trim(),ownerEmail:r.ownerEmail.trim(),addressLine:r.addressLine.trim(),city:r.city.trim(),stateName:r.stateName.trim(),stateCode:gstin?gstin.slice(0,2):'',postalCode:r.postalCode.trim(),gstRegistered:Boolean(r.gstRegistered),gstin:r.gstRegistered?gstin:'',defaultTaxBps:r.defaultTaxBps,onboardingStep:r.onboardingCompleted?'completed':r.onboardingStep,onboardingCompleted:Boolean(r.onboardingCompleted),revision:s.shopProfile.revision+1,updatedAt:'2026-12-01T00:01:00.000Z'};
     return structuredClone(s.shopProfile);
    }
    if(command==='read_backup_config')return structuredClone(s.backupConfig);
    if(command==='save_backup_config'){
     const r=args.r;
     s.backupConfig={...s.backupConfig,destinationDir:(r.destinationDir||'').trim(),reminderFrequency:r.reminderFrequency||'daily',revision:s.backupConfig.revision+1,updatedAt:'2026-12-01T00:01:00.000Z'};
     return structuredClone(s.backupConfig);
    }
    if(command==='list_local_product_details')return Object.values(s.productDetails);
    if(command==='save_local_product_details'){
     const r=args.r;
     const detail={productId:r.productId,category:(r.category||'').trim(),purchasePricePaise:r.purchasePricePaise??null,updatedAt:'2026-12-01T00:01:00.000Z'};
     s.productDetails[r.productId]=detail;
     return structuredClone(detail);
    }
    if(command==='import_local_products'){
     const r=args.r;const products=[];const details=[];
     for(const item of r.items){
      const p={id:item.itemId,name:item.name.trim(),sku:(item.sku||'').trim().toUpperCase(),unit:item.unit,unitPricePaise:item.unitPricePaise,stockMilli:item.openingStockMilli,revision:1};
      s.products.push(p);products.push(p);
     }
     return {operationId:r.operationId,importedCount:products.length,products,details,createdAt:'2026-12-01T00:01:00.000Z'};
    }
    if(command==='read_local_retail')return {summary:{day:args.day,username:args.username,actorId:'owner',through:0,openingFloatPaise:0,netCashPaise:'0',expectedCashPaise:'0',countedCashPaise:null,variancePaise:null,cashRecordedPaise:'0',digitalRecordedPaise:'0',digitalPendingPaise:'0',manuallyMatchedPaise:'0',externallyVerifiedPaise:'0',refundPendingPaise:'0',unattributedCashPaise:'0',upiRecordedPaise:'0',cardRecordedPaise:'0',creditRecordedPaise:'0',cashExpensesPaise:'0',cashInflowsPaise:'0',invoiceCount:0,splitInvoiceCount:0,closingId:null,state:'open'},pending:null,invoice:null,payments:[],refunds:[],cashAdjustments:[],closings:[]};
    if(command==='read_finance_overview'){
     if(s.failFinanceOverview)throw {code:'unavailable',message:'Synthetic finance read failure.'};
     return {from:args.from,to:args.to,profit:{from:args.from,to:args.to,status:'actual',grossSalesPaise:'0',discountsPaise:'0',discountsRecorded:false,salesReturnsPaise:'0',netSalesPaise:'0',cogsPaise:'0',grossProfitPaise:'0',operatingExpensesPaise:'0',operatingProfitPaise:'0',otherIncomePaise:'0',otherExpensesPaise:'0',netProfitPaise:'0',gstOnSalesPaise:'0',gstOnReturnsPaise:'0',gstNetPayablePaise:'0',capitalExpensesPaise:'0',cashFromSalesPaise:'0',digitalSalesPaise:'0',creditSalesPaise:'0',creditCollectionsPaise:'0',supplierPaymentsPaise:'0',inventoryPurchasesPaise:'0',unknownCostMilli:'0',notes:[]},position:{asOf:args.to,cashPaise:'0',bankPaise:'0',upiClearingPaise:'0',cardClearingPaise:'0',receivablesPaise:'0',payablesPaise:'0',inventoryPaise:'0'},reconciliationStatus:'reconciled',alerts:[]};
    }
    if(command==='read_finance_expense_breakdown')return {from:args.from,to:args.to,operatingTotalPaise:'0',capitalTotalPaise:'0',supplierCashReclassifiedPaise:'0',rows:[],status:'reconciled',notes:[]};
    if(command==='list_finance_expenses'||command==='read_finance_expense_approvers')return [];
    if(command==='pending_local_inventory')return s.inventoryReceipt??null;
    if(command==='acknowledge_local_inventory'){s.inventoryReceipt=null;return null;}
    if(command==='read_cashier_state')return {products:structuredClone(s.products),checkout:null,reportsAllowed:true,balances:{cashPaise:'0',creditPaise:'0'}};
    if(command==='load_workspace')return structuredClone(s.snapshot);
    if(command==='list_workspace_copies')return structuredClone(s.copies);
    if(command==='list_local_products'){
     if(s.failStockRead){s.failStockRead=false;throw {code:'unavailable',message:'Stock read failed.'};}
     return structuredClone(s.products);
    }
    if(command==='add_local_product'||command==='adjust_local_stock'){
     const r=args.request;s.stockRequests.push(structuredClone(r));
     if(s.stockOps[r.operationId])return structuredClone(s.stockOps[r.operationId]);
     let product;
     if(command==='add_local_product'){
      product={id:r.operationId,name:r.name.trim(),sku:r.sku.trim().toUpperCase(),unit:r.unit,unitPricePaise:r.unitPricePaise,stockMilli:r.openingStockMilli,revision:1};
      s.products.push(product);
     }else{
      const index=s.products.findIndex(p=>p.id===r.productId),old=s.products[index];
      if(!old||old.revision!==r.expectedRevision)throw {code:'stock_conflict',message:'Another window changed this stock. Reload items before adjusting it.'};
      if(old.stockMilli+r.deltaMilli<0)throw {code:'invalid_product',message:'The stock change would leave an invalid quantity. Check the count.'};
      product={...old,stockMilli:old.stockMilli+r.deltaMilli,revision:old.revision+1};s.products[index]=product;
     }
     s.stockOps[r.operationId]=structuredClone(product);s.inventoryReceipt={command,request:structuredClone(r),product:structuredClone(product)};
     if(s.failStockReply){s.failStockReply=false;throw {code:'unavailable',message:'Save could not be confirmed. Retry this same save before editing.'};}
     if(s.failReadAfterSave){s.failReadAfterSave=false;s.failStockRead=true;}
     return structuredClone(product);
    }
    if(command!=='save_workspace' && command!=='restore_workspace') {
     throw new Error(`Unsupported local UI fixture command: ${command}`);
    }
    if(args.expectedRevision!==s.snapshot.revision)throw {code:'workspace_error',message:'Another window changed this draft. Reopen it before saving again.'};
    const draft=command==='restore_workspace'?s.copies.find(c=>c.revision===args.sourceRevision)?.draft:args.draft;
    if(!draft)throw {code:'workspace_error',message:'Saved copy not available.'};
    s.snapshot={revision:s.snapshot.revision+1,draft:structuredClone(draft)};
    s.copies.unshift(structuredClone(s.snapshot));return structuredClone(s.snapshot);
   }};
  });
  const button=name=>page.getByRole('button',{name,exact:true});
  const password=()=>page.getByLabel('Local password',{exact:true});
  await page.reload();
  // The access screen is identified by its heading element and by the setup
  // form it offers, not by one sentence of product copy. Asserting the exact
  // wording made this check fail as a mystery 30-second timeout the first
  // time the wording changed: it waited for "Make this PC yours." while the
  // access screen has said "Make this device yours." since the macOS work
  // renamed it. A heading element plus the setup fields say the same thing
  // and survive a copy change.
  await page.locator('#access-title').waitFor({state:'visible'});
  await page.getByLabel('Business name for setup',{exact:true}).waitFor({state:'visible'});
  if (process.argv[4]) {
   require('node:fs').mkdirSync(process.argv[4],{recursive:true});
   await page.screenshot({path:require('node:path').join(process.argv[4],'access-light.png')});
   await page.emulateMedia({colorScheme:'dark'});
   await page.screenshot({path:require('node:path').join(process.argv[4],'access-dark.png')});
   await page.emulateMedia({colorScheme:'light'});
  }
  assert.equal(await page.getByLabel('Business name',{exact:true}).count(),0);
  assert.deepEqual(await page.evaluate(()=>globalThis.review.calls.filter(c=>c!=='workspace_access_status')),[]);
  await page.getByLabel('Business name for setup',{exact:true}).fill('Review store');await page.getByLabel('Owner name',{exact:true}).fill('Owner');
  await password().fill('Review password 2026');
  await page.getByLabel('Confirm password',{exact:true}).fill('Different password');
  await button('Set up local access').click();
  await page.getByRole('alert').filter({hasText:'The passwords do not match.'}).waitFor();
  assert.equal(await page.evaluate(()=>globalThis.review.calls.includes('setup_local_access')),false);
  await page.getByLabel('Confirm password',{exact:true}).fill('Review password 2026');
  await button('Set up local access').click();
  const nav = area => page.locator(`.rail nav a[data-work-area="${area}"]`);
  const navigate = async area => {
    await page.waitForFunction(()=>document.querySelector('#main')?.getAttribute('aria-busy')==='false');
    await nav(area).click();
    await page.waitForFunction(id=>document.querySelector(`#area-${id}`)?.hidden===false,area);
  };
  const screenshotDirectory = process.argv[4];
  const captureArea = async name => {
    if (!screenshotDirectory) return;
    const path = require('node:path');
    for (const colorScheme of ['light','dark']) {
      await page.emulateMedia({colorScheme});
      await page.evaluate(() => new Promise(resolve => {
        window.scrollTo(0,0);
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      }));
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({path:path.join(screenshotDirectory,`${name}-${colorScheme}.png`)});
    }
    await page.emulateMedia({colorScheme:'light'});
  };
  await page.getByText('Your day, at a glance.',{exact:true}).waitFor();
  await page.waitForFunction(()=>document.querySelector('#main')?.getAttribute('aria-busy')==='false');
  assert.equal(await page.locator('#area-overview').isVisible(),true);
  assert.equal(await page.locator('#area-counter').isVisible(),false);
  assert.equal(await page.locator('#area-stock').isVisible(),false);
  assert.equal(await page.evaluate(()=>globalThis.review.calls.includes('read_cashier_state')),false,'Overview must not load an inactive checkout.');
  assert.equal(await page.getByRole('link',{name:'Skip to workspace',exact:true}).count(),1);
  await page.locator('[data-overview-value="catalog"]').getByText('0',{exact:true}).waitFor();
  await page.locator('[data-overview-value="sales"]').getByText('₹0.00',{exact:true}).waitFor();
  await page.locator('[data-overview-value="receivables"]').getByText('₹0.00',{exact:true}).waitFor();
  await captureArea('overview');
  await page.evaluate(()=>{globalThis.review.failFinanceOverview=true;});
  await navigate('stock'); await navigate('overview');
  await page.locator('[data-overview-value="sales"]').getByText('Unavailable',{exact:true}).waitFor();
  assert.equal(await page.getByText('The financial summary could not be read. Open Finance to review the source reports.',{exact:true}).count(),1);
  await page.evaluate(()=>{globalThis.review.failFinanceOverview=false;});
  await navigate('stock'); await navigate('overview');
  await page.locator('[data-overview-value="sales"]').getByText('₹0.00',{exact:true}).waitFor();
  await page.getByRole('button',{name:/Record an expense/}).click();
  await page.waitForFunction(()=>document.querySelector('#finance-tab-expenses')?.getAttribute('aria-selected')==='true');
  await page.locator('#finance-tab-expenses').focus();
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(()=>document.activeElement?.id==='finance-tab-cashbook'&&document.activeElement.getAttribute('aria-selected')==='true');
  assert.equal(await page.locator('#finance-tabpanel').getAttribute('aria-labelledby'),'finance-tab-cashbook');
  await page.keyboard.press('End');
  await page.waitForFunction(()=>document.activeElement?.id==='finance-tab-export'&&document.activeElement.getAttribute('aria-selected')==='true');
  await page.keyboard.press('Home');
  await page.waitForFunction(()=>document.activeElement?.id==='finance-tab-overview'&&document.activeElement.getAttribute('aria-selected')==='true');
  await navigate('overview');
  await page.getByRole('button',{name:/Financial reports/}).click();
  await page.waitForFunction(()=>document.querySelector('#finance-tab-overview')?.getAttribute('aria-selected')==='true');
  await page.waitForFunction(()=>document.querySelector('#main')?.getAttribute('aria-busy')==='false');
  await captureArea('reports');
  await navigate('overview');
  await page.keyboard.press('F2');
  await page.getByText('Checkout is ready. Totals are previews until the sale is saved.',{exact:true}).waitFor();
  await page.waitForFunction(()=>document.activeElement?.id==='checkout-search');
  await navigate('overview');
  await page.keyboard.press('Meta+f');
  await page.waitForFunction(()=>document.activeElement?.id==='checkout-search');
  await navigate('settings');
  await page.waitForFunction(()=>document.querySelector('#main')?.getAttribute('aria-busy')==='false');
  await captureArea('settings');
  const name=page.getByLabel('Business name',{exact:true}),note=page.getByLabel('Workspace note',{exact:true});
  await page.getByLabel('Business type',{exact:true}).selectOption('gym');
  // The description paragraph carries the daily-workspace sentence *and* the
  // business profile's onboarding line, so the gym copy is part of that
  // paragraph rather than all of it. Assert on the element the select points
  // at, and wait for it to carry the gym copy, instead of matching one
  // sentence of a paragraph that no longer contains only that sentence.
  await page.waitForFunction(
   () => (document.querySelector('#business-description')?.textContent ?? '').includes('Members, check-ins and upcoming renewals.'),
   undefined,
   { timeout: 15000 },
  );
  await page.getByLabel('Business type',{exact:true}).selectOption('kirana');
  await name.fill('Sample local store');await note.fill('Original committed note');await button('Save local draft').click();
  await page.getByText('Revision 1 · Current draft',{exact:true}).waitFor();
  await note.fill('Second committed note');await button('Save local draft').click();
  await page.getByText('Revision 2 · Current draft',{exact:true}).waitFor();
  await button('Restore saved copy 1').click();
  await page.getByText('Restored saved copy 1 as revision 3.',{exact:true}).waitFor();
  assert.equal(await note.inputValue(),'Original committed note');
  await note.fill('Unsaved edit to keep');
  assert.equal(await button('Restore saved copy 1').isDisabled(),true);
  await button('Lock workspace').click();await button('Continue editing').click();
  assert.equal(await note.inputValue(),'Unsaved edit to keep');
  assert.equal(await page.evaluate(()=>globalThis.review.calls.includes('lock_workspace')),false);
  await page.evaluate(()=>{globalThis.review.failLock=true;});
  await button('Lock workspace').click();await button('Discard edits and lock').click();
  await page.getByRole('alert').filter({hasText:'Could not lock this workspace.'}).waitFor();
  assert.equal(await note.inputValue(),'Unsaved edit to keep');
  await page.evaluate(()=>{globalThis.review.failLock=false;});await button('Discard edits and lock').click();
  await page.getByRole('heading',{name:'Welcome back.',exact:true}).waitFor();
  assert.equal(await name.count(),0);
  assert.equal(await page.getByRole('heading',{name:'Saved copies',exact:true}).count(),0);
  assert.deepEqual(await page.evaluate(()=>Promise.all(['load_workspace','save_workspace','list_workspace_copies','restore_workspace','list_local_products','add_local_product','adjust_local_stock'].map(c=>globalThis.__TAURI_INTERNALS__.invoke(c).then(()=>'allowed',e=>e.code)))),['locked','locked','locked','locked','locked','locked','locked']);
  await password().fill('Wrong password');await button('Unlock workspace').click();
  await page.getByRole('alert').filter({hasText:'That password did not unlock'}).waitFor();
  assert.equal(await name.count(),0);assert.equal(await password().inputValue(),'');
  await page.emulateMedia({colorScheme:'dark'});await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.emulateMedia({colorScheme:'light'});await page.setViewportSize({width:1365,height:1000});
  await password().fill('Review password 2026');await button('Unlock workspace').click();
  await page.getByText('Your saved draft is ready on this PC.',{exact:true}).waitFor();
  await navigate('settings');
  assert.equal(await note.inputValue(),'Original committed note');
  await page.evaluate(()=>{globalThis.review.snapshot={revision:4,draft:{businessName:'Other window',businessType:'kirana',note:'New committed work'}};globalThis.review.copies.unshift(structuredClone(globalThis.review.snapshot));});
  await note.fill('Conflicting edits');await button('Save local draft').click();
  await page.getByLabel('Local storage status', {exact:true}).getByRole('alert').filter({hasText:'Another window changed'}).waitFor();
  assert.equal(await note.inputValue(),'Conflicting edits');
  await button('Reopen saved draft').click();await button('Discard edits and reopen').click();
  await page.getByText('Reopened the latest saved draft from this PC.',{exact:true}).waitFor();
  assert.equal(await name.inputValue(),'Other window');
  await navigate('stock');
  await page.getByLabel('Item name',{exact:true}).fill('Sample rice');
  await page.getByLabel('Item code (optional)',{exact:true}).fill('rice-1');
  await page.getByLabel('Stock unit',{exact:true}).selectOption('kg');
  await page.getByLabel('Unit price (₹)',{exact:true}).fill('42.501');
  await page.getByLabel('Opening stock',{exact:true}).fill('1.250');
  await button('Save item on this PC').click();
  await page.getByRole('alert').filter({hasText:'Enter a name, a price'}).waitFor();
  assert.equal(await page.evaluate(()=>globalThis.review.stockRequests.length),0);
  await page.getByLabel('Unit price (₹)',{exact:true}).fill('42.50');
  await page.evaluate(()=>{globalThis.review.failStockReply=true;});
  await button('Save item on this PC').click();
  await button('Retry item save').waitFor();
  assert.equal(await page.getByLabel('Item name',{exact:true}).isDisabled(),true);
  await button('Retry item save').click();
  await page.getByText('Saved item changes to this PC.',{exact:true}).waitFor();
  const itemList=page.getByRole('list',{name:'Saved local items',exact:true});
  await itemList.getByText('1.25 kg',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>globalThis.review.products.length),1);
  await captureArea('products');
  await navigate('counter');
  await page.getByText('Checkout is ready. Totals are previews until the sale is saved.',{exact:true}).waitFor();
  await captureArea('billing-counter');
  await navigate('customers');
  await page.getByText('Customer accounts are up to date.',{exact:true}).waitFor();
  await captureArea('customers');
  await navigate('stock');
  const requests=await page.evaluate(()=>globalThis.review.stockRequests);
  assert.deepEqual(requests[0],requests[1]);
  await button('Acknowledge item save').click();
  // The stock screen shows one action stage at a time, so open the count stage
  // the way an operator would before touching its fields.
  await page.getByRole('tab',{name:'Count or delivery',exact:true}).click();
  await page.getByLabel('Item to adjust',{exact:true}).selectOption(await page.evaluate(()=>globalThis.review.products[0].id));
  await page.getByLabel('Quantity change',{exact:true}).fill('2.750');
  await page.getByLabel('Reason for stock change',{exact:true}).fill('Counted delivery');
  await button('Save stock change').click();await itemList.getByText('4 kg',{exact:true}).waitFor();
  await button('Acknowledge item save').click();
  await page.getByLabel('Quantity change',{exact:true}).fill('-4.001');
  await page.getByLabel('Reason for stock change',{exact:true}).fill('Wrong count');
  await button('Save stock change').click();
  await page.getByRole('alert').filter({hasText:'invalid quantity'}).waitFor();
  assert.equal(await page.evaluate(()=>globalThis.review.products[0].stockMilli),4000);
  await page.getByLabel('Quantity change',{exact:true}).fill('-1.000');
  await page.getByLabel('Reason for stock change',{exact:true}).fill('Damaged packet');
  await page.evaluate(()=>{globalThis.review.products[0].revision++;});
  await button('Save stock change').click();
  await page.getByRole('alert').filter({hasText:'Another window changed this stock'}).waitFor();
  await button('Reload item counts').click();
  await page.getByText('Reopened the latest item counts from this PC.',{exact:true}).waitFor();
  await page.evaluate(()=>{globalThis.review.failReadAfterSave=true;});
  await button('Save stock change').click();
  await page.getByRole('alert').filter({hasText:'Item changes were saved, but the latest counts could not be opened.'}).waitFor();
  assert.equal(await button('Retry item save').count(),0);
  assert.equal(await button('Save stock change').isDisabled(),true);
  await button('Acknowledge item save').click();
  await button('Reload item counts').click();await itemList.getByText('3 kg',{exact:true}).waitFor();
  await page.getByLabel('Find an item',{exact:true}).fill('missing');
  await page.getByText('No matching items.',{exact:true}).waitFor();
  await page.getByLabel('Find an item',{exact:true}).fill('rice-1');
  await itemList.getByText('Sample rice',{exact:true}).waitFor();
  // Verify guided shop onboarding profile & GSTIN validation on this PC.
  await navigate('overview');
  await button('Edit shop & GST profile').click();
  await page.getByLabel('City / town',{exact:true}).fill('Panipat');
  await page.getByLabel('PIN code (6 digits)',{exact:true}).fill('132103');
  await page.getByLabel('Shop is GST-registered (print GSTIN on tax invoices)',{exact:true}).check();
  await page.getByLabel('15-character GSTIN',{exact:true}).fill('06AABCU9603R1ZM');
  await button('Save shop profile').click();
  await page.getByRole('status').filter({hasText:'Saved shop profile'}).waitFor();
  await page.setViewportSize({width:760,height:800});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await button('Lock workspace').click();await page.getByRole('heading',{name:'Welcome back.',exact:true}).waitFor();
  await page.evaluate(()=>{globalThis.review.rateLimited=true;});
  await password().fill('Review password 2026');await button('Unlock workspace').click();
  await page.getByRole('alert').filter({hasText:'Too many attempts.'}).waitFor();
  assert.equal(await name.count(),0);assert.deepEqual(errors,[]);
  console.log('Desktop mocked-IPC UI checks passed: browser guard, setup, mismatch, save/restore, dirty lock guard, failed lock, lock/unlock, wrong password, stale-save recovery, attempt-limit error, fractional stock, retry deduplication, negative/stale stock refusal, committed-write/read-failure handling and responsive light/dark access. Native acceptance remains separate.');
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});

