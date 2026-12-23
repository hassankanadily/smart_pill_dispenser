import {useEffect,useRef,useState} from 'react';
import {CalendarDays,Check,ChevronDown,Clock3,Package,Pill,Plus,Trash2} from 'lucide-react';
import {Button,Dialog,Loading,Notice,PageHeader,Retry} from '../components/UI.jsx';
import {COMPARTMENTS,createForm,formPayload,resizeTimes,validateForm} from '../domain.js';
function Field({label,id,error,children,hint}){return <div className="field"><label htmlFor={id}>{label}</label>{children}{hint&&<small className="hint">{hint}</small>}{error&&<small id={id+'-error'} role="alert" className="field-error">{error}</small>}</div>}
export default function MedicationForm({id,preselect,data,request,navigate,refresh,toast}){
 const edit=Boolean(id),defaultWindow=data?.settings?.defaultWindowMinutes||30,meds=data?.medications||[];
 const used=meds.filter(m=>m._id!==id).map(m=>m.compartment);
 const available=COMPARTMENTS.filter(n=>!used.includes(n));
 const [original,setOriginal]=useState(null),[form,setForm]=useState(()=>createForm(null,available.includes(Number(preselect))?preselect:available.length===1?available[0]:'')),[errors,setErrors]=useState({}),[loading,setLoading]=useState(edit),[loadError,setLoadError]=useState(''),[advanced,setAdvanced]=useState(false),[serverError,setServerError]=useState(''),[pending,setPending]=useState(false),[confirmDelete,setConfirmDelete]=useState(false),[outdated,setOutdated]=useState(false);
 const busyRef=useRef(false),mounted=useRef(true);
 useEffect(()=>()=>{mounted.current=false},[]);
 useEffect(()=>{if(!edit||!original)return;const current=meds.find(m=>m._id===id);if(current&&current.updatedAt&&original.updatedAt&&new Date(current.updatedAt)>new Date(original.updatedAt))setOutdated(true);},[meds,id,edit,original]);
 async function load(){setLoadError('');setLoading(true);setServerError('');try{const m=await request('/api/medications/'+id);if(!mounted.current)return;setOriginal(m);setForm(createForm(m));setOutdated(false);setAdvanced(m.windowMinutes!==defaultWindow);}catch(e){if(mounted.current)setLoadError(e.message)}finally{if(mounted.current)setLoading(false)}}
 useEffect(()=>{if(edit)void load();},[id]);
 const stockCheck=Boolean(edit&&original&&(original.needsReconciliation||Number(form.remaining)!==Number(original.remaining)));
 function update(key,value){
  setForm(prev=>({...prev,[key]:value,...(key==='frequency'?{times:resizeTimes(prev.times,value)}:{}),...(key==='remaining'?{stockVerified:false}:{})}));
  setErrors(prev=>({...prev,[key]:undefined,...(key==='frequency'?{times:undefined}:{})}));if(!outdated)setServerError('');
 }
 function updateTime(i,value){setForm(f=>({...f,times:f.times.map((t,j)=>i===j?value:t)}));setErrors(e=>({...e,times:undefined}));}
 function handleError(e){setServerError(e.message);if(Array.isArray(e.data?.details)){const fields={};for(const d of e.data.details){const key=d.path?.split('.')[0];if(key)fields[key]=d.message;}setErrors(old=>({...old,...fields}));}if(e.status===409)void refresh();}
 async function save(e){
  e.preventDefault();if(busyRef.current||outdated)return;
  const found=validateForm(form,{defaultWindow,occupied:used,editing:edit,requiresStockVerification:stockCheck});setErrors(found);
  if(Object.keys(found).length){if(found.windowMinutes)setAdvanced(true);setTimeout(()=>document.querySelector('[aria-invalid="true"]')?.focus(),20);return;}
  busyRef.current=true;setPending(true);setServerError('');
  try{
   if(edit){
     const latest=await request('/api/medications/'+id);
     if(latest.version!==original.version||latest.remaining!==original.remaining||latest.needsReconciliation!==original.needsReconciliation||latest.updatedAt!==original.updatedAt){setOutdated(true);setServerError('Medication changed while you were editing. Reload the latest values before saving.');return;}
   }
   await request(edit?'/api/medications/'+id:'/api/medications',{method:edit?'PUT':'POST',body:formPayload(form)});
   toast(edit?'Medication updated.':'Medication added.');navigate('/');void refresh();
  }catch(e){handleError(e)}finally{busyRef.current=false;if(mounted.current)setPending(false)}
 }
 async function remove(){
  if(busyRef.current)return;busyRef.current=true;setPending(true);setServerError('');
  try{await request('/api/medications/'+id,{method:'DELETE'});toast('Medication removed.');navigate('/');void refresh();}
  catch(e){setConfirmDelete(false);handleError(e)}finally{busyRef.current=false;if(mounted.current)setPending(false)}
 }
 const inputProps=key=>({id:key,value:form[key],onChange:e=>update(key,e.target.value),'aria-invalid':Boolean(errors[key]),'aria-describedby':errors[key]?key+'-error':undefined});
 return <main className="form-page">
   <PageHeader title={edit?'Edit Medication':'Add Medication'} subtitle={edit?'Update medication and schedule.':'Set up your medication and schedule.'} onBack={()=>navigate('/')}/>
   {loading?<Loading label="Loading medication…"/>:loadError?<Notice tone="error" action={<Retry onClick={load}/>}>{loadError}</Notice>:!edit&&!available.length?<div className="form-section"><h2>All compartments are in use</h2><p className="muted">Remove an existing medication before adding another.</p><Button onClick={()=>navigate('/')}>Back to dashboard</Button></div>:<form onSubmit={save} noValidate className="form-stack">
    {serverError&&<Notice tone="error">{serverError}</Notice>}
    {outdated&&<Notice action={<button className="text-btn" type="button" onClick={load}>Reload medication</button>}>The medication record changed. Reload before saving to avoid overwriting a new pill count.</Notice>}
    {edit&&original?.needsReconciliation&&<Notice>Physically verify the remaining pills before changing this medication.</Notice>}
    <section className="form-section">
     <h2><Pill size={19}/> Medication details</h2>
     <Field id="name" label="Pill name" error={errors.name}><input {...inputProps('name')} placeholder="Enter pill name" maxLength="100" autoComplete="off" /></Field>
     <Field id="remaining" label={edit?'Remaining number of pills':'Total number of pills'} error={errors.remaining}><input {...inputProps('remaining')} type="number" step="1" min={edit?0:1} max="100000" inputMode="numeric" placeholder="e.g. 30"/></Field>
     <div className="field-grid"><Field id="frequency" label="Times per day" error={errors.frequency}><input {...inputProps('frequency')} type="number" step="1" min="1" max="24" inputMode="numeric"/></Field><Field id="dose" label="Pills per dose" error={errors.dose}><input {...inputProps('dose')} type="number" step="1" min="1" max="1000" inputMode="numeric"/></Field></div>
     {stockCheck&&<div className="stock-verify"><label className="checkline"><input type="checkbox" checked={form.stockVerified} aria-invalid={Boolean(errors.stockVerified)} onChange={e=>update('stockVerified',e.target.checked)}/>I physically counted the remaining pills and verified this number.</label>{errors.stockVerified&&<small role="alert" className="field-error">{errors.stockVerified}</small>}</div>}
    </section>
    <section className="form-section">
     <h2><Clock3 size={19}/> Daily schedule</h2>
     <p className="hint">Enter one time for each dose. Time zone: {data?.settings?.timezone||'Africa/Cairo'}.</p>
     {form.times.map((t,i)=><div key={i} className="time-row"><label htmlFor={'time-'+i}>Dose {i+1}</label><input id={'time-'+i} type="time" value={t} onChange={e=>updateTime(i,e.target.value)} aria-invalid={Boolean(errors.times)} aria-describedby={errors.times?'times-error':undefined}/></div>)}
     {errors.times&&<small className="field-error" id="times-error" role="alert">{errors.times}</small>}
    </section>
    <section className="form-section">
      <h2><Package size={19}/> Compartment</h2>
      <div className="compartment-grid" role="radiogroup" aria-label="Compartment">{COMPARTMENTS.map(n=>{
       const occupied=used.includes(n),selected=Number(form.compartment)===n;
       return <label key={n} className={'compartment-option'+(occupied?' occupied':'')+(selected?' selected':'')}><input type="radio" name="compartment" value={n} checked={selected} disabled={occupied} aria-invalid={Boolean(errors.compartment)} onChange={()=>update('compartment',String(n))}/><Package size={22}/><strong>{n}</strong><span>{occupied?'In use':selected?'Selected':'Available'}</span></label>
      })}</div>
      {errors.compartment&&<small className="field-error" role="alert">{errors.compartment}</small>}
      <p className="hint">{edit&&Number(form.compartment)!==original?.compartment?'Do not move the physical medication until the old assignment has been safely cleared and the configuration is confirmed.':'Use the matching physical compartment.'}</p>
    </section>
    <section className="form-section advanced">
     <button type="button" className="advanced-toggle" aria-expanded={advanced} onClick={()=>setAdvanced(x=>!x)}><span><CalendarDays size={19}/> Advanced settings</span><ChevronDown size={19} className={advanced?'rotate':''}/></button>
     {advanced&&<Field id="windowMinutes" label="Dispensing window (minutes)" error={errors.windowMinutes} hint={'Optional. Leave blank to use the configured '+defaultWindow+'-minute default. Verify the medication-specific timing instructions.'}><input {...inputProps('windowMinutes')} type="number" min="1" max="720" step="1" placeholder={'Default: '+defaultWindow+' minutes'} inputMode="numeric"/></Field>}
    </section>
    <div className="form-actions">
     <Button type="submit" busy={pending} disabled={outdated}>{edit?<Check size={20}/>:<Plus size={20}/>} {edit?'Save Changes':'Add Medication'}</Button>
     <Button kind="secondary" disabled={pending} onClick={()=>navigate('/')}>Cancel</Button>
     {edit&&<button className="danger-link" type="button" disabled={pending} onClick={()=>setConfirmDelete(true)}><Trash2 size={18}/> Delete Medication</button>}
    </div>
   </form>}
   {confirmDelete&&<Dialog title="Delete medication?" busy={pending} onClose={()=>setConfirmDelete(false)}><p className="muted">{original?.name} and its future schedule will be removed. Dispensing history remains. Pending doses may require cancellation confirmation first.</p><Notice>Wait for confirmation before removing the contents of the physical compartment.</Notice><div className="dialog-actions"><Button kind="secondary" disabled={pending} onClick={()=>setConfirmDelete(false)}>Cancel</Button><Button kind="danger" busy={pending} onClick={remove}>Delete</Button></div></Dialog>}
 </main>
}
