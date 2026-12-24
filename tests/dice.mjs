import test from 'node:test'
import {randomInt} from 'node:crypto'
const drawFace=()=>randomInt(1,7)
import assert from 'node:assert/strict'
import {Die,Gesture,Tray,thresholds} from '../src/physics.ts'
import {visibleFaces,pips,front,faceNormal} from '../src/cube.ts'

function rig(axes=true) {
  const die=new Die(drawFace), gesture=new Gesture()
  let t=0
  function send(n,x=0,y=0,z=0,step=20000,clockId=1) {
    for(let i=0;i<n;i++)
      gesture.feed({x,y,z,timestampUs:t+=step,clockId},die,axes)
  }
  send(22)
  return {die,gesture,send}
}

function seeded(seed) {
  return ()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
}

test('final face grows continuously for the last 560 ms and scores without a hold',()=>{
  let expected=1
  const d=new Die(()=>expected), random=seeded(921)
  const seen=new Set()
  for(let i=1;i<=600;i++) {
    expected=i%6+1
    assert.ok(d.launch(1,1,random))
    assert.equal(d.launch(),false)
    d.advance(0.77)
    const face=front(d.orientation).index+1
    assert.equal(face,expected)
    let depth=0
    for(let n=0;n<28;n++) {
      const f=front(d.orientation)
      assert.equal(f.index+1,face)
      assert.ok(f.normal[2]>=depth-1e-12)
      depth=f.normal[2]
      d.advance(0.02)
    }
    const held=d.orientation
    assert.equal(d.count,i)
    d.advance(0.09)
    assert.deepEqual(d.orientation,held)
    assert.equal(visibleFaces(d.orientation).length,1)
    assert.equal(pips[face-1].length,face)
    assert.equal(d.face,face)
    assert.equal(d.count,i)
    assert.equal(d.rolling,false)
    seen.add(face)
    const pose={...d}
    d.advance(20)
    assert.deepEqual({...d},pose)
  }
  assert.equal(seen.size,6)
})
test('sub-threshold drift, alternating vibration and isolated spikes do not accumulate',()=>{
  const {die,send}=rig()
  die.launch()
  die.advance(2)
  const pose={...die}
  send(1000,0.25)
  send(25)
  for(let i=0;i<500;i++) {send(1,2);send(1,-2)}
  send(30)
  send(1,80)
  send(25)
  assert.deepEqual({...die},pose)
})
test('thresholds use net displacement, including uncalibrated sensor frame',()=>{
  for(const deg of thresholds) {
    const {gesture,die,send}=rig(false)
    gesture.degrees=deg
    const rate=deg*Math.PI/180/0.29
    send(14,0,0,rate)
    assert.equal(die.rolling,false)
    send(1,0,0,rate)
    assert.equal(die.rolling,true)
  }
})
for(const axes of [true,false]) test('sustained shaking, release, resume and lock: device axes '+axes,()=>{
  const {die,send}=rig(axes)
  send(16,1)
  assert.ok(die.rolling)
  const face=die.face
  for(let i=0;i<600;i++) {
    const before=die.orientation
    send(1,1.4*Math.cos(i*0.16))
    die.advance(0.02)
    assert.ok(die.rolling)
    assert.notEqual(die.orientation,before)
    assert.equal(die.count,0)
  }
  die.advance(0.78)
  assert.ok(die.rolling)
  for(let i=0;i<60;i++) { send(1,1); die.advance(0.02) }
  assert.ok(die.rolling)
  // Start the re-arm test at the first settled frame.
  for(let i=0;i<65 && die.rolling;i++) { send(1,0.12); die.advance(0.02) }
  assert.equal(die.face,front(die.orientation).index+1)
  assert.equal(die.count,1)
  assert.equal(die.rolling,false)
  send(10)
  send(20,1)
  assert.equal(die.rolling,false)
  send(20)
  send(20,1)
  assert.ok(die.rolling)
})
test('lost samples and clock changes invalidate the gesture',()=>{
  for(const [step,id] of [[200000,1],[20000,2]]) {
    const {die,send}=rig()
    // Each 4.6° segment is below the new vertical threshold on its own.
    send(10,0.4)
    send(1,0.4,0,0,step,id)
    send(10,0.4,0,0,20000,id)
    assert.equal(die.rolling,false)
    send(20,0,0,0,20000,id)
    send(20,1,0,0,20000,id)
    assert.ok(die.rolling)
  }
})
test('head direction affects trajectory and rebounds stay inside HUD',()=>{
  for(const dir of [-1,1]) {
    const {die,send}=rig()
    send(14,0,dir)
    die.advance(0.05)
    assert.ok((die.x-270)*dir<0)
    const face=die.face
    for(let i=0;i<80;i++) {
      send(1,4,-5,3)
      die.advance(0.02)
      assert.ok(die.x>=66 && die.x<=474 && die.y>=66 && die.y<=154)
      assert.equal(die.face,face)
    }
    assert.ok(die.rolling)
    die.advance(1.5) // lost IMU must not leave a never-ending roll
    assert.equal(die.rolling,false)
  }
})

test('three moving dice share a tray, stay separated and settle together',async()=>{
  const tray=new Tray(3,drawFace)
  tray.launch(1,1,seeded(711))
  tray.advance(0.26)
  assert.notDeepEqual(tray.dice[0].orientation,tray.dice[1].orientation)
  for(let i=0;i<200;i++) {
    tray.nudge({x:1,y:1,z:1},0.02,false)
    tray.advance(0.02)
    for(const a of tray.dice) for(const b of tray.dice) {
      if(a!==b) assert.ok(Math.hypot(b.x-a.x,b.y-a.y)>=99.95)
    }
    assert.ok(tray.dice.every(d=>d.rolling))
  }
  tray.advance(1.5)
  assert.ok(tray.dice.every(d=>!d.rolling && d.count===1))
})

test('six moving D6 dice share a tray, stay separated and settle together',()=>{
  const tray=new Tray(6,drawFace)
  assert.equal(tray.dice.length,6)
  for(const a of tray.dice) for(const b of tray.dice) {
    if(a!==b) assert.ok(Math.hypot(b.x-a.x,b.y-a.y)>=99.95)
  }
  tray.launch(1,1,seeded(909))
  for(let i=0;i<200;i++) {
    tray.nudge({x:1,y:1,z:1},0.02,false)
    tray.advance(0.02)
    for(const a of tray.dice) {
      assert.ok(a.x>=53.9 && a.x<=486.1 && a.y>=53.9 && a.y<=166.1)
      for(const b of tray.dice) {
        if(a!==b) assert.ok(Math.hypot(b.x-a.x,b.y-a.y)>=99.95)
      }
    }
    assert.ok(tray.dice.every(d=>d.rolling))
  }
  tray.advance(1.5)
  assert.ok(tray.dice.every(d=>!d.rolling && d.count===1))
})

test('calibrated head turns and nods launch in the measured direction for all dice',async()=>{
  const {mapped}=await import('../src/direction.ts')
  const axes={right:[0,0,-1],down:[0,1,0]}
  for(const [dx,dy] of [[1,0],[-1,0],[0,-1],[0,1],[1,1]]) {
    const g=new Gesture(), tray=new Tray(3,drawFace)
    const initial=tray.dice.map(d=>[d.x,d.y])
    for(let i=0;i<45;i++) {
      const v=i<25?0:1
      g.feed(mapped({timestampUs:i*20000,clockId:1,x:0,y:dy*v,z:-dx*v},axes),tray,true)
    }
    assert.ok(tray.rolling)
    tray.advance(0.04)
    tray.dice.forEach((d,i)=>{
      assert.equal(Math.sign(d.x-initial[i][0]),dx)
      assert.equal(Math.sign(d.y-initial[i][1]),dy)
    })
  }
})

test('integrated launch waits 200 ms, suppresses reversal and locks first 240 ms',()=>{
  const {die,send}=rig()
  send(5,0,-3.5)
  assert.equal(die.rolling,false)
  send(5,0,3.5)
  assert.equal(die.rolling,false)
  send(28)
  send(8,0,-2.5)
  assert.equal(die.rolling,false)
  send(2,0,1)
  assert.ok(die.rolling)
  for(let i=0;i<6;i++) {
    const x=die.x
    send(2,4,6)
    die.advance(0.04)
    assert.ok(die.x>x)
    assert.equal(die.y,110)
  }
  die.advance(2)
  assert.notEqual(die.x,270)
  assert.equal(die.y,110)
})

test('irregular samples are weighted by elapsed time, not by event count',()=>{
  const {die,send}=rig()
  send(3,0,-2.6,0,60000)
  send(6,0,1,0,5000)
  assert.ok(die.rolling)
  die.advance(0.08)
  assert.ok(die.x>270)
})

test('dice keep their resting positions and relaunch from there for every starting position',()=>{
  for(const size of [1,2,3]) for(let i=0;i<size;i++) {
    const d=new Die(drawFace,i,size)
    const center=d.x
    d.launch(1,1,seeded(31))
    d.advance(1.6)
    const rest=[d.x,d.y]
    assert.notEqual(d.x,center)
    assert.notEqual(d.y,110)
    d.advance(30)
    assert.deepEqual([d.x,d.y],rest)
    d.launch(-1,0)
    assert.deepEqual([d.x,d.y],rest)
  }
})

test('an outward throw at the edge rebounds immediately without recentering',()=>{
  const d=new Die(drawFace)
  d.x=473
  d.y=150
  d.launch(1,0)
  d.advance(0.01)
  assert.equal(d.x,474)
  d.advance(0.04)
  assert.ok(d.x<474 && d.x>440)
  d.advance(2)
  assert.equal(d.y,150)
})

test('6000 paired throws: selectively resuming non-sixes never changes a face',()=>{
  const initial=Array(6).fill(0), final=Array(6).fill(0)
  const cosmetic=seeded(105)
  let calls=0, resumed=0
  for(let i=0;i<6000;i++){
    const d=new Die(()=>{calls++;return drawFace()})
    d.launch(1,0,cosmetic)
    d.advance(1.6,true)
    const first=front(d.orientation).index
    initial[first]++
    if(first!==5) {
      resumed++
      for(let j=0;j<26;j++){
        d.nudge({x:1.5,y:-0.8,z:0},0.02,true)
        d.advance(0.02,true)
      }
      assert.ok(!d.ready)
      d.advance(1.6,true)
    }
    d.commit()
    assert.equal(front(d.orientation).index,first)
    assert.equal(d.face,first+1)
    final[d.face-1]++
  }
  assert.equal(calls,6000)
  assert.deepEqual(initial,final)
  console.log('Paired simulation', {initial,final,resumed})
})

test('all faces survive repeated motion during braking, alignment and hold',()=>{
  const cosmetic=seeded(75)
  for(let face=1;face<=6;face++){
    let calls=0
    const d=new Die(()=>{calls++;return face})
    d.launch(-1,0,cosmetic)
    for(const pause of [0.31,0.51,0.92,1.32,0.14,1.5]) {
      d.advance(pause,true)
      for(let j=0;j<12;j++) {
        d.nudge({x:1,y:-2,z:0},0.02,face%2===0)
        d.advance(0.02,true)
      }
    }
    d.advance(2,true)
    d.commit()
    assert.equal(calls,1)
    assert.equal(d.face,face)
    assert.equal(front(d.orientation).index+1,face)
  }
})

test('default and alternate launch gates distinguish yaw, pitch and diagonals',()=>{
  for(const [yaw,pitch] of [[10,6],[15,10],[22,15]]) {
    for(const sign of [-1,1]) {
      for(const [h,v,expected] of [[yaw-0.1,0,false],[yaw,0,true],[0,pitch-0.1,false],
        [0,pitch,true],[yaw*0.8,pitch*0.6,true],[yaw*0.6,pitch*0.6,false]]) {
        const {die,gesture,send}=rig()
        if(yaw!==10) gesture.degrees=yaw
        const rate=sign*Math.PI/180/0.24
        send(12,v*rate,h*rate)
        assert.equal(die.rolling,expected)
      }
    }
  }
})
test('sensitivity presets have no effect once the dice are rolling',()=>{
  const traces=thresholds.map(deg=>{
    const {gesture,send,die}=rig()
    gesture.degrees=deg
    die.launch(1,0,seeded(8),4)
    const path=[]
    for(let i=0;i<95;i++){
      send(1,i<45?0.42:0)
      die.advance(0.02)
      path.push([die.x,die.y,die.orientation,die.rolling])
    }
    return path
  })
  assert.deepEqual(traces[0],traces[1])
  assert.deepEqual(traces[0],traces[2])
})

test('head-on collision reverses travel and does not resample the outcome',()=>{
  let draws=0
  const tray=new Tray(2,()=>++draws)
  const [a,b]=tray.dice
  a.x=210; b.x=330; a.y=b.y=110
  a.launch(1,0)
  b.launch(-1,0)
  tray.advance(.04)
  const first=[a.x,b.x]
  tray.advance(.04)
  assert.ok(a.x<first[0] && b.x>first[1])
  tray.advance(2)
  assert.equal(draws,2)
  assert.deepEqual([a.face,b.face],[1,2])
})

test('vertically separated dice cross the center and results follow screen order',()=>{
  let draws=0
  const tray=new Tray(2,()=>++draws)
  const [a,b]=tray.dice
  a.y=55; b.y=165
  a.launch(1,0,seeded(62))
  b.launch(-1,0,seeded(77))
  tray.advance(2)
  assert.ok(a.x>270 && b.x<270)
  assert.deepEqual(tray.faces,[2,1])
})

for(const sides of [4,8]) test('D'+sides+' aligns each numbered face through shared collisions',()=>{
  const rng=seeded(77)
  for(let face=1;face<=sides;face++){
    const tray=new Tray(3,()=>face,undefined,sides)
    tray.launch(-1,0,rng)
    tray.advance(0.78)
    for(let i=0;i<30;i++){
      for(const d of tray.dice) {
        const visible=visibleFaces(d.orientation,sides)
        assert.equal(visible.reduce((a,b)=>a.normal[2]>b.normal[2]?a:b).index+1,face)
      }
      tray.advance(.02)
    }
    for(const d of tray.dice) {
      assert.equal(d.face,face)
      assert.ok(faceNormal(d.orientation,face,sides)[2]>0.999999)
    }
  }
})

for(const sides of [10,12,20]) test('D'+sides+' keeps every result facing forward throughout landing',()=>{
  const rng=seeded(765)
  let face=1
  const tray=new Tray(1,()=>face,undefined,sides)
  const d=tray.dice[0]
  for(;face<=sides;face++) {
    tray.launch(-1,0,rng)
    tray.advance(0.78)
    for(let i=0;i<30;i++){
      const visible=visibleFaces(d.orientation,sides)
      const lead=visible.reduce((a,b)=>a.normal[2]>b.normal[2]?a:b)
      assert.equal(lead.index+1,face)
      tray.advance(.02)
    }
    assert.equal(d.face,face)
    assert.ok(faceNormal(d.orientation,face,sides)[2]>0.999999)
  }
})

test('percentile dice cover 1–100 once and retain place across position swaps',()=>{
  const rng=seeded(6), scores=new Set()
  for(let a=0;a<10;a++) for(let b=0;b<10;b++) {
    const draws=[a||10,b||10]
    const tray=new Tray(2,()=>draws.shift(),undefined,100)
    tray.launch(-1,0,rng)
    tray.advance(1.5)
    const [tens,ones]=tray.dice
    assert.equal(tens.place,'tens')
    assert.equal(ones.place,'ones')
    tens.x=400
    ones.x=140
    for(const d of tray.dice) assert.ok(faceNormal(d.orientation,d.face,10)[2]>0.999999)
    const expected=(a*10+b)||100
    assert.deepEqual(tray.faces,[expected])
    scores.add(tray.faces[0])
  }
  assert.equal(scores.size,100)
})
