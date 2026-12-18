import { useEffect, useRef, useState } from 'react';
import { runUnifiedReview, type UnifiedRequest, type UnifiedResult } from './client';

export const localities=[{id:'S01',name:'Connaught Place',lat:28.6328,lon:77.2197},
    {id:'S02',name:'Karol Bagh',lat:28.6519,lon:77.1909}];
export type ReviewConfig={
    charged:number[]; trials:number; budget:number; origin:string; destination:string;
    scenario:'none'|'demand-surge'|'station-outage'; target:string;
};
export const defaultConfig:ReviewConfig={charged:[8,2],trials:3,budget:3,origin:'S01',destination:'S02',scenario:'none',target:'S02'};
export const localityLabel=(id:string|null|undefined)=>id?localities.find(s=>s.id===id)?.name??id:'None';
const integer=(n:number,min:number,max:number)=>Number.isInteger(n)&&n>=min&&n<=max;
export function validConfig(c:ReviewConfig) {
    const has=(id:string)=>localities.some(s=>s.id===id);
    return c.charged.length===localities.length&&c.charged.every(n=>integer(n,0,10))&&
        integer(c.trials,1,10)&&integer(c.budget,0,20)&&has(c.origin)&&
        (!c.destination||has(c.destination))&&['none','demand-surge','station-outage'].includes(c.scenario)&&has(c.target);
}
export function buildReviewRequest(c:ReviewConfig):UnifiedRequest {
    if(!validConfig(c))throw new Error('Check the review configuration.');
    const point=localities.find(s=>s.id===c.origin)!;
    const disruptions:UnifiedRequest['disruptions']=c.scenario==='none'?[]:[{
        type:c.scenario,stationId:c.target,startMinute:0,endMinute:30,
        ...(c.scenario==='demand-surge'?{factor:2}:{})
    }];
    return {minutes:120,seed:42,trials:c.trials,maxTransfers:c.budget,queueThreshold:2,
        stations:localities.map((s,i)=>({id:s.id,charged:c.charged[i],depleted:10-c.charged[i]})),
        disruptions,routing:{origin:{lat:point.lat,lon:point.lon},radiusKm:20,maxQueueMinutes:30,currentStationId:c.destination||null}};
}

/** Store one review for the authenticated workspace, not per tab or in browser storage. */
export function useUnifiedReview() {
    const [config,setConfig]=useState<ReviewConfig>(()=>({...defaultConfig,charged:[...defaultConfig.charged]}));
    const [result,setResult]=useState<UnifiedResult|null>(null);
    const [busy,setBusy]=useState(false);
    const [error,setError]=useState('');
    const pending=useRef<AbortController|null>(null);
    useEffect(()=>()=>{pending.current?.abort();pending.current=null;},[]);
    function update(patch:Partial<ReviewConfig>) {
        if(pending.current)return;
        setConfig(current=>({...current,...patch}));
        setResult(null);setError('');
    }
    async function run() {
        if(pending.current||!validConfig(config))return;
        const controller=new AbortController();pending.current=controller;setBusy(true);setResult(null);setError('');
        try {
            const response=await runUnifiedReview(buildReviewRequest(config),controller.signal);
            if(!controller.signal.aborted)setResult(response);
        }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Unified review failed');}
        finally{if(!controller.signal.aborted){pending.current=null;setBusy(false);}}
    }
    return {config,result,busy,error,update,run,valid:validConfig(config)};
}
export type ReviewController=ReturnType<typeof useUnifiedReview>;
