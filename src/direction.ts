import type {Sample} from './physics'

type Axis=number[]
export type Axes={right:Axis,down:Axis}
const dot=(a:Axis,b:Axis)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const unit=(v:Axis)=>v.map(n=>n/Math.hypot(...v))

export function validAxes(a:Axes|null):a is Axes {
  return !!a && [a.right,a.down].every(v=>Array.isArray(v) && v.length===3 &&
    v.every(Number.isFinite) && Math.abs(dot(v,v)-1)<0.01) && Math.abs(dot(a.right,a.down))<0.01
}

// Convert measured positive right/down rotations into Gesture's pitch/yaw convention.
export function mapped(s:Sample,a:Axes):Sample {
  const v=[s.x,s.y,s.z]
  return {...s,timestampUs:s.timestampUs,clockId:s.clockId,x:dot(v,a.down),y:-dot(v,a.right),z:0}
}

export class Calibration {
  private phase=0
  private prev?:Sample
  private quiet=0
  private sum=[0,0,0]
  private right:Axis=[]
  private down:Axis=[]
  get prompt() {
    return ['平视前方，静止片刻','向右转头约 15°','转回正前方','保持平视','低头约 15°','抬回正前方'][this.phase]
  }
  feed(s:Sample):Axes|undefined {
    const before=this.prev
    this.prev=s
    const dt=before?(s.timestampUs-before.timestampUs)/1e6:0
    if(!before || before.clockId!==s.clockId || dt<=0 || dt>0.12) {
      this.sum=[0,0,0]
      this.quiet=0
      return
    }
    const v=[s.x,s.y,s.z]
    const speed=Math.hypot(...v)
    if(!Number.isFinite(speed)) return
    if(this.phase===0 || this.phase===3) {
      this.quiet=speed<0.16?this.quiet+dt:0
      if(this.quiet>=0.45) { this.phase++; this.quiet=0 }
      return
    }
    if(speed<0.13) return
    const step=dt*Math.min(1,4/speed)
    if(this.phase===2 || this.phase===5) {
      const axis=this.phase===2?this.right:this.down
      this.sum[0]=Math.max(0,this.sum[0]-dot(axis,v)*step)
      if(this.sum[0]<0.16) return
      if(this.phase===5) return {right:this.right,down:this.down}
      this.phase=3
      this.sum=[0,0,0]
      return
    }
    this.sum=this.sum.map((n,i)=>n+step*v[i])
    if(Math.hypot(...this.sum)<0.19) return
    const axis=unit(this.sum)
    this.sum=[0,0,0]
    if(this.phase===1) {
      this.right=axis
      this.phase=2
    } else {
      const projection=dot(axis,this.right)
      if(Math.abs(projection)>0.55) { this.phase=3; return }
      this.down=unit(axis.map((n,i)=>n-projection*this.right[i]))
      this.phase=5
    }
  }
}
