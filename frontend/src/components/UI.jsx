import {useEffect,useRef} from 'react';
import {ArrowLeft,Archive,AlertCircle,CheckCircle2,X,RefreshCw,LoaderCircle} from 'lucide-react';
export function Brand({large=false}){return <div className={'brand'+(large?' large':'')}><div className="brand-mark"><Archive aria-hidden="true" size={large?29:23}/></div><div><h1>Smart Pill Dispenser</h1><span>Medication dashboard</span></div></div>}
export function PageHeader({title,subtitle,onBack}){return <header className="page-header"><button className="icon-btn back" aria-label="Back to dashboard" onClick={onBack}><ArrowLeft size={21}/></button><div><h1>{title}</h1>{subtitle&&<p>{subtitle}</p>}</div></header>}
export function Notice({children,tone='warning',action}){return <div className={'notice '+tone} role={tone==='error'?'alert':'status'}><span className="notice-icon">{tone==='success'?<CheckCircle2 size={19}/>:<AlertCircle size={19}/>}</span><div className="notice-content">{children}{action}</div></div>}
export function Loading({label='Loading…'}){return <div className="loading" role="status"><LoaderCircle className="spin" size={23}/><span>{label}</span></div>}
export function Retry({onClick}){return <button className="text-btn" onClick={onClick}><RefreshCw size={15}/> Retry</button>}
export function Dialog({title,onClose,children,className='',busy=false}){
 const ref=useRef(null);
 useEffect(()=>{const d=ref.current;d.showModal();return ()=>{if(d.open)d.close()}},[]);
 return <dialog className={'dialog '+className} ref={ref} onCancel={e=>{e.preventDefault();if(!busy)onClose()}} onClick={e=>{if(e.target===e.currentTarget&&!busy)onClose()}} aria-labelledby="dialog-title">
  <div className="dialog-body"><div className="dialog-heading"><h2 id="dialog-title">{title}</h2><button className="icon-btn" aria-label="Close" disabled={busy} onClick={onClose}><X size={21}/></button></div>{children}</div>
 </dialog>;
}
export function Button({children,kind='primary',className='',busy=false,disabled=false,type='button',...props}){return <button className={'btn '+kind+' '+className} disabled={disabled||busy} type={type} {...props}>{busy&&<LoaderCircle size={18} className="spin"/>}{children}</button>}
