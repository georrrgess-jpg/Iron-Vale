const { chromium } = require('playwright');
const [,, tag='before', vp='390x844', url='http://127.0.0.1:5173/'] = process.argv;
const [VW,VH]=vp.split('x').map(Number);
(async()=>{
  const b=await chromium.launch();
  const c=await b.newContext({viewport:{width:VW,height:VH},isMobile:true,hasTouch:true,deviceScaleFactor:2});
  const p=await c.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(String(e)));
  await p.goto(url); await p.waitForFunction(()=>window.__iv&&window.__iv.app);
  await p.evaluate(()=>{const {store,app}=window.__iv;store.set({...store.save,activeEncounter:null,flags:{...store.save.flags,'tut:strike':true,'tut:defense':true}});app.reset('combat',{missionId:'c1m3'});});
  await p.waitForFunction(()=>window.__cb&&window.__cb.devSweep&&document.querySelector('.board .cell'));
  await p.waitForTimeout(900);
  await p.addStyleTag({content:'.combat-screen .timing-panel.hidden{display:flex !important}'});
  const out=`/tmp/claude-0/s/019174727432/scratchpad/sweep3/${tag}_${VW}`;
  async function run(kind,hits,name,targets,shotAt,pauseAt=null){
    await p.evaluate((d)=>{window.__pauseAt=d;},pauseAt);
    // targets: array of cursor fractions (per pulse) to tap at, or 'miss'
    await p.evaluate(({kind,hits,targets})=>{ try{ if(kind==='strike'){ const st=window.__cb.state; st.bank.strikeUnits=5; } }catch(e){ window.__bankerr=String(e);} 
      window.__cb.devSweepEnd();
      window.__done=false;
      window.__cb.devSweep({kind,hits}).then(()=>{window.__done=true;});
      let k=0, leg=-1;
      const loop=()=>{ if(window.__done) return; const v=window.__cb.timing(); const btn=document.querySelector('.tbtn');
        if(v&&btn&&v.stage==='sweep'&&v.hold===null&&k<targets.length){ const t=targets[k]; const hit = v.leg===0? v.cursor>=t : v.cursor<=t; if(hit){ if(window.__pauseAt!=null){ const d=window.__pauseAt; setTimeout(()=>document.getAnimations().forEach(a=>{try{a.pause()}catch(e){}}),d);}  btn.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch',pointerId:7+k,isPrimary:true})); k++; } }
        requestAnimationFrame(loop); }; requestAnimationFrame(loop);
    },{kind,hits,targets});
    for(const [label,wait] of shotAt){ await p.waitForTimeout(wait); await p.screenshot({path:`${out}_${name}_${label}.png`}); }
    await p.evaluate(()=>window.__cb.devSweepEnd()); await p.waitForTimeout(300);
  }
  const argsel=process.env.ONLY;
  const S=(n)=>!argsel||argsel.split(',').includes(n);
  if(S('s')) await run('strike',1,'strike_cue',[0.5],[['cue',500]]);
  if(S('mid')) await run('strike',1,'strike_mid',[],[['mid',1000]],null);
  if(S('p')) await run('strike',1,'strike_perfect',[0.5],[['cue',900],['res',900]],+(process.env.PA||170));
  if(S('g')) await run('strike',1,'strike_good',[0.42],[['cue',900],['res',900]],+(process.env.PA||170));
  if(S('m')) await run('strike',1,'strike_miss',[0.15],[['cue',900],['res',900]],+(process.env.PA||170));
  if(S('gd')) await run('defense',3,'guard3',[0.5,0.42,0.1],[['cue',500],['r1',1500],['r2',1500],['r3',1500],['r4',1500]]);
  if(S('left')) await run('strike',1,'strike_left',[0.5],[['cue',1500]]);
  console.log('errs',errs);
  await b.close();
})();
