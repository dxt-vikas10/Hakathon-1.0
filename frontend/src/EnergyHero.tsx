import { useRef, useState } from 'react';
import { ArrowRight, Layers3, Sparkles } from 'lucide-react';
import './energy-hero.css';

type Props = {
  stations: number;
  charged: number;
  onNetwork: () => void;
  onReview: () => void;
};

/** Original, resolution-independent isometric battery sculpture. */
function BatterySculpture() {
  return <svg className="energy-sculpture" viewBox="0 0 540 380" aria-hidden="true">
    <defs>
      <linearGradient id="eh-top" x1="0" y1="0" x2="1" y2="1">
        <stop stopColor="#d9d0ff"/><stop offset=".25" stopColor="#9279ff"/>
        <stop offset=".58" stopColor="#5130bd"/><stop offset="1" stopColor="#b69cff"/>
      </linearGradient>
      <linearGradient id="eh-left" x1="0" y1="0" x2="1" y2="1">
        <stop stopColor="#5d48ad"/><stop offset=".45" stopColor="#241947"/><stop offset="1" stopColor="#5948a3"/>
      </linearGradient>
      <linearGradient id="eh-right" x1="0" y1="0" x2="1" y2=".3">
        <stop stopColor="#211636"/><stop offset=".55" stopColor="#473080"/><stop offset=".85" stopColor="#8766ea"/><stop offset="1" stopColor="#3b276b"/>
      </linearGradient>
      <radialGradient id="eh-halo">
        <stop stopColor="#9775ff" stopOpacity=".45"/><stop offset="1" stopColor="#744bff" stopOpacity="0"/>
      </radialGradient>
      <linearGradient id="eh-line"><stop stopColor="#9d83ff" stopOpacity="0"/><stop offset=".5" stopColor="#b59bff"/><stop offset="1" stopColor="#9d83ff" stopOpacity="0"/></linearGradient>
      <filter id="eh-blur"><feGaussianBlur stdDeviation="7"/></filter>
    </defs>
    <ellipse cx="280" cy="215" rx="255" ry="160" fill="url(#eh-halo)"/>
    <g className="energy-orbits" fill="none">
      <ellipse cx="275" cy="281" rx="217" ry="63" stroke="#9175ff" strokeOpacity=".4" transform="rotate(-12 275 281)"/>
      <ellipse cx="275" cy="281" rx="188" ry="53" stroke="#9175ff" strokeOpacity=".6" strokeDasharray="3 8" transform="rotate(-12 275 281)"/>
      <ellipse cx="275" cy="281" rx="155" ry="42" stroke="#b8a4ff" strokeOpacity=".45" transform="rotate(-12 275 281)"/>
    </g>
    <ellipse cx="277" cy="278" rx="122" ry="26" fill="#825aff" opacity=".35" filter="url(#eh-blur)"/>
    <g className="energy-float">
      {[5,4,3,2,1,0].map(i => <g key={i} transform={`translate(0 ${i*17})`}>
        <path d="M94 153 L291 225 L291 240 L94 168 Q87 165 87 157 Z" fill="url(#eh-left)" stroke="#8d74e2" strokeWidth=".8"/>
        <path d="M291 225 L438 144 L438 158 Q438 163 431 167 L300 239 Q295 242 291 240 Z" fill="url(#eh-right)" stroke="#a58bf8" strokeWidth=".8"/>
        <path d="M99 166 L288 235 L430 157" fill="none" stroke={i===0?'#d6c8ff':'#997cff'} strokeWidth="1.4" opacity=".8"/>
      </g>)}
      <g transform="matrix(1 .36 -1 .56 235 76)">
        <rect x="0" y="0" width="200" height="148" rx="12" fill="url(#eh-top)" stroke="#e0d6ff" strokeWidth="2"/>
        <rect x="9" y="9" width="182" height="130" rx="9" fill="none" stroke="#ded2ff" strokeOpacity=".48"/>
        {[22,32,42,106,116,126].map(y=><path key={y} d={`M20 ${y} H55 M145 ${y} H180`} stroke="#e4dbff" strokeOpacity=".35" strokeWidth="2"/>)}
        <path d="M110 27 L75 82 H99 L90 121 L130 63 H105 Z" fill="#f4eeff" stroke="#fff" strokeWidth="1.5"/>
      </g>
    </g>
    <g fill="#c9b8ff"><circle cx="76" cy="265" r="3"/><circle cx="467" cy="238" r="3"/><circle cx="405" cy="76" r="2"/></g>
    <path d="M31 211 H81 M455 105 H507" stroke="url(#eh-line)" strokeWidth="1.5"/>
  </svg>;
}

export default function EnergyHero({ stations, charged, onNetwork, onReview }: Props) {
  const art = useRef<HTMLDivElement>(null);
  const [still, setStill] = useState(false);
  return <section className={`energy-hero ${still?'is-still':''}`} aria-label="SwapNexus network overview">
    <div className="energy-copy">
      <div className="energy-kicker"><span/> SWAPNEXUS / NETWORK INTELLIGENCE</div>
      <h2>Energy in<br/><em>motion.</em></h2>
      <p>Explore the intelligence behind a connected battery-swapping network.</p>
      <div className="energy-actions">
        <button type="button" onClick={onNetwork}>Explore network <ArrowRight size={17}/></button>
        <button type="button" onClick={onReview}><Layers3 size={16}/> Intelligence review</button>
      </div>
    </div>
    <div className="energy-visual" ref={art}
      onPointerMove={e=>{
        if(still || e.pointerType==='touch' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        const r=e.currentTarget.getBoundingClientRect();
        art.current?.style.setProperty('--tilt-x',`${((e.clientY-r.top)/r.height-.5)*-10}deg`);
        art.current?.style.setProperty('--tilt-y',`${((e.clientX-r.left)/r.width-.5)*14}deg`);
      }}
      onPointerLeave={()=>{art.current?.style.setProperty('--tilt-x','0deg');art.current?.style.setProperty('--tilt-y','0deg')}}>
      <div className="energy-art-inner"><BatterySculpture/></div>
      <div className="energy-readout"><Sparkles size={14}/><span>{stations} stations <b>·</b> {charged} charged</span></div>
    </div>
    <button className="energy-motion" type="button" onClick={()=>setStill(v=>!v)} aria-pressed={still}>{still?'Resume motion':'Pause motion'}</button>
  </section>;
}
