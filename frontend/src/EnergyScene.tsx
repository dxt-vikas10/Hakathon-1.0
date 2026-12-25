import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

type Props = { paused: boolean; fallback: React.ReactNode };

/** Procedural, locally rendered battery-swap array. No external models or textures. */
export default function EnergyScene({ paused, fallback }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const pauseRef = useRef(paused);
  const [failed, setFailed] = useState(false);
  useEffect(()=>{ pauseRef.current=paused; },[paused]);

  useEffect(()=>{
    const el=host.current;
    if(!el) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer=new THREE.WebGLRenderer({alpha:true,antialias:true,powerPreference:'low-power'});
    } catch {
      setFailed(true);
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.75));
    renderer.outputColorSpace=THREE.SRGBColorSpace;
    renderer.toneMapping=THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure=1.55;
    el.appendChild(renderer.domElement);
    renderer.domElement.setAttribute('role','img');
    renderer.domElement.setAttribute('aria-label','Animated 3D battery swapping station. Drag to rotate.');
    const scene=new THREE.Scene();
    const camera=new THREE.PerspectiveCamera(34,1,.1,80);
    camera.position.set(5,4.2,6.5);
    camera.lookAt(0,.8,0);
    const rig=new THREE.Group();
    scene.add(rig);
    const metal=new THREE.MeshStandardMaterial({color:0x28213f,metalness:.78,roughness:.27});
    const edge=new THREE.MeshStandardMaterial({color:0x8872da,metalness:.72,roughness:.22});
    const dark=new THREE.MeshStandardMaterial({color:0x16152d,metalness:.55,roughness:.32});
    const violet=new THREE.MeshStandardMaterial({color:0xab8cff,emissive:0x633bfa,emissiveIntensity:2.1,metalness:.35,roughness:.25});
    const mint=new THREE.MeshStandardMaterial({color:0x85f6d4,emissive:0x19b78c,emissiveIntensity:1.7});
    const glass=new THREE.MeshStandardMaterial({color:0x5237a0,emissive:0x26105c,emissiveIntensity:.6,metalness:.65,roughness:.18});
    const add=(geometry:THREE.BufferGeometry,material:THREE.Material,parent:THREE.Object3D,x=0,y=0,z=0)=>{
      const mesh=new THREE.Mesh(geometry,material);
      mesh.position.set(x,y,z);parent.add(mesh);return mesh;
    };
    const box=(w:number,h:number,d:number,r:number,mat:THREE.Material,parent:THREE.Object3D,x=0,y=0,z=0)=>
      add(new RoundedBoxGeometry(w,h,d,3,r),mat,parent,x,y,z);
    // Layered octagonal dock and inset luminous rails.
    add(new THREE.CylinderGeometry(2.12,2.22,.23,8),metal,rig,0,-.12,0);
    add(new THREE.CylinderGeometry(2.08,2.08,.035,8),violet,rig,0,.012,0);
    add(new THREE.CylinderGeometry(2.02,2.02,.10,8),dark,rig,0,.075,0);
    const ring=(radius:number,tube:number,mat:THREE.Material,y:number,parent:THREE.Object3D,arc=Math.PI*2)=>{
      const m=add(new THREE.TorusGeometry(radius,tube,8,100,arc),mat,parent,0,y,0);
      m.rotation.x=Math.PI/2;return m;
    };
    ring(1.79,.016,edge,.14,rig);
    ring(1.65,.009,violet,.145,rig);
    for(let i=0;i<32;i++){
      const a=i*Math.PI*2/32;
      const marker=box(.035,.012,.12,.006,i%4===0?mint:edge,rig,Math.sin(a)*1.89,.14,Math.cos(a)*1.89);
      marker.rotation.y=a;
    }
    const cells:THREE.Group[]=[];
    for(let i=0;i<3;i++){
      const x=(i-1)*.94;
      box(.81,.12,1.16,.09,metal,rig,x,.20,0);
      box(.71,.025,1.02,.07,violet,rig,x,.267,0);
      const cell=new THREE.Group();cell.position.set(x,.29,0);rig.add(cell);cells.push(cell);
      box(.67,1.34,.87,.12,edge,cell,0,.68,0);
      box(.62,1.24,.84,.11,metal,cell,0,.69,0);
      box(.45,.89,.025,.04,glass,cell,0,.72,.429);
      for(let j=0;j<5;j++){
        box(.31,.055,.027,.018,j===4?mint:violet,cell,0,.40+j*.14,.447);
      }
      box(.44,.055,.57,.06,dark,cell,0,1.375,0);
      box(.25,.035,.14,.025,mint,cell,0,1.411,.10);
      for(const side of [-1,1]){
        box(.035,.88,.055,.014,violet,cell,side*.326,.72,.24);
      }
    }
    // Two segmented rings orbit the dock at different depths.
    const orbit=new THREE.Group();rig.add(orbit);
    for(let i=0;i<6;i++){
      const seg=ring(2.50,.012,i%3===0?mint:violet,-.18,orbit,Math.PI/3*.67);
      seg.rotation.z=i*Math.PI/3;
    }
    const upper=new THREE.Group();rig.add(upper);
    const upperRing=ring(1.37,.009,edge,1.99,upper,Math.PI*1.55);
    upperRing.rotation.z=.5;
    const sparks:THREE.Mesh[]=[];
    const sparkGeo=new THREE.SphereGeometry(.032,8,8);
    for(let i=0;i<12;i++) sparks.push(add(sparkGeo,i%3===0?mint:violet,rig));
    scene.add(new THREE.AmbientLight(0xb9a5ff,1.5));
    const key=new THREE.DirectionalLight(0xf1e9ff,3.1);key.position.set(3,6,4);scene.add(key);
    const rim=new THREE.PointLight(0x7954ff,28,12);rim.position.set(-3,2,-2);scene.add(rim);
    const accent=new THREE.PointLight(0x4af3c1,12,9);accent.position.set(1,2,-3);scene.add(accent);
    let visible=true,dirty=true,dragging=false,lastX=0,lastY=0,angle=0,pitch=0,elapsed=0,last=0,frame=0;
    const reduce=window.matchMedia('(prefers-reduced-motion: reduce)');
    const resize=()=>{
      const w=el.clientWidth,h=el.clientHeight;
      if(!w||!h) return;
      renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();dirty=true;
    };
    const observer=new ResizeObserver(resize);observer.observe(el);resize();
    const intersection=new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;dirty=true;});
    intersection.observe(el);
    const down=(e:PointerEvent)=>{dragging=true;lastX=e.clientX;lastY=e.clientY;renderer.domElement.setPointerCapture(e.pointerId);};
    const move=(e:PointerEvent)=>{
      if(!dragging)return;
      angle+=(e.clientX-lastX)*.012;
      pitch=THREE.MathUtils.clamp(pitch+(e.clientY-lastY)*.006,-.35,.35);
      lastX=e.clientX;lastY=e.clientY;dirty=true;
    };
    const up=()=>{dragging=false;};
    renderer.domElement.addEventListener('pointerdown',down);
    renderer.domElement.addEventListener('pointermove',move);
    renderer.domElement.addEventListener('pointerup',up);
    renderer.domElement.addEventListener('pointercancel',up);
    const draw=(now:number)=>{
      const dt=last?Math.min((now-last)/1000,.05):0;last=now;
      const animate=visible&&!document.hidden&&!pauseRef.current&&!reduce.matches;
      if(animate){
        elapsed+=dt;
        orbit.rotation.y=elapsed*.3;
        upper.rotation.y=-elapsed*.22;
        cells[1].position.y=.29+.09+Math.sin(elapsed*1.8)*.075;
        sparks.forEach((s,i)=>{
          const a=elapsed*(.35+(i%3)*.12)+i*Math.PI*2/12;
          const radius=2.25+(i%3)*.13;
          s.position.set(Math.cos(a)*radius,.15+(i%4)*.42+Math.sin(a*2)*.16,Math.sin(a)*radius);
        });
      }
      if(visible&&(animate||dirty)){
        rig.rotation.y=angle+Math.sin(elapsed*.35)*.08;
        rig.rotation.x=pitch;
        renderer.render(scene,camera);dirty=false;
      }
      frame=requestAnimationFrame(draw);
    };
    frame=requestAnimationFrame(draw);
    return()=>{
      cancelAnimationFrame(frame);observer.disconnect();intersection.disconnect();
      renderer.domElement.removeEventListener('pointerdown',down);
      renderer.domElement.removeEventListener('pointermove',move);
      renderer.domElement.removeEventListener('pointerup',up);
      renderer.domElement.removeEventListener('pointercancel',up);
      const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>();
      scene.traverse(obj=>{if(obj instanceof THREE.Mesh){geometries.add(obj.geometry);(Array.isArray(obj.material)?obj.material:[obj.material]).forEach(m=>materials.add(m));}});
      geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());
      renderer.dispose();renderer.domElement.remove();
    };
  },[]);

  if(failed) return <>{fallback}</>;
  return <div className="webgl-stage" ref={host}/>;
}
