import test from 'node:test'
import {randomInt} from 'node:crypto'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const bundle=readFileSync('build/intermediate/main.js','utf8')
const flush=()=>new Promise(resolve=>setImmediate(resolve))
async function host(deny=false,coordinateFrame='device',store=new Map(),draw=randomInt) {
  let now=0, tick, interval, visibility, stops=0, starts=0, scene
  const nodes={phone:[],glasses:[]}, scenes={}
  const noop=()=>{}
  const ui=(props,children)=>{
    const node={...props,style(){return this},onClick(fn){this.click=fn;return this}}
    nodes[scene].push(node)
    if(typeof children==='function') children()
    return node
  }
  const rapp={
    crypto:{randomInt:draw},
    performance:{now:()=>now},
    timers:{setInterval(fn,ms){assert.ok(!tick);interval=ms;tick=fn;return 1},clearInterval(){tick=undefined}},
    appContext:{
      isSceneVisible:()=>true,
      onSceneVisibilityChanged(fn){visibility=fn;return noop},
      async runScene(Scene,{on}) {
        scene=on
        const s=scenes[on]=new Scene({registerSceneCleanup(fn){s.cleanup=fn}})
        s.onCreate?.()
        s.buildContent()
      }
    },
    storage:{async get(key){return store.get(key)},async set(key,value){store.set(key,value)}},
    sensors:{imu:{
      onStopped:()=>noop,
      capabilities:async()=>({available:true,components:['gyroscope'],coordinateFrames:[coordinateFrame],
        minFrequencyHz:5,maxFrequencyHz:100}),
      async start(options){
        assert.equal(options.target,'glasses')
        starts++
        if(deny) throw Error('denied')
        return {streamId:starts,coordinateFrame,source:'simulated',async stop(){stops++}}
      }
    }},
    UIScene:class {constructor(container){this.container=container}},
    IMUEvent:class {},TouchEvent:class {},KeyEvent:class {},
    State:noop,state:value=>({get:()=>value,set:v=>{value=v}}),
    Dimension:{percent:x=>x},Scroll:ui,Stack:ui,Column:ui,Space:noop,Custom:ui,Text:ui,Button:ui,
    withUIConfigure(fn,args,configure){return configure(fn(...args))}
  }
  runInNewContext(bundle,{rapp,__appRuntimeMeta:{argv:[]},console:{warn:noop}})
  await flush()
  const send=(Event,data)=>scenes.glasses.onInputEvent(Object.assign(new Event(),data))
  return {
    nodes,scenes,visibility:visible=>visibility({target:'glasses',visible}),
    key:code=>send(rapp.KeyEvent,{code}),
    touch:data=>send(rapp.TouchEvent,data),
    gyro:(streamId,i,x,y=0,z=0)=>send(rapp.IMUEvent,{streamId,gyroscope:{timestampUs:i*20000,clockId:1,x,y,z}}),
    leases:()=>[starts,stops],running:()=>!!tick,
    interval:()=>interval,
    step(ms){now+=ms;tick()},
    finish(){for(let i=0;i<180 && tick;i++) {now+=interval;tick()} assert.ok(!tick)}
  }
}

test('packaged app: tap, gesture, synchronized results and foreground leases',async()=>{
  const h=await host()
  assert.deepEqual(h.leases(),[1,0])
  const start={phase:'start',pointerId:1,x:0,y:0,timestamp:0}
  h.touch(start)
  h.touch({...start,phase:'end',timestamp:80})
  assert.ok(!h.running())
  h.touch(start)
  h.touch({...start,phase:'end',timestamp:80})
  assert.ok(!h.running())
  h.touch(start)
  h.touch({...start,phase:'end',x:80})
  assert.ok(h.running())
  h.finish()
  const caption=h.nodes.glasses.filter(n=>n.str).at(-1).str
  assert.match(caption.get(),/^[1-6] 点$/)
  assert.ok(h.nodes.phone.some(n=>n.str?.get?.() === '第 1 次   ·   '+caption.get()))
  h.visibility(false)
  h.visibility(true)
  await flush()
  assert.deepEqual(h.leases(),[2,1])
  for(const id of [1,2]) {
    for(let i=0;i<45;i++) h.gyro(id,i,i<22?0:1)
    assert.equal(h.running(),id===2)
  }
  h.finish()
  h.scenes.glasses.cleanup()
  assert.deepEqual(h.leases(),[2,2])
})

test('packaged app: phone roll works without IMU permission',async()=>{
  const h=await host(true)
  h.nodes.phone.find(n=>n.label?.get?.()==='投骰子').click()
  h.finish()
  assert.ok(h.nodes.phone.some(n=>n.str?.get?.()?.startsWith('第 1 次')))
})

test('rolling cube projects solid shaded faces with dark pips on both displays',async()=>{
  const h=await host()
  for(const nodes of Object.values(h.nodes)) {
    const board=nodes.find(n=>n.draw)
    const colors=new Set()
    let depth=0, dots=0
    const canvas={
      save(){depth++},restore(){depth--},translate(){},drawLine(){},
      rotate(a){assert.ok(Number.isFinite(a))},
      scale(a,b){assert.ok(a>0 && b>0)},
      drawRect(p){assert.equal(p.style,'fill');colors.add(p.color)},
      drawCircle(p){assert.ok(p.color===0 || p.color===0x101b29); dots++}
    }
    board.draw({canvas,rect:{x:0,y:0,width:540,height:220},
      context:new (board.bind.get().constructor)([{x:270,y:110,orientation:[0.25,0.5,0,Math.sqrt(0.6875)]}])})
    assert.equal(depth,0)
    assert.equal(colors.size,3)
    assert.equal(dots,9) // front, bottom, left
  }
})

for(const size of [2,3]) test('menu blocks motion, selects '+size+' dice and reports sum',async()=>{
  const h=await host()
  const tap=()=>h.touch({legacyClick:true})
  const next=()=>h.key(22)
  const labels=()=>h.nodes.glasses.filter(n=>n.str).map(n=>n.str.get())
  tap()
  assert.match(labels().at(-1),/^一颗骰子/)
  for(let i=0;i<45;i++) h.gyro(1,i,i<22?0:1)
  assert.ok(!h.running())
  next()
  if(size===3) next()
  assert.ok(labels().at(-1).startsWith(size===2?'两颗骰子':'三颗骰子'))
  h.key(23)
  const frame=h.nodes.glasses.find(n=>n.draw).bind
  assert.equal(frame.get().dice.length,size)
  assert.ok(!h.running())
  h.key(21)
  assert.ok(h.running())
  h.finish()
  const values=labels().at(-1).match(/\d+/g).map(Number)
  const total=values.pop()
  assert.equal(values.length,size)
  assert.equal(total,values.reduce((a,b)=>a+b))
  const previous=labels().at(-1)
  tap()
  assert.equal(frame.get().selection,size)
  tap()
  assert.equal(labels().at(-1),previous)
  tap()
  h.key(size===3?22:21)
  tap()
  assert.equal(frame.get().dice.length,1)
})

test('single menu draws 1, 2, 3 dice and moves the inverted tile with the selection',async()=>{
  const h=await host()
  const board=h.nodes.glasses.find(n=>n.draw)
  h.key(23)
  for(const selected of [1,2,3,1]) {
    const tiles=[], dice=[0,0,0]
    const canvas={
      save(){},restore(){},translate(){},scale(){},drawCircle(){},
      drawRect(p,x,y,w,h){
        if(w===160) tiles.push(p.style)
        if((w===52 || w===68) && h===w) dice[Math.floor((x+w/2)/180)]++
      }
    }
    board.draw({context:board.bind.get(),canvas,rect:{x:0,y:0,width:540,height:188}})
    assert.deepEqual(dice,[1,2,3])
    assert.deepEqual(tiles,[1,2,3].map(i=>i===selected?'fill':'stroke'))
    h.key(22)
  }
})

test('a late timer callback cannot skip the slow landing',async()=>{
  const h=await host()
  h.key(22)
  for(let i=0;i<45;i++) h.step(20)
  h.step(1000)
  assert.ok(h.running())
  h.finish()
  const board=target=>h.nodes[target].find(n=>n.draw).bind.get()
  assert.deepEqual(board('phone').dice,board('glasses').dice)
})

test('menu reacts on crossing, consumes the swipe and confirms latest selection mid-animation',async()=>{
  const h=await host()
  const view=()=>h.nodes.glasses.find(n=>n.draw).bind.get()
  const touch=(phase,x)=>h.touch({phase,x,y:0,timestamp:1,pointerId:3})
  h.key(23)
  touch('start',0)
  touch('move',19)
  assert.equal(view().selection,2)
  assert.equal(view().lift,1)
  assert.equal(h.interval(),40)
  h.step(40)
  assert.ok(view().lift>0 && view().lift<1)
  touch('move',100)
  touch('end',100)
  assert.equal(view().selection,2)
  h.key(22)
  assert.equal(view().selection,3)
  h.key(23)
  assert.equal(view().selection,0)
  assert.equal(view().dice.length,3)
  assert.ok(!h.running())
  h.key(21)
  assert.equal(h.interval(),40)
  h.finish()
})

test('menu timers stop at 160 ms or on hide, and drift cannot confirm a choice',async()=>{
  const h=await host()
  const view=()=>h.nodes.glasses.find(n=>n.draw).bind.get()
  h.key(23)
  h.key(22)
  h.step(160)
  assert.equal(view().lift,0)
  assert.ok(!h.running())
  for(const [phase,x] of [['start',0],['move',15],['end',1]])
    h.touch({phase,x,y:0,timestamp:1,pointerId:2})
  assert.equal(view().selection,2)
  h.key(21)
  h.visibility(false)
  assert.ok(!h.running())
  assert.equal(view().selection,0)
})

test('Host projects once and uses only vector dots during motion',async()=>{
  const h=await host()
  const hud=h.nodes.glasses.find(n=>n.bind)
  const phone=h.nodes.phone.find(n=>n.bind)
  h.key(22)
  const canvas={save(){},restore(){},translate(){},rotate(){},scale(){},drawRect(){},drawCircle(){}}
  while(h.running()) {
    h.step(40)
    const context=hud.bind.get()
    assert.ok(context.serial<=phone.bind.get().serial)
    hud.draw({canvas,context,rect:{x:0,y:0,width:540,height:188}})
  }
  assert.equal(hud.bind.get().dice[0].length,1)
})

test('calibrate raw axes, persist only directions, restore them after reopening',async()=>{
  const store=new Map()
  const h=await host(false,'sensor',store)
  h.nodes.phone.find(n=>n.label?.get?.()==='校准头动方向').click()
  let i=0
  const move=(n,x=0,y=0,z=0)=>{while(n--) h.gyro(1,++i,x,y,z)}
  move(30)
  move(14,0,0,-1)
  move(14,0,0,1)
  move(30)
  move(14,0,1)
  move(14,0,-1)
  await flush()
  assert.ok(!h.running())
  assert.equal(store.size,2)
  const r=await host(false,'sensor',store)
  for(let i=0;i<45;i++) r.gyro(1,i,0,0,i<25?0:-1)
  assert.ok(r.running())
  r.step(40)
  const faces=r.nodes.glasses.find(n=>n.bind).bind.get().dice[0]
  assert.ok(faces.reduce((a,b)=>a.nz>b.nz?a:b).x>270)
  r.finish()
})

test('existing raw calibration inverts only horizontal, settings persist independently',async()=>{
  const store=new Map([['directions_v1_simulated_sensor__',{right:[0,0,-1],down:[0,1,0]}]])
  const h=await host(false,'sensor',store)
  const send=(r,y,z)=>{
    for(let i=0;i<42;i++) r.gyro(1,i,0,i<23?0:y,i<23?0:z)
    r.finish()
    return r.nodes.phone.find(n=>n.str?.get?.()?.startsWith('起投方向')).str.get()
  }
  assert.match(send(h,0,-1),/向左/)
  const fresh=await host(false,'sensor',store)
  assert.match(send(fresh,-1,0),/向上/)
  fresh.nodes.phone.find(n=>n.label?.get?.()?.includes('左右方向')).click()
  const again=await host(false,'sensor',store)
  assert.match(send(again,0,-1),/向右/)
})

test('delayed HUD: manual repeats are ignored, motion resumes twice and scores once',async()=>{
  const h=await host()
  const hud=h.nodes.glasses.find(n=>n.bind)
  const phone=h.nodes.phone.find(n=>n.bind)
  const text=()=>h.nodes.phone.map(n=>n.str?.get?.())
  const launch=h.nodes.phone.find(n=>n.label?.get?.()==='投骰子')
  let i=0
  launch.click()
  for(let round=0;round<2;round++) {
    for(let n=0;n<(round===0?34:30);n++) h.step(40)
    assert.ok(text().includes('滚动中…'))
    assert.ok(text().includes('最近点数'))
    const parked=hud.bind.get()
    assert.equal(parked,phone.bind.get())
    h.key(22)
    h.key(23)
    launch.click()
    for(let n=0;n<15;n++) h.gyro(1,++i,0.08)
    h.step(40)
    assert.equal(parked,hud.bind.get())
    for(let n=0;n<12;n++) h.gyro(1,++i,1)
    h.step(40)
    assert.ok(text().includes('滚动中…'))
    assert.notDeepEqual(parked.dice,hud.bind.get().dice)
    assert.ok(text().includes('最近点数'))
  }
  h.finish()
  assert.ok(text().some(s=>s?.startsWith('第 1 次')))
  assert.equal(launch.disabled.get(),false)
})

test('hiding the HUD during a provisional result releases the phone',async()=>{
  const h=await host()
  h.key(22)
  for(let n=0;n<40;n++) h.step(40)
  assert.ok(h.running())
  h.visibility(false)
  h.step(40)
  assert.ok(!h.running())
  h.nodes.phone.find(n=>n.label?.get?.()==='投骰子').click()
  for(let n=0;n<36 && h.running();n++) h.step(40)
  assert.ok(!h.running())
  assert.ok(h.nodes.phone.some(n=>n.str?.get?.()?.startsWith('第 2 次')))
})

test('SDK draws one unbiased integer per die and skips the whole round on RNG error',async()=>{
  let calls=0
  const h=await host(false,'device',new Map(),(lo,hi)=>{
    assert.deepEqual([lo,hi],[1,7])
    calls++
    if(calls===2) throw Error('entropy unavailable')
    return [2,6,2][(calls-3+3)%3]
  })
  h.key(23)
  h.key(21)
  h.key(23)
  h.key(22)
  assert.equal(calls,2)
  assert.ok(!h.running())
  assert.ok(h.nodes.phone.some(n=>n.str?.get?.()==='随机数不可用，请重试'))
  h.key(22)
  h.key(22)
  assert.equal(calls,5)
  h.finish()
  const frame=h.nodes.glasses.find(n=>n.bind).bind.get()
  assert.deepEqual(Array.from(frame.dice,d=>d[0].index+1),[2,6,2])
  const sorted=Array.from(frame.dice,d=>d[0]).sort((a,b)=>a.x-b.x || a.y-b.y)
  const expected=sorted.map(f=>f.index+1).join(' + ')+'  =  10 点'
  assert.ok(h.nodes.glasses.some(n=>n.str?.get?.()===expected))
  h.key(22)
  assert.equal(calls,8)
  h.finish()
})


function renderHud(board,context=board.bind.get()) {
  const canvas={save(){},restore(){},translate(){},rotate(){},scale(){},drawRect(){},drawCircle(){}}
  board.draw({canvas,context,rect:{x:0,y:0,width:540,height:188}})
}

test('only the matching final HUD draw releases the round, without a timer tick',async()=>{
  const h=await host()
  const hud=h.nodes.glasses.find(n=>n.bind)
  h.key(22)
  h.step(40)
  const stale=hud.bind.get()
  for(let n=1;n<34;n++) h.step(40)
  renderHud(hud,stale)
  await flush()
  assert.ok(h.running())
  renderHud(hud)
  renderHud(hud)
  await flush()
  assert.ok(!h.running())
  assert.ok(h.nodes.phone.some(n=>n.str?.get?.()?.startsWith('第 1 次')))
  h.key(22)
  assert.ok(h.running())
  h.finish()
})

test('resuming before the HUD draw invalidates the provisional frame',async()=>{
  const h=await host()
  const hud=h.nodes.glasses.find(n=>n.bind)
  h.key(22)
  for(let i=0;i<34;i++) h.step(40)
  const parked=hud.bind.get()
  for(let i=0;i<12;i++) h.gyro(1,i,1)
  renderHud(hud,parked)
  await flush()
  assert.ok(h.running())
  h.step(40)
  assert.notEqual(hud.bind.get(),parked)
  h.finish()
})

test('missing HUD callback times out after 320ms, without a multi-second wait',async()=>{
  const h=await host()
  h.key(22)
  for(let i=0;i<34;i++) h.step(40)
  assert.ok(h.running())
  h.step(320)
  assert.ok(!h.running())
})

test('phone cycles every die, uses correct SDK ranges and draws matching results',async()=>{
  const calls=[]
  const h=await host(false,'device',new Map(),(lo,hi)=>{calls.push([lo,hi]);return hi-1})
  const button=h.nodes.phone.find(n=>n.label?.get?.()?.startsWith('骰型'))
  const hud=h.nodes.glasses.find(n=>n.bind)
  for(const sides of [4,8,10,12,20,100,6]) {
    button.click()
    assert.ok(button.label.get().includes('D'+sides))
    h.key(22)
    h.finish()
    if(sides===100) {
      assert.deepEqual(calls.slice(-2),[[1,11],[1,11]])
      assert.deepEqual(Array.from(hud.bind.get().dice,d=>d[0].text),['00','0'])
      assert.ok(h.nodes.glasses.some(n=>n.str?.get?.()==='00  ·  0  →  100 点'))
      assert.ok(h.nodes.phone.some(n=>n.str?.get?.()==='最近点数    100'))
      continue
    }
    assert.deepEqual(calls.at(-1),[1,sides+1])
    assert.ok(h.nodes.glasses.some(n=>n.str?.get?.()===sides+' 点'))
    let clips=0, lines=0
    const canvas={save(){},restore(){},translate(){},scale(){},rotate(){},drawRect(){},
      drawCircle(){},clipRect(){clips++},drawLine(){lines++}}
    hud.draw({canvas,context:hud.bind.get(),rect:{x:0,y:0,width:540,height:188}})
    assert.equal(clips,0)
    if(sides!==6) {
      const faces=hud.bind.get().dice[0]
      assert.equal(faces[0].value,sides)
      assert.ok(faces[0].label.length)
      if(sides<=8) assert.equal(faces.filter(f=>f.label.length).length,sides===8?4:1)
      if(sides>=10) {
        assert.equal(faces.filter(f=>f.label.length).length,sides===20?10:sides===12?6:5)
      }
      assert.equal(lines,faces.reduce((n,f)=>n+f.edges.length+f.label.length,0))
    }
  }
})

function fastStrokeCount(text) {
  const strokes=[4,1,3,4,3,5,5,2,5,5]
  return Array.from(text).reduce((n,d)=>n+strokes[Number(d)],0)
}

test('polyhedra lock both count controls and roll with untransformed edges',async()=>{
  const h=await host()
  const shape=h.nodes.phone.find(n=>n.label?.get?.()?.startsWith('骰型'))
  const count=h.nodes.phone.find(n=>n.label?.get?.()?.startsWith('骰子数量'))
  const hud=h.nodes.glasses.find(n=>n.bind)
  count.click()
  count.click()
  assert.equal(hud.bind.get().dice.length,3)
  for(const sides of [4,8,10,12,20,100]) {
    shape.click()
    assert.ok(count.disabled.get())
    count.click()
    h.key(23)
    assert.equal(hud.bind.get().selection,0)
    h.key(22)
    assert.ok(h.running())
    for(let i=0;i<15;i++) {
      h.step(40)
      const context=hud.bind.get()
      assert.equal(context.dice.length,sides===100?2:1)
      assert.equal(context.dice[0][0].sides,sides===100?10:sides)
      let lines=0,circles=0
      const canvas={save(){},restore(){},translate(){},scale(){},
        drawLine(p,...args){assert.ok(args.every(Number.isFinite));lines++},
        drawCircle(){circles++}}
      hud.draw({canvas,context,rect:{x:0,y:0,width:540,height:188}})
      assert.equal(circles,0)
      let expected=0
      for(const faces of context.dice) for(const face of faces) {
        assert.ok(face.label.length>0)
        if(i<9) assert.equal(face.label.length,fastStrokeCount(face.text))
        expected+=face.edges.length+face.label.length
      }
      assert.equal(lines,expected)
      if(i<9) assert.ok(lines<=({4:22,8:32,10:44,12:56,20:76,100:104})[sides])
    }
    h.finish()
    assert.ok(count.disabled.get())
  }
  shape.click()
  assert.ok(!count.disabled.get())
  h.key(23)
  h.key(22)
  h.key(23)
  assert.equal(hud.bind.get().dice.length,2)
})

test('front numerals stay upright, separated and inside the D20 face',async()=>{
  let value=1
  const h=await host(false,'device',new Map(),()=>value)
  const shape=h.nodes.phone.find(n=>n.label?.get?.()?.startsWith('骰型'))
  for(let i=0;i<5;i++) shape.click()
  const hud=h.nodes.glasses.find(n=>n.bind)
  for(;value<=20;value++) {
    h.key(22)
    h.finish()
    const f=hud.bind.get().dice[0][0]
    assert.equal(f.text,String(value))
    const points=f.label.flatMap(e=>[e.a,e.b])
    assert.ok(points.length>=4)
    for(const p of points) {
      assert.ok(Math.hypot(p.x-f.x,p.y-f.y)<18)
      if(value>=10) assert.ok(Math.abs(p.x-f.x)>2)
    }
    if([1,2,4,7].includes(value)) {
      assert.ok(f.label.some(({a,b})=>Math.abs(a.x-b.x)>2 && Math.abs(a.y-b.y)>2))
    }
  }
})

test('all visible labels use full strokes on the final frame before HUD acknowledgement',async()=>{
  const h=await host(false,'device',new Map(),()=>1)
  const shape=h.nodes.phone.find(n=>n.label?.get?.()?.startsWith('骰型'))
  const hud=h.nodes.glasses.find(n=>n.bind)
  const phone=h.nodes.phone.find(n=>n.bind)
  const strokes=[8,3,6,8,3,8,8,2,15,8]
  for(const count of [1,4,5,6,10,5]) {
    shape.click()
    h.key(22)
    for(let i=0;i<34;i++) h.step(40)
    assert.ok(h.running())
    const frame=hud.bind.get()
    assert.equal(frame,phone.bind.get())
    for(const faces of frame.dice) {
      assert.equal(faces.length,count)
      for(const f of faces) {
        const expected=Array.from(f.text).reduce((n,d)=>n+strokes[Number(d)],0)
        assert.equal(f.label.length,expected,'full glyph for '+f.text)
      }
    }
    h.finish()
  }
})

test('full glyph preference applies mid-roll, during braking and after restart',async()=>{
  const store=new Map()
  async function setup(){
    const h=await host(false,'device',store)
    const button=prefix=>h.nodes.phone.find(n=>n.label?.get?.()?.startsWith(prefix))
    for(let i=0;i<5;i++) button('骰型').click()
    const phone=h.nodes.phone.find(n=>n.bind)
    const hud=h.nodes.glasses.find(n=>n.bind)
    return {h,toggle:button('完整字形'),phone,hud}
  }
  function full(board){
    const faces=board.bind.get().dice[0]
    assert.ok(faces.length>3)
    for(const f of faces) {
      const strokes=[8,3,6,8,3,8,8,2,15,8]
      assert.equal(f.label.length,Array.from(f.text).reduce((n,d)=>n+strokes[Number(d)],0))
    }
  }
  const {h,toggle,phone}=await setup()
  assert.match(toggle.label.get(),/减速/)
  h.key(22)
  h.step(40)
  for(const f of phone.bind.get().dice[0]) assert.equal(f.label.length,fastStrokeCount(f.text))
  toggle.click()
  h.step(40)
  full(phone)
  toggle.click()
  h.step(40)
  for(const f of phone.bind.get().dice[0]) assert.equal(f.label.length,fastStrokeCount(f.text))
  for(let i=0;i<8;i++) h.step(40)
  full(phone)
  h.finish()
  toggle.click()
  await flush()
  const next=await setup()
  assert.match(next.toggle.label.get(),/全程/)
  next.h.key(22)
  next.h.step(40)
  full(next.hud)
  next.h.finish()
})

test('small host timing jitter does not cost an entire HUD tick',async()=>{
  for(const count of [1,2,3]) {
    const h=await host()
    const hud=h.nodes.glasses.find(n=>n.bind)
    const change=h.nodes.phone.find(n=>n.label?.get?.()?.startsWith('骰子数量'))
    for(let i=1;i<count;i++) change.click()
    h.key(22)
    const ticks=[]
    let previous=hud.bind.get()
    for(let i=0;i<24;i++) {
      h.step([40,40,39,41][i%4])
      const frame=hud.bind.get()
      if(frame!==previous) {
        ticks.push(i)
        renderHud(hud)
        previous=frame
      }
    }
    const stride=count===1?2:3
    assert.deepEqual(ticks,Array.from({length:24/stride},(_,i)=>i*stride))
    h.finish()
  }
})

test('a touch begun during rolling cannot trigger another roll on release',async()=>{
  const h=await host()
  h.key(22)
  for(let i=0;i<30;i++) h.step(40)
  const touch={phase:'start',pointerId:1,x:0,y:0,timestamp:1200}
  h.touch(touch)
  h.finish()
  h.touch({...touch,phase:'end',x:60,timestamp:1700})
  assert.ok(!h.running())
})
