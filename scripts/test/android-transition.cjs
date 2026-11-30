'use strict';
// Navegador emulado + API/SQL locales reales. Todas las salidas externas quedan interceptadas.
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {buildWeb}=require('../build-web');
const root=path.resolve(__dirname,'../..');
const {chromium,devices}=require(process.env.HIDRO_PLAYWRIGHT_MODULE || 'playwright');
const {iniciar}=require('../../Backend/test/email-api.cjs');
const {authorizeSupply}=require('../../Backend/test/supply-ownership-fixture.cjs');
const {cancelarEventos}=require('../../Backend/email-outbox');
const origin='https://localhost',api='https://api.compat.fixture.test';
let ctx,browser,runtime,adminRuntime,sequence=300,ip=1;
before(async()=>{
 process.env.TOTP_ENCRYPTION_KEY=crypto.randomBytes(32).toString('base64');
 process.env.TOTP_ENROLLMENT_ENABLED='1';
 process.env.TOTP_ADMIN_ENROLLMENT_ENABLED='1';
 ctx=await iniciar({autoDrain:false});
 runtime=fs.mkdtempSync(path.join(os.tmpdir(),'hidro-transition-'));buildWeb('android',{API_BASE_URL:api},runtime);
 adminRuntime=fs.mkdtempSync(path.join(os.tmpdir(),'hidro-admin-2fa-'));buildWeb('admin',{API_BASE_URL:api},adminRuntime);
 browser=await chromium.launch({headless:true,executablePath:process.env.HIDRO_CHROMIUM_EXECUTABLE,args:['--no-sandbox']});
});
after(async()=>{if(browser)await browser.close();if(ctx)await ctx.close();delete process.env.TOTP_ENCRYPTION_KEY;});
async function fixture(t,{legacy=false,legacyVerification=false,admin=false,nativeMedia=false,device='Pixel 5',viewport}={}){
 const context=await browser.newContext({...devices[device],...(viewport?{viewport}:{}),reducedMotion:'reduce'});
 const page=await context.newPage(),calls=[],errors=[];let offline=false,oldBackend=false,drop='',dropBefore='',mixedBackend=false;
 page.setDefaultTimeout(7000);page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>r.abort());
 await page.route(origin+'/**',route=>{
  const name=new URL(route.request().url()).pathname;
  if(name.endsWith('/hm-api-config.js'))return route.fulfill({contentType:'application/javascript',body:`window.HM_API_BASE=${JSON.stringify(api)};`});
  if(name.endsWith('/socket.io.min.js'))return route.fulfill({contentType:'application/javascript',body:'window.io=()=>({on(){},removeAllListeners(){},disconnect(){}});'});
  let body;
  if(legacy){
   const file=name.startsWith('/shared/')?'Shared/'+name.slice(8):'Frontend/'+(name==='/'?'index.html':name.slice(1));
   try{body=execFileSync('git',['show',(legacy===true?'v1.0.0':legacy)+':'+file],{cwd:root,stdio:['ignore','pipe','ignore']});}catch(_){return route.fulfill({status:404});}
  }else{const directory=admin?adminRuntime:runtime,file=path.resolve(directory,'.'+(name==='/'?'/index.html':name));assert.ok(file.startsWith(directory+path.sep));body=fs.existsSync(file)?fs.readFileSync(file):'';}
  const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg'};
  return route.fulfill({contentType:mime[path.extname(name)]||'text/html',body});
 });
 await page.route(api+'/**',async route=>{
  const req=route.request(),pathname=new URL(req.url()).pathname;
  if(offline)return route.abort('internetdisconnected');
  if(oldBackend && pathname==='/api/auth/registration-eligibility')return route.fulfill({status:404,contentType:'text/html',body:'<p>Not found</p>'});
  if(dropBefore===pathname){dropBefore='';return route.abort('internetdisconnected');}
  if(mixedBackend && pathname==='/api/auth/otp/register'){calls.push({path:pathname,status:404});return route.fulfill({status:404,contentType:'text/html',body:'Not found'});}
  const res=await fetch(ctx.base+pathname,{method:req.method(),headers:{'Content-Type':'application/json',Origin:origin,
   'X-Forwarded-For':`192.0.2.${1+(ip++%240)}`,...(req.headers()['x-hidro-auth-contract']?{'X-Hidro-Auth-Contract':req.headers()['x-hidro-auth-contract']}:{}),
   ...(req.headers().authorization?{Authorization:req.headers().authorization}:{})},...(req.postData()?{body:req.postData()}:{})});
  calls.push({path:pathname,status:res.status,body:req.postData()?JSON.parse(req.postData()):null});
  let body=await res.text();
  if(legacyVerification && pathname==='/api/auth/verify-email' && res.status===201){
   const data=JSON.parse(body);body=JSON.stringify({estado:data.estado,mensaje:data.mensaje,usuario:{numero_suministro:data.usuario.numero_suministro}});
  }
  if(drop===pathname){drop='';return route.abort('connectionreset');}
  try{return await route.fulfill({status:res.status,headers:{'Content-Type':'application/json','Access-Control-Allow-Origin':origin,
   ...(res.headers.get('retry-after')?{'Retry-After':res.headers.get('retry-after')}: {})},body});}catch(error){if(!page.isClosed()&&!req.failure())throw error;}
 });
 t.after(async()=>{
  await context.close();assert.deepEqual(errors,[],'Sin errores JavaScript');
  const {rows}=await ctx.db.query('UPDATE registros_correo_pendientes SET invalidado=TRUE WHERE consumido_en IS NULL RETURNING id');
  for(const r of rows)await cancelarEventos(ctx.db,r.id);
 });
 if (nativeMedia) await page.addInitScript(() => {
  const jpg = 'data:image/jpeg;base64,Zm90byBkZSBwcnVlYmE=';
  window.mediaCalls = { photos: [], location: 0 };
  const plugins = {
   Camera: { async getPhoto(options) {
    mediaCalls.photos.push(options.source);
    return { dataUrl: jpg };
   } },
   Geolocation: { async getCurrentPosition() {
    mediaCalls.location++;
    return { coords: { latitude: -12.0464, longitude: -77.0428 } };
   } }
  };
  window.Capacitor = { Plugins: plugins, isNativePlatform: () => true,
   getPlatform: () => 'android', isPluginAvailable: name => name === 'HidroSecureState' || name in plugins,
   nativePromise: async () => ({}) };
  localStorage.setItem('hm_tutorial_seen', '1');
 });
 await page.goto(origin);
 const account=ctx.registro(++sequence);
 await authorizeSupply(ctx.db, account.numero_suministro);
 async function register(){
  await page.locator('#show-register').click();
  if(await fillRegister()) await page.locator('#btn-register').click();
 }
 async function fillRegister(){
  await page.locator('#reg-suministro').fill(account.numero_suministro);
  if (!legacy) {
   await page.locator('#reg-dni').fill(account.dni);
   await page.locator('#btn-register').click();
   // El cliente se detiene si el backend no reconoce la comprobación.
   await page.locator('#reg-correo:visible, #reg-error.show').first().waitFor({ state:'visible' });
   if(!await page.locator('#reg-correo').isVisible())return false;
  }
  for(const [id,value]of Object.entries({'reg-correo':account.correo,'reg-pass':account.password,'reg-pass2':account.password}))await page.locator('#'+id).fill(value);
  return true;
 }
 const pending=()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('hm_email_pending')));
 const check=()=>page.locator('#btn-check-email').click();
 return {page,context,account,calls,register,fillRegister,pending,check,offline:v=>{offline=v;},oldBackend:()=>{oldBackend=true;},mixedBackend:()=>{mixedBackend=true;},drop:p=>{drop=p;},dropBefore:p=>{dropBefore=p;}};
}
async function deliver(id){
 for(let n=0;n<50;n++){
  await ctx.drain();
  const r=await ctx.db.query(`SELECT o.estado FROM correo_outbox o JOIN registros_correo_envios e ON e.id=o.id
    JOIN registros_correo_pendientes p ON p.id=e.registro_id WHERE p.id=$1 AND o.codigo_hash=p.codigo_hash`,[id]);
  if(r.rows.some(r=>r.estado==='aceptado'))return;
  await new Promise(resolve=>setTimeout(resolve,20));
 }
 throw new Error('El trabajador simulado no aceptó el evento de la solicitud.');
}
async function waitPending(f){await f.page.waitForFunction(()=>!document.getElementById('verify-email-form').hidden && JSON.parse(sessionStorage.getItem('hm_email_pending'))?.aceptada===true);return f.pending();}

test('APK v1.0.0 recibe actualización y el login sin DNI falla cerrado',async t=>{
 const f=await fixture(t,{legacy:true});const before=(await ctx.db.query('SELECT count(*)::int AS n FROM registros_correo_pendientes')).rows[0].n;
 await f.register();await f.page.waitForFunction(()=>document.getElementById('reg-error').textContent.includes('Actualiza Hidro-Mejora'));
 assert.equal(f.calls.find(c=>c.path==='/api/auth/register').status,426);
 assert.equal((await ctx.db.query('SELECT count(*)::int AS n FROM registros_correo_pendientes')).rows[0].n,before);
 const account=ctx.registro(++sequence),p=(await ctx.request('register',account,202)).data;
 await ctx.drain();await ctx.request('verify-email',ctx.verificar(p.registro_id,ctx.codigo(account.correo)),201);
 await ctx.db.query('UPDATE usuarios SET correo_verificado_en=NULL WHERE correo=$1',[account.correo]);
 await f.page.goto(origin);await f.page.locator('#suministro').fill(account.numero_suministro);await f.page.locator('#password').fill(account.password);await f.page.locator('#btn-login').click();
 await f.page.waitForFunction(()=>document.getElementById('form-error').classList.contains('show'));
 assert.ok(f.calls.some(c=>c.path==='/api/auth/login'&&c.status===401));
});

test('Cliente nuevo ante backend anterior: no envía credenciales ni crea cuenta sin OTP',async t=>{
 const f=await fixture(t);f.oldBackend();await f.register();
 await f.page.waitForFunction(()=>document.getElementById('reg-error').textContent.includes('No se pudo comprobar la titularidad'));
 assert.equal(f.calls.some(c=>c.path==='/api/auth/register'),false);assert.equal(await f.pending(),null);
});

test('Cambio a backend antiguo entre preflight y POST: ruta OTP desconocida, cero cuentas',async t=>{
 const f=await fixture(t);f.mixedBackend();const before=(await ctx.db.query('SELECT count(*)::int AS n FROM usuarios')).rows[0].n;
 await f.register();await f.page.waitForFunction(()=>document.getElementById('reg-error').classList.contains('show'));
 assert.ok(f.calls.some(c=>c.path==='/api/auth/otp/register'&&c.status===404));
 assert.equal(f.calls.some(c=>c.path==='/api/auth/register'),false);
 assert.equal((await ctx.db.query('SELECT count(*)::int AS n FROM usuarios')).rows[0].n,before);
});

test('Reintento concurrente con UUID estable no duplica evento ni altera contraseña/cuotas',async()=>{
 const body={...ctx.registro(++sequence),solicitud_id:crypto.randomUUID()};
 const rs=await Promise.all([1,2].map(()=>ctx.request('register',body,202)));
 assert.equal(rs[0].data.registro_id,body.solicitud_id);assert.equal(rs[1].data.registro_id,body.solicitud_id);
 const state=async()=>(await ctx.db.query('SELECT to_jsonb(p) AS p FROM registros_correo_pendientes p WHERE id=$1',[body.solicitud_id])).rows[0];
 const before=await state();
 await ctx.request('register',{...body,password:'DifferentFixture123',password_confirmacion:'DifferentFixture123'},409);
 await ctx.request('register',{...body,correo:'different@example.invalid'},409);
 assert.deepEqual(await state(),before);
 assert.equal((await ctx.db.query('SELECT count(*)::int AS n FROM registros_correo_envios WHERE registro_id=$1',[body.solicitud_id])).rows[0].n,1);
 await cancelarEventos(ctx.db,body.solicitud_id);
});

test('Respuestas perdidas de registro, reenvío y confirmación se recuperan sin repetir operaciones',async t=>{
 const f=await fixture(t);f.drop('/api/auth/otp/register');await f.register();const p=await waitPending(f);
 assert.equal(f.calls.filter(c=>c.path==='/api/auth/otp/register').length,1);
 await f.page.reload();await waitPending(f);assert.equal((await f.pending()).id,p.id);
 const storage=await f.page.evaluate(()=>sessionStorage.getItem('hm_email_pending'));
 for(const value of [f.account.password,f.account.correo,'codigo','token'])assert.equal(storage.includes(value),false);
 await deliver(p.id);await f.check();await f.page.waitForFunction(()=>JSON.parse(sessionStorage.getItem('hm_email_pending')).estadoEnvio==='aceptado');
 const first=ctx.codigo(f.account.correo);
 await ctx.adelantarEnvios();await f.check();await f.page.waitForFunction(()=>!document.getElementById('btn-resend-email').disabled);
 f.drop('/api/auth/otp/resend-verification');await f.page.locator('#btn-resend-email').click();
 await f.page.waitForFunction(()=>JSON.parse(sessionStorage.getItem('hm_email_pending')).estadoEnvio==='en_cola');
 assert.equal(f.calls.filter(c=>c.path==='/api/auth/otp/resend-verification').length,1);
 await deliver(p.id);await f.check();await f.page.waitForFunction(()=>!document.getElementById('btn-verify-email').disabled);
 assert.notEqual(ctx.codigo(f.account.correo),first);
 f.drop('/api/auth/verify-email');await f.page.locator('#verify-code').fill(ctx.codigo(f.account.correo));await f.page.locator('#btn-verify-email').click();
 await f.page.waitForFunction(()=>!document.getElementById('login-form').hidden && document.getElementById('suministro').value!== '');
 assert.equal(await f.pending(),null);
 assert.equal((await ctx.db.query('SELECT count(*)::int AS n FROM usuarios WHERE correo=$1',[f.account.correo])).rows[0].n,1);
});

test('Desconexión durante consulta conserva UUID y se recupera al volver la red',async t=>{
 const f=await fixture(t);
 // La solicitud llega al servidor; se pierde la respuesta y también la consulta inicial.
 f.drop('/api/auth/otp/register');await f.register();const p=await waitPending(f);
 f.offline(true);await f.check();await f.page.waitForFunction(()=>document.getElementById('verify-status').textContent.includes('Sin conexión'));
 assert.equal((await f.pending()).id,p.id);f.offline(false);await f.page.evaluate(()=>window.dispatchEvent(new Event('online')));
 await f.page.waitForFunction(()=>!document.getElementById('verify-status').textContent.includes('Sin conexión'));
 assert.equal(f.calls.filter(c=>c.path==='/api/auth/otp/register').length,1);
});

test('Registro que no alcanzó la API se reintenta explícitamente con el mismo UUID',async t=>{
 const f=await fixture(t);f.dropBefore('/api/auth/otp/register');await f.register();
 await f.page.waitForFunction(()=>!document.getElementById('verify-email-form').hidden && document.getElementById('verify-status').textContent.includes('no se encontró'));
 const p=await f.pending();assert.equal(p.aceptada,false);
 await f.page.reload();await f.page.waitForFunction(()=>!document.getElementById('verify-email-form').hidden);
 await f.page.locator('#btn-retry-registration').click();await f.fillRegister();await f.page.locator('#btn-register').click();
 await waitPending(f);assert.equal((await f.pending()).id,p.id);
 assert.equal(f.calls.filter(c=>c.path==='/api/auth/otp/register').length,1);
});

for(const [device,viewport]of [['Pixel 5',{width:360,height:780}],['Galaxy S9+',undefined],['Pixel 7',undefined],['iPad Mini',{width:768,height:1024}],['Desktop Chrome',{width:1366,height:900}]]){
 test(`OTP, estados y layout en ${device} ${viewport?.width||'perfil'}`,async t=>{
  const f=await fixture(t,{device,viewport});await f.register();const p=await waitPending(f);
  assert.equal(await f.page.locator('#btn-verify-email').isDisabled(),true);
  await f.page.waitForFunction(()=>document.getElementById('verify-status').textContent.includes('Correo en cola'));
  for(const [state,text]of [['fallido','No se pudo enviar'],['caducado','El envío venció'],['ambiguo','No pudimos confirmar'],['cancelado','sustituido o cancelado']]){
   await ctx.db.query(`UPDATE correo_outbox SET estado=$2,payload=NULL,finalizado_en=clock_timestamp() WHERE id IN
    (SELECT id FROM registros_correo_envios WHERE registro_id=$1)`,[p.id,state]);
   await f.check();await f.page.waitForFunction(text=>document.getElementById('verify-status').textContent.includes(text),text);
  }
  const layout=await f.page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,
   controls:[...document.querySelectorAll('#verify-email-form button,#verify-code')].filter(e=>e.getClientRects().length).every(e=>{const r=e.getBoundingClientRect();return r.left>=0 && r.right<=innerWidth+1;})}));
  assert.ok(layout.scroll<=layout.width);assert.equal(layout.controls,true);
  await ctx.db.query('UPDATE registros_correo_pendientes SET intentos=5 WHERE id=$1',[p.id]);await f.check();
  await f.page.waitForFunction(()=>document.getElementById('verify-status').textContent.includes('Agotaste los intentos'));
  assert.equal(await f.page.locator('#btn-resend-email').isDisabled(),true);
 });
}

test('Procesando, OTP incorrecto/vencido y reenvío conservan solicitud hasta verificar',async t=>{
 const f=await fixture(t);await f.register();const p=await waitPending(f);
 let job;for(let n=0;n<50 && !job;n++){job=await ctx.worker.tomar();if(!job)await new Promise(r=>setTimeout(r,20));}
 assert.equal(job?.registro_id,p.id);
 await f.check();await f.page.waitForFunction(()=>document.getElementById('verify-status').textContent.includes('Procesando el envío'));
 const message=require('../../Backend/outbox-crypto').descifrarMensaje(job.payload,Buffer.from(process.env.EMAIL_OUTBOX_KEY,'base64'),job.id,p.id);
 const code=JSON.parse(message).text.match(/: (\d{6})/)[1];
 await ctx.worker.finalizar(job,{id:'fixture-provider-accepted'});await f.check();
 const wrong=((Number(code)+1)%1000000).toString().padStart(6,'0');
 await f.page.locator('#verify-code').fill(wrong);await f.page.locator('#btn-verify-email').click();
 await f.page.waitForFunction(()=>document.getElementById('verify-error').classList.contains('show'));
 assert.equal((await f.pending()).id,p.id);
 assert.equal((await ctx.db.query('SELECT intentos FROM registros_correo_pendientes WHERE id=$1',[p.id])).rows[0].intentos,1);
 await ctx.db.query("UPDATE registros_correo_pendientes SET codigo_vence_en=clock_timestamp()-INTERVAL '1 second' WHERE id=$1",[p.id]);
 await ctx.adelantarEnvios();await f.check();
 await f.page.waitForFunction(()=>document.getElementById('verify-code-hint').textContent.includes('El código venció'));
 assert.equal(await f.page.locator('#btn-verify-email').isDisabled(),true);
 await f.page.locator('#btn-resend-email').click();
 await f.page.waitForFunction(()=>JSON.parse(sessionStorage.getItem('hm_email_pending')).estadoEnvio==='en_cola');
 await deliver(p.id);await f.check();
 await f.page.waitForFunction(()=>!document.getElementById('btn-verify-email').disabled);
 await f.page.locator('#verify-code').fill(ctx.codigo(f.account.correo));await f.page.locator('#btn-verify-email').click();
 await f.page.waitForFunction(()=>document.getElementById('view-dashboard').classList.contains('active'));
 assert.equal(f.calls.some(c=>c.path==='/api/auth/login'),false,'Sin reutilizar contraseña para otro login');
 assert.equal(await f.page.locator('#reg-pass').inputValue(),'');
 assert.equal(await f.page.locator('#verify-code').inputValue(),'');
 assert.equal(await f.page.evaluate(()=>localStorage.getItem('hm_token') || sessionStorage.getItem('hm_token')),null);
 assert.equal(await f.pending(),null);
});

test('Respuesta de servidor anterior sin token conserva login normal; estado público no establece sesión',async t=>{
 const f=await fixture(t,{legacyVerification:true});await f.register();const p=await waitPending(f);
 await deliver(p.id);await f.check();await f.page.waitForFunction(()=>!document.getElementById('btn-verify-email').disabled);
 await f.page.locator('#verify-code').fill(ctx.codigo(f.account.correo));await f.page.locator('#btn-verify-email').click();
 await f.page.waitForFunction(()=>!document.getElementById('login-form').hidden);
 assert.equal(await f.page.locator('#suministro').inputValue(),f.account.numero_suministro);
 assert.equal(await f.page.locator('#password').inputValue(),'');
 assert.equal(await f.page.evaluate(()=>document.getElementById('view-dashboard').classList.contains('active')),false);
 assert.equal(await f.pending(),null);
});

test('Cliente publicado v1.1.1 recibe el rechazo de alta sin DNI y no crea pendientes',async t=>{
 const f=await fixture(t,{legacy:'v1.1.1'});
 const before=(await ctx.db.query('SELECT count(*)::int n FROM registros_correo_pendientes')).rows[0].n;
 await f.register();
 await f.page.waitForFunction(()=>document.getElementById('reg-error').textContent.includes('DNI del titular'));
 assert.ok(f.calls.some(call=>call.path==='/api/auth/otp/register'&&call.status===400));
 assert.equal((await ctx.db.query('SELECT count(*)::int n FROM registros_correo_pendientes')).rows[0].n,before);
});

test('2FA: perfil/QR, activación, login con segundo factor, recuperación y desactivación',async t=>{
 const f=await fixture(t),page=f.page;
 await page.evaluate(()=>localStorage.setItem('hm_tutorial_seen','1'));
 await f.register();const p=await waitPending(f);await deliver(p.id);await f.check();
 await page.waitForFunction(()=>!document.getElementById('btn-verify-email').disabled);
 await page.locator('#verify-code').fill(ctx.codigo(f.account.correo));await page.locator('#btn-verify-email').click();
 await page.waitForFunction(()=>document.getElementById('view-dashboard').classList.contains('active'));
 await page.locator('.mobile-tabs [data-sec="perfil"]').click();
 await page.waitForFunction(()=>document.getElementById('two-factor-status').textContent.startsWith('Desactivada'));
 await page.locator('#two-factor-open').click();await page.locator('#two-factor-password').fill(f.account.password);
 await page.locator('#two-factor-setup').click();await page.locator('#two-factor-qr').waitFor({state:'visible'});
 const {rows:[row]}=await ctx.db.query('SELECT * FROM usuario_2fa m JOIN usuarios u USING(id_usuario) WHERE correo=$1',[f.account.correo]);
 const secret=require('../../Backend/totp-crypto').crearCifradoTotp(process.env).decrypt(row.pendiente_secreto,row.id_usuario);
 const OTPAuth=require('../../Backend/node_modules/otpauth'),codigo=new OTPAuth.TOTP({secret:OTPAuth.Secret.fromBase32(secret)}).generate();
 await page.locator('#two-factor-confirm-code').fill('12345');
 await page.locator('#two-factor-confirm-code').fill(codigo);await page.locator('#two-factor-confirm button').click();
 await page.waitForFunction(()=>!document.getElementById('two-factor-codes').hidden);
 const codes=(await page.locator('#two-factor-codes-list').textContent()).trim().split('\n');assert.equal(codes.length,10);
 assert.equal(await page.locator('#two-factor-password').inputValue(),'');assert.equal(await page.locator('#two-factor-qr').getAttribute('src'),null);
 const storage=await page.evaluate(()=>JSON.stringify({local:{...localStorage},session:{...sessionStorage}}));
 for(const sensitive of [secret,f.account.password,...codes])assert.equal(storage.includes(sensitive),false);
 await page.locator('#two-factor-close').click();await page.evaluate(()=>document.getElementById('btn-logout').click());
 await page.waitForFunction(()=>!document.getElementById('login-form').hidden);
 assert.equal(await page.locator('#two-factor-codes-list').textContent(),'');
 await page.locator('#suministro').fill(f.account.numero_suministro);await page.locator('#login-dni').fill(f.account.dni);await page.locator('#password').fill(f.account.password);await page.locator('#btn-login').click();
 await page.locator('#two-factor-login').waitFor({state:'visible'});
 assert.equal(await page.evaluate(()=>document.getElementById('view-dashboard').classList.contains('active')),false);
 assert.equal(await page.locator('#password').inputValue(),'');
 await page.locator('#two-factor-login-code').fill('invalid');await page.locator('#two-factor-login button[type=submit]').click();
 await page.waitForFunction(()=>document.getElementById('two-factor-login-error').textContent.includes('inválido'));
 await page.locator('#two-factor-login-code').fill(codes[0]);await page.locator('#two-factor-login button[type=submit]').click();
 await page.waitForFunction(()=>document.getElementById('view-dashboard').classList.contains('active'));
 await page.locator('.mobile-tabs [data-sec="perfil"]').click();
 await page.waitForFunction(()=>document.getElementById('two-factor-status').textContent.startsWith('Activada'));
 await page.locator('#two-factor-open').click();
 // Error de reautenticación no cierra la sesión ni modifica el factor.
 await page.locator('#two-factor-password').fill('wrong-fixture');await page.locator('#two-factor-existing-code').fill(codes[1]);await page.locator('#two-factor-disable').click();
 await page.waitForFunction(()=>document.getElementById('two-factor-settings-error').textContent.includes('inválido'));
 assert.equal(await page.evaluate(()=>document.getElementById('view-dashboard').classList.contains('active')),true);
 await page.locator('#two-factor-password').fill(f.account.password);await page.locator('#two-factor-existing-code').fill(codes[1]);await page.locator('#two-factor-disable').click();
 await page.waitForFunction(()=>document.getElementById('two-factor-status').textContent.startsWith('Desactivada'));
 assert.equal((await ctx.db.query('SELECT activo FROM usuario_2fa WHERE id_usuario=$1',[row.id_usuario])).rows[0].activo,false);
});

test('Puente Android simulado: cámara, galería, ubicación en un toque y pérdida de red', async t => {
 const f = await fixture(t, { nativeMedia: true });
 const { page, account } = f;
 const pending = (await ctx.request('register', account, 202)).data;
 await deliver(pending.registro_id);
 await ctx.request('verify-email', ctx.verificar(pending.registro_id, ctx.codigo(account.correo)), 201);
 await page.locator('#suministro').fill(account.numero_suministro);
 await page.locator('#login-dni').fill(account.dni);
 await page.locator('#password').fill(account.password);
 await page.locator('#btn-login').click();
 await page.locator('#view-dashboard.active').waitFor();
 await page.locator('[data-open-section="incidencias"]').first().click();
 await page.locator('#btn-nueva-incidencia').click();
 await page.locator('#inc-camera').click();
 await page.locator('#inc-foto-prev').waitFor();
 await page.locator('#inc-gallery').click();
 await page.locator('#inc-geo').click();
 await page.getByText('-12.04640, -77.04280', { exact: true }).waitFor();
 assert.deepEqual(await page.evaluate(() => window.mediaCalls), { photos: ['CAMERA','PHOTOS'], location: 1 });
 await page.locator('#inc-tipo').selectOption('Baja presión');
 await page.locator('#inc-desc').fill('Descripción sintética para verificación sin conexión');
 await page.locator('#inc-dir').fill('Referencia sintética');
 f.offline(true);
 await page.locator('#inc-submit').click();
 await page.locator('#toast').filter({ hasText: /No se pudo conectar con el servidor/ }).waitFor();
 assert.equal(await page.locator('#inc-dir').inputValue(), 'Referencia sintética');
 assert.equal(await page.locator('#inc-form').isVisible(), true);
});

test('Admin 2FA: cuenta propia, segundo factor antes de permisos y logout sin secretos',async t=>{
 const f=await fixture(t,{admin:true,device:'Desktop Chrome',viewport:{width:1280,height:900}}),page=f.page;
 const salt = crypto.randomBytes(16).toString('hex');
 const hash = 'scrypt$' + salt + '$' + crypto.scryptSync(f.account.password, salt, 64).toString('hex');
 const { rows: [admin] } = await ctx.db.query(`INSERT INTO usuarios(correo,rol,clave_hash)
     VALUES($1,'admin',$2) RETURNING id_usuario`, [f.account.correo, hash]);
 const { adminAccess } = require('../../Backend/test/admin-access-fixture.cjs');
 const { codigo_admin, codes } = await adminAccess(ctx.db, admin.id_usuario);
 await page.locator('#admin-code').fill(codigo_admin);
 await page.locator('#admin-password').fill(f.account.password);
 await page.locator('#admin-login-submit').click();
 await page.locator('#two-factor-login').waitFor({ state:'visible' });
 assert.equal(await page.locator('#admin-panel').isVisible(), false);
 await page.locator('#two-factor-login-code').fill(codes[0]);
 await page.locator('#two-factor-login button[type=submit]').click();
 await page.locator('#admin-panel').waitFor({ state:'visible' });
 await page.locator('#admin-logout').click();
 assert.equal(await page.locator('#admin-panel').isVisible(), false);
 const storage = await page.evaluate(() => JSON.stringify({ local:{ ...localStorage }, session:{ ...sessionStorage } }));
 for (const secret of [codigo_admin, f.account.password, codes[0]]) assert.ok(!storage.includes(secret));
});

test('CORS acepta cabecera de contrato desde https://localhost sin exigirla al login',async()=>{
 const r=await fetch(ctx.base+'/api/auth/register',{method:'OPTIONS',headers:{Origin:origin,
  'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'content-type,x-hidro-auth-contract'}});
 assert.equal(r.status,204);assert.equal(r.headers.get('access-control-allow-origin'),origin);
 assert.match(r.headers.get('access-control-allow-headers'),/x-hidro-auth-contract/i);
});
