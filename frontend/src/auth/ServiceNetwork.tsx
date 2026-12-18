import { useEffect,useState } from 'react';
import { Activity, Database, RefreshCw, Server, BrainCircuit, Radio } from 'lucide-react';
import { getServiceStatus, type ServiceStatus } from './client';
export default function ServiceNetwork(){
  const [data,setData]=useState<ServiceStatus>();
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);
  const [refresh,setRefresh]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    let busy=false;
    async function check(){
      if(busy)return;busy=true;setLoading(true);
      try{const result=await getServiceStatus(controller.signal);if(!controller.signal.aborted){setData(result);setError('')}}
      catch{if(!controller.signal.aborted){setError('Backend status unavailable.');setData(undefined)}}
      finally{busy=false;if(!controller.signal.aborted)setLoading(false)}
    }
    void check();const timer=setInterval(check,30000);
    return()=>{clearInterval(timer);controller.abort()}
  },[refresh]);
  const services=[{name:'Frontend',status:'connected',icon:Activity},{name:'REST API',status:data?.backend??'unknown',icon:Server},{name:'SQLite database',status:data?.sqlite??'unknown',icon:Database},{name:'ML forecasting',status:data?.ml??'unknown',icon:BrainCircuit}];
  return <section className="auth-network">
    <div className="auth-network-head"><div><h2>Service connectivity</h2><p>Checks API and ML connectivity every 30 seconds.</p></div><button className="secondary" disabled={loading} onClick={()=>setRefresh(n=>n+1)}><RefreshCw size={16}/> {loading?'Checking…':'Refresh'}</button></div>
    {error&&<p role="alert" className="auth-error">{error}</p>}
    <div className="auth-service-grid">{services.map(({name,status,icon:Icon})=><div className="auth-service" key={name}><Icon size={24}/><strong>{name}</strong><span className={'auth-state '+status}><i/>{status}</span></div>)}</div>
    <div className="auth-network-topology"><Radio size={26}/><div><strong>Simulated station network</strong><p>{data?.stations!=null&&data.online!=null?`${data.online} of ${data.stations} stations operational in the snapshot`:'Station status unknown'}</p></div></div>
    <p>{data?`Checked ${new Date(data.timestamp).toLocaleTimeString()}`:'Awaiting backend response.'} · Connectivity is not a physical IoT link or verified station telemetry.</p>
    {data?.authRequired===false&&<p role="alert">Legacy API mode: server authorization is disabled. Do not expose this mode publicly.</p>}
  </section>;
}
