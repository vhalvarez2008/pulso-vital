'use strict';

const cloudOrigin='https://hxfwhtasiyeqsmigsqfh.supabase.co';
const cloudPublicKey='sb_publishable_ltk9lFkfU-ldyDLbBnJW4w_kJx-rHMJ';
const cloudHome='https://vhalvarez2008.github.io/pulso-vital/';
const cloudFields=['days','week','profile','menuTemplates','savedFoods','reportGoals','routineEdits','coachRoutineEntries','trainingReference','reminder','dailyReminders','waterInterval','mealAlerts','mealReminder','mealReminders','intake','intakeDraft','intakePrefill','trialAnswers','assessedPlan','programmeGoalLoss','programmeWeight','programmeEnrollment','weeklyCheckIns','weeklyFeedback'];
let cloudTimer,cloudTask,cloudContext,cloudStamp='';
let cloudMediaChanged=true;
let applyingCloud=false;

function cloudBindingKey(scope) {return 'pulso-cloud-v1:'+scope;}
function cloudBinding(scope=storageKey) {
  try {return JSON.parse(localStorage.getItem(cloudBindingKey(scope)));} catch {return null;}
}
function cloudSummary(){
  const last=cloudBinding()?.syncedAt;
  return cloudStamp||(last?'Última sincronización · '+stampLabel(last):'Cuenta de nube conectada.');
}
function cloudStatus(text) {
  cloudStamp=text;
  document.querySelectorAll('[data-cloud-status]').forEach(node=>node.textContent=text);
}
function cloudProfile() {
  if(client&&!client.archived&&(account?.role==='admin'||(account?.role==='client'&&account.clientId===client.id)))return client;
  if(account?.role!=='admin'||client||storageKey!==personalKey)return null;
  const binding=cloudBinding();
  if(binding?.migratedTo)return null;
  const hasHistory=Object.values(state.days||{}).some(day=>day.weight!=null||day.water!=null||
    Object.keys(day.entries||{}).length||Object.keys(day.measures||{}).length||Object.keys(day.trainingSets||{}).length);
  if(!binding&&!hasHistory)return null;
  return {id:binding?.profileId||null,name:account.displayName||state.profile?.name||'Mi registro personal',kind:'personal'};
}
function cloudCanUse(){return Boolean(cloudProfile());}
function cloudScreen(reconnect=false,choosePersonal=false) {
  const profile=cloudProfile();
  const connected=!reconnect&&profile&&cloudBinding()?.session?.refresh_token;
  const available=account?.role==='admin'?clients.filter(person=>!person.archived):[];
  if(account?.role==='admin'&&!client&&!connected&&!reconnect&&!choosePersonal&&(!profile||available.length)){
    return `<section class="stack"><h2>Sincronizar con la nube</h2><p>Elige la ficha que quieres sincronizar.</p>
      ${profile?action('Conectar mi registro personal','cloud-open-personal'):''}
      ${available.length?available.map(person=>`<a class="button-link" href="${esc(clientLink(person.id,'Programa',dateKey())+'#cloud-link')}">${esc(person.name)}</a>`).join(''):'<p>En este navegador todavía no hay fichas activas.</p>'}
      ${action('Cerrar','close')}</section>`;
  }
  return `<section class="stack"><h2>Sincronizar con la nube</h2>
  ${profile?`<p>${profile.kind==='personal'?'Registro personal':'Ficha'}: <strong>${esc(profile.name)}</strong></p>`:''}
  <p data-cloud-status role="status">${esc(connected?cloudSummary():'Usa el mismo correo de nube para recuperar tu historial en otro teléfono.')}</p>
  ${connected?`<div class="paired-actions">${action('Sincronizar ahora','cloud-sync-now','','primary')}${action('Volver a conectar','cloud-reconnect')}</div>`:
    `<form id="cloud-access" class="stack"><p>Al conectar, la ficha, los registros y las fotos de Pulso Vital se guardarán en tu espacio privado de Supabase.</p><label>Correo para la nube<input name="email" type="email" autocomplete="email" required></label>
    <label>Contraseña de la nube<input name="password" type="password" autocomplete="current-password" minlength="8" required></label>
    <div class="paired-actions"><button class="primary" name="mode" value="login">${profile?.kind==='personal'?'Conectar este registro':account?'Conectar esta ficha':'Recuperar mi ficha'}</button>
    ${account?'<button name="mode" value="signup">Crear acceso de nube</button>':''}</div></form>`}
  ${action('Cerrar','close')}</section>`;
}
async function cloudRequest(path,{method='GET',session,body,headers={},binary=false}={}) {
  const response=await fetch(cloudOrigin+path,{method,cache:'no-store',signal:AbortSignal.timeout(45000),
    headers:{apikey:cloudPublicKey,...(session?{Authorization:'Bearer '+session.access_token}:{}),
      ...(body&&!(body instanceof Blob)?{'Content-Type':'application/json'}:{}),...headers},
    body:body instanceof Blob?body:body?JSON.stringify(body):undefined});
  if(!response.ok){
    const detail=await response.json().catch(()=>({}));
    const error=new Error(detail.msg||detail.message||detail.error_description||'No se pudo consultar la nube.');
    error.status=response.status;throw error;
  }
  if(binary)return response.blob();
  return response.status===204?null:response.json();
}
function saveCloudBinding(scope,value) {
  localStorage.setItem(cloudBindingKey(scope),JSON.stringify(value));
}
async function validCloudSession(binding,scope) {
  const session=binding.session;
  if(session.expires_at>Date.now()/1000+60)return session;
  const next=await cloudRequest('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:session.refresh_token}});
  const refreshed=normalizeCloudSession(next);
  saveCloudBinding(scope,{...binding,session:refreshed});
  return refreshed;
}
function normalizeCloudSession(session) {
  if(!session?.access_token||!session.refresh_token||!session.user?.id)throw Error('Confirma tu correo y vuelve a conectar.');
  return {...session,expires_at:session.expires_at||Date.now()/1000+(session.expires_in||3600)};
}
async function cloudVault(session) {
  const rows=await cloudRequest('/rest/v1/pulso_vault?select=revision,payload&limit=1',{session});
  return rows[0]||null;
}
function cloudSnapshot(record) {
  const snapshot=Object.fromEntries(cloudFields.filter(key=>Object.hasOwn(record,key)).map(key=>[key,record[key]]));
  const published=record.coachPlan;
  if(published?.published||published?.publishedPeriods)snapshot.coachPlan={published:published.published,publishedPeriods:published.publishedPeriods};
  return snapshot;
}
function cloudMediaPath(user,hash,read=false) {return '/storage/v1/object/'+(read?'authenticated/':'')+'pulso-private/'+user+'/'+hash;}
async function cloudMediaSnapshot(session,remoteMedia,cached,isDirty) {
  const images={};
  const keys=await photoTransaction('readonly',store=>store.getAllKeys());
  const known=new Set(Object.values(remoteMedia).map(entry=>entry.hash));
  for(const key of keys){
    if(!backupMediaKey.test(key))continue;
    if(!isDirty&&cached[key]){images[key]=cached[key];continue;}
    const blob=await photoTransaction('readonly',store=>store.get(key));
    if(!blob?.size)continue;
    const digest=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
    const hash=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
    images[key]={hash,type:blob.type||'application/octet-stream'};
    if(known.has(hash))continue;
    try {
      await cloudRequest(cloudMediaPath(session.user.id,hash),{method:'POST',session,body:blob,headers:{'Content-Type':images[key].type}});
    } catch(error) {
      if(error.status!==409&&!/already exists|duplicate/i.test(error.message))throw error;
    }
    known.add(hash);
  }
  return images;
}
function startCloudSync(delay=1500,media=false) {
  if(media)cloudMediaChanged=true;
  if(applyingCloud||page==='Test'||demo||!cloudCanUse()||!cloudBinding()?.session?.refresh_token)return;
  clearTimeout(cloudTimer);
  cloudTimer=setTimeout(()=>void runCloudSync(),delay);
}
async function runCloudSync() {
  if(cloudTask){startCloudSync(1500);return;}
  if(demo||!cloudCanUse())return;
  const scope=storageKey,person=cloudProfile(),binding=cloudBinding(scope);
  if(!binding?.session||!person?.id||!navigator.onLine){
    if(binding?.session)cloudStatus('Guardado en el teléfono · se sincronizará al volver internet.');
    return;
  }
  cloudStatus('Sincronizando con la nube…');
  cloudTask=(async()=>{
    try{
      const session=await validCloudSession(binding,scope);
      const current=await cloudVault(session),remote=current?.payload;
      if(scope!==storageKey||cloudProfile()?.id!==person.id)return;
      if(remote?.profile?.id&&remote.profile.id!==person.id)throw Error('Este correo ya está vinculado a otra ficha de Pulso Vital.');
      const previous=cloudContext?.scope===scope?cloudContext:await photoTransaction('readonly',store=>store.get('pulso:cloud-context'));
      const context=previous?.scope===scope&&previous.uid===session.user.id?previous:null;
      const captured=cloudSnapshot(readLocalRecord(scope));
      const checkMedia=cloudMediaChanged||!context||!Object.keys(context.localMedia||{}).length;
      cloudMediaChanged=false;
      const localMedia=await cloudMediaSnapshot(session,remote?.media||{},context?.localMedia||{},checkMedia);
      if(scope!==storageKey||cloudProfile()?.id!==person.id)return;
      const history=mergeProgrammeRecords(context?.record,captured,remote?.record||{});
      const media=mergeLocalRecord(context?.localMedia,localMedia,remote?.media||{});
      const payload={format:1,profile:{id:person.id,name:person.name,enrollment:person.enrollment,kind:person.kind||(person.cloudRecoveredPersonal?'personal':undefined)},record:history,media};
      const dirty=!remote||JSON.stringify(payload)!==JSON.stringify(remote);
      if(dirty){
        const rows=current
          ?await cloudRequest('/rest/v1/pulso_vault?revision=eq.'+current.revision,{method:'PATCH',session,body:{revision:current.revision+1,payload},headers:{Prefer:'return=representation'}})
          :await cloudRequest('/rest/v1/pulso_vault',{method:'POST',session,body:{payload},headers:{Prefer:'return=representation'}});
        if(!rows?.length){cloudMediaChanged=true;startCloudSync(700);return;}
      }
      if(scope!==storageKey||cloudProfile()?.id!==person.id)return;
      applyingCloud=true;
      try {
        const latest=readLocalRecord(scope);
        const merged=mergeProgrammeRecords(captured,cloudSnapshot(latest),history);
        if(JSON.stringify(cloudSnapshot(latest))!==JSON.stringify(merged)){
          const next={...latest,...merged};
          localStorage.setItem(scope,JSON.stringify(next));
        }
        for(const [key,entry] of Object.entries(media)){
          if(scope!==storageKey)break;
          if((!backupMediaKey.test(key))||!/^[a-f0-9]{64}$/.test(entry.hash))continue;
          if(localMedia[key]?.hash===entry.hash)continue;
          const blob=await cloudRequest(cloudMediaPath(session.user.id,entry.hash,true),{session,binary:true});
          if(scope!==storageKey)break;
          await photoTransaction('readwrite',store=>store.put(blob,key));
          localMedia[key]=entry;
        }
      } finally {applyingCloud=false;}
      if(scope!==storageKey)return;
      cloudContext={scope,uid:session.user.id,record:history,localMedia};
      applyingCloud=true;
      try {await photoTransaction('readwrite',store=>store.put(cloudContext,'pulso:cloud-context'));}
      finally {applyingCloud=false;}
      saveCloudBinding(scope,{...binding,session,syncedAt:stamp()});
      refreshLocalView();
      if(page==='Progreso'&&!dialog.open)render();
      cloudStatus('Sincronizado con la nube · '+new Date().toLocaleTimeString('es-EC',{hour:'2-digit',minute:'2-digit'}));
    }catch(error){
      cloudMediaChanged=true;
      cloudStatus(error.status===401?'Vuelve a conectar la cuenta de nube.':'Guardado en el teléfono · '+error.message);
    }
  })();
  try {await cloudTask;} finally {cloudTask=null;}
}
async function restoreCloudProfile(session,vault) {
  const payload=vault?.payload,person=payload?.profile;
  if(payload?.format!==1||!person||typeof person.id!=='string'||!person.id||!payload.record)
    throw Error('Este correo todavía no tiene una ficha sincronizada. Conéctalo primero desde el teléfono original.');
  const scope=clientKey(person.id),username='nube-'+session.user.id;
  const before=readLocalRecord(scope);
  const local=cloudSnapshot(before);
  const next={...before,...mergeProgrammeRecords(undefined,local,payload.record)};
  for(const [key,entry] of Object.entries(payload.media||{})){
    if((!backupMediaKey.test(key))||!/^[a-f0-9]{64}$/.test(entry.hash))continue;
    await readCloudMediaIntoProfile(person.id,key,entry,session).catch(()=>{});
  }
  localStorage.setItem(scope,JSON.stringify(next));
  await writeCloudProfileObject(person.id,'pulso:cloud-context',{scope,uid:session.user.id,record:payload.record,localMedia:{}});
  const existing=clients.find(item=>item.id===person.id);
  if(!existing&&!persistClients([...clients,{id:person.id,name:String(person.name||'Mi ficha'),enrollment:person.enrollment,cloudRecoveredPersonal:person.kind==='personal',archived:false}]))throw Error('No se pudo guardar la ficha.');
  const nextAccounts=Object.assign(readAccounts(),{[username]:{username,role:'client',clientId:person.id,cloud:true}});
  localStorage.setItem(accessKey,JSON.stringify(nextAccounts));
  saveCloudBinding(scope,{session});
  sessionStorage.setItem(sessionKey,username);
  location.replace(clientLink(person.id,'Hoy'));
}
async function readCloudMediaIntoProfile(id,key,entry,session) {
  const blob=await cloudRequest(cloudMediaPath(session.user.id,entry.hash,true),{session,binary:true});
  await writeCloudProfileObject(id,key,blob);
}
function writeCloudProfileObject(id,key,value) {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open(photosKey(id),1);
    request.onupgradeneeded=()=>request.result.createObjectStore('photos');
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>{
      const db=request.result;
      const tx=db.transaction('photos','readwrite'),store=tx.objectStore('photos');
      const existing=store.getKey(key);
      existing.onsuccess=()=>{if(existing.result===undefined)store.add(value,key);};
      tx.oncomplete=()=>{db.close();resolve();};
      tx.onabort=tx.onerror=()=>{db.close();reject(tx.error);};
    };
  });
}
async function handleCloudAccess(form,data,mode) {
  const controls=[...form.querySelectorAll('button')];
  const scope=storageKey,who=account;
  const previous=cloudBinding(scope);
  controls.forEach(button=>button.disabled=true);
  cloudStatus('Conectando…');
  try{
    if(demo)throw Error('Usa tu ficha fuera del modo de demostración.');
    const body={email:String(data.get('email')).trim(),password:String(data.get('password'))};
    const signup=mode==='signup';
    const path=signup?'/auth/v1/signup?redirect_to='+encodeURIComponent(cloudHome):'/auth/v1/token?grant_type=password';
    const result=await cloudRequest(path,{body,method:'POST'});
    if(signup&&!result.access_token){
      cloudStatus('Abre el correo de Supabase, confirma tu cuenta y vuelve aquí para conectar.');
      return;
    }
    const session=normalizeCloudSession(result);
    const vault=await cloudVault(session);
    if(scope!==storageKey||account!==who||!dialog.open)return;
    if(!account){await restoreCloudProfile(session,vault);return;}
    const profile=cloudProfile();
    if(!profile)throw Error('Selecciona primero la ficha que quieres conectar.');
    const personal=profile.kind==='personal';
    if(vault?.payload?.profile?.id&&vault.payload.profile.id!==profile.id)
      throw Error('Este correo ya tiene otro registro en la nube. Usa Recuperar mi ficha desde la nube para abrirlo.');
    const same=previous?.session?.user?.id===session.user.id;
    const profileId=personal?(profile.id||'personal-'+crypto.randomUUID()):undefined;
    saveCloudBinding(scope,{...(same?previous:{}),session,profileId});
    form.reset();
    openDialog(cloudScreen());
    render();
    startCloudSync(0,true);
  }catch(error){cloudStatus(error.message);}
  finally{controls.forEach(button=>button.disabled=false);}
}
function adminCloudRecoveryScreen(local=false) {
  const signedIn=local&&account?.role==='admin';
  return `<section class="stack"><h2>Recuperar acceso de administrador</h2>
  <p>${signedIn?'Verifica la contraseña del administrador actual para cambiar los accesos.':'Hazlo en el teléfono y navegador donde sincronizaste tu registro personal. Usa tu correo y la contraseña de la nube para verificar que eres el titular.'}</p>
  <form id="admin-cloud-recovery" class="stack" data-local="${signedIn?'yes':'no'}">
    ${signedIn?'':'<label>Correo de nube<input name="email" type="email" autocomplete="email" required></label>'}
    <label>${signedIn?'Contraseña actual del administrador':'Contraseña de nube'}<input name="password" type="password" autocomplete="current-password" required></label>
    <label>Nueva contraseña de administrador<input name="newPassword" type="password" autocomplete="new-password" minlength="8" required></label>
    <label>Repite la nueva contraseña<input name="repeatPassword" type="password" autocomplete="new-password" minlength="8" required></label>
    <details class="stack" ${signedIn?'open':''}><summary>Separar el administrador de la cuenta cliente</summary>
      <p>El acceso actual pasará a cliente con la misma contraseña. Si tus registros están en la ficha personal del administrador, elige «Usar mi ficha personal con sus registros».</p>
      <label>Nuevo usuario administrador<input name="newAdmin" autocomplete="off" autocapitalize="none" spellcheck="false"></label>
      <label>Ficha del cliente<select name="clientId"><option value="">Selecciona la ficha</option><option value="personal">Usar mi ficha personal con sus registros</option>
        ${clients.filter(person=>!person.archived).map(person=>`<option value="${esc(person.id)}">${esc(person.name)}</option>`).join('')}
      </select></label>
      <label>Nombre para la ficha personal<input name="personalName" autocomplete="name" maxlength="120" placeholder="Solo si eliges usar tu ficha personal"></label>
    </details>
    <button class="primary">Guardar acceso</button>
  </form><p data-admin-recovery-status role="status"></p><a href="${cloudHome}">Volver a Pulso Vital</a></section>`;
}
async function separatePersonalProfile(form,name,roster,prepareAccess) {
  clearTimeout(cloudTimer);
  if(cloudTask)await cloudTask;
  const binding=cloudBinding(personalKey);
  const original=localStorage.getItem(personalKey);
  if(binding?.migratedTo)throw Error('Tu ficha personal ya fue separada. Búscala en Clientes.');
  if(!original)throw Error('Este navegador no tiene guardada tu ficha personal. Usa el dispositivo donde ves tu historial.');
  const id=binding?.profileId||form.dataset.personalTarget||crypto.randomUUID();
  if(roster.some(person=>person.id===id))throw Error('Ya hay una ficha con ese respaldo. Selecciónala en la lista de clientes.');
  form.dataset.personalTarget=id;
  const scope=clientKey(id);
  const source=await personalMediaSnapshot();
  await copyPersonalMedia(id,scope,source);
  if(original!==localStorage.getItem(personalKey))throw Error('Tu historial cambió durante la copia. Vuelve a intentar para incluir los registros nuevos.');
  const nextAccounts=prepareAccess(id);
  const profile={id,name,archived:false,cloudRecoveredPersonal:Boolean(binding?.profileId)};
  const writes=[[scope,original],[clientsKey,JSON.stringify([...roster,profile])]];
  if(binding?.profileId&&binding.session){
    writes.push([cloudBindingKey(scope),JSON.stringify(binding)]);
  }
  writes.push([cloudBindingKey(personalKey),JSON.stringify({...binding,migratedTo:id})]);
  writes.push([accessKey,JSON.stringify(nextAccounts)]);
  const previous=[];
  try {
    for(const [key,value] of writes){
      const before=localStorage.getItem(key);
      localStorage.setItem(key,value);
      previous.push([key,before]);
    }
  } catch(error) {
    for(const [key,before] of previous.reverse()){
      if(before===null)localStorage.removeItem(key);
      else localStorage.setItem(key,before);
    }
    throw error;
  }
  return nextAccounts;
}
function personalMediaSnapshot() {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open(photosKey(),1);
    let absent=false;
    request.onupgradeneeded=()=>{absent=true;request.transaction.abort();};
    request.onerror=()=>absent?resolve([]):reject(request.error);
    request.onsuccess=()=>{
      const db=request.result;
      const tx=db.transaction('photos','readonly');
      const entries=[];
      const cursor=tx.objectStore('photos').openCursor();
      cursor.onsuccess=()=>{
        const row=cursor.result;
        if(!row)return;
        entries.push([row.key,row.value]);
        row.continue();
      };
      tx.oncomplete=()=>{db.close();resolve(entries);};
      tx.onabort=()=>{db.close();reject(tx.error);};
    };
  });
}
function copyPersonalMedia(id,scope,entries) {
  if(!entries.length)return Promise.resolve();
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open(photosKey(id),1);
    request.onupgradeneeded=()=>request.result.createObjectStore('photos');
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>{
      const db=request.result;
      const tx=db.transaction('photos','readwrite'),store=tx.objectStore('photos');
      for(const [key,value] of entries){
        store.put(key==='pulso:cloud-context'?{...value,scope}:value,key);
      }
      tx.oncomplete=()=>{db.close();resolve();};
      tx.onabort=()=>{db.close();reject(tx.error);};
    };
  });
}
async function recoverLocalAdmin(form,data) {
  const status=dialog.querySelector('[data-admin-recovery-status]');
  const local=form.dataset.local==='yes';
  if(!status||demo||(local?account?.role!=='admin':params.get('recuperar')!=='administrador'))return;
  const localUser=local?account.username:null;
  const nextPassword=String(data.get('newPassword')||'');
  if(nextPassword.length<8||nextPassword!==data.get('repeatPassword')){
    status.textContent='Escribe dos veces la misma contraseña de al menos 8 caracteres.';return;
  }
  const binding=cloudBinding(personalKey),uid=binding?.session?.user?.id;
  if(!local&&(!binding?.profileId||!uid)){
    status.textContent='En este navegador no encontramos un registro personal vinculado a la nube. Vuelve al dispositivo donde lo sincronizaste.';
    return;
  }
  const submit=form.querySelector('button');
  if(submit.disabled)return;
  submit.disabled=true;status.textContent='Verificando el acceso…';
  try {
    if(!local) {
      const session=normalizeCloudSession(await cloudRequest('/auth/v1/token?grant_type=password',{method:'POST',body:{
        email:String(data.get('email')||'').trim(),password:String(data.get('password')||'')
      }}));
      if(session.user.id!==uid)throw Error('Ese correo de nube no corresponde al registro personal de este navegador.');
      const vault=await cloudVault(session);
      if(vault?.payload?.profile?.id!==binding.profileId||vault?.payload?.profile?.kind!=='personal')
        throw Error('La nube no encontró el respaldo personal vinculado a este navegador.');
    }
    const latest=readAccounts();
    const administrators=Object.entries(latest).filter(([,access])=>access.role==='admin');
    if(administrators.length!==1)throw Error('No se encontró un acceso de administrador para recuperar en este navegador.');
    const [user,record]=administrators[0];
    if(local&&(user!==localUser||await passwordHash(String(data.get('password')||''),record.salt)!==record.hash))
      throw Error('La contraseña actual del administrador es incorrecta.');
    const salt=crypto.randomUUID(),hash=await passwordHash(nextPassword,salt);
    const currentBinding=cloudBinding(personalKey),current=readAccounts();
    if(!status.isConnected||(local?account?.username!==localUser:currentBinding?.profileId!==binding.profileId||currentBinding?.session?.user?.id!==uid)
       ||current[user]?.hash!==record.hash||current[user]?.role!=='admin')throw Error('La sesión cambió. Vuelve a intentarlo.');
    const newAdmin=String(data.get('newAdmin')||'').trim().toLowerCase();
    const clientId=String(data.get('clientId')||'');
    let nextAccounts=current;
    if(newAdmin||clientId) {
      if(!/^[a-z0-9._@+-]{3,64}$/.test(newAdmin)||newAdmin===user)
        throw Error('Escribe un usuario nuevo de 3 a 64 caracteres, sin espacios.');
      if(Object.hasOwn(current,newAdmin))throw Error('El nuevo usuario ya está en uso.');
      const roster=JSON.parse(localStorage.getItem(clientsKey)||'[]');
      if(clientId==='personal') {
        const name=String(data.get('personalName')||'').trim();
        if(!name)throw Error('Escribe el nombre que debe aparecer en tu ficha de cliente.');
        status.textContent='Copiando los registros y las fotos a la ficha de cliente…';
        nextAccounts=await separatePersonalProfile(form,name,roster,id=>{
          const stored=readAccounts();
          if(!status.isConnected||(local&&account?.username!==localUser)||stored[user]?.hash!==record.hash||
             Object.hasOwn(stored,newAdmin)||JSON.stringify(stored)!==JSON.stringify(current)||
             JSON.stringify(JSON.parse(localStorage.getItem(clientsKey)||'[]'))!==JSON.stringify(roster))
            throw Error('Los accesos o las fichas cambiaron. Vuelve a intentarlo.');
          stored[user]={username:user,role:'client',clientId:id,salt:record.salt,hash:record.hash};
          stored[newAdmin]={...record,username:newAdmin,role:'admin',clientId:null,displayName:undefined,salt,hash};
          return stored;
        });
      } else {
        const person=roster.find(item=>item.id===clientId&&!item.archived);
        if(!person)throw Error('Selecciona la ficha activa que corresponde al usuario '+user+'.');
        if(Object.values(current).some(access=>access.role==='client'&&access.clientId===clientId))
          throw Error('Esa ficha ya tiene otro acceso de cliente. Selecciona la ficha que corresponde a '+user+'.');
        current[user]={username:user,role:'client',clientId,salt:record.salt,hash:record.hash};
        current[newAdmin]={...record,username:newAdmin,role:'admin',clientId:null,displayName:undefined,salt,hash};
      }
    } else {
      current[user]={...current[user],salt,hash};
    }
    if(clientId!=='personal')localStorage.setItem(accessKey,JSON.stringify(nextAccounts));
    accounts=nextAccounts;
    if(newAdmin) {
      sessionStorage.removeItem(sessionKey);
      account=undefined;
      app.hidden=true;
      loginScreen();
    } else if(account?.username===user) {
      account=current[user];
    }
    form.reset();
    form.hidden=true;
    status.textContent=newAdmin?'Administrador: '+newAdmin+'. Cliente: '+user+'. Vuelve a Pulso Vital para iniciar sesión.':'Contraseña actualizada. Tu usuario de administrador es '+user+'.';
  } catch(error) {
    if(status.isConnected)status.textContent=error.status===400||error.status===401?'Revisa el correo y la contraseña de nube.':error.message;
  } finally {submit.disabled=false;}
}
window.addEventListener('online',()=>startCloudSync(0));
document.addEventListener('visibilitychange',()=>{if(!document.hidden)startCloudSync(0);});
