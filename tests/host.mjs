import test from 'node:test'
import {randomInt} from 'node:crypto'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const bundle=readFileSync('build/intermediate/main.js','utf8')
const flush=()=>new Promise(resolve=>setImmediate(resolve))
async function host(deny=false,coordinateFrame='device',store=new Map(),draw=randomInt) {
  let now=0, tick, interval, stops=0, starts=0, scene
  const visListeners=[]
  const nodes={phone:[],glasses:[]}, scenes={}
  const noop=()=>{}
  const ui=(props,children)=>{
    const node={...props,style(){return this},onClick(fn){this.click=fn;return this},
      alert(p){if(typeof p?.content==='function') p.content();return this}}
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
      onSceneVisibilityChanged(fn){visListeners.push(fn);return ()=>{const i=visListeners.indexOf(fn);if(i>=0) visListeners.splice(i,1)}},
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
    Dimension:{percent:x=>x},Scroll:ui,Stack:ui,Column:ui,Row:ui,Image:ui,Space:noop,Custom:ui,Text:ui,Button:ui,
    withUIConfigure(fn,args,configure){return configure(fn(...args))}
  }
  runInNewContext(bundle,{rapp,__appRuntimeMeta:{argv:[]},console:{warn:noop}})
  await flush()
  const send=(Event,data)=>scenes.glasses.onInputEvent(Object.assign(new Event(),data))
  const emitVis=(target,visible)=>{for(const fn of visListeners.slice()) fn({target,visible})}
  return {
    nodes,scenes,
    visibility:visible=>emitVis('glasses',visible),
    phoneVisibility:visible=>emitVis('phone',visible),
    key:code=>send(rapp.KeyEvent,{code}),
    touch:data=>send(rapp.TouchEvent,data),
    gyro:(streamId,i,x,y=0,z=0)=>send(rapp.IMUEvent,{streamId,gyroscope:{timestampUs:i*20000,clockId:1,x,y,z}}),
    leases:()=>[starts,stops],running:()=>!!tick,
    interval:()=>interval,
    advanceClock(ms){now+=ms},
    step(ms){now+=ms;tick()},
    finish(){for(let i=0;i<240 && tick;i++) {now+=interval;tick()} assert.ok(!tick)}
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
  phoneRoll(h).click()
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
      drawCircle(p){assert.ok(p.color===0 || p.color===0x16161b); dots++}
    }
    board.draw({canvas,rect:{x:0,y:0,width:540,height:220},
      context:new (board.bind.get().constructor)([{x:270,y:110,orientation:[0.25,0.5,0,Math.sqrt(0.6875)]}])})
    assert.equal(depth,0)
    assert.equal(colors.size,3)
    assert.equal(dots,9) // front, bottom, left
  }
})

for(const size of [2,3,4,6]) test('menu blocks motion, selects '+size+' dice via left swipes and reports sum',async()=>{
  const h=await host()
  if(size>4) h.nodes.phone.find(n=>n.label?.get?.()?.startsWith('更多骰子')).click()
  const tap=()=>h.touch({legacyClick:true})
  const left=()=>h.key(21)
  const right=()=>h.key(22)
  const labels=()=>h.nodes.glasses.filter(n=>n.str).map(n=>n.str.get())
  tap()
  assert.match(labels().at(-1),/^普通骰 · 1 颗/)
  for(let i=0;i<45;i++) h.gyro(1,i,i<22?0:1)
  assert.ok(!h.running())
  for(let i=1;i<size;i++) left()
  assert.ok(labels().at(-1).startsWith('普通骰 · '+size+' 颗'))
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
  // Re-opening menu lands directly on the current dice count (selection = 7 - size).
  tap()
  assert.equal(frame.get().selection,7-size)
  tap()
  assert.equal(labels().at(-1),previous)
  tap()
  for(let i=1;i<size;i++) right()
  tap()
  assert.equal(frame.get().dice.length,1)
})

test('carousel menu renders center highlight, neighbors, polyhedra icons and progress dots',async()=>{
  const h=await host()
  const board=h.nodes.glasses.find(n=>n.draw)
  h.key(23)
  // Default is index 5 (D6 × 1). Swipe left to 2 dice, then right to D4 and D100.
  for(const action of [null,()=>h.key(21),()=>h.key(22),()=>h.key(22),()=>{for(let i=0;i<6;i++) h.key(22)}]) {
    if(action) { action(); h.step(180) }
    let rects=0, lines=0, circles=0
    const checkPaint=p=>{if(p?.strokeWidth!==undefined) assert.ok(p.strokeWidth>0)}
    const canvas={
      save(){},restore(){},translate(){},scale(){},
      drawRect(p){checkPaint(p);rects++},
      drawLine(p){checkPaint(p);lines++},
      drawCircle(p){checkPaint(p);circles++}
    }
    board.draw({context:board.bind.get(),canvas,rect:{x:0,y:0,width:540,height:188}})
    assert.ok(rects>=4) // track + thumb + visible cards
    assert.ok(lines>0) // chevrons and/or polyhedron icon strokes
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
  h.key(23) // opens at default index 5 (selection 6 = D6 × 1)
  assert.equal(view().selection,6)
  assert.equal(view().menuPos,5)
  touch('start',0)
  touch('move',-19) // swipe left -> D6 × 2 (index 4, selection 5)
  assert.equal(view().selection,5)
  assert.equal(h.interval(),60)
  renderHud(h.nodes.glasses.find(n=>n.bind))
  h.step(60)
  assert.ok(view().menuPos>4 && view().menuPos<5)
  touch('move',-100)
  touch('end',-100)
  assert.equal(view().selection,5)
  h.key(21) // swipe left -> D6 × 3 (index 3, selection 4)
  assert.equal(view().selection,4)
  h.key(23)
  assert.equal(view().selection,0)
  assert.equal(view().dice.length,3)
  assert.ok(!h.running())
  h.key(21)
  assert.equal(h.interval(),20)
  h.finish()
})

test('menu timers stop at 140 ms or on hide, and drift cannot confirm a choice',async()=>{
  const h=await host()
  const view=()=>h.nodes.glasses.find(n=>n.draw).bind.get()
  h.key(23)
  h.key(22) // swipe right -> D4 (index 6, selection 7)
  h.step(140)
  assert.equal(view().menuPos,6)
  assert.ok(!h.running())
  for(const [phase,x] of [['start',0],['move',15],['end',1]])
    h.touch({phase,x,y:0,timestamp:1,pointerId:2})
  assert.equal(view().selection,7)
  h.key(21)
  h.visibility(false)
  assert.ok(!h.running())
  assert.equal(view().selection,0)
})

test('carousel menu opens at current polyhedron and navigates right from D4 to D100',async()=>{
  const h=await host()
  const view=()=>h.nodes.glasses.find(n=>n.draw).bind.get()
  const caption=()=>h.nodes.glasses.filter(n=>n.str).at(-1).str.get()
  // Open at default (D6 × 1, index 5) and swipe right 6 times to D20 (index 11, selection 12)
  h.key(23)
  for(let i=0;i<6;i++) h.key(22)
  assert.match(caption(),/^二十面骰 D20/)
  h.key(23) // confirm D20
  assert.equal(view().selection,0)
  assert.equal(view().dice[0][0].sides,20)
  // Re-opening menu from D20 lands directly on D20 (selection 12)
  h.key(23)
  assert.equal(view().selection,12)
  assert.equal(view().menuPos,11)
  // Swipe right once -> D100 (selection 13), extra right swipe clamps at D100
  h.key(22)
  h.key(22)
  assert.equal(view().selection,13)
  assert.match(caption(),/^百分骰 D100/)
  h.key(23)
  assert.equal(view().dice.length,2)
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
  const launchDelta=(r,y,z)=>{
    const hud=r.nodes.glasses.find(n=>n.bind)
    const before=hud.bind.get().dice[0][0]
    for(let i=0;i<42;i++) r.gyro(1,i,0,i<23?0:y,i<23?0:z)
    assert.ok(r.running())
    r.step(40)
    const after=hud.bind.get().dice[0].reduce((a,b)=>a.nz>b.nz?a:b)
    r.finish()
    return {dx:after.x-before.x,dy:after.y-before.y}
  }
  assert.ok(launchDelta(h,0,-1).dx<0) // inverted horizontal -> launches left
  const fresh=await host(false,'sensor',store)
  assert.ok(launchDelta(fresh,-1,0).dy<0) // non-inverted vertical -> launches up
  fresh.nodes.phone.find(n=>n.label?.get?.()?.includes('左右方向')).click()
  const again=await host(false,'sensor',store)
  assert.ok(launchDelta(again,0,-1).dx>0) // flipped again -> launches right
})

test('delayed HUD: manual repeats are ignored, motion resumes twice and scores once',async()=>{
  const h=await host()
  const hud=h.nodes.glasses.find(n=>n.bind)
  const phone=h.nodes.phone.find(n=>n.bind)
  const text=()=>h.nodes.phone.map(n=>n.str?.get?.())
  const launch=phoneRoll(h)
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
})

test('hiding the HUD during a provisional result releases the phone',async()=>{
  const h=await host()
  h.key(22)
  for(let n=0;n<40;n++) h.step(40)
  assert.ok(h.running())
  h.visibility(false)
  h.step(40)
  assert.ok(!h.running())
  phoneRoll(h).click()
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
  const canvas={save(){},restore(){},translate(){},rotate(){},scale(){},drawRect(){},drawCircle(){},drawLine(){}}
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

function phonePicker(h) {
  // In Phone.buildContent(): Stack with gravity 'center' and click:
  // [0] = '完成', [1..8] = 8 dice tiles (普通骰, D4, D6, D8, D10, D12, D20, D100),
  // [9..14] = 6 count pills (1..6), [15] = '投骰子'.
  const stacks=h.nodes.phone.filter(n=>n.gravity==='center' && n.click)
  const tiles=stacks.slice(1,9)
  const pills=stacks.slice(9,15)
  return {tiles,pills}
}
function phoneRoll(h) {
  return h.nodes.phone.filter(n=>n.gravity==='center' && n.click).at(-1)
}

test('phone cycles every die, uses correct SDK ranges and draws matching results',async()=>{
  const calls=[]
  const h=await host(false,'device',new Map(),(lo,hi)=>{calls.push([lo,hi]);return hi-1})
  const {tiles}=phonePicker(h)
  const shapeText=h.nodes.phone.find(n=>n.str?.get?.()==='普通骰')
  const hud=h.nodes.glasses.find(n=>n.bind)
  const order=[[4,1],['6n',2],[8,3],[10,4],[12,5],[20,6],[100,7],[6,0]]
  for(const [sides,tileIdx] of order) {
    tiles[tileIdx].click()
    assert.ok(shapeText.str.get().includes(sides===6?'普通骰':sides==='6n'?'D6 六面骰':'D'+sides))
    h.key(22)
    h.finish()
    if(sides===100) {
      assert.deepEqual(calls.slice(-2),[[1,11],[1,11]])
      assert.equal(hud.bind.get().dice.length,2)
      assert.ok(h.nodes.glasses.some(n=>n.str?.get?.()==='00  ·  0  →  100 点'))
      assert.ok(h.nodes.phone.some(n=>n.str?.get?.()==='最近点数    100'))
      continue
    }
    const maxFace=sides==='6n'?6:sides
    assert.deepEqual(calls.at(-1),[1,maxFace+1])
    assert.ok(h.nodes.glasses.some(n=>n.str?.get?.()===maxFace+' 点'))
    let clips=0, lines=0, circles=0
    const canvas={save(){},restore(){},translate(){},scale(){},rotate(){},drawRect(){},
      drawCircle(){circles++},clipRect(){clips++},drawLine(){lines++}}
    hud.draw({canvas,context:hud.bind.get(),rect:{x:0,y:0,width:540,height:188}})
    assert.equal(clips,0)
    if(sides!==6) {
      assert.equal(circles,0)
      const faces=hud.bind.get().dice[0]
      assert.ok(faces[0].label.length>0)
      if(sides==='6n') {
        assert.equal(faces.length,1)
        assert.equal(faces[0].edges.length,16) // 4 square edges
      }
      if(sides===4 || sides===8) assert.equal(faces.filter(f=>f.label.length).length,sides===8?4:1)
      if(typeof sides==='number' && sides>=10) {
        assert.equal(faces.filter(f=>f.label.length).length,sides===20?10:sides===12?6:5)
      }
      assert.equal(lines,faces.reduce((n,f)=>n+(f.edges.length+f.label.length)/4,0))
    }
  }
})

function fastStrokeCount(text) {
  const strokes=[4,1,3,4,3,5,5,2,5,5]
  return Array.from(text).reduce((n,d)=>n+strokes[Number(d)],0)
}

test('polyhedra lock both count controls and roll with untransformed edges',async()=>{
  const h=await host()
  const {tiles,pills}=phonePicker(h)
  const hud=h.nodes.glasses.find(n=>n.bind)
  pills[2].click() // 3 pipped D6 dice
  assert.equal(hud.bind.get().dice.length,3)
  // Numeric D6 and all other polyhedra are single-die only (D100 fixed at 2).
  for(const [sides,tileIdx] of [['6n',2],[4,1],[8,3],[10,4],[12,5],[20,6],[100,7]]) {
    tiles[tileIdx].click()
    pills[2].click() // ignored for numeric D6 and polyhedra
    assert.equal(hud.bind.get().dice.length,sides===100?2:1)
    h.key(22)
    assert.ok(h.running())
    for(let i=0;i<15;i++) {
      h.step(40)
      const context=hud.bind.get()
      assert.equal(context.dice.length,sides===100?2:1)
      assert.equal(context.dice[0][0].sides,sides===100?10:sides==='6n'?6:sides)
      let lines=0,circles=0
      const canvas={save(){},restore(){},translate(){},scale(){},
        drawLine(p,...args){assert.ok(args.every(Number.isFinite));lines++},
        drawCircle(){circles++}}
      hud.draw({canvas,context,rect:{x:0,y:0,width:540,height:188}})
      assert.equal(circles,0)
      let expected=0
      for(const faces of context.dice) {
        assert.ok(faces[0].label.length>0)
        for(const face of faces) {
          assert.equal(face.edges.length%4,0)
          assert.equal(face.label.length%4,0)
          expected+=(face.edges.length+face.label.length)/4
        }
      }
      assert.equal(lines,expected)
      if(i<9) assert.ok(lines<=({4:22,'6n':28,8:32,10:44,12:56,20:76,100:104})[sides])
    }
    h.finish()
  }
  tiles[0].click() // back to 普通骰
  h.key(23)
  h.key(21)
  h.key(23)
  assert.equal(hud.bind.get().dice.length,2)
})

test('front numerals stay upright, separated and inside the D20 face',async()=>{
  let value=1
  const h=await host(false,'device',new Map(),()=>value)
  phonePicker(h).tiles[6].click() // D20
  const hud=h.nodes.glasses.find(n=>n.bind)
  for(;value<=20;value++) {
    h.key(22)
    h.finish()
    assert.ok(h.nodes.glasses.some(n=>n.str?.get?.()===value+' 点'))
    const f=hud.bind.get().dice[0][0]
    // Compute face centroid from projected triangle vertices in f.edges.
    const verts=[]
    for(let i=0;i<f.edges.length;i+=4) verts.push([f.edges[i],f.edges[i+1]])
    const cx=verts.reduce((s,v)=>s+v[0],0)/verts.length
    const cy=verts.reduce((s,v)=>s+v[1],0)/verts.length
    assert.ok(f.label.length>=8)
    let hasDiag=false
    for(let i=0;i<f.label.length;i+=4) {
      const [ax,ay,bx,by]=[f.label[i],f.label[i+1],f.label[i+2],f.label[i+3]]
      assert.ok(Math.hypot(ax-cx,ay-cy)<18)
      assert.ok(Math.hypot(bx-cx,by-cy)<18)
      if(value>=10) {
        assert.ok(Math.abs(ax-cx)>1.5)
        assert.ok(Math.abs(bx-cx)>1.5)
      }
      if(Math.abs(ax-bx)>2 && Math.abs(ay-by)>2) hasDiag=true
    }
    if([1,2,4,7].includes(value)) assert.ok(hasDiag)
  }
})

test('all visible labels use full strokes on the final frame before HUD acknowledgement',async()=>{
  const h=await host(false,'device',new Map(),()=>1)
  const {tiles}=phonePicker(h)
  const hud=h.nodes.glasses.find(n=>n.bind)
  const phone=h.nodes.phone.find(n=>n.bind)
  for(const [tileIdx,count] of [[1,1],[2,1],[3,4],[4,5],[5,6],[6,10],[7,5]]) {
    tiles[tileIdx].click()
    h.key(22)
    for(let i=0;i<34;i++) h.step(40)
    assert.ok(h.running())
    const frame=hud.bind.get()
    assert.equal(frame,phone.bind.get())
    for(const faces of frame.dice) {
      assert.equal(faces.length,count)
      // Face 1 uses full glyph (3 strokes = 12 numbers), and by default all visible faces have labels.
      assert.equal(faces[0].label.length,faces[0].sides===10 && faces===frame.dice[0] && frame.dice.length===2?44:12)
      for(const f of faces) assert.ok(f.label.length>=8)
    }
    h.finish()
  }
})

test('full glyph preference applies mid-roll, during braking and after restart',async()=>{
  const store=new Map()
  async function setup(){
    const h=await host(false,'device',store,()=>20)
    phonePicker(h).tiles[6].click() // D20
    const phone=h.nodes.phone.find(n=>n.bind)
    const hud=h.nodes.glasses.find(n=>n.bind)
    const toggle=h.nodes.phone.find(n=>n.label?.get?.()?.startsWith('完整字形'))
    return {h,toggle,phone,hud}
  }
  const leadStrokes=board=>board.bind.get().dice[0][0].label.length/4
  const {h,toggle,phone}=await setup()
  assert.match(toggle.label.get(),/减速/)
  h.key(22)
  h.step(40)
  const compactCount=leadStrokes(phone)
  toggle.click()
  h.step(40)
  const fullCount=leadStrokes(phone)
  assert.ok(fullCount>=compactCount)
  toggle.click()
  h.step(40)
  for(let i=0;i<8;i++) h.step(40)
  assert.ok(leadStrokes(phone)>0)
  h.finish()
  toggle.click()
  await flush()
  const next=await setup()
  assert.match(next.toggle.label.get(),/全程/)
  next.h.key(22)
  next.h.step(40)
  assert.ok(leadStrokes(next.hud)>0)
  next.h.finish()
})

test('small host timing jitter does not cost an entire HUD tick',async()=>{
  for(const count of [1,2,3]) {
    const h=await host()
    const hud=h.nodes.glasses.find(n=>n.bind)
    phonePicker(h).pills[count-1].click()
    h.key(22)
    const ticks=[]
    let previous=hud.bind.get()
    for(let i=0;i<24;i++) {
      h.step([20,20,19,21][i%4])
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

test('locked phone skips phone renders and avoids wasted snapshots between HUD ticks',async()=>{
  const h=await host()
  const hud=h.nodes.glasses.find(n=>n.bind)
  const phone=h.nodes.phone.find(n=>n.bind)
  h.phoneVisibility(false)
  const beforePhone=phone.bind.get()
  h.key(22)
  let hudUpdates=0, prevHud=hud.bind.get()
  for(let i=0;i<24;i++) {
    h.step(20)
    assert.equal(phone.bind.get(),beforePhone)
    const cur=hud.bind.get()
    if(cur!==prevHud) {
      hudUpdates++
      // Serial only increments when HUD actually needs a frame (no wasted phone snapshots).
      assert.equal(cur.serial,prevHud.serial+1)
      renderHud(hud)
      prevHud=cur
    }
  }
  assert.ok(hudUpdates>=12)
  h.finish()
  assert.equal(phone.bind.get(),beforePhone)
  // Unlocking phone immediately syncs the settled resting pose.
  h.phoneVisibility(true)
  assert.notEqual(phone.bind.get(),beforePhone)
  assert.deepEqual(phone.bind.get().dice,hud.bind.get().dice)
})

test('IMU events drive animation smoothly at 25 FPS even when lock-screen timers are throttled',async()=>{
  const h=await host()
  const hud=h.nodes.glasses.find(n=>n.bind)
  h.phoneVisibility(false)
  h.key(22)
  let updates=0, prev=hud.bind.get()
  // Simulate setInterval being completely stalled while 50Hz IMU still fires.
  for(let i=1;i<=30;i++) {
    h.advanceClock(20)
    h.gyro(1,i,0.05)
    const cur=hud.bind.get()
    if(cur!==prev) {
      updates++
      renderHud(hud)
      prev=cur
    }
  }
  // 600ms / 40ms = 15 HUD frames (no 80ms aliasing!).
  assert.equal(updates,15)
  h.finish()
})

test('delayed HUD draw callback catches up immediately without waiting for next timer tick',async()=>{
  const h=await host()
  const hud=h.nodes.glasses.find(n=>n.bind)
  h.key(22)
  h.step(20)
  const first=hud.bind.get()
  // Advance past nextDue (40ms) without acknowledging the first draw yet.
  h.step(20)
  h.step(20)
  assert.equal(hud.bind.get(),first)
  // Once HUD draw finally completes, microtask immediately pushes the next frame.
  renderHud(hud,first)
  await flush()
  assert.notEqual(hud.bind.get(),first)
  h.finish()
})

test('switching dice preserves each die type last stopped pose and history',async()=>{
  let nextVal=18
  const h=await host(false,'device',new Map(),()=>nextVal)
  const {tiles}=phonePicker(h)
  const hud=h.nodes.glasses.find(n=>n.bind)
  const caption=()=>h.nodes.glasses.filter(n=>n.str).at(-1).str.get()
  // Roll D20 -> 18
  tiles[6].click()
  h.key(22)
  h.finish()
  assert.equal(caption(),'18 点')
  const d20Pose=hud.bind.get().dice
  // Switch to 普通骰 and roll -> 5
  nextVal=5
  tiles[0].click()
  h.key(22)
  h.finish()
  assert.equal(caption(),'5 点')
  // Switch back to D20 -> immediately restores 18 and its stopped pose
  tiles[6].click()
  assert.equal(caption(),'18 点')
  assert.deepEqual(hud.bind.get().dice,d20Pose)
  assert.ok(h.nodes.phone.some(n=>n.str?.get?.()==='最近点数    18'))
})

test('moreDice setting defaults to max 4 dice, unlocks 5-6 when enabled, and clamps back on disable',async()=>{
  const store=new Map()
  const h=await host(false,'device',store)
  const {pills}=phonePicker(h)
  const hud=h.nodes.glasses.find(n=>n.bind)
  const toggle=h.nodes.phone.find(n=>n.label?.get?.()?.startsWith('更多骰子'))
  assert.match(toggle.label.get(),/关闭/)
  // Default cap is 4 dice on both phone pills and glasses carousel menu.
  pills[3].click()
  assert.equal(hud.bind.get().dice.length,4)
  pills[5].click()
  assert.equal(hud.bind.get().dice.length,4)
  h.key(23) // opens at 4 dice (selection 3)
  h.key(21) // swipe left clamps at 4 dice
  assert.equal(hud.bind.get().selection,3)
  h.key(23)
  // Enable moreDice -> unlocks 5 and 6 dice and persists.
  toggle.click()
  assert.match(toggle.label.get(),/开启/)
  pills[5].click()
  assert.equal(hud.bind.get().dice.length,6)
  // Disabling moreDice while on 6 dice automatically clamps back to 4 dice.
  toggle.click()
  assert.equal(hud.bind.get().dice.length,4)
})

test('head motion triggers immediately after startup without requiring an initial still wait',async()=>{
  const h=await host()
  // Immediately turn head (no initial zero-motion samples!) — should launch right after the 200ms integration window.
  for(let i=1;i<=12;i++) h.gyro(1,i,1)
  assert.ok(h.running())
  h.finish()
})

test('frontOnly setting defaults to all visible faces and toggles to front-only mode',async()=>{
  const store=new Map()
  const h=await host(false,'device',store,()=>20)
  const {tiles}=phonePicker(h)
  const hud=h.nodes.glasses.find(n=>n.bind)
  const toggle=h.nodes.phone.find(n=>n.label?.get?.()?.startsWith('多面数字'))
  assert.match(toggle.label.get(),/全部显示/)
  tiles[6].click() // D20
  assert.equal(hud.bind.get().dice[0].filter(f=>f.label.length>0).length,10)
  toggle.click()
  assert.match(toggle.label.get(),/仅正面/)
  assert.equal(hud.bind.get().dice[0].filter(f=>f.label.length>0).length,1)
  toggle.click()
  assert.equal(hud.bind.get().dice[0].filter(f=>f.label.length>0).length,10)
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
