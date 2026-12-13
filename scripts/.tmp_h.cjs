const { chromium } = require('playwright');
(async()=>{const b=await chromium.launch();
for(const url of ['http://127.0.0.1:5192/','http://127.0.0.1:5173/'])for(const [w,h] of [[390,844],[360,740],[320,568]])for(const kind of ['strike','defense']){
const c=await b.newContext({viewport:{width:w,height:h},isMobile:true,hasTouch:true});const p=await c.newPage();
await p.goto(url);await p.waitForFunction(()=>window.__iv&&window.__iv.app);
await p.evaluate(()=>{const {store,app}=window.__iv;store.set({...store.save,activeEncounter:null,flags:{...store.save.flags,'tut:strike':true,'tut:defense':true}});app.reset('combat',{missionId:'c1m3'});});
await p.waitForFunction(()=>window.__cb&&window.__cb.devSweep&&document.querySelector('.board .cell'));await p.waitForTimeout(700);
await p.evaluate((k)=>{window.__cb.devSweep({kind:k,hits:k==='defense'?3:1});},kind);await p.waitForTimeout(600);
const r=await p.evaluate(()=>{const f=s=>{const e=document.querySelector(s);if(!e)return null;const r=e.getBoundingClientRect();return [Math.round(r.top),Math.round(r.height)]};return {card:f('.timing-panel .tp-card'),btn:f('.timing-panel .tbtn'),board:f('.board')}});
console.log(url.slice(-5),w+'x'+h,kind,JSON.stringify(r));await c.close();}
await b.close();})();
