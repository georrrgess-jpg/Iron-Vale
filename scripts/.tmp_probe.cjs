const { chromium } = require('playwright');
(async()=>{const b=await chromium.launch();const c=await b.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});const p=await c.newPage();
await p.goto('http://127.0.0.1:5173/');await p.waitForFunction(()=>window.__iv&&window.__iv.app);
await p.evaluate(()=>{const {store,app}=window.__iv;store.set({...store.save,activeEncounter:null,flags:{...store.save.flags,'tut:strike':true}});app.reset('combat',{missionId:'c1m3'});});
await p.waitForFunction(()=>window.__cb&&window.__cb.devSweep&&document.querySelector('.board .cell'));await p.waitForTimeout(800);
await p.evaluate(()=>{window.__cb.devSweep({kind:'strike'});});await p.waitForTimeout(500);
console.log(await p.evaluate(()=>{const e=document.querySelector('.tp-medal .ico');const cs=getComputedStyle(e);const sv=e.querySelector('svg');const pa=e.querySelector('path');const g=e.querySelector('g');return [getComputedStyle(pa).fill,getComputedStyle(pa).stroke,getComputedStyle(pa).strokeWidth,pa.getAttribute('d'),getComputedStyle(e.querySelector('svg')).width]}));
await b.close();})();
