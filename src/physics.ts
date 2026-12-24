import {compose,turn,faceNormal,arc,type Sides,type Mode,type Rotation} from './cube.ts'
// HUD coordinates in a 540 × 220 design space. Gyroscope rates are rad/s.
export type Sample = {timestampUs:number, clockId:number, x:number, y:number, z:number}
const rad = Math.PI / 180
export const thresholds = [10, 15, 22]
const clamp = (n:number, limit:number) => Math.max(-limit, Math.min(limit,n))

function checkFace(face:number,sides:Sides) {
  if(!Number.isInteger(face) || face<1 || face>sides) throw new Error('Invalid die face')
  return face
}

export class Gesture {
  degrees = thresholds[0]
  get verticalDegrees() { return this.degrees===10?6:this.degrees===15?10:15 }
  private last?: Sample
  private window: (Sample & {duration:number})[] = []
  private quiet = 0
  private armed = false

  reset(armed = false) {
    this.last = undefined
    this.window.length = 0
    this.quiet = 0
    this.armed = armed
  }

  feed(s:Sample, die:Pick<Die,"rolling" | "launch" | "nudge">, deviceAxes:boolean) {
    if (![s.x,s.y,s.z,s.timestampUs].every(Number.isFinite)) return
    const prev = this.last
    if (prev && prev.clockId === s.clockId && prev.timestampUs >= s.timestampUs) return
    this.last = s
    if (!prev) {
      this.window.length = 0
      this.quiet = 0
      return
    }
    if (prev.clockId !== s.clockId || s.timestampUs-prev.timestampUs > 120000) {
      this.reset()
      this.last = s
      return
    }
    const dt = (s.timestampUs-prev.timestampUs)/1e6
    const speed = Math.hypot(s.x,s.y,s.z)
    const still = speed < 0.16
    this.quiet = still ? this.quiet+dt : 0
    if (die.rolling) {
      this.armed = false
      this.window.length = 0
      this.quiet = 0
      die.nudge(s,dt,deviceAxes)
      return
    }
    if (this.quiet >= 0.32) {
      this.armed = true
      this.window.length = 0
    }
    if (!this.armed) return
    // Estimate signed angular displacement over 200–360 ms. Include the
    // partial first sample when the cutoff falls between irregular IMU ticks.
    const cutoff=s.timestampUs-360000
    while(this.window.length && this.window[0].timestampUs<=cutoff) this.window.shift()
    if(!still) {
      const k=Math.min(1,6/speed)
      this.window.push({timestampUs:s.timestampUs,clockId:s.clockId,duration:dt,
        x:s.x*k,y:s.y*k,z:s.z*k})
    }
    const first=this.window[0]
    if(!first || this.window.length<2) return
    const ageUs=s.timestampUs-first.timestampUs+first.duration*1e6
    // For a short flick evaluate once at 200ms. Never trigger because one
    // side of a cancelled gesture expired while the wearer was stationary.
    if(ageUs<200000 || (still && ageUs-dt*1e6>=200000)) return
    let dx=0,dy=0,dz=0,travel=0
    for(const step of this.window) {
      const seconds=Math.min(step.duration,(step.timestampUs-cutoff)/1e6)
      const h=-(step.y+(deviceAxes?0.6*step.z:0))*seconds
      const v=step.x*seconds
      const z=deviceAxes?0:step.z*seconds
      dx+=h; dy+=v; dz+=z
      travel+=Math.hypot(h,v,z)
    }
    const angle=Math.hypot(dx,dy,dz)
    // Only the launch gate is anisotropic. Retain the measured direction and
    // use a single threshold when the raw sensor axes have no calibration.
    const progress=deviceAxes
      ? Math.hypot(dx/(this.degrees*rad),dy/(this.verticalDegrees*rad))
      : angle/(this.degrees*rad)
    if(progress<1-1e-9 || angle<0.55*travel) return
    if(deviceAxes) {
      // Suppress the minor axis for nearly cardinal gestures, not diagonals.
      if(Math.abs(dx)<0.25*Math.abs(dy)) dx=0
      if(Math.abs(dy)<0.25*Math.abs(dx)) dy=0
      const norm=Math.hypot(dx,dy)
      die.launch(dx/norm,dy/norm)
    } else die.launch()
    this.reset()
  }
}

export class Die {
  readonly sides:Sides
  readonly radius:number
  private readonly margin:number
  x=270
  private readonly drawFace:()=>number
  readonly place?:'tens'|'ones'
  readonly numeric:boolean
  constructor(drawFace:()=>number,index=0,total=1,sides:Sides=6,place?:'tens'|'ones',numeric=sides!==6) {
    this.place=place
    this.numeric=numeric
    this.drawFace=drawFace
    this.sides=sides
    this.radius=total===1?62.4:50
    this.margin=total===1?66:54
    if(sides!==6) {
      const [x,y,z]=faceNormal(this.orientation,1,sides)
      this.orientation=turn(y,-x,0,Math.acos(z))
    }
    if(total<=3) {
      if(total>1) this.y+=index%2===0?-14:14
      this.x=(index+0.5)*(540/total)
    } else {
      const top=Math.ceil(total/2)
      const row=index<top?0:1
      const cols=row===0?top:total-top
      const col=row===0?index:index-top
      this.x=(col+0.5)*(540/cols)
      this.y=row===0?58:162
    }
  }
  y=110
  orientation:Rotation=[0,0,0,1]
  face=1
  count=0
  rolling=false
  private vx=0
  private vy=0
  private idle=0
  private signal=0
  private restartMotion=0
  private spinX=0
  private spinY=0
  private age=0
  private directed=false
  private target=1
  get braking() { return this.rolling && this.idle>=this.coast }
  private plan?:{base:Rotation,start:number,adjust:ReturnType<typeof arc>}
  private impulse:Rotation=[0,0,0,1]
  private landing?:Rotation
  private normal=[0,0,1]
  private readonly coast=0.20
  private readonly brake=0.38
  private readonly settle=0.56

  launch(dx=0,dy=0,random=Math.random,prepared?:number) {
    if (this.rolling) return false
    this.target=checkFace(prepared===undefined?this.drawFace():prepared,this.sides)
    this.rolling=true
    this.idle=-0.18
    this.signal=0
    this.restartMotion=0
    this.landing=undefined
    this.plan=undefined
    // Cosmetic randomness affects only the tumbling motion.
    this.age=0
    const u=random(), a=random()*2*Math.PI, b=random()*2*Math.PI
    const p=Math.sqrt(1-u), q=Math.sqrt(u), sign=Math.cos(b)<0?-1:1
    this.impulse=[sign*p*Math.sin(a),sign*p*Math.cos(a),sign*q*Math.sin(b),Math.abs(q*Math.cos(b))]
    const directed=Math.max(Math.abs(dx),Math.abs(dy))>=0.12
    // Match the initial travel and roll axis to the gesture. A horizontal turn
    // must not pick up a random vertical velocity (and vice versa).
    const horizontal=directed ? (Math.abs(dx)<0.12?0:clamp(dx,1)) : (random()<0.5?-1:1)
    const vertical=directed ? (Math.abs(dy)<0.12?0:clamp(dy,1)) : (random()<0.5?-1:1)
    this.directed=directed
    // A small speed difference separates simultaneous throws without changing direction.
    const gain=this.margin===66?1:0.85+0.3*random()
    const speed=Math.min(560,176/Math.max(0.01,Math.abs(vertical)))
    this.vx=horizontal*gain*(directed?speed:560)
    this.vy=vertical*gain*(directed?speed:260)
    this.spinX=-7*vertical
    this.spinY=8*horizontal
    return true
  }

  nudge(s:Sample,dt:number,axes:boolean) {
    if (!this.rolling) return
    const speed=Math.min(4,Math.hypot(s.x,s.y,s.z))
    if(this.ready) {
      // Require a deliberate movement to resume a provisional result.
      this.restartMotion=speed<0.25?0:this.restartMotion+speed*Math.min(dt,0.04)
      if(this.restartMotion<0.09) return
    }
    // Require sustained motion, so a single noisy sample won't restart a landing.
    this.signal+=(Math.min(speed,1)-this.signal)*(1-Math.exp(-dt/0.065))
    if (speed<0.25 || this.signal<0.32) return
    if(this.ready && !axes) {
      this.vx=100*Math.sign(this.spinY)
      this.vy=-70*Math.sign(this.spinX)
    }
    this.restartMotion=0
    this.idle=0
    this.landing=undefined
    this.plan=undefined
    if(this.directed && this.age<0.24) return
    const power=Math.min(1,speed/2.4)
    const mix=1-Math.exp(-dt*6)
    if (axes) {
      const maxX=680
      this.vx=clamp(this.vx-650*(s.y+0.6*s.z)*dt,maxX)
      this.vy=clamp(this.vy+540*s.x*dt,380)
    } else {
      // Raw axes aren't calibrated. Replenish momentum along the rebound direction.
      this.vx+=(Math.sign(this.vx)*(295+350*power)-this.vx)*mix
      this.vy+=(Math.sign(this.vy)*(165+310*power)-this.vy)*mix
    }
    if(axes && Math.abs(this.vy)>30 && !this.spinX) this.spinX=-3*Math.sign(this.vy)
    if(axes && Math.abs(this.vx)>30 && !this.spinY) this.spinY=3*Math.sign(this.vx)
    this.spinX+=(Math.sign(this.spinX)*(3+4*power)-this.spinX)*mix
    this.spinY+=(Math.sign(this.spinY)*(5+5*power)-this.spinY)*mix
  }

  // Integral of the spin speed envelope, including quadratic braking.
  private spinTime(t:number) {
    if(t<=this.coast) return t
    const left=Math.max(0,1-(t-this.coast)/this.brake)
    return this.coast+this.brake*(1-left**3)/3
  }

  private steer(dt:number) {
    const speed=Math.hypot(this.spinX,this.spinY)
    if(!this.plan) {
      const start=this.idle-dt
      const remaining=speed*(this.spinTime(this.coast+this.brake)-this.spinTime(start))
      // Aim just short of face-on so the same face still has a natural slow tilt.
      const tilt=this.sides===20?0.28:this.sides>=10?0.36:0.45
      const goal=faceNormal(turn(this.spinX,this.spinY,0,-remaining-tilt),1)
      this.plan={base:this.orientation,start,adjust:arc(faceNormal(this.orientation,this.target,this.sides),goal)}
    }
    const {base,start,adjust}=this.plan
    const t=Math.min(1,(this.idle-start)/(0.46-start))
    const correction=turn(adjust.x,adjust.y,adjust.z,adjust.angle*t*t*(3-2*t))
    const spin=turn(this.spinX,this.spinY,0,speed*(this.spinTime(this.idle)-this.spinTime(start)))
    this.orientation=compose(spin,compose(correction,base))
  }

  private rotate(dt:number) {
    if(this.idle>=0.08) {
      this.steer(dt)
      this.age+=dt
      return
    }
    const [x,y,z,w]=this.impulse
    // First show the user's direction, then add independent local tumble.
    const start=this.directed?0.20:0.08
    if(this.age<start+0.40 && this.age+dt>start) {
      const part=(Math.min(this.age+dt,start+0.40)-Math.max(this.age,start))/0.40
      this.orientation=compose(this.orientation,turn(x,y,z,2*Math.acos(w)*part))
    }
    this.age+=dt
    const speed=Math.hypot(this.spinX,this.spinY)
    const angle=speed*dt
    this.orientation=compose(turn(this.spinX,this.spinY,0,angle),this.orientation)
  }

  private align(t:number) {
    if(!this.landing) {
      this.landing=this.orientation
      this.normal=faceNormal(this.orientation,this.target,this.sides)
    }
    // Shortest tilt from the already front-facing target to the viewer. Preserve its
    // in-plane angle so the dots never swivel into a canonical pose at rest.
    const [x,y,z]=this.normal
    const tilt=Math.atan2(Math.hypot(x,y),z)
    const ease=t*t*(3-2*t)
    this.orientation=compose(turn(y,-x,0,tilt*ease),this.landing)
  }

  get ready() {
    return this.rolling && this.idle-this.coast>=this.brake+this.settle
  }

  commit() {
    if(!this.ready) return
    this.rolling=false
    this.count++
    this.face=this.target
    this.vx=this.vy=0
  }

  bounce() {
    const m=this.margin
    if(this.x<m || this.x>540-m) {
      if((this.x<m && this.vx<0) || (this.x>540-m && this.vx>0)) this.vx*=-0.72
      this.x=Math.max(m,Math.min(540-m,this.x))
    }
    if(this.y<m || this.y>220-m) {
      if((this.y<m && this.vy<0) || (this.y>220-m && this.vy>0)) this.vy*=-0.72
      this.y=Math.max(m,Math.min(220-m,this.y))
    }
  }

  // Equal-mass impulse along the contact normal. Keep tangential velocity and
  // correct penetration separately so resting contacts do not gain energy.
  collide(other:Die) {
    const dx=other.x-this.x, dy=other.y-this.y
    const distance=Math.hypot(dx,dy)
    const overlap=this.radius+other.radius-distance
    if(overlap<=0.001) return false
    const nx=distance?dx/distance:1, ny=distance?dy/distance:0
    this.x-=nx*overlap/2
    this.y-=ny*overlap/2
    other.x+=nx*overlap/2
    other.y+=ny*overlap/2
    const approach=(this.vx-other.vx)*nx+(this.vy-other.vy)*ny
    if(approach>0) {
      const impulse=approach*(1+0.78)/2
      this.vx-=impulse*nx
      this.vy-=impulse*ny
      other.vx+=impulse*nx
      other.vy+=impulse*ny
    }
    this.bounce()
    other.bounce()
    return true
  }

  advance(seconds:number,defer=false) {
    while (seconds>0 && this.rolling) {
      const dt=Math.min(seconds,1/100)
      seconds-=dt
      this.idle+=dt
      const elapsed=this.idle-this.coast
      const t=Math.max(0,Math.min(1,elapsed/this.brake))
      const alignment=Math.min(1,(elapsed-this.brake)/this.settle)
      if(alignment<0) this.rotate(dt)
      else this.align(alignment)
      if(alignment===1) this.vx=this.vy=0
      const drag=Math.exp(-(1.25+8*t)*dt)
      this.vx*=drag
      this.vy*=drag
      this.x+=this.vx*dt
      this.y+=this.vy*dt
      this.bounce()
      if(this.ready) {
        if(!defer) this.commit()
        break
      }
    }
  }
}

// One shared gesture and clock, with all dice on a shared surface.
export class Tray {
  dice:Die[]
  private readonly drawFace:()=>number
  private readonly onDrawError?:(error:unknown)=>void
  readonly sides:Mode
  constructor(size:number,drawFace:()=>number,onDrawError?:(error:unknown)=>void,sides:Mode=6) {
    this.sides=sides
    this.drawFace=drawFace
    this.onDrawError=onDrawError
    this.dice=sides===100
      ? [new Die(drawFace,0,2,10,'tens'),new Die(drawFace,1,2,10,'ones')]
      : sides==='6n'
      ? Array.from({length:size},(_,i)=>new Die(drawFace,i,size,6,undefined,true))
      : Array.from({length:size},(_,i)=>new Die(drawFace,i,size,sides))
  }
  get rolling() { return this.dice.some(d=>d.rolling) }
  get count() { return this.dice[0].count }
  launchX=0
  launchY=0
  // Place value belongs to the die even if collisions swap their positions.
  get percentile() {
    const tens=this.dice[0].face%10, ones=this.dice[1].face%10
    return {tens,ones,value:tens*10+ones || 100}
  }
  get faces() {
    if(this.sides===100) return [this.percentile.value]
    return this.dice.slice().sort((a,b)=>a.x-b.x || a.y-b.y).map(d=>d.face)
  }
  launch(dx=0,dy=0,random=Math.random) {
    if(this.rolling) return false
    // Prepare the entire round before moving any die. Never resample on nudge.
    let faces:number[]
    try {
      faces=this.dice.map(d=>checkFace(this.drawFace(),d.sides))
    } catch(error) {
      if(!this.onDrawError) throw error
      this.onDrawError(error)
      return false
    }
    this.launchX=dx
    this.launchY=dy
    this.dice.forEach((d,i)=>d.launch(dx,dy,random,faces[i]))
    return true
  }
  nudge(s:Sample,dt:number,axes:boolean) {
    for(const d of this.dice) d.nudge(s,dt,axes)
  }
  get ready() { return this.dice.every(d=>d.ready) }
  commit() {
    if(this.ready) for(const d of this.dice) d.commit()
  }
  advance(dt:number,defer=false) {
    while(dt>0 && this.rolling && !this.ready) {
      const step=Math.min(0.01,dt)
      dt-=step
      for(const d of this.dice) d.advance(step,true)
      for(let pass=0;pass<16;pass++) {
        let contact=false
        for(let i=0;i<this.dice.length;i++) for(let j=i+1;j<this.dice.length;j++) {
          if(this.dice[i].collide(this.dice[j])) contact=true
        }
        if(!contact) break
      }
    }
    if(!defer) this.commit()
  }
}
