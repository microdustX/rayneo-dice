import {appContext,crypto,Button,Column,Custom,Dimension,Image,IMUEvent,KeyEvent,Row,Scroll,Space,Stack,
  Text,TouchEvent,UIScene,sensors,storage,state,type State,type IMULease,type InputEvent,type Size,type UI} from 'rapp'
import {Calibration,mapped,validAxes,type Axes} from './direction'
import {Tray,Gesture,thresholds} from './physics'
import type {Mode} from './cube'
import {corners,draw,drawDiceTile,Frame,menuItems,PickerState} from './draw'

const isPippedSix=(sides:Mode)=>sides===6
function createTray(size:number,sides:Mode=6) {
  return new Tray(size,()=>crypto.randomInt(1,sides===100?11:sides==='6n'?7:sides+1),()=>{
    result.set('随机数不可用，请重试')
    caption.set('本轮未开始，请重试')
  },sides)
}
let tray=createTray(1)
const gesture=new Gesture()
let selection=0 // 0 for play, 1..menuItems.length for highlighted carousel slot
let menuPos=5 // animated float position in menuItems (5 = default D6 × 1)
let pendingMenu=0
const frameMs=20
let serial=0, drawn=0
const glyphKey='always_full_glyphs'
let alwaysFull=false, glyphChanged=false
const glyphLabel=state('完整字形  ·  减速时显示')
function setGlyphMode(value:boolean) {
  alwaysFull=value
  glyphLabel.set(value?'完整字形  ·  全程显示':'完整字形  ·  减速时显示')
}
const moreDiceKey='more_dice'
let moreDice=false, moreDiceChanged=false
const moreDiceLabel=state('更多骰子  ·  关闭（最多 4 颗）')
const maxPipped=()=>moreDice?6:4
const minMenuIndex=()=>moreDice?0:2
let onLayoutUpdate:(()=>void)|undefined
function setMoreDice(value:boolean) {
  moreDice=value
  moreDiceLabel.set(value?'更多骰子  ·  开启（最多 6 颗）':'更多骰子  ·  关闭（最多 4 颗）')
  if(!value && tray.sides===6 && tray.dice.length>4 && !tray.rolling) choose(4,6)
  else syncPicker()
  onLayoutUpdate?.()
}
const frontOnlyKey='front_only_labels'
let frontOnly=false, frontOnlyChanged=false
const frontOnlyLabel=state('多面数字  ·  全部显示')
function setFrontOnly(value:boolean) {
  frontOnly=value
  frontOnlyLabel.set(value?'多面数字  ·  仅正面（更流畅）':'多面数字  ·  全部显示')
  if(!tray.rolling && !selection) {
    const pose=snapshot()
    frame.set(pose)
    phoneFrame.set(pose)
  }
}
const snapshot=(pos=menuPos)=>new Frame(tray.dice,selection,pos,++serial,alwaysFull,minMenuIndex(),frontOnly)
const rollLabel=state('投骰子')
let hudVisible=false, phoneVisible=true
let finalFrame:{serial:number,finish:()=>void}|undefined
let driveFrame:((fromTimer:boolean,catchUp?:boolean)=>void)|undefined
let menuTimer:ReturnType<typeof setInterval>|undefined
function stopMenuFeedback() {
  if(menuTimer!==undefined) clearInterval(menuTimer)
  menuTimer=undefined
}
const initial=snapshot(), edgeOpacity=state(1)
const frame=state(initial), phoneFrame=state(initial), result=state('准备投骰'), caption=state('普通骰  ·  滑动投骰  ·  轻点菜单')
const angleLabel=()=>'起投角度 · 左右 '+gesture.degrees+'° / 上下 '+gesture.verticalDegrees+'°'
const status=state('正在连接眼镜…'), sensitivity=state(angleLabel())
const history=state('最近点数'), busy=state(false)
const countDisabled=state(false)
const rollOpacity=state(1)
const picker=state(new PickerState(6,1,false,false))
const settingsOpen=state(false)
const pillBg=Array.from({length:6},(_,i)=>state(i===0?0xe6c98f:0x1b1b22))
const pillFg=Array.from({length:6},(_,i)=>state(i===0?0x111114:0xc5c0b6))
const extraPillOpacity=state(0)
function syncPicker() {
  const dis=busy.get(), max=tray.sides===6?maxPipped():0
  picker.set(new PickerState(tray.sides,tray.dice.length,dis,moreDice))
  extraPillOpacity.set(moreDice?1:0)
  for(let i=0;i<6;i++) {
    const allowed=(i+1)<=max && !dis
    const active=allowed && tray.dice.length===i+1
    pillBg[i].set(active?0xe6c98f:allowed?0x1b1b22:0x141419)
    pillFg[i].set(active?0x111114:allowed?0xc5c0b6:0x3e3d3a)
  }
}
function setBusy(value:boolean) {
  busy.set(value)
  rollOpacity.set(value?0.48:1)
  countDisabled.set(value || !isPippedSix(tray.sides))
  syncPicker()
}
const recent:number[]=[]
type SavedSession={tray:Tray,recent:number[],result:string,history:string}
const savedSessions=new Map<string,SavedSession>()
const sessionKey=(sides:Mode,size:number)=>sides===6?'6_'+size:String(sides)
let timer:ReturnType<typeof setInterval>|undefined
let active:Glasses|undefined

const horizontalLabel=state('左右方向 · 原向'), verticalLabel=state('上下方向 · 原向')
let reverseX=false, reverseY=false
function setAxes(x:boolean,y:boolean,arm=false) {
  const changed=x!==reverseX || y!==reverseY
  reverseX=x
  reverseY=y
  horizontalLabel.set('左右方向 · '+(x?'反转':'原向'))
  verticalLabel.set('上下方向 · '+(y?'反转':'原向'))
  if(changed) gesture.reset(arm)
}

const calibrationLabel=state('校准头动方向')
let calibration:Calibration|undefined
function cancelCalibration() {
  if(!calibration) return
  calibration=undefined
  gesture.reset(true)
  setBusy(false)
  caption.set(summary())
  calibrationLabel.set('校准头动方向')
}

const shapeNames:Record<Mode,string>={4:'四面骰',6:'普通骰','6n':'六面骰',8:'八面骰',10:'十面骰',12:'十二面骰',20:'二十面骰',100:'百分骰'}
const shapeTitle=(sides:Mode)=>sides===6?'普通骰':sides==='6n'?'D6 六面骰':'D'+sides+' '+shapeNames[sides]
const shapeLabel=state('普通骰')
const modeLabel=state('骰子数量  ·  1 颗')

function summary() {
  if(tray.sides===100) {
    if(!tray.count) return 'D100  ·  十位骰 + 个位骰'
    const {tens,ones,value}=tray.percentile
    return tens+'0  ·  '+ones+'  →  '+value+' 点'
  }
  if(!tray.count) return (tray.sides===6?'普通骰':tray.sides==='6n'?'D6':'D'+tray.sides)+'  ·  滑动投骰  ·  轻点菜单'
  const faces=tray.faces
  if(faces.length===1) return faces[0]+' 点'
  const sum=faces.reduce((a,b)=>a+b,0)
  return faces.length<=3
    ? faces.join(' + ')+'  =  '+sum+' 点'
    : faces.join('+')+' = '+sum+' 点'
}

function choose(size:number,sides:Mode=tray.sides) {
  if(tray.rolling) return
  stopMenuFeedback()
  selection=0
  gesture.reset(true)
  const maxCount=sides===6?maxPipped():sides===100?2:1
  size=sides===100?2:Math.max(1,Math.min(maxCount,size))
  const multi=isPippedSix(sides)
  if(size!==tray.dice.length || sides!==tray.sides) {
    // Save current die's stopped pose & history before switching.
    savedSessions.set(sessionKey(tray.sides,tray.dice.length),{
      tray,recent:recent.slice(),result:result.get(),history:history.get()
    })
    const key=sessionKey(sides,size)
    const restored=savedSessions.get(key)
    if(restored) {
      tray=restored.tray
      recent.length=0
      recent.push(...restored.recent)
      result.set(restored.result)
      history.set(restored.history)
    } else {
      tray=createTray(size,sides)
      recent.length=0
      history.set('最近点数')
      result.set('准备投骰')
    }
    shapeLabel.set(shapeTitle(sides))
    countDisabled.set(busy.get() || !multi)
    modeLabel.set(sides===100?'百分骰  ·  十位 + 个位':!multi?'骰子数量  ·  仅单颗':'骰子数量  ·  '+size+' 颗')
  }
  syncPicker()
  edgeOpacity.set(1)
  const pose=snapshot()
  frame.set(pose)
  phoneFrame.set(pose)
  caption.set(summary())
}

function currentMenuIndex() {
  if(tray.sides===6) return Math.max(minMenuIndex(),Math.min(5,6-tray.dice.length))
  const idx=menuItems.findIndex(m=>m.sides===tray.sides)
  return idx>=0?idx:5
}

function highlight(index:number) {
  const target=Math.max(minMenuIndex(),Math.min(menuItems.length-1,index))
  const moving=selection!==0
  stopMenuFeedback()
  const from=moving?menuPos:target
  selection=target+1
  if(!moving) edgeOpacity.set(0)
  gesture.reset()
  if(!moving || Math.abs(target-from)<0.001) {
    menuPos=target
    const pose=snapshot(target)
    pendingMenu=pose.serial
    frame.set(pose)
  } else {
    const start=performance.now()
    const duration=140
    menuTimer=setInterval(()=>{
      const t=Math.min(1,(performance.now()-start)/duration)
      const ease=1-(1-t)**3
      menuPos=from+(target-from)*ease
      if(t>=1) {
        menuPos=target
        stopMenuFeedback()
        const pose=snapshot(target)
        pendingMenu=pose.serial
        frame.set(pose)
      } else if(drawn>=pendingMenu) {
        const pose=snapshot(menuPos)
        pendingMenu=pose.serial
        frame.set(pose)
      }
    },60)
    menuPos=from+(target-from)*0.35
    const pose=snapshot(menuPos)
    pendingMenu=pose.serial
    frame.set(pose)
  }
  caption.set(menuItems[target].title+'    滑动切换 · 轻点确认')
}

function tap() {
  if(calibration) { active?.calibrate(); return }
  if(tray.rolling) return
  if(selection) {
    const item=menuItems[selection-1]
    const size=item.sides==='6n' && tray.sides==='6n'?tray.dice.length:item.size
    choose(size,item.sides)
  } else {
    highlight(currentMenuIndex())
  }
}

function scroll(step:number) {
  if(calibration) return
  if(!selection) roll()
  else {
    const next=Math.max(minMenuIndex(),Math.min(menuItems.length-1,(selection-1)+step))
    if(next!==selection-1) highlight(next)
  }
}

function animate() {
  if(timer!==undefined || !tray.rolling) return
  gesture.reset()
  setBusy(true)
  caption.set('')
  result.set('滚动中…')
  active?.clearTouch()
  const spacing=tray.dice.length===1?40:tray.dice.length<=3?60:80
  const phoneSpacing=40
  let last=performance.now(), lastSent=-Infinity, nextDue=-Infinity, nextPhoneDue=-Infinity, pending=0
  let settledAt=0
  function finish() {
    tray.commit()
    caption.set(summary())
    const total=tray.faces.reduce((a,b)=>a+b,0)
    result.set(tray.dice.length===1?'第 '+tray.count+' 次   ·   '+summary():summary())
    recent.unshift(total)
    recent.length=Math.min(recent.length,8)
    history.set((tray.faces.length===1?'最近点数    ':'最近总点    ')+recent.join('  '))
    clearInterval(timer)
    timer=undefined
    driveFrame=undefined
    finalFrame=undefined
    gesture.reset()
    setBusy(false)
    rollLabel.set('投骰子')
  }
  function step(fromTimer:boolean,catchUp=false) {
    const now=performance.now()
    if(finalFrame) {
      if(tray.ready) {
        if(!hudVisible || now-settledAt>=320) finish()
        return
      }
      // Motion resumed before the last draw. Discard the obsolete callback.
      finalFrame=undefined
      last=now-frameMs
      lastSent=nextDue=nextPhoneDue=-Infinity
    }
    // When triggered by IMU (e.g. phone locked & setInterval throttled) or HUD
    // draw catch-up, skip redundant sub-frame calls.
    if(!fromTimer) {
      if(catchUp) {
        if(!hudVisible || now+3<nextDue || drawn<pending) return
      } else if(now-last<frameMs-4) return
    }
    // Keep a strict cap during braking/landing so a late callback never skips
    // the readable settle, while allowing larger catch-up steps during fast
    // tumbling when the phone OS throttles timers in lock-screen mode.
    const maxDt=tray.dice.some(d=>d.braking)?0.064:0.16
    tray.advance(Math.max(0,Math.min(maxDt,(now-last)/1000)),true)
    last=now
    // Drop stale intermediate poses under load. Never queue or skip the result.
    // A slightly early tick should not cost another frame. Anchor early sends
    // to the deadline, and restart the cadence after a late callback.
    const sendHud=tray.ready || (hudVisible && now+3>=nextDue &&
      (drawn>=pending || now-lastSent>=320))
    const sendPhone=phoneVisible && (tray.ready || now+3>=nextPhoneDue)
    if(sendPhone || sendHud || tray.ready) {
      const pose=snapshot()
      if(tray.ready) {
        settledAt=now
        finalFrame={serial:pose.serial,finish}
      }
      if(sendPhone) {
        nextPhoneDue=Math.max(now,nextPhoneDue)+phoneSpacing
        phoneFrame.set(pose)
      }
      if(sendHud) {
        pending=pose.serial
        lastSent=now
        nextDue=Math.max(now,nextDue)+spacing
        frame.set(pose)
      }
    }
    if(tray.ready && !hudVisible) finish()
  }
  driveFrame=step
  timer=setInterval(()=>step(true),frameMs)
}
function roll() {
  if(calibration || tray.rolling) return
  if(selection) choose(tray.dice.length)
  if(tray.launch()) animate()
}

const full=Dimension.percent(1), gold=0xe6c98f, obsidian=0x111114, stageBg=0x16161b
const surfaceBg=0x1b1b22, surfaceFocus=0x262420, surfaceDim=0x15151a
const ivory=0xf6f4ef, warmMuted=0x8f8b82
function board(glasses:boolean,width:number|State<number>,height:number|State<number>) {
  return Custom({bind:glasses?frame:phoneFrame,draw:({canvas,context,rect})=>{
    if(!rect) return
    canvas.save()
    const scale=Math.min(rect.width/540,rect.height/220)
    canvas.translate(rect.x+(rect.width-540*scale)/2,rect.y+(rect.height-220*scale)/2)
    canvas.scale(scale,scale)
    draw(canvas,context,glasses)
    canvas.restore()
    if(glasses) {
      drawn=Math.max(drawn,context.serial)
      // Host draw completion only. Defer state writes until outside the draw.
      const final=finalFrame
      if(final && final.serial===context.serial) {
        void Promise.resolve().then(()=>{
          if(finalFrame===final && tray.ready) final.finish()
        })
      } else if(driveFrame && hudVisible && !tray.ready) {
        void Promise.resolve().then(()=>{
          driveFrame?.(false,true)
        })
      }
    }
  }}).style({width,height,background:glasses?0x000000:stageBg,borderRadius:glasses?0:24})
}

class Glasses extends UIScene {
  private lease?:IMULease
  private generation=0
  private visible=false
  private touch?:TouchEvent
  private moved=false

  private axes?:Axes
  private profile=''
  private saveAxes() {
    void storage.set('flip_'+this.profile,{x:reverseX,y:reverseY})
      .catch(()=>status.set('方向设置仅本次有效'))
  }
  flip(horizontal:boolean) {
    if(!this.lease || (!this.axes && this.lease.coordinateFrame!=='device')) {
      status.set('请先连接眼镜并校准头动方向')
      return
    }
    if(calibration || tray.rolling) return
    setAxes(horizontal?!reverseX:reverseX,horizontal?reverseY:!reverseY)
    this.saveAxes()
    this.showStatus()
  }
  private showStatus() {
    if(!this.lease) return
    const name=this.lease.source==='simulated'?'模拟头动':'眼镜头动'
    status.set(name+(this.axes?' · 方向已校准':this.lease.coordinateFrame==='device'?'已开启':' · 请校准方向'))
  }
  calibrate() {
    if(calibration) { cancelCalibration(); this.showStatus(); return }
    if(tray.rolling) return
    if(!this.lease) { status.set('请先连接眼镜并开启头动'); return }
    if(selection) choose(tray.dice.length)
    gesture.reset()
    calibration=new Calibration()
    setBusy(true)
    calibrationLabel.set('取消校准')
    caption.set(calibration.prompt)
    status.set(calibration.prompt)
  }
  private stop() {
    cancelCalibration()
    this.axes=undefined
    this.touch=undefined
    this.generation++
    gesture.reset()
    const old=this.lease
    this.lease=undefined
    if(old) void old.stop().catch(e=>console.warn(String(e)))
  }
  async enable() {
    if(!this.visible || this.lease) return
    const id=++this.generation
    try {
      const caps=await sensors.imu.capabilities({target:'glasses'})
      if(id!==this.generation) return
      if(!caps.available || !caps.components.includes('gyroscope') || !caps.coordinateFrames.length) {
        status.set('眼镜未提供陀螺仪，可滑动投骰')
        return
      }
      const coordinateFrame=caps.coordinateFrames.includes('device')?'device':'sensor'
      const lease=await sensors.imu.start({target:'glasses',components:['gyroscope'],
        frequencyHz:Math.max(caps.minFrequencyHz,Math.min(50,caps.maxFrequencyHz)),coordinateFrame})
      if(id!==this.generation) { await lease.stop(); return }
      this.lease=lease
      gesture.reset(true)
      const native=lease.components?.find(c=>c.component==='gyroscope')?.nativeFrameId
      this.profile='directions_v1_'+[lease.source,lease.coordinateFrame,caps.mountingProfileId,native].join('_')
      setAxes(false,false,true)
      this.showStatus()
      try {
        const [saved,flips]=await Promise.all([
          storage.get<Axes>(this.profile),storage.get<{x:boolean,y:boolean}>('flip_'+this.profile)
        ])
        if(this.lease!==lease || calibration || this.axes) return
        // Correct the reported horizontal inversion for the existing calibration.
        // New measurements already use the wearer's right/down reference.
        setAxes(flips?.x??(lease.coordinateFrame==='sensor' && validAxes(saved)),flips?.y??false,true)
        if(this.lease===lease && !calibration && !this.axes && validAxes(saved)) {
          this.axes=saved
          gesture.reset(true)
          this.showStatus()
        }
      } catch { /* Calibration also works in memory if storage is unavailable. */ }
    } catch(e) {
      if(id===this.generation) status.set('头动未开启，请检查授权或重试')
      console.warn(String(e))
    }
  }
  protected override onCreate() {
    active=this
    const show=(visible:boolean)=>{
      this.visible=visible
      if(active===this) hudVisible=visible
      if(visible) void this.enable()
      else {
        this.stop()
        if(selection) choose(tray.dice.length)
        status.set('眼镜已暂停，可用手机投骰')
      }
    }
    const off=appContext.onSceneVisibilityChanged(e=>{
      if(e.target==='glasses') show(e.visible)
    })
    const unsubscribe=sensors.imu.onStopped(e=>{
      if(e.target==='glasses' && this.lease?.streamId===e.streamId) {
        this.stop()
        status.set('头动已暂停，请重新连接')
      }
    })
    this.container.registerSceneCleanup(()=>{
      off()
      unsubscribe()
      show(false)
      if(active===this) active=undefined
    })
    show(appContext.isSceneVisible('glasses'))
  }
  clearTouch() {
    this.touch=undefined
    this.moved=false
  }
  protected override onInputEvent(e:InputEvent) {
    if(!this.visible || (tray.rolling && !(e instanceof IMUEvent))) { this.clearTouch(); return }
    if(e instanceof IMUEvent) {
      if(selection || !this.lease || e.streamId!==this.lease.streamId || !e.gyroscope) return
      if(e.gyroscope.accuracy==='unreliable') { gesture.reset(); return }
      if(calibration) {
        const prompt=calibration.prompt
        const axes=calibration.feed(e.gyroscope)
        if(axes) {
          this.axes=axes
          setAxes(false,false)
          this.saveAxes()
          cancelCalibration()
          this.showStatus()
          void storage.set(this.profile,axes).catch(()=>status.set('方向已校准 · 仅本次使用'))
        } else if(prompt!==calibration.prompt) {
          caption.set(calibration.prompt)
          status.set(calibration.prompt)
        }
        return
      }
      const directed=!!this.axes || this.lease.coordinateFrame==='device'
      const raw=this.axes?mapped(e.gyroscope,this.axes):e.gyroscope
      gesture.feed({timestampUs:raw.timestampUs,clockId:raw.clockId,
        x:directed && reverseY?-raw.x:raw.x,
        y:directed && reverseX?-raw.y:raw.y,
        z:directed && reverseX?-raw.z:raw.z},tray,directed)
      if(driveFrame) driveFrame(false)
      else animate()
    } else if(e instanceof TouchEvent) {
      if(e.legacyClick) { this.touch=undefined; tap(); return }
      if(e.phase==='start') { this.touch=e; this.moved=false; return }
      const start=this.touch
      if(!start || e.pointerId!==start.pointerId) return
      if(e.phase==='cancel') { this.touch=undefined; return }
      const dx=e.x-start.x, dy=e.y-start.y
      const distance=Math.abs(dx)>=Math.abs(dy)?dx:dy
      if(Math.abs(distance)>=12) this.moved=true
      // In the menu respond at threshold, then consume the rest of this swipe.
      if(Math.abs(distance)>=18 && (selection || e.phase==='end')) {
        this.touch=undefined
        scroll(Math.sign(distance))
      } else if(e.phase==='end') {
        this.touch=undefined
        if(!this.moved && e.timestamp-start.timestamp<=450) tap()
      }
    } else if(e instanceof KeyEvent && !e.repeat) {
      if(e.key==='Enter'||e.key===' '||[13,23,66].includes(e.code)) tap()
      else if(['ArrowLeft','ArrowUp'].includes(e.key??'') || [19,21,37,38].includes(e.code)) scroll(-1)
      else if(['ArrowRight','ArrowDown'].includes(e.key??'') || [20,22,39,40].includes(e.code)) scroll(1)
    }
  }
  protected override buildContent():UI {
    return Column({align:'center'},[
      Stack({gravity:'center'},[
        board(true,540,188),
        Custom({draw:corners}).style({width:540,height:188,opacity:edgeOpacity})
      ]).style({width:540,height:188}),
      Text({str:caption,gravity:'center'}).style({width:540,height:32,fontSize:25,textColor:0x83ff99})
    ]).style({width:540,height:220,background:0x000000})
  }
}

let connecting=false
async function connect() {
  if(connecting) return
  connecting=true
  try {
    if(active && appContext.isSceneVisible('glasses')) await active.enable()
    else {
      await appContext.runScene(Glasses,{on:'glasses'})
      if(!appContext.isSceneVisible('glasses')) status.set('等待眼镜显示，可用手机投骰')
    }
  } catch(e) {
    status.set('眼镜未连接，可用手机投骰')
    console.warn(String(e))
  } finally { connecting=false }
}

const phoneTiles:readonly {mode:Mode,icon:string,label:string}[]=[
  {mode:6,icon:'@dice/d6.png',label:'普通骰'},
  {mode:4,icon:'@dice/d4.png',label:'D4'},
  {mode:'6n',icon:'@dice/d6n.png',label:'D6'},
  {mode:8,icon:'@dice/d8.png',label:'D8'},
  {mode:10,icon:'@dice/d10.png',label:'D10'},
  {mode:12,icon:'@dice/d12.png',label:'D12'},
  {mode:20,icon:'@dice/d20.png',label:'D20'},
  {mode:100,icon:'@dice/d100.png',label:'D100'}
]

class Phone extends UIScene {
  private w=state(320)
  private h=state(160)
  private tileW=state(74)
  private pillW=state(72)
  private extraPillW=state(0)
  private halfW=state(140)
  private updatePills() {
    const width=this.w.get()
    if(moreDice) {
      const pw=Math.max(36,Math.floor((width-40)/6))
      this.pillW.set(pw)
      this.extraPillW.set(pw)
    } else {
      this.pillW.set(Math.max(54,Math.floor((width-24)/4)))
      this.extraPillW.set(0)
    }
  }
  protected override onCreate() {
    onLayoutUpdate=()=>this.updatePills()
    const sync=(visible:boolean)=>{
      const was=phoneVisible
      phoneVisible=visible
      if(visible && !was && !tray.rolling) phoneFrame.set(snapshot())
    }
    const off=appContext.onSceneVisibilityChanged(e=>{
      if(e.target==='phone') sync(e.visible)
    })
    this.container.registerSceneCleanup(()=>{ off(); onLayoutUpdate=undefined })
    sync(appContext.isSceneVisible('phone'))
    this.updatePills()
  }
  protected override onResize(s:Size) {
    super.onResize(s)
    const width=Math.max(1,Math.min(520,s.width-36))
    this.w.set(width)
    this.h.set(Math.round(width*248/540))
    this.tileW.set(Math.max(56,Math.floor((width-24)/4)))
    this.halfW.set(Math.max(100,Math.floor((width-48)/2)))
    this.updatePills()
  }
  private diceTile(item:{mode:Mode,icon:string,label:string}):UI {
    return Stack({gravity:'center'},[
      Custom({bind:picker,draw:({canvas,context,rect})=>{
        if(rect) drawDiceTile(canvas,rect,item.mode,context)
      }}).style({width:this.tileW,height:80}),
      Column({align:'center',justify:'center'},[
        Image({res:item.icon,fit:'fit'}).style({width:46,height:46}),
        Space(2),
        Text({str:item.label,gravity:'center'}).style({width:this.tileW,height:16,fontSize:11,textColor:warmMuted})
      ]).style({width:this.tileW,height:80})
    ]).style({width:this.tileW,height:80}).onClick(()=>{
      if(!busy.get()) choose(1,item.mode)
    })
  }
  private countPill(n:number):UI {
    const i=n-1
    return Stack({gravity:'center'},[
      Text({str:String(n),gravity:'center'}).style({fontSize:14,textColor:pillFg[i]})
    ]).style({
      width:n>4?this.extraPillW:this.pillW,
      height:36,
      borderRadius:11,
      background:pillBg[i],
      opacity:n>4?extraPillOpacity:1
    }).onClick(()=>{
      if(busy.get()) return
      if(tray.sides===6 && n<=maxPipped()) choose(n)
    })
  }
  private settingsCard():UI {
    const settingBtn={width:full,height:46,borderRadius:14,fontSize:15,textColor:ivory,
      background:{normal:surfaceBg,focused:surfaceFocus,disabled:surfaceDim}}
    const halfBtn={width:this.halfW,height:44,borderRadius:13,fontSize:14,textColor:ivory,
      background:{normal:surfaceBg,focused:surfaceFocus,disabled:surfaceDim}}
    return Column({align:'center'},[
      Row({align:'center',justify:'between'},[
        Text({str:'头动与显示设置'}).style({fontSize:17,textColor:ivory}),
        Stack({gravity:'center'},[
          Text({str:'完成',gravity:'center'}).style({fontSize:13,textColor:obsidian})
        ]).style({width:64,height:32,borderRadius:16,background:gold}).onClick(()=>settingsOpen.set(false))
      ]).style({width:full}),
      Space(8),
      Text({str:status}).style({width:full,fontSize:12,textColor:gold}),
      Space(14),
      Button({label:glyphLabel}).style(settingBtn).onClick(()=>{
        glyphChanged=true
        setGlyphMode(!alwaysFull)
        void storage.set(glyphKey,alwaysFull).catch(()=>status.set('字形设置仅本次生效'))
      }),
      Space(10),
      Button({label:frontOnlyLabel}).style(settingBtn).onClick(()=>{
        frontOnlyChanged=true
        setFrontOnly(!frontOnly)
        void storage.set(frontOnlyKey,frontOnly).catch(()=>status.set('数字显示设置仅本次生效'))
      }),
      Space(10),
      Button({label:moreDiceLabel,disabled:busy}).style(settingBtn).onClick(()=>{
        moreDiceChanged=true
        setMoreDice(!moreDice)
        void storage.set(moreDiceKey,moreDice).catch(()=>status.set('更多骰子设置仅本次生效'))
      }),
      Space(10),
      Button({label:calibrationLabel}).style({...settingBtn,textColor:gold}).onClick(()=>{
        settingsOpen.set(false)
        if(active) active.calibrate()
        else status.set('请先连接眼镜并开启头动')
      }),
      Space(10),
      Row({align:'center',justify:'between'},[
        Button({label:horizontalLabel,disabled:busy}).style(halfBtn).onClick(()=>active?.flip(true)),
        Button({label:verticalLabel,disabled:busy}).style(halfBtn).onClick(()=>active?.flip(false))
      ]).style({width:full}),
      Space(10),
      Button({label:sensitivity}).style(settingBtn).onClick(()=>{
        gesture.degrees=thresholds[(thresholds.indexOf(gesture.degrees)+1)%thresholds.length]
        gesture.reset()
        sensitivity.set(angleLabel())
      }),
      Space(10),
      Button({label:'连接眼镜 / 重试头动'}).style(settingBtn).onClick(()=>void connect()),
      Space(12),
      Text({str:'完整字形默认减速时显示，普通骰默认最多 4 颗以保证流畅。镜腿轻点可打开眼镜端轮盘菜单。'})
        .style({width:full,fontSize:12,textColor:warmMuted})
    ]).style({width:full,padding:{left:18,right:18,top:18,bottom:18},background:0x15151a,borderRadius:22})
  }
  protected override buildContent():UI {
    return Scroll({},[Column({align:'center'},[
      Space(16),
      // Clean top bar: title + connection status on left, compact Settings button on top-right
      Row({align:'center',justify:'between'},[
        Column({align:'start'},[
          Text({str:'随动掷骰子'}).style({fontSize:22,textColor:ivory}),
          Space(2),
          Text({str:status}).style({fontSize:12,textColor:warmMuted})
        ]),
        Button({label:'设置'}).style({width:66,height:34,borderRadius:17,fontSize:13,textColor:gold,
          background:{normal:surfaceBg,focused:surfaceFocus,disabled:surfaceDim}})
          .onClick(()=>settingsOpen.set(true))
          .alert({
            bind:settingsOpen,
            content:this.settingsCard(),
            dismissOnOutside:true,
            inset:18,
            maskColor:0xc409090c,
            transition:{enter:{type:'fade',duration:150},exit:{type:'fade',duration:110}}
          })
      ]).style({width:this.w}),
      Space(18),
      // Hero Champagne Gold Dice Stage
      board(false,this.w,this.h),
      Space(16),
      // Prominent result & subtle history
      Text({str:result}).style({fontSize:32,textColor:ivory}),
      Space(6),
      Text({str:history}).style({fontSize:13,textColor:warmMuted}),
      Space(20),
      // Graphical 2×4 Dice Type Picker
      Row({align:'center',justify:'between'},[
        Text({str:'选择骰型'}).style({fontSize:12,textColor:warmMuted}),
        Text({str:shapeLabel}).style({fontSize:12,textColor:gold})
      ]).style({width:this.w}),
      Space(10),
      Row({align:'center',justify:'between'},[
        this.diceTile(phoneTiles[0]),this.diceTile(phoneTiles[1]),
        this.diceTile(phoneTiles[2]),this.diceTile(phoneTiles[3])
      ]).style({width:this.w}),
      Space(8),
      Row({align:'center',justify:'between'},[
        this.diceTile(phoneTiles[4]),this.diceTile(phoneTiles[5]),
        this.diceTile(phoneTiles[6]),this.diceTile(phoneTiles[7])
      ]).style({width:this.w}),
      Space(14),
      // Compact 1–6 Dice Count Pills
      Row({align:'center',justify:'between'},[
        Text({str:'骰子颗数'}).style({fontSize:12,textColor:warmMuted}),
        Text({str:modeLabel}).style({fontSize:12,textColor:warmMuted})
      ]).style({width:this.w}),
      Space(8),
      Row({align:'center',justify:'between'},[
        this.countPill(1),this.countPill(2),this.countPill(3),
        this.countPill(4),this.countPill(5),this.countPill(6)
      ]).style({width:this.w}),
      Space(20),
      // Primary Champagne Gold CTA (explicit dark text inside Stack so host Button theme never forces white)
      Stack({gravity:'center'},[
        Text({str:rollLabel,gravity:'center'}).style({fontSize:19,textColor:obsidian})
      ]).style({width:this.w,height:54,borderRadius:18,background:gold,opacity:rollOpacity}).onClick(roll),
      Space(24)
    ]).style({width:full,padding:{left:18,right:18,top:0,bottom:0}})])
      .style({width:full,height:full,background:obsidian})
  }
}

export async function main() {
  // Launch Phone and Glasses scenes in parallel so IMU is ready immediately.
  void storage.get<boolean>(glyphKey).then(saved=>{
    if(!glyphChanged) setGlyphMode(saved===true)
  }).catch(()=>{})
  void storage.get<boolean>(moreDiceKey).then(saved=>{
    if(!moreDiceChanged) setMoreDice(saved===true)
  }).catch(()=>{})
  void storage.get<boolean>(frontOnlyKey).then(saved=>{
    if(!frontOnlyChanged) setFrontOnly(saved===true)
  }).catch(()=>{})
  await Promise.all([appContext.runScene(Phone,{on:'phone'}),connect()])
}
