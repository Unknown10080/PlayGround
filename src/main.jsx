import React, {useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import * as THREE from 'three';
import * as ort from 'onnxruntime-web';
import {MapPin,Car,Footprints,Volume2,Settings,ChevronUp,ChevronDown,ChevronLeft,ChevronRight} from 'lucide-react';
import './style.css';

function App(){
 const host=useRef(null), [started,setStarted]=useState(false), [speed,setSpeed]=useState(0), [objective,setObjective]=useState('Reach the Eden Roundabout');
 const data=useRef({keys:{},pos:new THREE.Vector3(0,0,38),angle:0,driving:false,mission:0});
 useEffect(()=>{
  if(!started)return;
  const el=host.current;
  const scene=new THREE.Scene(); scene.background=new THREE.Color('#91b8d1'); scene.fog=new THREE.Fog('#91b8d1',85,260);
  const camera=new THREE.PerspectiveCamera(60,el.clientWidth/el.clientHeight,.1,500);
  const renderer=new THREE.WebGLRenderer({antialias:false,powerPreference:'high-performance'}); const isPhone=matchMedia('(pointer:coarse)').matches; const renderScale=isPhone?0.72:0.82; renderer.setSize(el.clientWidth*renderScale,el.clientHeight*renderScale,false); renderer.domElement.style.width='100%';renderer.domElement.style.height='100%'; renderer.domElement.style.imageRendering='auto'; renderer.setPixelRatio(1); renderer.shadowMap.enabled=true; renderer.shadowMap.type=THREE.PCFSoftShadowMap; el.appendChild(renderer.domElement);
  scene.add(new THREE.HemisphereLight('#dceeff','#60704a',2));
  const sun=new THREE.DirectionalLight('#fff4d6',2.8); sun.position.set(-60,90,30); sun.castShadow=true; sun.shadow.mapSize.set(2048,2048); sun.shadow.camera.left=-120;sun.shadow.camera.right=120;sun.shadow.camera.top=120;sun.shadow.camera.bottom=-120; scene.add(sun);
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  renderer.toneMapping=THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.12;
  renderer.shadowMap.autoUpdate=true;
  scene.background=new THREE.Color('#87add0');

  // FSR-style quality scaling: render below native resolution, then perform
  // edge-aware Lanczos-like resampling and contrast-adaptive sharpening.
  const fsrVertex=`varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}`;
  const fsrFragment=`
   uniform sampler2D tDiffuse;uniform vec2 uTexel;uniform float uSharpness;
   varying vec2 vUv;
   void main(){
    vec4 c=texture2D(tDiffuse,vUv);
    vec3 e0=texture2D(tDiffuse,vUv+vec2(-uTexel.x,0.0)).rgb;
    vec3 e1=texture2D(tDiffuse,vUv+vec2(uTexel.x,0.0)).rgb;
    vec3 e2=texture2D(tDiffuse,vUv+vec2(0.0,-uTexel.y)).rgb;
    vec3 e3=texture2D(tDiffuse,vUv+vec2(0.0,uTexel.y)).rgb;
    vec3 high=max(max(e0,e1),max(e2,e3));
    vec3 low=min(min(e0,e1),min(e2,e3));
    vec3 sharpen=(c.rgb*5.0-(e0+e1+e2+e3))*0.25;
    vec3 w=clamp((high-low)/(high+low+0.001)*uSharpness,0.0,0.42);
    gl_FragColor=vec4(clamp(c.rgb+sharpen*w,0.0,1.0),c.a);
   }`;
  const fsrTarget=new THREE.WebGLRenderTarget(el.clientWidth,el.clientHeight,{minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,format:THREE.RGBAFormat});
  const fsrScene=new THREE.Scene();const fsrCamera=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
  const fsrMaterial=new THREE.ShaderMaterial({uniforms:{tDiffuse:{value:fsrTarget.texture},uTexel:{value:new THREE.Vector2(1/el.clientWidth,1/el.clientHeight)},uSharpness:{value:isPhone?0.28:0.38}},vertexShader:fsrVertex,fragmentShader:fsrFragment});
  const fsrQuad=new THREE.Mesh(new THREE.PlaneGeometry(2,2),fsrMaterial);fsrScene.add(fsrQuad);

  function canvasTexture(draw,size=256){
   const c=document.createElement('canvas');c.width=c.height=size;const x=c.getContext('2d');draw(x,size);const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.colorSpace=THREE.SRGBColorSpace;return t;
  }
  let aiSession=null;
  async function initAiTextures(){
   try{
    ort.env.wasm.wasmPaths='/models/';
    aiSession=await ort.InferenceSession.create('/models/2xAoMR_mosr.onnx',{executionProviders:['wasm'],graphOptimizationLevel:'all'});
    console.log('AI texture upscaler ready');
   }catch(error){console.warn('AI texture upscaler unavailable:',error)}
  }
  async function upscaleTexture(texture){
   if(!aiSession)return texture;
   const inputCanvas=document.createElement('canvas');inputCanvas.width=inputCanvas.height=256;
   const inputContext=inputCanvas.getContext('2d',{willReadFrequently:true});
   inputContext.drawImage(texture.image,0,0,256,256);
   const pixels=inputContext.getImageData(0,0,256,256).data;
   const input=new Float32Array(3*256*256);
   for(let i=0;i<256*256;i++){input[i]=pixels[i*4]/255;input[256*256+i]=pixels[i*4+1]/255;input[2*256*256+i]=pixels[i*4+2]/255}
   const tensor=new ort.Tensor('float32',input,[1,3,256,256]);
   const result=await aiSession.run({[aiSession.inputNames[0]]:tensor});
   const output=result[aiSession.outputNames[0]].data;
   const outputCanvas=document.createElement('canvas');outputCanvas.width=outputCanvas.height=512;
   const outputContext=outputCanvas.getContext('2d');const image=outputContext.createImageData(512,512);
   for(let i=0;i<512*512;i++){const offset=i*4;image.data[offset]=output[i]*255;image.data[offset+1]=output[512*512+i]*255;image.data[offset+2]=output[2*512*512+i]*255;image.data[offset+3]=255}
   outputContext.putImageData(image,0,0);
   const enhanced=new THREE.CanvasTexture(outputCanvas);enhanced.wrapS=enhanced.wrapT=THREE.RepeatWrapping;enhanced.colorSpace=THREE.SRGBColorSpace;enhanced.repeat.copy(texture.repeat);enhanced.anisotropy=renderer.capabilities.getMaxAnisotropy();enhanced.needsUpdate=true;return enhanced;
  }
  const grassTex=canvasTexture((x,s)=>{x.fillStyle='#648d4f';x.fillRect(0,0,s,s);for(let i=0;i<650;i++){const g=65+Math.random()*55;x.fillStyle=`rgb(${g*.65},${g*1.25},${g*.55})`;x.fillRect(Math.random()*s,Math.random()*s,1+Math.random()*2,2+Math.random()*3)}});
  grassTex.repeat.set(24,24);
  const asphaltTex=canvasTexture((x,s)=>{x.fillStyle='#35393a';x.fillRect(0,0,s,s);for(let i=0;i<1700;i++){const v=48+Math.random()*45;x.fillStyle=`rgb(${v},${v},${v})`;x.fillRect(Math.random()*s,Math.random()*s,1,1)}});
  asphaltTex.repeat.set(18,18);
  const brickTex=canvasTexture((x,s)=>{x.fillStyle='#b9ab99';x.fillRect(0,0,s,s);for(let y=0;y<s;y+=32){for(let xx=((y/32)%2)*24;xx<s;xx+=48){x.fillStyle=['#c6b7a3','#b6a692','#d2c6b5'][Math.floor(Math.random()*3)];x.fillRect(xx+1,y+1,46,30)}}});brickTex.wrapS=brickTex.wrapT=THREE.RepeatWrapping;
  const mat=(c,r=.7,texture=null)=>new THREE.MeshStandardMaterial({color:c,roughness:r,metalness:r<.25?.25:0,map:texture});
  const ground=new THREE.Mesh(new THREE.PlaneGeometry(260,260),mat('#75a34d',1,grassTex)); ground.rotation.x=-Math.PI/2; ground.receiveShadow=true; scene.add(ground);
  // roads in a British town grid
  function road(x,z,w,d){const r=new THREE.Mesh(new THREE.BoxGeometry(w,.035,d),mat('#34383a',.92,asphaltTex));r.receiveShadow=true;r.position.set(x,.02,z);scene.add(r); if(w>d){for(let i=-d/2+3;i<d/2;i+=5){const l=new THREE.Mesh(new THREE.BoxGeometry(w*.035,.04,.65),mat('#e0d79f',.6));l.position.set(x,.07,z+i);scene.add(l)}} else {for(let i=-w/2+3;i<w/2;i+=5){const l=new THREE.Mesh(new THREE.BoxGeometry(.65,.04,d*.035),mat('#e0d79f',.6));l.position.set(x+i,.07,z);scene.add(l)}}}
  road(0,0,14,260); road(0,0,260,14); road(-55,0,12,220); road(55,0,12,220); road(0,-55,220,12); road(0,55,220,12);
  // buildings and landmarks
  const colors=['#d8b6a0','#d3d0bd','#8fa3a6','#c1a77c','#9d9d91','#b58f78'];
  function building(x,z,w,d,h,color=colors[(x+z+500)%colors.length|0],sign=''){
   const b=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat(color,.82,brickTex));b.position.set(x,h/2,z);b.castShadow=b.receiveShadow=true;scene.add(b);
   const roof=new THREE.Mesh(new THREE.BoxGeometry(w+.7,.45,d+.7),mat('#6d6a62'));roof.position.set(x,h+.22,z);roof.castShadow=true;scene.add(roof);
   for(let yy=3;yy<h-1;yy+=4)for(let xx=-w/2+2;xx<w/2-1;xx+=3.5){const win=new THREE.Mesh(new THREE.BoxGeometry(1.6,1.8,.08),mat('#9ec1c9',.15));win.position.set(x+xx,yy,z+d/2+.05);scene.add(win)}
   if(sign){const s=new THREE.Mesh(new THREE.BoxGeometry(Math.min(w-2,7),1.4,.12),mat('#e8b52d'));s.position.set(x,h*.55,z+d/2+.08);scene.add(s)}
  }
  [-28,-18,18,28].forEach(x=>{building(x,-28,7,8,10,undefined,'EDEN');building(x,28,7,8,10);building(x,-75,7,9,13);building(x,75,7,9,13)});
  [-28,-18,18,28].forEach(z=>{building(-28,z,8,7,10);building(28,z,8,7,10);building(-75,z,9,7,14);building(75,z,9,7,12)});
  // Eden-style landmark
  building(-2,-98,38,20,18,'#aeb8b2','EDEN SHOPPING');
  // church / civic tower
  const church=new THREE.Mesh(new THREE.BoxGeometry(12,18,12),mat('#bbb48e'));church.position.set(-58,9,-58);church.castShadow=true;scene.add(church);
  const spire=new THREE.Mesh(new THREE.ConeGeometry(7,14,4),mat('#4f5555'));spire.position.set(-58,25,-58);spire.rotation.y=Math.PI/4;spire.castShadow=true;scene.add(spire);
  // trees
  function tree(x,z){const trunk=new THREE.Mesh(new THREE.CylinderGeometry(.32,.48,3.2,12),mat('#67442e',1));trunk.position.set(x,1.6,z);trunk.castShadow=true;scene.add(trunk);const crown=new THREE.Mesh(new THREE.IcosahedronGeometry(2.55,2),mat('#477d45',.95));crown.position.set(x,4.15,z);crown.scale.set(.9,1.15,.9);crown.castShadow=true;scene.add(crown);const shade=new THREE.Mesh(new THREE.IcosahedronGeometry(1.55,2),mat('#5b934f',1));shade.position.set(x-.8,4.7,z-.35);shade.castShadow=true;scene.add(shade)}
  for(let i=0;i<70;i++){let x=((i*47)%230)-115,z=((i*73)%230)-115;if(Math.abs(x)>12&&Math.abs(z)>12&&!(Math.abs(x)<24&&Math.abs(z)>95))tree(x,z)}
  initAiTextures().then(async()=>{
   try{
    const enhancedGrass=await upscaleTexture(grassTex);
    const enhancedAsphalt=await upscaleTexture(asphaltTex);
    const enhancedBrick=await upscaleTexture(brickTex);
    scene.traverse(object=>{
     if(!object.isMesh||!object.material?.map)return;
     if(object===ground)object.material.map=enhancedGrass;
     else if(object.material.map===asphaltTex)object.material.map=enhancedAsphalt;
     else if(object.material.map===brickTex)object.material.map=enhancedBrick;
     object.material.needsUpdate=true;
    });
    ground.material.needsUpdate=true;
   }catch(error){console.warn('Could not apply AI textures:',error)}
  });
  // cars
  const cars=[];
  function roundedBox(width,height,depth,radius){const w=width/2-radius,h=height/2-radius,s=new THREE.Shape();s.moveTo(-w,-h-radius);s.lineTo(w,-h-radius);s.quadraticCurveTo(w+radius,-h-radius,w+radius,-h);s.lineTo(w+radius,h);s.quadraticCurveTo(w+radius,h+radius,w,h+radius);s.lineTo(-w,h+radius);s.quadraticCurveTo(-w-radius,h+radius,-w-radius,h);s.lineTo(-w-radius,-h);s.quadraticCurveTo(-w-radius,-h-radius,-w,-h-radius);const g=new THREE.ExtrudeGeometry(s,{depth:depth-radius*2,bevelEnabled:true,bevelSegments:3,steps:1,bevelSize:radius*.45,bevelThickness:radius*.45,curveSegments:4});g.translate(0,0,-(depth-radius*2)/2);return g}
  function makeCar(x,z,color='#bb3028',rot=0){const g=new THREE.Group();const body=new THREE.Mesh(roundedBox(3.4,.85,6,.2),mat(color,.22));body.position.y=.8;body.castShadow=true;g.add(body);const hood=new THREE.Mesh(roundedBox(3.35,.25,1.8,.08),mat(color,.18));hood.position.set(0,1.28,-2);hood.castShadow=true;g.add(hood);const cabin=new THREE.Mesh(roundedBox(2.85,1.05,3,.16),new THREE.MeshPhysicalMaterial({color:'#668b98',roughness:.12,metalness:.12,clearcoat:.9,clearcoatRoughness:.08,transparent:true,opacity:.72}));cabin.position.set(0,1.65,.25);cabin.castShadow=true;g.add(cabin);for(const sx of [-1.7,1.7]){for(const sz of [-1.8,1.8]){const wheel=new THREE.Mesh(new THREE.CylinderGeometry(.48,.48,.32,20),mat('#17191a',.78));wheel.rotation.z=Math.PI/2;wheel.position.set(sx,.48,sz);wheel.castShadow=true;g.add(wheel)}}for(const sx of [-1.25,1.25]){const lamp=new THREE.Mesh(new THREE.CircleGeometry(.25,16),new THREE.MeshBasicMaterial({color:'#fff2bd'}));lamp.position.set(sx,.9,-3.01);lamp.rotation.y=Math.PI;g.add(lamp)}g.position.set(x,.05,z);g.rotation.y=rot;scene.add(g);cars.push(g);return g}
  makeCar(-2,18,'#266bca',0); makeCar(-58,-35,'#f1eee3',Math.PI/2);makeCar(58,35,'#242526',Math.PI/2);
  const player=makeCar(0,38,'#e8b52d',0); data.current.pos.copy(player.position); data.current.driving=true;
   camera.position.set(0,7,50);camera.lookAt(0,1,33);
  // markers
  const marker=new THREE.Mesh(new THREE.TorusGeometry(3.2,.25,8,32),mat('#ffd35a'));marker.position.set(-2,.8,-98);marker.rotation.x=Math.PI/2;scene.add(marker);
  const routeLine=new THREE.Mesh(new THREE.RingGeometry(2.8,3.2,32),mat('#3edcba'));routeLine.position.set(-58,.12,-58);routeLine.rotation.x=-Math.PI/2;scene.add(routeLine);
  const onKey=(e,d)=>{data.current.keys[e.key.toLowerCase()]=d;if(['arrowup','arrowdown','arrowleft','arrowright',' '].includes(e.key.toLower()))e.preventDefault()};
  window.addEventListener('keydown',e=>onKey(e,true));window.addEventListener('keyup',e=>onKey(e,false));
  let last=performance.now();let frame;
  function animate(now){frame=requestAnimationFrame(animate);const dt=Math.min((now-last)/1000,.05);last=now;const k=data.current.keys;let acc=0,turn=0;if(k.w||k.arrowup)acc=1;if(k.s||k.arrowdown)acc=-1;if(k.a||k.arrowleft)turn=1;if(k.d||k.arrowright)turn=-1;let sp=data.current.speed||0;sp+=(acc*12-sp)*dt*2;if(!acc)sp*=Math.pow(.05,dt);sp=Math.max(-8,Math.min(18,sp));data.current.speed=sp;if(Math.abs(sp)>0.1)data.current.angle+=turn*dt*1.7*(sp>=0?1:-1);const p=data.current.pos;p.x-=Math.sin(data.current.angle)*sp*dt;p.z-=Math.cos(data.current.angle)*sp*dt;p.x=Math.max(-112,Math.min(112,p.x));p.z=Math.max(-112,Math.min(112,p.z));player.position.copy(p);player.rotation.y=data.current.angle;
   const behind=new THREE.Vector3(Math.sin(data.current.angle)*12,7,Math.cos(data.current.angle)*12);camera.position.lerp(p.clone().add(behind),.07);camera.lookAt(p.x,p.y+1,p.z-5);
   marker.rotation.z+=dt*.8;routeLine.rotation.z+=dt*.5;setSpeed(Math.round(Math.abs(sp)*3.6));
   if(p.distanceTo(new THREE.Vector3(-58,0,-58))<5&&data.current.mission===1){data.current.mission=2;setObjective('Mission complete — Free roam');} else if(p.distanceTo(marker.position)<7&&data.current.mission===0){data.current.mission=1;setObjective('Go to the Old Town tower');}
   renderer.setRenderTarget(fsrTarget);renderer.render(scene,camera);
   renderer.setRenderTarget(null);renderer.render(fsrScene,fsrCamera);
  }frame=requestAnimationFrame(animate);
  const resize=()=>{const w=el.clientWidth,h=el.clientHeight;camera.aspect=w/h;camera.updateProjectionMatrix();renderer.setSize(w*renderScale,h*renderScale,false);fsrTarget.setSize(w*renderScale,h*renderScale);fsrMaterial.uniforms.uTexel.value.set(1/(w*renderScale),1/(h*renderScale))};window.addEventListener('resize',resize);
  return()=>{cancelAnimationFrame(frame);window.removeEventListener('resize',resize);window.removeEventListener('keydown',e=>onKey(e,true));window.removeEventListener('keyup',e=>onKey(e,false));renderer.dispose();el.removeChild(renderer.domElement)};
 },[started]);
 const [leftStick,setLeftStick]=useState({x:0,y:0}),[rightStick,setRightStick]=useState({x:0,y:0});
  const stick=(kind,setValue)=>(e)=>{
   e.preventDefault?.();const el=e.currentTarget,rect=el.getBoundingClientRect(),cx=rect.left+rect.width/2,cy=rect.top+rect.height/2;
   const move=e=>{const x=Math.max(-1,Math.min(1,(e.clientX-cx)/(rect.width*.42))),y=Math.max(-1,Math.min(1,(e.clientY-cy)/(rect.height*.42)));setValue({x,y});const dead=Math.abs(x)<.12?0:x,vert=Math.abs(y)<.12?0:-y;if(kind==='left'){press(vert>0?'w':'s',Math.abs(vert)>0.12);press(vert>0?'s':'w',false);press(dead<0?'a':'d',Math.abs(dead)>0.12);press(dead<0?'d':'a',false)}};
   const up=()=>{setValue({x:0,y:0});['w','s','a','d'].forEach(k=>press(k,false));window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',up)};
   window.addEventListener('pointermove',move,{passive:false});window.addEventListener('pointerup',up);window.addEventListener('pointercancel',up);move(e);
  };
 const press=(key,on)=>{const e={key,preventDefault(){}};window.dispatchEvent(new KeyboardEvent(on?'keydown':'keyup',e))};
 return <><div ref={host} className="game"/>{!started&&<div className="start"><div className="brand"><b>WYCOMBE</b><span>HIGH STREETS</span></div><div className="tag">AN OPEN-WORLD ADVENTURE</div><button onClick={()=>setStarted(true)}>EXPLORE THE TOWN <ChevronRight size={20}/></button><div className="keys">WASD / ARROWS TO DRIVE</div></div>}<div className="hud"><div className="top"><div className="logo">WY<span>•</span></div><div className="objective"><small>ACTIVE ROUTE</small><b><MapPin size={14}/>{objective}</b></div><div className="cash">£ 240</div></div><div className="bottom"><div className="minimap"><div className="mapgrid"><i/><b/></div><div className="mini-player"/></div><div className="speed"><b>{speed}</b><span>KM/H</span></div></div><div className="vehicle"><Car size={18}/><div><b>COMMUNITY CAR</b><span>{speed>0?'DRIVING':'PARKED'}</span></div></div></div><div className="ps-controller"><div className="shoulders"><span>L1</span><span>R1</span></div><div className="ps-stick left-stick" onPointerDown={e=>stick('left',setLeftStick)}><div style={{transform:`translate(${leftStick.x*34}px,${leftStick.y*34}px)`}}/></div><div className="ps-stick right-stick" onPointerDown={e=>stick('right',setRightStick)}><div style={{transform:`translate(${rightStick.x*34}px,${rightStick.y*34}px)`}}/></div><div className="face-buttons"><button className="triangle">△</button><button className="circle">○</button><button className="cross">×</button><button className="square">□</button></div><div className="ps-options"><button>＋</button><span>OPTIONS</span><button>• • •</button></div></div></>
}
createRoot(document.getElementById('root')).render(<App/>);
