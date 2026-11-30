/* Mocked IPC language checks only. Native sidecar/SQLCipher acceptance is check-native.py.
 * Proves, on a real browser engine:
 *   - the picker is absent on the access gate and the UI starts in English;
 *   - switching to Assamese calls the scoped native set_ui_language (never storage);
 *   - navigation, panel heading and <html lang> genuinely localize (Bengali script);
 *   - the preference survives an application restart (the mocked native store below
 *     persists across reloads exactly like ui-language.txt) and the gate localizes on
 *     startup with NO extra native call beyond workspace_access_status;
 *   - language switching works fully offline (catalogues are bundled);
 *   - repeated switching is stable and browser storage stays empty throughout.
 * Windows rendering, the real Rust sidecar and printer output remain native acceptance. */
/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS loads isolated Playwright through NODE_PATH. */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const baseUrl = process.argv[2] || 'http://127.0.0.1:1420';
(async () => {
 const browser = await chromium.launch({headless:true,...(process.argv[3]?{executablePath:process.argv[3]}:{})});
 try {
  const page = await browser.newPage({viewport:{width:1365,height:1000}});
  const errors=[]; page.on('pageerror',e=>errors.push(e.message));
  // Node-side store survives reloads: it simulates the installed app's native state
  // (configured access + the ui-language.txt sidecar) across an application restart.
  const nativeStore={access:{configured:false,unlocked:false},password:'',language:null};
  await page.exposeFunction('nativeStore',async(op,payload)=>{
   if(op==='get')return JSON.parse(JSON.stringify(nativeStore));
   if(op==='access')nativeStore.access=payload;
   if(op==='password')nativeStore.password=payload;
   if(op==='language')nativeStore.language=payload;
   return null;
  });
  await page.goto(baseUrl);
  await page.addInitScript(()=>{
   globalThis.isTauri=true;
   globalThis.review={calls:[],languageCalls:[]};
   const emptyRetail={summary:{day:'2026-01-01',username:'owner',actorId:'owner',through:0,openingFloatPaise:0,netCashPaise:'0',expectedCashPaise:'0',countedCashPaise:null,variancePaise:null,cashRecordedPaise:'0',digitalRecordedPaise:'0',digitalPendingPaise:'0',manuallyMatchedPaise:'0',externallyVerifiedPaise:'0',refundPendingPaise:'0',unattributedCashPaise:'0',closingId:null,state:'open'},pending:null,invoice:null,payments:[],refunds:[]};
   globalThis.__TAURI_INTERNALS__={invoke:async(command,args={})=>{
    await new Promise(r=>setTimeout(r,5)); const s=globalThis.review; s.calls.push(command);
    const st=await globalThis.nativeStore('get');
    if(command==='workspace_access_status')return {...st.access,...(st.language?{language:st.language}:{})};
    if(command==='read_local_session')return {scope:{businessId:'review-business',workspaceId:'review-workspace'},businessName:'Review store',principal:{id:'owner',username:'owner',displayName:'Owner',role:'owner',enabled:true,revision:1}};
    if(command==='setup_local_access'){await globalThis.nativeStore('password',args.password);const a={configured:true,unlocked:true};await globalThis.nativeStore('access',a);return a;}
    if(command==='unlock_workspace'){if(args.password!==st.password)throw {code:'incorrect_password',message:'That password did not unlock this workspace.'};const a={...st.access,unlocked:true};await globalThis.nativeStore('access',a);return a;}
    if(command==='lock_workspace'){await globalThis.nativeStore('access',{...st.access,unlocked:false});return null;}
    if(command==='set_ui_language'){s.languageCalls.push(args.language);await globalThis.nativeStore('language',args.language);return null;}
    if(!st.access.unlocked)throw {code:'locked',message:'Unlock this workspace to continue.'};
    if(command==='load_workspace')return {revision:0,draft:null};
    if(command==='list_workspace_copies')return [];
    if(command==='read_cashier_state')return {products:[],checkout:null,reportsAllowed:true,balances:{cashPaise:'0',creditPaise:'0'}};
    if(command==='list_local_products')return [];
    if(command==='pending_local_inventory')return null;
    if(command==='find_local_customers')return [];
    if(command==='pending_local_credit')return null;
    if(command==='read_local_retail')return structuredClone(emptyRetail);
    if(command==='list_local_staff')return [];
    if(command==='read_identity_audit')return [];
    return null;
   }};
  });
  const storageEmpty=async()=>assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
  const startupOnlyStatus=async()=>assert.deepEqual(await page.evaluate(()=>globalThis.review.calls.filter(c=>c!=='workspace_access_status')),[]);
  await page.reload();
  // First launch: English setup gate, no picker, only the status call.
  await page.getByRole('heading',{name:'Make this PC yours.',exact:true}).waitFor();
  assert.equal(await page.locator('#ui-language').count(),0);
  await startupOnlyStatus();
  await page.getByLabel('Business name for setup',{exact:true}).fill('Review store');
  await page.getByLabel('Owner name',{exact:true}).fill('Owner');
  await page.getByLabel('Local password',{exact:true}).fill('Review password 2026');
  await page.getByLabel('Confirm password',{exact:true}).fill('Review password 2026');
  await page.getByRole('button',{name:'Set up local access',exact:true}).click();
  const picker=page.locator('#ui-language');
  await picker.waitFor();
  assert.equal(await picker.inputValue(),'en');
  await page.getByRole('link',{name:'Checkout',exact:true}).waitFor();
  // Switch to Assamese via the scoped native command.
  await picker.selectOption('as');
  await page.getByRole('link',{name:'চেকআউট',exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>globalThis.review.languageCalls),['as']);
  await page.getByRole('heading',{name:'চেকআউট',exact:true}).waitFor();
  await page.getByText('ভাষা',{exact:true}).first().waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.lang),'as-IN');
  await storageEmpty();
  // RESTART: reload simulates closing and reopening the installed app. The native
  // sidecar persists, so the gate must localize from workspace_access_status alone.
  await page.reload();
  await page.getByRole('heading',{name:'পুনৰ স্বাগতম।',exact:true}).waitFor();
  await startupOnlyStatus();
  await storageEmpty();
  await page.locator('#local-password').fill('Review password 2026');
  await page.getByRole('button',{name:'কৰ্মস্থান আনলক কৰক',exact:true}).click();
  await picker.waitFor();
  assert.equal(await picker.inputValue(),'as');
  await page.getByRole('link',{name:'চেকআউট',exact:true}).waitFor();
  // OFFLINE: switching needs no network; catalogues and fonts are bundled.
  await page.context().setOffline(true);
  await picker.selectOption('en');
  await page.getByRole('link',{name:'Checkout',exact:true}).waitFor();
  await picker.selectOption('as');
  await page.getByRole('link',{name:'চেকআউট',exact:true}).waitFor();
  await storageEmpty();
  await page.context().setOffline(false);
  // REPEATED switching stays stable and persists each choice natively.
  for(const code of ['en','as','en','as']){
   await picker.selectOption(code);
   await page.getByRole('link',{name:code==='as'?'চেকআউট':'Checkout',exact:true}).waitFor();
  }
  assert.deepEqual(await page.evaluate(()=>globalThis.review.languageCalls),['en','as','en','as','en','as']);
  assert.equal(await page.evaluate(()=>document.documentElement.lang),'as-IN');
  await storageEmpty();
  assert.deepEqual(errors,[]);
  console.log('Desktop mocked-IPC language checks passed: gate guard, Assamese switch via scoped set_ui_language, localized navigation/heading/lang, restart persistence with no extra startup call, offline switching, repeated switching, zero browser storage throughout. Real Rust sidecar and Windows rendering remain native acceptance.');
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});