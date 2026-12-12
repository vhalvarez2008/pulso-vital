let trainingDayFilter=null;
let photoBefore='',photoAfter='',photoPose='all';
let voiceCapture;
const journalQuestions=[
 ['sleep','¿Cuántas horas dormiste anoche?',['Menos de 5','5 a menos de 7','7 a 9','Más de 9']],
 ['quality','¿Cómo dormiste anoche?',['Muy mal','Regular','Bien','Muy bien']],
 ['hunger','¿Cuánta hambre tuviste hoy?',['Ninguna','Poca','Moderada','Mucha']],
 ['fullness','¿Qué tan lleno quedaste después de comer?',['Poco','Cómodamente','Bastante','Demasiado']],
 ['stress','¿Cuánto estrés tuviste hoy?',['Ninguno','Bajo','Moderado','Alto']],
 ['energy','¿Cuánta energía tuviste hoy?',['Muy poca','Baja','Buena','Alta']],
 ['outside','¿Te saliste del plan hoy?',['No','Sí']]
];
const stamp=()=>new Date().toISOString();
const stampLabel=value=>value?new Date(value).toLocaleString('es-EC',{dateStyle:'medium',timeStyle:'short'}):'Hora sin registrar';
function dailyJournal(edit=false) {
 const entry=day().journal;
 if(entry&&!edit) return openDialog(`<section class="stack"><h2>Cuestionario diario</h2><p>${esc(stampLabel(entry.at))}</p><dl>${journalQuestions.map(([key,label])=>`<dt>${label}</dt><dd>${esc(entry[key])}</dd>`).join('')}${entry.detail?`<dt>Qué comiste</dt><dd>${esc(entry.detail)}</dd>`:''}</dl><div class="row">${action('Editar','journal-edit')}${action('Cerrar','close')}</div></section>`);
 openDialog(`<form id="daily-journal" class="stack" data-date="${selected}"><h2>Cuestionario diario</h2><p>${esc(pretty(selected))}</p>
 ${journalQuestions.map(([key,label,options])=>`<label>${label}<select required name="${key}"><option value="">Selecciona</option>${options.map(option=>`<option ${entry?.[key]===option?'selected':''}>${option}</option>`).join('')}</select></label>`).join('')}
 <label data-journal-extra ${entry?.outside==='Sí'?'':'hidden'}>¿Qué comiste?<textarea name="detail" rows="2" maxlength="1000" ${entry?.outside==='Sí'?'required':''}>${esc(entry?.detail)}</textarea></label>
 <div class="row">${action('Cancelar','close')}<button class="primary">Enviar cuestionario</button></div></form>`);
}
function mealPhotoKey(date,name){return date+':meal:'+name;}
async function dailyPhotoKey(date,name,record) {
 if(name==='weight')return date+':weight';
 const base=mealPhotoKey(date,name);
 if(record.mealPhotoIds?.[name])return record.mealPhotoIds[name];
 const keys=await photoTransaction('readonly',store=>store.getAllKeys());
 return keys.find(key=>key===base)||keys.find(key=>typeof key==='string'&&key.startsWith(base+':'))||base;
}
async function loadDailyPhotoEvidence(version) {
 const date=selected;
 const keys=await photoTransaction('readonly',store=>store.getAllKeys());
 if(version!==renderVersion)return;
 if(day(date).weight==null&&keys.includes(date+':weight')){
   const slot=main.querySelector('[data-weight-photo-recovery]');
   if(slot)slot.innerHTML=action('Ver foto de la balanza','daily-view','weight');
 }
 for(const button of main.querySelectorAll('[data-action="daily-retake"]')){
   const name=button.dataset.arg,base=mealPhotoKey(date,name);
   if(!keys.some(key=>key===base||(typeof key==='string'&&key.startsWith(base+':'))))continue;
   button.dataset.action='daily-view';button.textContent='Ver';button.classList.add('secondary');
 }
}
function recentDayLinks(record) {
 const links=[];
 if(selected!==dateKey())links.push(action('Volver a hoy','view-daily-date',dateKey()));
 if(record.weight==null&&!record.water&&!Object.keys(record.entries||{}).length){
   const recent=Object.keys(state.days).filter(key=>key!==selected&&validBodyMeasureDate(key)&&hasClientActivity(day(key))).sort().reverse().slice(0,3);
   links.push(...recent.map(key=>action(programmeDateLabel(key),'view-daily-date',key)));
 }
 return links.length?`<section class="card"><h2>Consultar registros por fecha</h2><div class="row">${links.join('')}</div></section>`:'';
}
function localDayStatus(date,record,keys) {
 const hasPhoto=name=>{
   const key=mealPhotoKey(date,name);
   return keys?.some(value=>value===key||(typeof value==='string'&&value.startsWith(key+':')));
 };
 const kcal=intake(record).total;
 const breakfast=record.entries?.Desayuno;
 return [
   ['Peso en ayunas',record.weight==null?'Sin valor guardado':format(record.weight)+' kg'],
   ['Foto de la balanza',keys?(keys.includes(date+':weight')?'Guardada':'Sin foto guardada'):'No se pudo comprobar'],
   ['Desayuno',breakfast?breakfast.status||'Registrado':'Sin registro'],
   ['Foto del desayuno',keys?(hasPhoto('Desayuno')?'Guardada':'Sin foto guardada'):'No se pudo comprobar'],
   ['Agua',record.water==null?'Sin registro':format(record.water)+' ml'],
   ['Calorías',kcal==='—'?'Sin calorías registradas':kcal+' kcal']
 ];
}
async function diagnoseDailyStorage() {
 const date=selected,scope=storageKey;
 openDialog(`<section class="stack"><h2>Datos guardados en este dispositivo</h2><p>${esc(client?.name||state.profile.name||'Ficha personal')} · ${esc(programmeDateLabel(date))}</p><div data-storage-check>Revisando…</div>${action('Cerrar','close')}</section>`);
 const mount=dialog.querySelector('[data-storage-check]');
 try {
   const record=readLocalRecord(scope);
   const keys=await photoTransaction('readonly',store=>store.getAllKeys()).catch(()=>null);
   if(!mount.isConnected||scope!==storageKey)return;
   const days=Object.keys(record.days).filter(key=>hasClientActivity(record.days[key]));
   const mediaDates=(keys||[]).filter(key=>/^\d{4}-\d{2}-\d{2}:(weight$|meal:)/.test(String(key))).map(key=>key.slice(0,10));
   const nearby=[...new Set([...days,...mediaDates])].filter(key=>key!==date&&validBodyMeasureDate(key))
     .sort((a,b)=>Math.abs(elapsedDays(date,a))-Math.abs(elapsedDays(date,b))).slice(0,4);
   mount.innerHTML=`<dl>${localDayStatus(date,record.days[date]||{},keys).map(([label,value])=>`<dt><strong>${label}</strong></dt><dd>${esc(value)}</dd>`).join('')}</dl>
     ${nearby.length?`<h3>Otras fechas con registros</h3><div class="row">${nearby.map(key=>action(programmeDateLabel(key),'view-daily-date',key)).join('')}</div>`:'<p>No se encontraron registros diarios en otras fechas para esta ficha.</p>'}`;
 } catch {if(mount.isConnected&&scope===storageKey)mount.textContent='No se pudieron leer los datos guardados de esta ficha.';}
}
function readPhotoKeysFor(id) {
 return new Promise((resolve,reject)=>{
   const request=indexedDB.open(photosKey(id));
   let absent=false;
   request.onupgradeneeded=()=>{absent=true;request.transaction.abort();};
   request.onerror=()=>absent?resolve([]):reject(request.error);
   request.onsuccess=()=>{
     const db=request.result;
     if(!db.objectStoreNames.contains('photos')){db.close();resolve([]);return;}
     const tx=db.transaction('photos','readonly');
     const keys=tx.objectStore('photos').getAllKeys();
     tx.oncomplete=()=>{db.close();resolve(keys.result);};
     tx.onabort=tx.onerror=()=>{db.close();reject(tx.error);};
   };
 });
}
function localHistoryRows(record,keys,start='2026-11-23') {
 const result=new Map();
 for(const [date,day] of Object.entries(record.days||{})){
   if(date<start||!validBodyMeasureDate(date))continue;
   const fields=[];
   if(day.weight!=null)fields.push(format(day.weight)+' kg');
   if(day.water!=null)fields.push(format(day.water)+' ml de agua');
   const meals=Object.values(day.entries||{}).filter(entry=>entry.items?.length).length;
   if(meals)fields.push(meals+' comida(s)');
   const kcal=intake(day).total;
   if(kcal!=='—')fields.push(kcal+' kcal');
   if(Object.values(day.measures||{}).some(value=>value!=null))fields.push('Medidas');
   const exercises=Object.values(day.trainingSets||{}).filter(sets=>Array.isArray(sets)&&sets.length).length;
   if(exercises)fields.push(exercises+' ejercicio(s) con series');
   if(fields.length)result.set(date,fields);
 }
 const photos=new Map();
 for(const key of keys){
   const match=/^(\d{4}-\d{2}-\d{2}):(weight|[0-3]|meal:[^:]+)(?::.*)?$/.exec(String(key));
   if(!match||match[1]<start||!validBodyMeasureDate(match[1]))continue;
   const positions=photos.get(match[1])||new Set();
   positions.add(match[2]);photos.set(match[1],positions);
 }
 for(const [date,positions] of photos){
   const fields=result.get(date)||[];
   fields.push(positions.size+' foto(s) de peso, comidas o control corporal');
   result.set(date,fields);
 }
 return [...result].sort(([a],[b])=>a.localeCompare(b));
}
async function findLocalHistory() {
 const who=account,scope=storageKey;
 const profiles=who?.role==='admin'?[{name:'Registro personal'},...clients]:client?[client]:[];
 openDialog(`<section class="stack"><h2>Historial en este dispositivo</h2><p>Fechas desde el 23 de noviembre de 2026. Esta búsqueda solo consulta datos guardados.</p><div class="stack" data-local-history>Buscando…</div>${action('Cerrar','close')}</section>`);
 const mount=dialog.querySelector('[data-local-history]');
 const results=[];
 let warnings=0;
 for(const profile of profiles){
   if(!mount.isConnected||account!==who||storageKey!==scope)return;
   let record=blank();
   try {record=readLocalRecord(profile.id?clientKey(profile.id):personalKey);}
   catch {warnings++;}
   let keys=[];
   try {keys=await readPhotoKeysFor(profile.id);}
   catch {warnings++;}
   const rows=localHistoryRows(record,keys);
   if(rows.length)results.push(`<details open><summary>${esc(profile.name)}</summary><ul>${rows.map(([date,fields])=>`<li><strong>${esc(programmeDateLabel(date))}</strong> · ${esc(fields.join(' · '))}</li>`).join('')}</ul></details>`);
 }
 if(!mount.isConnected||account!==who||storageKey!==scope)return;
 mount.innerHTML=(results.join('')||'<p>No se encontraron registros en las fichas revisadas desde el 23 de noviembre.</p>')+
   (warnings?'<p>No se pudo leer parte del almacenamiento de este navegador.</p>':'')+
   (who?.role==='admin'?'':'<p>Con acceso de administrador puedes revisar también las demás fichas creadas en este navegador.</p>');
}
const backupMediaKey=/^(?:\d{4}-\d{2}-\d{2}:(?:[0-3]|weight|meal:[^:]+(?::[a-f0-9-]+)?)|exercise-video:[a-f0-9-]+)$/i;
const backupMediaTypes=/^(?:image\/(?:jpeg|png|webp|gif|avif|heic|heif)|video\/(?:webm|mp4|quicktime|ogg)(?:;.*)?)$/i;
const backupDayFields=['weight','weightAt','water','entries','mealPhotos','mealPhotoIds','measures','bodyPhotos','training','trainingDayStatus','trainingDayStatusAt','trainingSets','trainingSetExercises','trainingAt','trainingVideos','activities','journal','observation','reminderAnswers'];
function backupRecord(record) {
 const days=Object.fromEntries(Object.entries(record.days||{}).filter(([date,row])=>/^\d{4}-\d{2}-\d{2}$/.test(date)&&row&&typeof row==='object'&&!Array.isArray(row))
   .map(([date,row])=>[date,Object.fromEntries(backupDayFields.filter(key=>Object.hasOwn(row,key)).map(key=>[key,row[key]]))]));
 const week=Object.fromEntries(Object.entries(record.week||{}).filter(([date,value])=>/^\d{4}-\d{2}-\d{2}$/.test(date)&&['','A','B','C','D'].includes(value)));
 const trainingReference=Object.fromEntries(Object.values(record.trainingReference||{}).filter(entry=>entry&&typeof entry.name==='string'&&entry.name.trim()&&
   Number.isFinite(entry.weight)&&entry.weight>=0&&entry.weight<=9999&&Number.isInteger(entry.reps)&&entry.reps>0&&entry.reps<=999&&['kg','lb'].includes(entry.unit))
   .map(({name,weight,reps,unit})=>[seriesExerciseKey(name),{name,weight,reps,unit}]));
 return {days,week,trainingReference};
}
function showLocalBackup() {
 openDialog(`<section class="stack"><h2>Respaldo del historial</h2>
 <p>Ficha actual: <strong>${esc(client?.name||state.profile.name||'Registro personal')}</strong></p>
 <p>El archivo contiene registros diarios, medidas y fotos guardadas en esta ficha. Guarda una copia fuera del teléfono. Contiene datos privados.</p>
 <div class="paired-actions">${action('Descargar respaldo','download-local-backup','','primary')}${action('Restaurar respaldo','choose-local-backup')}</div>
 <input type="file" accept=".json,application/json" data-restore-backup hidden>
 <p data-backup-status role="status"></p>${action('Cerrar','close')}</section>`);
}
function backupBlobData(blob) {
 return new Promise((resolve,reject)=>{
   const reader=new FileReader();
   reader.onload=()=>resolve(String(reader.result).split(',')[1]);
   reader.onerror=()=>reject(reader.error);
   reader.readAsDataURL(blob);
 });
}
async function downloadLocalBackup(button) {
 if(button.disabled)return;
 const scope=storageKey,status=dialog.querySelector('[data-backup-status]');
 button.disabled=true;status.textContent='Preparando el archivo…';
 try {
   const record=backupRecord(readLocalRecord(scope));
   const name=client?.name||state.profile.name||'Registro personal',media=[];
   const keys=await photoTransaction('readonly',store=>store.getAllKeys());
   for(const key of keys){
     if(!backupMediaKey.test(String(key)))continue;
     if(scope!==storageKey||!status.isConnected)return;
     const blob=await photoTransaction('readonly',store=>store.get(key));
     if(blob?.size&&backupMediaTypes.test(blob.type))media.push({key,type:blob.type,data:await backupBlobData(blob)});
   }
   if(scope!==storageKey||!status.isConnected)return;
   if(!media.length&&!Object.keys(record.days).length&&!Object.keys(record.week).length&&!Object.keys(record.trainingReference).length){
     status.textContent='No hay historial guardado en esta ficha para respaldar.';return;
   }
   const content=new Blob([JSON.stringify({format:'pulso-vital-history',version:1,name,created:stamp(),record,media})],{type:'application/json'});
   const link=document.createElement('a'),url=URL.createObjectURL(content);
   link.href=url;link.download='pulso-vital-respaldo-'+dateKey()+'.json';
   document.body.append(link);link.click();link.remove();
   setTimeout(()=>URL.revokeObjectURL(url),30000);
   status.textContent='Se inició la descarga. Guarda el archivo también fuera del teléfono.';
 } catch {if(status.isConnected)status.textContent='No se pudo descargar el respaldo. Los datos guardados se conservan.';}
 finally {button.disabled=false;}
}
async function restoreLocalBackup(file) {
 const status=dialog.querySelector('[data-backup-status]');
 if(!status||status.dataset.busy)return;
 const scope=storageKey,name=client?.name||state.profile.name||'Registro personal';
 status.dataset.busy='true';
 status.textContent='Revisando el archivo…';
 try {
   const backup=JSON.parse(await file.text(),(key,value)=>['__proto__','constructor','prototype'].includes(key)?undefined:value);
   if(backup?.format!=='pulso-vital-history'||backup.version!==1||!backup.record||!Array.isArray(backup.media)){
     status.textContent='Selecciona un respaldo descargado desde Pulso Vital.';return;
   }
   const record=backupRecord(backup.record);
   if(!status.isConnected||scope!==storageKey)return;
   const source=String(backup.name||'Ficha del respaldo');
   const corrections=Array.isArray(backup.measurementCorrections)
     ?[...new Set(backup.measurementCorrections)].filter(date=>typeof date==='string'&&validBodyMeasureDate(date)&&record.days[date]?.measures)
     :[];
   if(!confirm('¿Añadir el historial de '+source+' a '+name+'? Se conservan los datos que ya existen en esta ficha.')){
     status.textContent='Restauración cancelada.';return;
   }
   const weightCorrections=Array.isArray(backup.weightCorrections)
     ?[...new Set(backup.weightCorrections)].filter(date=>typeof date==='string'&&validBodyMeasureDate(date)&&Number.isFinite(record.days[date]?.weight)&&record.days[date].weight>=1&&record.days[date].weight<=700)
     :[];
   const applyWeights=weightCorrections.length&&confirm('¿Aplicar las correcciones de peso del archivo? '+weightCorrections.map(date=>programmeDateLabel(date)+' · '+format(record.days[date].weight)+' kg').join(', ')+'.');
   const applyCorrections=corrections.length&&confirm('¿Aplicar las medidas corregidas del archivo a estas fechas? '+corrections.map(programmeDateLabel).join(', ')+'. Los demás registros se conservan.');
   status.textContent='Restaurando el historial…';
   const existing=new Set(await photoTransaction('readonly',store=>store.getAllKeys()));
   let mediaCount=0,mediaErrors=0;
   for(const item of backup.media){
     if(scope!==storageKey||!status.isConnected)return;
     if(!item||typeof item.key!=='string'||typeof item.type!=='string'||typeof item.data!=='string'||
         !backupMediaKey.test(item.key)||!backupMediaTypes.test(item.type)||existing.has(item.key))continue;
     try {
       const bytes=Uint8Array.from(atob(item.data),char=>char.charCodeAt(0));
       await photoTransaction('readwrite',store=>store.add(new Blob([bytes],{type:item.type}),item.key));
       existing.add(item.key);mediaCount++;
     } catch {mediaErrors++;}
   }
   if(scope!==storageKey||!status.isConnected)return;
   const before={days:state.days,week:state.week,trainingReference:state.trainingReference};
   const mergedDays=mergeLocalRecord(undefined,state.days,record.days);
   if(applyCorrections)for(const date of corrections){
     const corrected=Object.fromEntries(measured.filter(name=>{
       const value=record.days[date].measures[name];
       return typeof value==='number'&&value>=1&&value<=500;
     }).map(name=>[name,record.days[date].measures[name]]));
     mergedDays[date]={...mergedDays[date],measures:{...mergedDays[date]?.measures,...corrected}};
   }
   if(applyWeights)for(const date of weightCorrections){
     mergedDays[date]={...mergedDays[date],weight:record.days[date].weight};
   }
   state.days=mergedDays;
   state.week=mergeLocalRecord(undefined,state.week,record.week);
   state.trainingReference=mergeLocalRecord(undefined,state.trainingReference||{},record.trainingReference);
   if(!save()){
     Object.assign(state,before);
     status.textContent='No se pudieron guardar los registros. Conserva el archivo para intentarlo de nuevo.';return;
   }
   render();
   const controls=Object.values(record.days).filter(day=>Object.keys(day.measures||{}).length).length;
   const references=Object.keys(record.trainingReference).length;
   const weights=Object.values(record.days).filter(day=>day.weight!=null).length;
   status.innerHTML=`Historial disponible en esta ficha · ${weights} pesaje(s) · ${controls} control(es) de medidas · ${references} carga(s) de referencia · ${mediaCount} archivo(s) de foto o video añadido(s).${mediaErrors?' Algunos archivos no se pudieron añadir.':''}
     <span class="paired-actions">${controls?action('Ver últimas medidas','view-restored-measures'):''}${references?action('Ver cargas recuperadas','view-recovered-training'):''}${weights?action('Ver pesajes de la semana','view-restored-weights'):''}</span>`;
 } catch {if(status.isConnected)status.textContent='No se pudo leer o restaurar el archivo.';}
 finally {delete status.dataset.busy;}
}
async function showDailyEvidence(kind) {
 const date=selected, record=day(date), scope=storageKey;
 const meal=kind==='weight'?null:record.entries?.[kind];
 openDialog(`<section class="stack"><h2>${kind==='weight'?'Peso en ayunas':esc(kind)}</h2>
 <p>${kind==='weight'?`${record.weight==null?'Peso sin valor guardado':format(record.weight)+' kg · '+esc(stampLabel(record.weightAt))}`:
   `${esc(meal?.status||'Foto de comida')} · ${esc(stampLabel(record.mealPhotos?.[kind]||meal?.at))}`}</p>
 ${meal?.items?.length?`<p>${esc(describe(meal.items))}</p>`:''}<div data-daily-evidence></div>
 <div class="paired-actions">${action(kind==='weight'?'Tomar otra foto de la balanza':'Repetir foto','daily-retake',kind)}${kind==='weight'?action('Editar peso','weight-manual'):''}${action('Cerrar','close','',kind==='weight'?'center-action':'')}</div></section>`);
 const slot=dialog.querySelector('[data-daily-evidence]');
 try {
   const key=await dailyPhotoKey(date,kind,record);
   if(storageKey!==scope||!slot?.isConnected)return;
   const blob=await photoTransaction('readonly',store=>store.get(key));
   if(blob&&slot?.isConnected&&storageKey===scope) appendLocalMedia(slot,blob,'img','Foto del registro');
 } catch {if(slot?.isConnected) slot.textContent='No se pudo leer la foto guardada.';}
}
function appendLocalMedia(slot,blob,tag,label='') {
 const media=document.createElement(tag),url=URL.createObjectURL(blob);
 media.src=url;
 if(tag==='img'){media.alt=label;media.className='thumb';media.onload=media.onerror=()=>URL.revokeObjectURL(url);}
 else {media.controls=true;media.preload='metadata';media.addEventListener('loadeddata',()=>URL.revokeObjectURL(url),{once:true});}
 slot.append(media);
}
function mealPhotoOptions(scheduled,registered) {
 const options=scheduled.map(item=>({item,checked:false}));
 for(const item of registered) {
   const match=options.find(option=>!option.checked&&foodKey(option.item.name)===foodKey(item.name));
   if(match){match.item=item;match.checked=true;}
   else options.push({item,checked:true});
 }
 return options;
}
function showMealPhotoForm(session) {
 const name=session.kind.slice(5);
 session.mealPlanned=plan(session.date)[name]||[];
 session.mealOptions=mealPhotoOptions(session.mealPlanned,day(session.date).entries?.[name]?.items||[]);
 openDialog(`<form id="camera-meal" class="stack">${cameraToolbar(esc(name))}
 <img class="camera-preview meal-photo-preview" src="${session.preview}" alt="Foto de tu plato">
 <fieldset class="meal-photo-list"><legend>¿Qué comiste?</legend>
 ${session.mealOptions.length?session.mealOptions.map(({item,checked},index)=>`<div class="meal-photo-option" data-meal-option>
 <label><input type="checkbox" data-meal-pick="${index}" ${checked?'checked':''}><span>${esc(describe([item]))}</span></label>
 <input type="text" inputmode="decimal" data-meal-grams aria-label="Gramos de ${esc(item.name)}" placeholder="Gramos" value="${esc(item.grams)}" ${checked?'':'disabled'}>
 </div>`).join(''):'<p>Añade lo que comiste para registrar este plato.</p>'}</fieldset>
 <div id="items" class="stack"></div>${action('Añadir otro alimento','ingredient')}
 <label class="meal-photo-confirm"><input type="checkbox" name="confirmed" required> Confirmo que los alimentos y las porciones son correctos.</label>
 <p data-camera-status role="status"></p><button class="primary">Guardar foto y comida</button></form>`);
 dialog.scrollTop=0;
}
function matchesPlannedMeal(items,planned) {
 const identity=item=>JSON.stringify([foodKey(item.name),item.grams??null,item.portion??null]);
 const keys=list=>list.map(identity).sort();
 return planned.length>0&&JSON.stringify(keys(items))===JSON.stringify(keys(planned));
}
async function saveMealCamera(form) {
 const session=cameraSession;
 if(!session?.kind.startsWith('meal:')||!session.blob||session.saving||!form.elements.confirmed.checked) return;
 const items=[];
 for(const checkbox of form.querySelectorAll('[data-meal-pick]:checked')){
   const option=session.mealOptions[Number(checkbox.dataset.mealPick)];
   const input=checkbox.closest('[data-meal-option]').querySelector('[data-meal-grams]');
   const grams=decimalInput(input.value);
   if(grams!==null&&!(grams>0&&grams<=10000)){
     cameraStatus('Revisa los gramos de '+option.item.name+'.',true);input.focus();return;
   }
   const item={...option.item,grams};
   if(grams!==(option.item.grams??null)){delete item.portion;delete item.spoken;}
   items.push(item);
 }
 items.push(...editorItems(form));
 if(!items.length) return cameraStatus('Marca o añade al menos un alimento antes de guardar.',true);
 session.saving=true;
 const submit=form.querySelector('button[type=submit],button:not([type])');
 submit.disabled=true;
 const name=session.kind.slice(5),photoId=mealPhotoKey(session.date,name)+':'+crypto.randomUUID(),scope=storageKey;
 let stored=false;
 try {
   await photoTransaction('readwrite',store=>store.add(session.blob,photoId));
   stored=true;
   if(scope!==storageKey||cameraSession!==session||!dialog.open)return;
   const record=editDay(session.date);
   const previous={entries:record.entries,mealPhotos:record.mealPhotos,mealPhotoIds:record.mealPhotoIds};
   const previousFoods=state.savedFoods,at=stamp();
   const status=matchesPlannedMeal(items,session.mealPlanned)?'Comí lo planeado':'Comí otra cosa';
   record.entries={...previous.entries,[name]:{...previous.entries?.[name],status,items,at}};
   record.mealPhotos={...previous.mealPhotos,[name]:session.capturedAt||at};
   record.mealPhotoIds={...previous.mealPhotoIds,[name]:photoId};
   rememberFoods(items);
   if(!save()){
     Object.assign(record,previous);state.savedFoods=previousFoods;
     throw Error('storage');
   }
   stored=false;
   stopCamera();dialog.close();render();notify('Foto y comida guardadas.');
 } catch {
   if(cameraSession===session) cameraStatus('No se pudo guardar la foto y la comida. Vuelve a intentar.',true);
 } finally {
   if(stored&&scope===storageKey) await photoTransaction('readwrite',store=>store.delete(photoId)).catch(()=>{});
   session.saving=false;
   submit.disabled=false;
 }
}
function startTrainingDay(raw='') {
 selected=dateKey();
 if(raw.includes('|')) {
   const [date,group]=raw.split('|');
   if(validBodyMeasureDate(date)||/^\d{4}-\d{2}-\d{2}$/.test(date)) selected=date;
   trainingDayFilter=Number(group);
 } else {
   const weekday=(parseDate(selected).getDay()+6)%7;
   trainingDayFilter=routineGroups().some(group=>group.day===weekday)?weekday:null;
 }
 if(page!=='Rutina') returnSection.Rutina=page;
 page='Rutina';render();
 if(trainingDayFilter!==null){const panel=main.querySelector('.training-day[data-session="'+trainingDayFilter+'"]');if(panel)panel.open=true;}
 window.scrollTo(0,0);
}
function quantityStep(key,label,value) {
 return `<div class="stack series-value"><label>${label}</label><div class="measure-controls">
 ${action('−','series-step',key+'|-1')}<input aria-label="${label}" name="${key}" type="number" min="${key==='reps'?1:0}" max="${key==='reps'?999:9999}" step="${key==='reps'?'1':'any'}" value="${esc(value)}">${action('+','series-step',key+'|1')}</div></div>`;
}
let coachReviewDate='',reviewChatContext=null;
function weeklyStatus(checkIn,feedback) {
 if(!checkIn?.at)return 'Por enviar';
 return feedback?.at&&feedback.at>=checkIn.at?'Revisado':'Por revisar';
}
function weeklyMetrics(record,week) {
 const dates=datesBetween(week,shift(week,6)).filter(date=>date<=dateKey());
 const logs=dates.map(date=>record.days?.[date]||{});
 const weighIns=logs.filter(entry=>entry.weight!=null&&Number(entry.weight)>0);
 const mealDays=logs.filter(entry=>Object.values(entry.entries||{}).some(meal=>meal.status!=='Omitida'&&meal.items?.length)||Object.values(entry.mealPhotos||{}).some(Boolean));
 const exerciseDays=logs.filter(entry=>entry.trainingDayStatus==='done'||Object.values(entry.training||{}).some(Boolean)||Object.values(entry.trainingSets||{}).some(sets=>sets?.length)||entry.activities?.length);
 const controls=logs.filter(entry=>Object.values(entry.measures||{}).some(value=>value!=null&&Number(value)>0));
 return [
   ['Último peso',weighIns.length?format(weighIns.at(-1).weight)+' kg':'Sin pesaje'],
   ['Días con comidas',mealDays.length+' de '+dates.length],
   ['Días con ejercicio',exerciseDays.length+' de '+dates.length],
   ['Medidas',controls.length?controls.length+' control(es)':'Sin control'],
   ['Cuestionario',logs.filter(entry=>entry.journal).length+' de '+dates.length+' días']
 ];
}
function weeklyMetricsHtml(record,week) {
 return `<dl class="weekly-metrics">${weeklyMetrics(record,week).map(([label,value])=>`<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>`;
}
function nextWeeklyReviewCard() {
 if(!client||account.role!=='client')return '';
 const today=dateKey(),weekday=routineWeekdays.indexOf(state.intake?.answers?.reportDay);
 const proposed=shift(monday(today),weekday<0?6:weekday);
 const nextScheduled=proposed<today?shift(proposed,7):proposed;
 const upcoming=Object.values(state.weeklyFeedback||{}).map(item=>item?.nextDate).filter(date=>date&&date>=today).sort()[0];
 const next=upcoming||nextScheduled;
 return `<section class="card weekly-summary"><h2>Próxima revisión</h2><p>${esc(programmeDateLabel(next))}</p>${action('Ir a revisión semanal','page','Progreso','quiet-action')}</section>`;
}
function weeklyReviewCard() {
 if(!client)return '';
 const week=monday(selected),checkIn=state.weeklyCheckIns?.[week],feedback=state.weeklyFeedback?.[week];
 return `<section class="card weekly-summary"><h2>Resumen semanal</h2>
 <p>${esc(pretty(week))} al ${esc(pretty(shift(week,6)))} · ${weeklyStatus(checkIn,feedback)}</p>
 <div class="row">${action('Semana anterior','weekly-review-week',shift(week,-7),'quiet-action')}
 ${shift(week,7)<=dateKey()?action('Semana siguiente','weekly-review-week',shift(week,7),'quiet-action'):''}</div>
 ${weeklyMetricsHtml(state,week)}
 ${feedback?.adjustment?`<div class="empty"><strong>Ajuste del coach</strong><p class="assessment-text">${esc(feedback.adjustment)}</p></div>`:''}
 <div class="paired-actions">${action(account.role==='admin'?'Revisar semana':checkIn?'Ver o editar mi revisión':'Enviar revisión semanal','weekly-review-open',week,'primary')}
 ${action('Consultar por chat','weekly-review-chat',week,'quiet-action')}</div></section>`;
}
function coachWeeklyQueue() {
 if(account?.role!=='admin')return '';
 const week=coachReviewDate||monday(dateKey());
 const order=['Por revisar','Por enviar','Revisado'];
 const rows=clients.filter(person=>!person.archived&&!person.sample).map(person=>{
   const record=clientRecord(person.id),checkIn=record.weeklyCheckIns?.[week],feedback=record.weeklyFeedback?.[week];
   return {person,checkIn,status:weeklyStatus(checkIn,feedback)};
 }).sort((a,b)=>order.indexOf(a.status)-order.indexOf(b.status)||a.person.name.localeCompare(b.person.name,'es'));
 return `<details class="card" data-fold="coach-weekly-queue" open><summary>Revisiones semanales · ${rows.filter(row=>row.status==='Por revisar').length} por revisar</summary>
 <label>Semana para revisar<input id="coach-review-date" type="date" value="${week}" max="${dateKey()}"></label>
 <div class="weekly-queue">${rows.map(({person,checkIn,status})=>`<article><div><strong>${esc(person.name)}</strong><p>${status}</p>
   ${checkIn?.obstacle?`<p class="muted">Dificultad: ${esc(checkIn.obstacle.slice(0,150))}</p>`:''}</div>
   <a href="${esc(clientLink(person.id,'Progreso',week))}#revision-semanal">Abrir revisión</a></article>`).join('')||'<p>Sin fichas activas.</p>'}</div></details>`;
}
function openWeeklyCheckIn(week) {
 if(!client||!validBodyMeasureDate(week)||week!==monday(week))return;
 const checkIn=state.weeklyCheckIns?.[week],feedback=state.weeklyFeedback?.[week];
 const admin=account.role==='admin';
 const values=admin?feedback:checkIn;
 const fields=admin?{recognition:'Qué avance reconoces',adjustment:'Qué ajuste acordaron'}:{win:'¿Qué salió bien?',obstacle:'¿Qué te costó o quieres conversar?'};
 const formId=admin?'weekly-feedback':'weekly-check-in';
 openDialog(`<section class="stack"><h2>Revisión semanal${admin?' · '+esc(client.name):''}</h2>
 <p>Semana del ${esc(pretty(week))} · ${weeklyStatus(checkIn,feedback)}</p>${weeklyMetricsHtml(state,week)}
 ${admin&&checkIn?`<div class="empty"><strong>Reporte del cliente</strong><p class="assessment-text">${esc(checkIn.win)}</p><p class="assessment-text">${esc(checkIn.obstacle)}</p></div>`:''}
 ${!admin&&feedback?`<div class="empty"><strong>Respuesta del coach</strong><p class="assessment-text">${esc(feedback.recognition)}</p><p class="assessment-text">${esc(feedback.adjustment)}</p></div>`:''}
 <form class="stack" id="${formId}" data-week="${week}" data-client="${esc(client.id)}">
 ${Object.entries(fields).map(([key,label])=>`<label>${label}<textarea name="${key}" rows="2" maxlength="1000" ${key==='adjustment'||key==='win'?'required':''}>${esc(values?.[key])}</textarea></label>`).join('')}
 ${admin?`<label>Próxima revisión<input type="date" name="nextDate" min="${week}" value="${esc(feedback?.nextDate||'')}"></label>`:''}
 <div class="paired-actions">${action('Cerrar','close')}<button class="primary">${admin?'Publicar para el cliente':checkIn?'Actualizar revisión':'Enviar revisión'}</button></div>
 </form>${action('Consultar por chat','weekly-review-chat',week,'quiet-action')}</section>`);
}
function saveWeeklyCheckIn(form,data) {
 const {week,client:id}=form.dataset;
 const coach=form.id==='weekly-feedback',userRole=coach?'admin':'client';
 if(!client||client.id!==id||account?.role!==userRole||(!coach&&account.clientId!==id)||!validBodyMeasureDate(week)||monday(week)!==week)return;
 const key=coach?'weeklyFeedback':'weeklyCheckIns';
 const entry=Object.fromEntries((coach?['recognition','adjustment']:['win','obstacle']).map(field=>[field,String(data.get(field)||'').trim().slice(0,1000)]));
 if(!(coach?entry.adjustment:entry.win))return notify('Completa el campo obligatorio.');
 if(coach){
   entry.nextDate=String(data.get('nextDate')||'');
   if(entry.nextDate&&(!/^\d{4}-\d{2}-\d{2}$/.test(entry.nextDate)||dateKey(parseDate(entry.nextDate))!==entry.nextDate||entry.nextDate<week))return notify('Revisa la fecha de la próxima revisión.');
 }
 const before=state[key],previous=before?.[week];
 if(previous&&Object.keys(entry).every(field=>previous[field]===entry[field])){dialog.close();return;}
 state[key]={...before,[week]:{...entry,at:stamp()}};
 if(!save()){if(before===undefined)delete state[key];else state[key]=before;return;}
 dialog.close();
 render();
 notify(coach?'Respuesta publicada en la ficha.':'Revisión registrada en tu ficha.');
}
function openWeeklyChat(week) {
 if(!client||!validBodyMeasureDate(week)||week!==monday(week))return;
 reviewChatContext={id:client.id,week};
 if(dialog.open)dialog.close();
 page='Chat';
 render();
 main.querySelector('#chat-text textarea')?.focus();
}
function coachChatKey(id=client?.id){return 'pulso-chat-v1:'+id;}
function chatMessages(id=client?.id){try{return JSON.parse(localStorage.getItem(coachChatKey(id)))||[];}catch{return [];}}
function chatPage() {
 if(!client) return '<section class="card"><h2>Chat</h2><p>Abre la ficha de una persona desde Clientes para ver la conversación.</p></section>';
 return `<section class="card stack"><h2>Chat con ${account.role==='admin'?esc(client.name):'mi coach'}</h2>
 <p class="muted">Conversación de este navegador. La mensajería entre dispositivos requiere conexión a un servidor.</p>
 <div id="chat-messages" class="stack">${chatMessages().map(item=>`<article class="empty"><small>${item.role==='admin'?'Coach':'Cliente'} · ${esc(stampLabel(item.at))}</small>
 ${item.reviewWeek?`<p class="muted">Semana del ${esc(pretty(item.reviewWeek))}</p>`:''}${item.text?`<p class="assessment-text">${esc(item.text)}</p>`:`<div data-chat-audio="${esc(item.id)}"></div>`}</article>`).join('')||'<p>Sin mensajes todavía.</p>'}</div>
 ${reviewChatContext?.id===client.id?`<div class="weekly-chat-context">Sobre la semana del ${esc(pretty(reviewChatContext.week))} ${action('Quitar referencia','weekly-review-chat-clear','','quiet-action')}</div>`:''}
 <form id="chat-text" class="chat-composer">
 <textarea name="message" aria-label="Mensaje" placeholder="Escribe un mensaje" rows="1" required maxlength="2400"></textarea>
 <button type="button" class="chat-icon" data-action="chat-record" aria-label="Grabar audio" title="Grabar audio"><span aria-hidden="true">🎙︎</span></button>
 <button type="submit" class="chat-icon" aria-label="Enviar mensaje" title="Enviar mensaje"><span aria-hidden="true">➤</span></button></form></section>`;
}
function saveChatMessage(item,id=client?.id) {
 if(!id||client?.id!==id) return false;
 try {localStorage.setItem(coachChatKey(id),JSON.stringify([...chatMessages(id),{...item,role:account.role,at:stamp()}]));return true;}
 catch {notify('No se pudo guardar el mensaje.');return false;}
}
async function loadChatAudio(version) {
 for(const slot of main.querySelectorAll('[data-chat-audio]')) {
   const blob=await photoTransaction('readonly',store=>store.get('chat:'+slot.dataset.chatAudio));
   if(version!==renderVersion) return;
   if(blob) appendLocalMedia(slot,blob,'audio');
 }
}
async function beginChatAudio() {
 if(voiceCapture) return;
 if(!client||!window.MediaRecorder||!navigator.mediaDevices?.getUserMedia) return notify('Este navegador no permite grabar audio.');
 const session={id:client.id,who:account,scope:storageKey};
 voiceCapture=session;
 openDialog(`<section class="stack"><h2>Nota de voz</h2><p data-voice-status role="status">Abriendo el micrófono…</p><button type="button" class="primary" data-action="chat-send-audio" disabled>Enviar audio</button></section>`);
 const status=dialog.querySelector('[data-voice-status]');
 const button=dialog.querySelector('[data-action="chat-send-audio"]');
 try {
   const stream=await navigator.mediaDevices.getUserMedia({audio:true});
   if(voiceCapture!==session||account!==session.who||!dialog.open){stream.getTracks().forEach(track=>track.stop());return;}
   session.stream=stream;
   const recorder=new MediaRecorder(stream),chunks=[];
   session.recorder=recorder;
   session.status=status;
   session.button=button;
   recorder.ondataavailable=event=>{if(event.data.size)chunks.push(event.data);};
   recorder.onstop=()=>{
     stream.getTracks().forEach(track=>track.stop());
     clearTimeout(session.timer);
     if(voiceCapture!==session||!dialog.open)return;
     session.blob=new Blob(chunks,{type:recorder.mimeType});
     if(!session.blob.size){
       cancelVoiceCapture();dialog.close();notify('No se captó audio. Toca el micrófono para grabar.');
       return;
     }
     if(session.sendRequested) void saveChatAudio(session);
     else {status.textContent='Grabación lista para enviar.';button.disabled=false;}
   };
   recorder.onerror=()=>{
     if(voiceCapture!==session)return;
     cancelVoiceCapture();dialog.close();notify('No se pudo grabar el audio.');
   };
   recorder.start();
   session.timer=setTimeout(()=>{if(recorder.state==='recording')recorder.stop();},120000);
   status.textContent='● Grabando audio…';
   button.disabled=false;
 } catch {
   if(voiceCapture!==session)return;
   cancelVoiceCapture();dialog.close();notify('No se pudo abrir el micrófono.');
 }
}
function cancelVoiceCapture() {
 const session=voiceCapture;voiceCapture=undefined;
 if(!session)return;
 clearTimeout(session.timer);
 if(session.recorder?.state==='recording')session.recorder.stop();
 session.stream?.getTracks().forEach(track=>track.stop());
}
function sendChatAudio() {
 const session=voiceCapture;
 if(!session?.recorder||session.button.disabled)return;
 session.sendRequested=true;
 session.button.disabled=true;
 session.status.textContent='Enviando audio…';
 if(session.recorder.state==='recording')session.recorder.stop();
 else if(session.blob)void saveChatAudio(session);
}
async function saveChatAudio(session) {
 if(voiceCapture!==session||!session.blob?.size||session.saving||session.id!==client?.id)return;
 session.saving=true;
 const id=crypto.randomUUID(),key='chat:'+id;
 let pending=false;
 try {
   await photoTransaction('readwrite',store=>store.add(session.blob,key));
   pending=true;
   if(voiceCapture!==session||account!==session.who||storageKey!==session.scope)return;
   if(!saveChatMessage({id,...(reviewChatContext?.id===session.id?{reviewWeek:reviewChatContext.week}:{})},session.id))throw Error('chat storage');
   pending=false;
   cancelVoiceCapture();dialog.close();render();
 } catch {
   if(voiceCapture===session){
     session.status.textContent='No se pudo enviar. Toca Enviar audio para intentar otra vez.';
     session.button.disabled=false;
   }
 } finally {
   if(pending&&storageKey===session.scope)await photoTransaction('readwrite',store=>store.delete(key)).catch(()=>{});
   session.saving=false;
 }
}
function beginSeriesVideo() {
 const session=cameraSession;
 if(!session?.stream||session.recorder?.state==='recording'||!window.MediaRecorder) return cameraStatus('Este navegador no puede iniciar la grabación.',true);
 try {
   const recorder=new MediaRecorder(session.stream,{videoBitsPerSecond:700000}),chunks=[];
   session.recorder=recorder;
   recorder.ondataavailable=event=>{if(event.data.size)chunks.push(event.data);};
   recorder.onstop=()=>{
     clearTimeout(session.timer);
     session.stream.getTracks().forEach(track=>track.stop());
     if(cameraSession!==session||!dialog.open)return;
     session.blob=new Blob(chunks,{type:recorder.mimeType});
     if(!session.blob.size)return cameraStatus('No se grabó el video. Repite la grabación.',true);
     session.preview=URL.createObjectURL(session.blob);
     openDialog(`<section class="stack">${cameraToolbar(esc(session.title))}<video playsinline controls src="${session.preview}"></video>
       <p data-camera-status role="status"></p><div class="row">${action('Guardar video','series-video-save','','primary')}${action('Repetir grabación','camera-retake')}</div></section>`);
   };
   recorder.onerror=()=>cameraStatus('No se pudo grabar. Vuelve a intentar.',true);
   recorder.start();session.timer=setTimeout(()=>{if(recorder.state==='recording')recorder.stop();},120000);
   const shutter=dialog.querySelector('.camera-shutter');shutter.dataset.action='series-video-stop';shutter.setAttribute('aria-label','Detener');
   dialog.querySelector('.camera-shutter-label').textContent='Detener y revisar';
   cameraStatus('Grabando · máximo 2 minutos');
 } catch {cameraStatus('No se pudo iniciar el video.',true);}
}
async function saveSeriesVideo() {
 const session=cameraSession;
 if(!session?.blob?.size||!session.kind.startsWith('series:')||session.saving)return;
 session.saving=true;
 const index=session.kind.slice(7);
 const id=crypto.randomUUID();
 try {
   await photoTransaction('readwrite',store=>store.put(session.blob,'exercise-video:'+id));
   if(cameraSession!==session)return;
   const record=editDay(session.date), previous=record.trainingVideos;
   record.trainingVideos={...previous,[index]:[...(previous?.[index]||[]),{id,at:stamp()}]};
   if(!save()){record.trainingVideos=previous;throw Error('storage');}
   stopCamera();dialog.close();render();notify('Video de la serie guardado.');
 } catch {session.saving=false;cameraStatus('No se pudo guardar la grabación. Vuelve a intentar.',true);}
}
async function showSeriesVideos(index) {
 const date=trainingDate(Number(index)),logs=day(date).trainingVideos?.[index]||[];
 openDialog(`<section class="stack"><h2>Videos · ${esc(routineAt(index)?.[1])}</h2><div data-series-media class="stack"></div>${action('Cerrar','close')}</section>`);
 const slot=dialog.querySelector('[data-series-media]');
 try {for(const entry of logs){
   const blob=await photoTransaction('readonly',store=>store.get('exercise-video:'+entry.id));
   if(!slot?.isConnected)return;
   if(blob){const label=document.createElement('small');label.textContent=stampLabel(entry.at);slot.append(label);appendLocalMedia(slot,blob,'video');}
 }}catch{notify('No se pudo leer la grabación.');}
}
const novemberPhotoDates={source:'2026-11-28',target:'2026-11-29',december:'2026-12-06'};
function progressPhotos() {
 return `<section id="photo-compare" class="card stack compare-photos"><h2>Fotos de progreso</h2><p>Compara dos controles en la misma posición.</p><div class="fields">
 <label>Antes<select id="before-photo"><option value="">Cargando fechas…</option></select></label>
 <label>Después<select id="after-photo"><option value="">Cargando fechas…</option></select></label>
 <label>Posición<select id="compare-pose"><option value="all">Todas</option>${poses.map((name,i)=>`<option value="${i}" ${photoPose===String(i)?'selected':''}>${name}</option>`).join('')}</select></label></div>
 <div data-missing-front></div><div data-photo-date-review></div>
 <div id="photo-pairs" class="stack"></div></section>`;
}
function storedPoseDates(keys) {
 const dates=new Map();
 for(const key of keys) {
   const match=/^(\d{4}-\d{2}-\d{2}):([0-3])$/.exec(String(key));
   if(!match) continue;
   const positions=dates.get(match[1])||new Set();
   positions.add(Number(match[2]));
   dates.set(match[1],positions);
 }
 return dates;
}
function photoDateReview(dates) {
 const {source,target,december}=novemberPhotoDates;
 const existing=dates.get(source);
 const canMove=existing&&[...existing].some(index=>!dates.get(target)?.has(index));
 const decemberPositions=dates.get(december);
 const count=decemberPositions?.size||0;
 const missing=poses.filter((_,i)=>!decemberPositions?.has(i));
 const review=count?action('Comparar con el 6 de diciembre','review-december-photos'):'';

 return `<details class="empty"${canMove?' open':''}><summary>Revisar fechas guardadas</summary>
   <p>${count?`El domingo 6 de diciembre tiene ${count} de ${poses.length} posiciones guardadas en esta ficha.`:'No se encontraron fotos corporales con fecha domingo 6 de diciembre en esta ficha y en este navegador. Revisa las fechas disponibles arriba por si quedaron registradas otro día.'}</p>
   ${count&&missing.length?`<p>Faltan estas posiciones el 6 de diciembre: ${esc(missing.join(', '))}.</p>`:''}
   <div class="row">${review}</div>
   ${canMove?action('Mover fotos del 28 al 29 de noviembre','correct-november-photos','','primary'):''}
   ${existing&&!canMove?'<p>Las posiciones del 28 ya tienen fotos guardadas el 29. Se conservan ambas fechas para evitar sobrescribir fotos.</p>':''}</details>`;
}
function missingDecemberFront(dates) {
 const {december}=novemberPhotoDates;
 if(dates.get(december)?.has(0)) return '';
 return `<div class="photo-missing-front"><strong>Falta la foto de frente del 6 de diciembre</strong>
 <div class="row">${dates.size?action('Buscar foto guardada','find-december-front'):''}${action('Subir desde la galería','upload-december-front')}</div></div>`;
}
async function findDecemberFront() {
 const scope=storageKey,target=novemberPhotoDates.december;
 openDialog(`<section class="stack"><h2>Buscar la foto de frente del 6 de diciembre</h2><p>Busca la foto de la camisa y el pantalón. También puedes ver las imágenes guardadas bajo otra posición.</p><div data-front-candidates class="stack">Buscando fotos…</div>${action('Cerrar','close')}</section>`);
 const mount=dialog.querySelector('[data-front-candidates]');
 try {
   const keys=await photoTransaction('readonly',store=>store.getAllKeys());
   if(scope!==storageKey||!dialog.open||!mount.isConnected)return;
   const dates=[...storedPoseDates(keys)].sort(([a],[b])=>b.localeCompare(a));
   const fronts=[],others=[];
   for(const [date,positions] of dates){
     for(const index of positions){
       const key=date+':'+index;
       if(key===target+':0')continue;
       (index===0?fronts:others).push({date,index,key});
     }
   }
   mount.innerHTML=`${fronts.length?'':'<p>No hay otras fotos guardadas como Frente.</p>'}${others.length?action('Ver las otras posiciones guardadas','show-december-photo-candidates'):''}`;
   for(const {date,index,key} of [...fronts,...others]){
     const blob=await photoTransaction('readonly',store=>store.get(key));
     if(scope!==storageKey||!dialog.open||!mount.isConnected)return;
     if(!blob)continue;
     const row=document.createElement('section');row.className='empty stack';
     if(index!==0){row.dataset.otherPhotoPosition='';row.hidden=!mount.querySelector('[data-action="show-december-photo-candidates"]').hidden;}
     row.innerHTML=`<h3>${esc(programmeDateLabel(date))} · ${esc(poses[index])}</h3><div data-candidate-photo></div>${action('Usar como frente del 6','copy-december-front',key)}`;
     appendLocalMedia(row.querySelector('[data-candidate-photo]'),blob,'img','Foto corporal');
     mount.append(row);
   }
 } catch {if(mount.isConnected)mount.textContent='No se pudieron consultar las fotos guardadas.';}
}
async function copyDecemberFront(key,button) {
 const target=novemberPhotoDates.december,scope=storageKey;
 if(button.disabled||!/^\d{4}-\d{2}-\d{2}:[0-3]$/.test(key)||key===target+':0')return;
 button.disabled=true;
 try {
   const source=await photoTransaction('readonly',store=>store.get(key));
   if(scope!==storageKey||!dialog.open)return;
   if(!source){notify('Ya no se encontró esa foto.');return;}
   try {await photoTransaction('readwrite',store=>store.add(source,target+':0'));}
   catch(error){if(error?.name==='ConstraintError'){notify('Ya hay una foto de frente en esa fecha.');return;}throw error;}
   photoAfter=target;dialog.close();render();notify('Foto de frente copiada al 6 de diciembre.');
 } catch {notify('No se pudo copiar la foto.');}
 finally {button.disabled=false;}
}
async function correctNovemberPhotos(button) {
 if(button.disabled) return;
 const {source,target}=novemberPhotoDates,scope=storageKey;
 button.disabled=true;
 try {
   const moved=await moveSundayPhotos([{from:source,to:target}]);
   if(scope!==storageKey)return;
   if(photoBefore===source)photoBefore=target;
   if(photoAfter===source)photoAfter=target;
   render();
   notify(moved?`Fotos movidas al domingo 29 de noviembre (${moved}).`:'Las fotos disponibles del 29 ya se conservaron.');
 } catch {
   button.disabled=false;
   notify('No se pudieron cambiar las fechas. Vuelve a intentar.');
 }
}
async function loadPhotoPairs(version) {
 const mount=document.getElementById('photo-pairs');
 if(!mount)return;
 const keys=await photoTransaction('readonly',store=>store.getAllKeys());
 if(version!==renderVersion)return;
 const stored=storedPoseDates(keys);
 const dates=[...stored.keys()].sort();
 const latestLabel=document.querySelector('[data-latest-body-photo]');
 if(latestLabel) latestLabel.textContent=dates.length?'Última fecha guardada · '+programmeDateLabel(dates.at(-1)):'Todavía no hay fotos corporales guardadas.';
 const before=stored.has(photoBefore)?photoBefore:dates.at(-2)||'',after=stored.has(photoAfter)?photoAfter:dates.at(-1)||'';
 const options=dates.map(date=>`<option value="${date}">${esc(programmeDateLabel(date))} · ${stored.get(date).size}/${poses.length} fotos</option>`).join('');
 for(const [id,date] of [['before-photo',before],['after-photo',after]]){
   const input=document.getElementById(id);
   input.innerHTML='<option value="">Selecciona una fecha</option>'+options;
   input.value=date;
   input.disabled=!dates.length;
 }
 main.querySelector('[data-missing-front]').innerHTML=missingDecemberFront(stored);
 main.querySelector('[data-photo-date-review]').innerHTML=photoDateReview(stored);
 if(!dates.length){mount.textContent='Todavía no hay fotos corporales guardadas en esta ficha.';return;}
 for(const [index,name] of poses.entries()) {
   if(photoPose!=='all'&&photoPose!==String(index))continue;
   const row=document.createElement('section');row.className='empty';
   row.innerHTML=`<h3>${name}</h3><div class="fields"><div><strong>Antes</strong>${before?`<small>${esc(programmeDateLabel(before))}</small>`:''}</div><div><strong>Después</strong>${after?`<small>${esc(programmeDateLabel(after))}</small>`:''}</div></div>`;
   mount.append(row);
   const slots=row.querySelectorAll('.fields > div');
   for(const [i,date] of [before,after].entries()){
     const blob=stored.get(date)?.has(index)?await photoTransaction('readonly',store=>store.get(date+':'+index)):null;
     if(version!==renderVersion)return;
     if(blob)appendLocalMedia(slots[i],blob,'img',name);
     else {
       const latest=dates.findLast(key=>stored.get(key).has(index));
       slots[i].append(date?' · Sin foto de esta posición'+(latest?' · Última guardada: '+programmeDateLabel(latest):''):' · Selecciona una fecha');
     }
   }
 }
}
function localHistoryStatus() {
 return `<details class="card" data-fold="local-history-status"><summary>Historial guardado en este teléfono</summary>
 <div data-local-history-status><p>Comprobando los registros de esta ficha…</p></div></details>`;
}
function storedHistorySummary(record,keys) {
 const days=Object.keys(record.days||{}).filter(date=>validBodyMeasureDate(date)).sort();
 const weighIns=days.filter(date=>record.days[date].weight!=null&&Number(record.days[date].weight)>0);
 const measuredDates=days.filter(date=>Object.values(record.days[date].measures||{}).some(value=>Number(value)>0));
 const photos=storedPoseDates(keys||[]);
 const photoDates=[...photos.keys()].filter(date=>validBodyMeasureDate(date));
 const controls=[...new Set([...measuredDates,...photoDates])].sort().reverse();
 const references=Object.keys(record.trainingReference||{}).length;
 return `<p><strong>${weighIns.length} pesaje(s)</strong>${weighIns.length?' · '+esc(programmeDateLabel(weighIns[0]))+' a '+esc(programmeDateLabel(weighIns.at(-1))):''}</p>
 <p><strong>${measuredDates.length} fecha(s) con medidas</strong> · ${keys?`<strong>${photoDates.length} fecha(s) con fotos corporales</strong>`:'Fotos sin comprobar'}</p>
 ${controls.length?`<ul>${controls.map(date=>`<li>${esc(programmeDateLabel(date))} · ${measuredDates.includes(date)?'Medidas guardadas':'Sin medidas'} · ${keys?(photos.get(date)?.size||0)+'/'+poses.length+' fotos':'Fotos sin comprobar'}</li>`).join('')}</ul>`:''}
 <p><strong>${references} carga(s) recuperada(s) de ejercicio</strong></p>`;
}
async function loadLocalHistoryStatus(version) {
 const slot=main.querySelector('[data-local-history-status]');
 if(!slot)return;
 try {
   const record=readLocalRecord(storageKey);
   const keys=await photoTransaction('readonly',store=>store.getAllKeys()).catch(()=>null);
   if(version===renderVersion&&slot.isConnected)slot.innerHTML=storedHistorySummary(record,keys);
 } catch {if(version===renderVersion&&slot.isConnected)slot.textContent='No se pudo leer el historial de esta ficha.';}
}
function strengthProgress(dates) {
 const groups=new Map();
 for(const date of dates) for(const [index,sets] of Object.entries(day(date).trainingSets||{})) {
   const name=recordedExercise(day(date),index)||'Ejercicio', key=seriesExerciseKey(name);
   const values=sets.filter(set=>set.kind!=='warm'&&Number(set.weight)>=0&&set.weight!=null).map(set=>({kg:Number(set.weight)*(set.unit==='lb'?.45359237:1),reps:Number(set.reps)||0}));
   if(!values.length)continue;
   const rows=groups.get(key)||{name,points:[]};
   rows.points.push({date,max:Math.max(...values.map(item=>item.kg)),volume:values.reduce((sum,item)=>sum+item.kg*item.reps,0)});
   groups.set(key,rows);
 }
 return `<section class="card stack"><h2>Fuerza y volumen</h2><p class="muted">Series de trabajo del período. Las libras se convierten a kilos.</p>${groups.size?[...groups.values()].map(({name,points})=>`<details><summary>${esc(name)} · ${format(points.at(-1).max)} kg de carga máxima</summary><ul class="strength-bars">${points.map(row=>`<li>${esc(pretty(row.date))} · ${format(row.max)} kg · volumen ${format(row.volume)} kg × rep.<meter min="0" max="${Math.max(1,...points.map(point=>point.volume))}" value="${row.volume}" aria-label="Volumen de la sesión"></meter></li>`).join('')}</ul></details>`).join(''):'<p>Sin series de trabajo guardadas en este período.</p>'}</section>`;
}
function complianceSummary(dates,title='Cumplimiento',photoKeys=null) {
 const photoSet=new Set(photoKeys||[]);
 if(!dates.length) return '';
 const details=`data-compliance data-first="${dates[0]}" data-last="${dates.at(-1)}" data-title="${title}"`;
 const allGroups=routineGroups(false,state,true);
 const rows=[['Fotos de comida',0,0],['Peso en ayunas',0,0],['Entrenamientos con video',0,0],['Reportes semanales',0,0],['Cuestionario',0,0]];
 for(const date of dates.filter(key=>key<=dateKey())){
   const record=day(date),planned=Object.keys(plan(date)).filter(name=>record.entries?.[name]?.status!=='Omitida');
   const slots=planned.length?planned:Object.keys(record.mealPhotos||{});
   rows[0][1]+=slots.filter(name=>record.mealPhotos?.[name]).length;rows[0][2]+=slots.length;
   rows[1][1]+=Number(record.weight!=null);rows[1][2]++;
   if(allGroups.some(group=>group.day===(parseDate(date).getDay()+6)%7)){rows[2][2]++;rows[2][1]+=Number(Object.values(record.trainingVideos||{}).some(items=>items.length));}
   if(parseDate(date).getDay()===0){rows[3][2]++;rows[3][1]+=Number(!!Object.values(record.measures||{}).some(value=>value!=null)&&poses.every((_,index)=>photoSet.has(date+':'+index)));}
   rows[4][2]++;rows[4][1]+=Number(!!record.journal);
 }
 const counts=rows.slice(0,title==='Cumplimiento'?5:4);
 const tracked=counts.reduce((sum,row)=>sum+row[2],0),done=counts.reduce((sum,row)=>sum+row[1],0);
 return `<section class="card stack compliance-card" ${details}><h2>${title}</h2>
 <p class="compliance-overall">Cumplimiento del período${tracked?` · <strong>${Math.round(done/tracked*100)} %</strong>`:''}</p>
 <dl class="compliance-list">${counts.map(([label,completed,total],i)=>{
   const checking=i===3&&!photoKeys&&total>0;
   return `<div class="compliance-item"><dt>${label}</dt>${checking||!total
     ?`<dd class="compliance-empty">${checking?'Revisando fotos guardadas…':'Sin actividades previstas'}</dd>`
     :`<dd class="compliance-count">${completed}/${total} · ${Math.round(completed/total*100)} %</dd><dd class="compliance-bar"><progress aria-label="${label}" value="${completed}" max="${total}"></progress></dd>`}</div>`;
 }).join('')}</dl></section>`;
}

let dietTab='A';
function dailyUndo(key) {
 return `<div class="daily-undo">${action('Deshacer','today-undo',key)}</div>`;
}
function undoDailyRecord(key) {
 const record=day(),editable=editDay();
 if(key==='training'&&['rest','skipped'].includes(record.trainingDayStatus)){
   delete editable.trainingDayStatus;
   delete editable.trainingDayStatusAt;
 } else if(Object.hasOwn(meals,key)&&record.entries?.[key]?.status==='Omitida') {
   const previous=record.entries[key].beforeSkip;
   if(previous)editable.entries[key]=previous;
   else delete editable.entries[key];
 } else return;
 update('Marca deshecha.');
}
function nextDailyAction(record,scheduled) {
 const dayIndex=(parseDate(selected).getDay()+6)%7;
 const session=routineGroups().find(group=>group.day===dayIndex);
 const pendingMeal=Object.keys(meals).find(name=>(scheduled[name]?.length||publishedMealText(selected,menuChoice(selected),name))&&!record.entries?.[name]&&!record.mealPhotos?.[name]);
 let next;
 if(record.weight==null)next=['Peso en ayunas',action('Tomar foto','camera-open','weight','primary')];
 else if(pendingMeal)next=[pendingMeal,action('Tomar foto','daily-retake',pendingMeal,'primary')];
 else if(session&&['Pendiente','Parcial'].includes(trainingDayStatus(selected,session.exercises)))next=['Entrenamiento',action('Empezar','start-training',selected+'|'+dayIndex,'primary')];
 else if(!record.journal)next=['Cuestionario diario',action('Responder','journal','','primary')];
 return next?`<section class="card next-daily"><h2>Lo siguiente</h2><div class="row between"><strong>${esc(next[0])}</strong>${next[1]}</div></section>`:'';
}
function publishedMealText(date,choice,name) {
 const published=publishedCoachPlans().find(item=>item.start<=date&&date<=item.end);
 const slot=Object.keys(meals).indexOf(name);
 return String(published?.['menu'+choice+slot]||'').trim();
}
function mealsForDate(date) {
 const choice=menuChoice(date);
 if(!publishedCoachPlans().some(item=>item.start<=date&&date<=item.end))return menuTemplate(choice);
 return Object.fromEntries(Object.keys(meals).flatMap(name=>{
   const text=publishedMealText(date,choice,name);
   if(!text)return [];
   const items=text.split(/\r?\n/).filter(line=>line.trim()).map(coachMenuIngredient);
   return items.length&&items.every(Boolean)?[[name,items]]:[];
 }));
}
function dailyRow(title,subtitle,state,primary,options='',extra='') {
 return `<section class="daily-row" data-state="${state}">
   <span class="daily-mark" aria-hidden="true">${state==='done'?'✓':state==='skipped'?'–':'·'}</span>
   <div class="daily-copy"><h2>${esc(title)}</h2><p>${esc(subtitle)}</p></div>
   ${primary}<div class="daily-more">${options}</div>${extra}</section>`;
}
function dailyMore(title,key) {
 return `<button type="button" class="daily-icon" data-action="today-options" data-arg="${esc(key)}" aria-label="Opciones de ${esc(title)}">···</button>`;
}
function dailyTime(value) {
 return value?new Date(value).toLocaleTimeString('es-EC',{hour:'2-digit',minute:'2-digit'}):'';
}
function todayWeight(record) {
 const done=record.weight!=null;
 const subtitle=done?[format(record.weight)+' kg',dailyTime(record.weightAt)].filter(Boolean).join(' · '):'Pendiente';
 return dailyRow('Peso en ayunas',subtitle,done?'done':'pending',
   done?action('Ver','daily-view','weight','daily-cta secondary'):action('Foto','camera-open','weight','daily-cta'),
   dailyMore('Peso en ayunas','weight'),'<div class="daily-recovered" data-weight-photo-recovery></div>');
}
function todayMealRow(record,name,time,scheduled) {
 const entry=record.entries?.[name],photo=record.mealPhotos?.[name];
 const skipped=entry?.status==='Omitida',registered=!!(entry&&!skipped)||!!photo;
 const status=skipped?(entry.skipReason==='rest'?'Hoy no toca':'No comí'):registered?'Registrado':(scheduled?.length||publishedMealText(selected,menuChoice(selected),name))?'Programado · '+time:'Sin programar';
 const subtitle=[status,dailyTime(photo||entry?.at)].filter(Boolean).join(' · ');
 return dailyRow(name,subtitle,skipped?'skipped':registered?'done':'pending',
   registered?action('Ver','daily-view',name,'daily-cta secondary'):action('Foto','daily-retake',name,'daily-cta'),dailyMore(name,name),skipped?dailyUndo(name):'');
}
function showTodayOptions(key) {
 const record=day();
 let name,description='',actions;
 if(key==='weight') {
   name='Peso en ayunas';
   actions=action(record.weight==null?'Ingresar peso':'Editar peso','weight-manual','','quiet-action');
 } else if(key==='training') {
   name='Entrenamiento';
   actions=record.trainingDayStatus?action('Quitar marca','training-day-status',selected+'|reset','quiet-action'):
     action('Hoy no toca','training-day-status',selected+'|rest','quiet-action')+action('No hice ejercicio','training-day-status',selected+'|skipped','quiet-action');
   if(storedTrainingDates().length) actions+=action('Ver último entrenamiento','view-training-history','','quiet-action');
   if(Object.keys(state.trainingReference||{}).length) actions+=action('Ver actividad recuperada','view-recovered-training','','quiet-action');
 } else if(Object.hasOwn(meals,key)) {
   name=key;
   const entry=record.entries?.[key];
   actions=action('Registrar comida','meal-register',key,'quiet-action');
   if(entry?.status==='Omitida')actions+=action('Deshacer omisión','undo-meal-skip',key,'quiet-action');
   else actions+=action('No comí',entry?'meal-omit-review':'skip',key,'quiet-action')+action('Hoy no toca','meal-rest',key,'quiet-action');
   const items=entry?entry.items:plan()[key];
   if(!items?.length&&!entry){const text=publishedMealText(selected,menuChoice(),key);if(text)description=`<p class="assessment-text">${esc(coachPortionText(text))}</p>`;}
   if(items?.length)description=`<p>${esc(describe(items))}${entry?.estimatedPortions?' · Porciones estimadas':''}</p>`;
 } else return;
 openDialog(`<section class="stack daily-options"><h2>${esc(name)}</h2>${description}<div class="daily-options-list">${actions}</div>
   ${action('Cerrar','close','','quiet-action')}</section>`);
}
function storedTrainingDates() {
 return Object.keys(state.days||{}).filter(date=>validBodyMeasureDate(date)&&Object.values(day(date).trainingSets||{}).some(sets=>Array.isArray(sets)&&sets.length)).sort().reverse();
}
function recordedTrainingSets(date) {
 const record=day(date);
 return Object.entries(record.trainingSets||{}).filter(([,sets])=>Array.isArray(sets)&&sets.length)
   .map(([index,sets])=>({name:recordedExercise(record,index)||'Ejercicio guardado',sets}));
}
function recoveredTraining() {
 const references=Object.values(state.trainingReference||{});
 if(!references.length)return '';
 return `<section class="card stack"><h2>Última actividad recuperada</h2><p>${references.length} ejercicios · última carga dictada de cada uno.</p>
 <ul>${references.map(item=>`<li>${esc(item.name)} · ${seriesNumber.format(item.weight)} ${item.unit} · ${item.reps} rep.</li>`).join('')}</ul></section>`;
}
function showRecoveredTraining() {
 openDialog(`<div class="stack">${recoveredTraining()||'<p>Esta ficha todavía no tiene cargas recuperadas.</p>'}${action('Cerrar','close')}</div>`);
}
function recentTrainingCard() {
 const dates=storedTrainingDates(),recovered=recoveredTraining();
 if(!dates.length&&recovered)return recovered;
 if(!dates.length)return `<section class="card stack"><h2>Último entrenamiento guardado</h2><p>Esta ficha no contiene series guardadas. Puedes buscar si quedaron en otra ficha desde Hoy.</p>${action('Ir a Progreso','page','Progreso')}</section>`;
 const latest=dates[0];
 return `${recovered}<section class="card stack"><h2>Último entrenamiento guardado</h2><p>${esc(programmeDateLabel(latest))}</p>
 ${recordedTrainingSets(latest).map(({name,sets})=>`<section class="empty"><h3>${esc(name)}</h3>${seriesSummary(sets)}</section>`).join('')}
 ${dates.length>1?action('Ver sesiones anteriores','view-training-history',latest):''}</section>`;
}
function showTrainingHistory(date) {
 const dates=storedTrainingDates();
 const selectedDate=dates.includes(date)?date:dates[0];
 openDialog(`<section class="stack"><h2>Historial de series y cargas</h2>
 ${selectedDate?`<label>Fecha<select id="training-history-date">${dates.map(key=>`<option value="${key}" ${key===selectedDate?'selected':''}>${esc(programmeDateLabel(key))}</option>`).join('')}</select></label>
 ${recordedTrainingSets(selectedDate).map(({name,sets})=>`<section class="empty"><h3>${esc(name)}</h3>${seriesSummary(sets)}</section>`).join('')}`:'<p>Sin series guardadas en esta ficha.</p>'}
 ${action('Cerrar','close')}</section>`);
}
function todayTrainingAndJournal(record) {
 const journal=record.journal;
 const weekday=(parseDate(selected).getDay()+6)%7;
 const assigned=routineGroups().find(group=>group.day===weekday);
 const status=(record.trainingDayStatus||assigned)?trainingDayStatus(selected,assigned?.exercises||[]):'Hoy no toca';
 const lastActivity=Object.values(record.trainingAt||{}).filter(Boolean).sort().at(-1);
 const subtitle=[status,dailyTime(record.trainingDayStatusAt||lastActivity)].filter(Boolean).join(' · ');
 const trainingState=status==='Realizado'?'done':status==='No hice ejercicio'||status==='Hoy no toca'?'skipped':'pending';
 return [{done:trainingState!=='pending',html:dailyRow('Entrenamiento',subtitle,trainingState,
   action(assigned?'Empezar':'Rutina','start-training',assigned?selected+'|'+weekday:'',assigned?'daily-cta':'daily-cta secondary'),dailyMore('Entrenamiento','training'),
   ['rest','skipped'].includes(record.trainingDayStatus)?dailyUndo('training'):'')},
   {done:!!journal,html:dailyRow('Cuestionario diario',journal?['Registrado',dailyTime(journal.at)].filter(Boolean).join(' · '):'Pendiente',
     journal?'done':'pending',action(journal?'Ver':'Responder','journal','',journal?'daily-cta secondary':'daily-cta'))}];

}
function trainingDayStatus(date,exercises) {
 const record=day(date),status=record.trainingDayStatus;
 if(status==='rest')return 'Hoy no toca';
 if(status==='skipped')return 'No hice ejercicio';
 if(status==='done')return 'Realizado';
 const completed=exercises.filter(({index})=>record.training?.[index]).length;
 if(exercises.length&&completed===exercises.length)return 'Realizado';
 if(completed||exercises.some(({index})=>record.trainingSets?.[index]?.length))return 'Parcial';
 return 'Pendiente';
}
function trainingDayActions(date) {
 if(!validBodyMeasureDate(date))return '';
 const current=day(date).trainingDayStatus;
 return `<div class="paired-actions">
 ${current==='done'?action('Quitar marca de realizado','training-day-status',date+'|reset'):action('Marcar día realizado','training-day-status',date+'|done')}
 ${current==='skipped'?action('Quitar marca de no realizado','training-day-status',date+'|reset'):action('No hice ejercicio','training-day-status',date+'|skipped')}
 </div>`;
}
function trainingStrip() {
 return `<section class="card routine-picker"><h2>Sesiones de la semana</h2><div class="training-strip">
 ${routineGroups().map(({day,title,exercises},i)=>{
   const date=shift(monday(selected),day);
   return action('Día '+(i+1)+' · '+esc(title)+'<br><small>'+trainingDayStatus(date,exercises)+'</small>','start-training',date+'|'+day,trainingDayFilter===day?'primary':'');
 }).join('')||'<p>Sin sesiones asignadas para esta semana.</p>'}</div></section>`;
}
function dietPlanPage() {
 const today=dateKey(),selectedOption=menuChoice(today);
 const plans=publishedCoachPlans();
 const active=plans.find(item=>item.start<=today&&today<=item.end);
 const published=active||plans.at(-1);
 const menu=published?Object.keys(meals).map((name,i)=>[name,coachPortionText(published['menu'+dietTab+i]||'')]):Object.entries(menuTemplate(dietTab)).map(([name,items])=>[name,describe(items)]);
 return `<section class="card stack"><h1>Plan</h1><h2>Alimentación</h2><div class="training-strip">${['A','B','C','D'].map(key=>action('Opción '+key,'diet-tab',key,dietTab===key?'primary':'')).join('')}</div>
 <div class="row"><strong>${selectedOption?'Menú de hoy · Opción '+esc(selectedOption):'Sin menú elegido para hoy'}</strong>
 ${dietTab!==selectedOption&&(!published||active)&&menu.some(([,value])=>value.trim())?action('Usar opción '+dietTab+' hoy','use-diet-today',dietTab,'primary'):''}</div>
 ${menu.filter(([,value])=>value.trim()).map(([name,value])=>`<details class="plan-guide"><summary>${esc(name)}</summary><p class="assessment-text">${esc(value)}</p></details>`).join('')||'<p>Sin comidas para esta opción.</p>'}
 ${published?.restrictions?`<details class="plan-guide"><summary>Alimentos a evitar o sustituir</summary><p class="assessment-text">${esc(published.restrictions)}</p></details>`:''}
 <details class="plan-guide"><summary>Cómo usar tu dieta</summary><p>Elige una opción y consulta las porciones. Si tu plan indica «cocido», pesa el alimento después de cocinarlo y por separado de los demás ingredientes. En Hoy puedes registrar lo que comiste y adjuntar una foto.</p>${published?.portions?`<p class="assessment-text">${esc(published.portions)}</p>`:''}</details>
 <details class="plan-guide"><summary>Bebidas</summary><p class="assessment-text">${esc(published?.drinks||'Sigue las indicaciones de hidratación de tu coach.')}</p></details>
 <details class="plan-guide"><summary>Notas</summary><p class="assessment-text">${esc(published?.notes||'Sin notas del coach.')}</p></details></section>
 <section class="card stack"><h2>Rutina asignada</h2>${routineGroups(false,state,true).map(({day,title,exercises})=>`<details><summary>${esc(title)}</summary><ul>${exercises.map(({routine})=>`<li>${esc(routine[1])}${routine[8]==='activity'?(routine[9]?' · '+routine[9]+' min':''):' · '+routine[2]+' × '+routine[3]+' · descanso '+restLabel(routine[4])}${techniqueDisclosure(routine[5],routine[1])}</li>`).join('')}</ul>
 ${action('Entrenar este día','start-training',shift(monday(selected),day)+'|'+day,'primary')}</details>`).join('')||'<p>Sin días asignados.</p>'}</section>${weeklyMenuEditor()}${account?.role==='admin'?routinePlanner():''}`;
}
async function loadCompliance(version) {
 const mount=main.querySelector('[data-compliance]');
 if(!mount) return;
 const keys=await photoTransaction('readonly',store=>store.getAllKeys()).catch(()=>[]);
 if(version!==renderVersion)return;
 const {first,last,title}=mount.dataset;
 const dates=Array.from({length:elapsedDays(first,last)+1},(_,index)=>shift(first,index));
 mount.outerHTML=complianceSummary(dates,title,keys);
}


function techniqueDisclosure(raw,name) {
 let url;
 try { url=new URL(raw); } catch { return ''; }
 if(url.protocol!=='https:')return '';
 const path=url.pathname.split('/');
 const youtubeHosts=['youtube.com','www.youtube.com','m.youtube.com','www.youtube-nocookie.com'];
 const id=url.hostname==='youtu.be'?path[1]:youtubeHosts.includes(url.hostname)
   ?(['shorts','embed','live'].includes(path[1])?path[2]:url.searchParams.get('v')):null;
 const embed=/^[a-zA-Z0-9_-]{11}$/.test(id||'')?'https://www.youtube-nocookie.com/embed/'+id+'?playsinline=1':'';
 const media=!embed&&/\.(mp4|webm|ogg)$/i.test(url.pathname)?url.href:'';
 return `<details class="technique"><summary><span class="technique-show">Ver técnica</span><span class="technique-hide">Ocultar técnica</span></summary>
 <div class="technique-frame" data-embed="${esc(embed)}" data-media="${esc(media)}" data-title="${esc(name)}"></div>
 <a href="${esc(url.href)}" target="_blank" rel="noopener noreferrer">Abrir video en su sitio</a></details>`;
}
document.addEventListener('toggle',event=>{
 const details=event.target;
 if(!details.matches?.('details'))return;
 if(!details.open) {
   details.querySelectorAll('.technique-frame').forEach(frame=>frame.replaceChildren());
   return;
 }
 const disclosures=details.matches('.technique')?[details]:[...details.querySelectorAll('.technique[open]')];
 for(const disclosure of disclosures) {
   if(disclosure.closest('details:not([open])'))continue;
   const frame=disclosure.querySelector('.technique-frame');
   if(!frame||frame.firstChild)continue;
   const {embed,media,title}=frame.dataset;
   if(!embed&&!media)continue;
   const player=document.createElement(embed?'iframe':'video');
   player.title='Técnica de '+title;
   if(embed) {
     player.allowFullscreen=true;
     player.allow='fullscreen; encrypted-media; picture-in-picture';
     player.referrerPolicy='strict-origin-when-cross-origin';
   } else {
     player.controls=true;
     player.playsInline=true;
   }
   player.src=embed||media;
   frame.append(player);
 }
},true);
