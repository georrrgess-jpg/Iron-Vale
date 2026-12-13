const { chromium } = require('playwright');
(async()=>{const b=await chromium.launch();const [w,h]=[360,740];
const c=await b.newContext({viewport:{width:w,height:h},isMobile:true,hasTouch:true});const p=await c.newPage();
await p.goto('http://127.0.0.1:5173/');await p.waitForFunction(()=>window.__iv&&window.__iv.app);
await p.evaluate(()=>{const {store,app}=window.__iv;store.set({...store.save,activeEncounter:null,flags:{...store.save.flags,'tut:strike':true,'tut:defense':true}});app.reset('combat',{missionId:'c1m3'});});
await p.waitForFunction(()=>window.__cb&&window.__cb.devSweep&&document.querySelector('.board .cell'));await p.waitForTimeout(700);
await p.evaluate(()=>{window.__cb.devSweep({kind:'strike'});});await p.waitForTimeout(600);
console.log(JSON.stringify(await p.evaluate(()=>{const o={};for(const s of ['.tp-card','.tp-head','.tp-medal','.tp-id','.tp-top','.tp-title','.tp-chips','.tp-read','.tp-num','.tpulses','.tscale','.thint']){const e=document.querySelector('.timing-panel '+s);o[s]=e?Math.round(e.getBoundingClientRect().height*10)/10:null}o.cs=getComputedStyle(document.querySelector('.tp-card')).gap;return o})));
await b.close();})();
