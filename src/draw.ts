import {State,type Canvas,type DrawHandler} from 'rapp'
import {visibleFaces,solids,pips,type Sides} from './cube'

type Pose = {readonly sides?:Sides, readonly numeric?:boolean, readonly place?:'tens'|'ones', readonly braking?:boolean, readonly rolling?:boolean, readonly radius?:number,readonly x:number, readonly y:number, readonly orientation:readonly number[]}

type Point = {x:number,y:number}
const r1=(n:number)=>Math.round(n*10)/10
const r3=(n:number)=>Math.round(n*1000)/1000
const cubeK=1/Math.sqrt(3)
const cubeSquare={depth:cubeK,inset:cubeK,corners:[
  {a:-cubeK,b:-cubeK},{a:cubeK,b:-cubeK},{a:cubeK,b:cubeK},{a:-cubeK,b:cubeK}
]}
function samePt(ax:number,ay:number,bx:number,by:number) {
  return Math.abs(ax-bx)<0.05 && Math.abs(ay-by)<0.05
}

// Project polygon corners on the host into flat [x1,y1,x2,y2,...] segments.
// Visit the front face first so shared edges keep its brighter stroke and
// only cross the phone-glasses link once.
function polygonEdges(x:number,y:number,r:number,u:number[],v:number[],seen:number[],corners?:{a:number,b:number}[]):readonly number[] {
  const point=(a:number,b:number)=>({x:r1(x+r*(a*u[0]+b*v[0])),y:r1(y+r*(a*u[1]+b*v[1]))})
  const h=Math.sqrt(3)/2
  const vertices=corners?corners.map(p=>point(p.a,p.b)):[point(0,-1),point(h,0.5),point(-h,0.5)]
  const edges:number[]=[]
  for(let i=0;i<vertices.length;i++) {
    const a=vertices[i],b=vertices[(i+1)%vertices.length]
    let dup=false
    for(let j=0;j<seen.length;j+=4) {
      if((samePt(a.x,a.y,seen[j],seen[j+1]) && samePt(b.x,b.y,seen[j+2],seen[j+3])) ||
         (samePt(a.x,a.y,seen[j+2],seen[j+3]) && samePt(b.x,b.y,seen[j],seen[j+1]))) {
        dup=true
        break
      }
    }
    if(dup) continue
    seen.push(a.x,a.y,b.x,b.y)
    edges.push(a.x,a.y,b.x,b.y)
  }
  return edges
}

// Compute the projection once in the Host and reuse it for both render targets.
export function project(f:Pose,alwaysFull=false) {
  const full=alwaysFull || !f.rolling || f.braking===true
  const faces=[]
  const sides=f.sides??6, radius=f.radius??62.4
  const wire=sides!==6 || f.numeric===true
  const depth=sides===4?radius/3:radius/Math.sqrt(3)
  const extent=r1(sides===6?36*radius/62.4:Math.sqrt(radius*radius-depth*depth))
  const visible=visibleFaces(f.orientation,sides)
  const seen:number[]=[]
  if(wire) visible.sort((a,b)=>b.normal[2]-a.normal[2])
  for(const {index,normal:[nx,ny,nz],u,v} of visible) {
    if(nz<0.018) continue
    const polygon=sides===6?(wire?cubeSquare:undefined):sides===4 || sides===8?undefined:solids[sides].faces[index]
    const distance=polygon?polygon.depth*radius:depth
    const x=f.x+distance*nx, y=f.y+distance*ny
    if(wire) {
      const lead:boolean=faces.length===0
      const edges=polygonEdges(x,y,polygon?radius:extent,u,v,seen,polygon?.corners)
      const digit=(index+1)%10
      const value=f.place==='tens'?digit*10:f.place==='ones'?digit:index+1
      const text=f.place==='tens'?digit+'0':String(value)
      const size=polygon?2*polygon.inset*radius:extent
      // Skip unreadable squished numerals on extreme oblique side faces during fast motion.
      const label:readonly number[]=(!full && !lead && nz<0.22)?[]:numeral(text,x,y,size,nx,ny,nz,full)
      const lw=r1(sides>=10?(lead?(text.length>1?2.2:3):Math.max(1,Math.min(1.5,3*nz))):
        lead?Math.max(2,4*nz):Math.max(1.2,2.6*nz))
      faces.push({sides,edges,label,lw})
      continue
    }
    const sign=u[0]*v[1]-u[1]*v[0]<0?-1:1
    const axis=r3(Math.atan2(ny,nx))
    const rotation=r3(Math.atan2(u[1]-sign*v[0],u[0]+sign*v[1]))
    const light=Math.min(1,0.39+0.61*nz-0.16*nx-0.23*ny)
    const shade=(c:number)=>Math.round(c*light)
    const color=(rgb:number)=>(shade(rgb>>16)<<16)|(shade((rgb>>8)&255)<<8)|shade(rgb&255)
    faces.push({index,sides,extent,x:r1(x),y:r1(y),sign,axis,nz:r3(nz),rotation,
      round:r1(5+7*nz**6),hud:color(0x83ff99),phone:color(0xabf9cd)})
  }
  return faces
}

@State
export class Frame {
  readonly dice:readonly (readonly ReturnType<typeof project>[number][])[]
  constructor(dice:readonly Pose[],readonly selection=0,readonly lift=0,readonly serial=0,alwaysFull=false) {
    this.dice=selection?[]:dice.map(d=>project(d,alwaysFull))
  }
}

function edges(canvas:Canvas,color:number) {
  const edge={color,strokeWidth:2}
  for (const x of [12,528]) for(const y of [12,208]) {
    canvas.drawLine(edge,x,y,x+(x<270?18:-18),y)
    canvas.drawLine(edge,x,y,x,y+(y<110?18:-18))
  }
}

export const corners:DrawHandler=({canvas,rect})=>{
  if(!rect) return
  const k=rect.height/220
  canvas.save()
  canvas.translate(rect.x+(rect.width-540*k)/2,rect.y)
  canvas.scale(k,k)
  edges(canvas,0x368a49)
  canvas.restore()
}

export function draw(canvas:Canvas,frame:Readonly<Frame>,glasses:boolean) {
  if(glasses && frame.selection) {
    drawMenu(canvas,frame.selection,frame.lift)
    return
  }
  if(!glasses) edges(canvas,0x477465)
  const dot={style:'fill' as const,color:glasses?0x000000:0x101b29}
  for(const faces of frame.dice) {
    const lead=faces[0]
    if(!lead) continue
    if(lead.edges) {
      const bright=glasses?0x98ffae:0xabf9cd
      const leadStroke={color:bright,strokeWidth:3}
      const sideStroke={color:0x53b575,strokeWidth:2}
      for(const f of faces) {
        if(!f.edges) continue
        const stroke=f===lead?leadStroke:sideStroke
        for(let i=0;i<f.edges.length;i+=4)
          canvas.drawLine(stroke,f.edges[i],f.edges[i+1],f.edges[i+2],f.edges[i+3])
        if(!f.label.length) continue
        const ink={color:f===lead?bright:0x63be80,strokeCap:'round' as const,strokeWidth:f.lw}
        for(let i=0;i<f.label.length;i+=4)
          canvas.drawLine(ink,f.label[i],f.label[i+1],f.label[i+2],f.label[i+3])
      }
      continue
    }
    for(const f of faces) {
      if(f.edges) continue
      const {index,x,y,sign,axis,nz,rotation,round}=f
      canvas.save()
      canvas.translate(x,y)
      if(nz<0.99999) {
        canvas.rotate(axis)
        canvas.scale(nz,1)
        canvas.rotate(rotation-axis)
      } else if(rotation!==0) canvas.rotate(rotation)
      const paint={color:glasses?f.hud:f.phone,style:'fill' as const}
      const scale=f.extent/36
      canvas.drawRect(paint,-f.extent,-f.extent,2*f.extent,2*f.extent,round*scale)
      for(const [a,b] of pips[index]) {
        canvas.drawCircle(dot,19*a*scale,19*b*sign,(index===0?10:6.5)*scale)
      }
      canvas.restore()
    }
  }
}

// Single-stroke figures in a four-unit cap height. Separate paths lift
// the pen without drawing a connector (the foot of 1, crossbar of 4).
const glyphs:number[][][]=[
  [[-0.55,-2, 0.55,-2, 1,-1.45, 1,1.45, 0.55,2, -0.55,2, -1,1.45, -1,-1.45, -0.55,-2]],
  [[-0.72,-1.28, 0.1,-2, 0.1,2],[-0.72,2, 0.82,2]],
  [[-1,-1.36, -0.45,-2, 0.55,-2, 1,-1.43, 1,-0.77, -1,2, 1,2]],
  [[-1,-2, 1,-2, -0.32,-0.22, 0.52,-0.22, 1,0.35, 1,1.42, 0.48,2, -0.53,2, -1,1.5]],
  [[0.45,-2, -1.12,0.68, 1.12,0.68],[0.58,-0.74, 0.58,2]],
  [[1,-2, -0.86,-2, -1,-0.22, 0.5,-0.22, 1,0.3, 1,1.48, 0.48,2, -0.54,2, -1,1.55]],
  [[0.68,-2, -1,0.28, -1,1.46, -0.5,2, 0.5,2, 1,1.46, 1,0.38, 0.5,-0.12, -0.7,-0.12]],
  [[-1,-2, 1,-2, -0.57,2]],
  [[-0.55,0, -1,-0.47, -1,-1.5, -0.5,-2, 0.5,-2, 1,-1.5, 1,-0.47, 0.55,0, -0.55,0, -1,0.47, -1,1.5, -0.5,2, 0.5,2, 1,1.5, 1,0.47, 0.55,0]],
  []
]
glyphs[9]=glyphs[6].map(path=>path.map(v=>-v))

// Short silhouettes for fast motion. Use the same face values and layout
// as the final roll, so a change in rendering detail never swaps a number.
const compact:number[][][]=[
  [[-1,-2, 1,-2, 1,2, -1,2, -1,-2]],
  [[0,-2, 0,2]],
  [[-1,-2, 1,-2, -1,2, 1,2]],
  [[-1,-2, 1,-2, -0.32,-0.16, 1,1.9, -1,1.9]],
  glyphs[4],
  [[1,-2, -1,-2, -1,-0.3, 1,0.3, 1,2, -1,2]],
  [[0.68,-2, -1,0, -1,2, 1,2, 1,0, -1,0]],
  glyphs[7],
  [[-1,-2, 1,-2, 1,2, -1,2, -1,-2],[-1,0, 1,0]],
  []
]
compact[9]=compact[6].map(path=>path.map(v=>-v))

// Bake normalized strokes once per label, including 00 and multiples of ten.
function templates(font:number[][][]) {
  const labels:Record<string,Point[][]>={}
  function bake(text:string) {
    const paths:Point[][]=[]
    const scale=text.length===1?0.174:0.131
    for(let i=0;i<text.length;i++) {
      const offset=(i-(text.length-1)/2)*3.12
      for(const path of font[Number(text[i])]) {
        const points:Point[]=[]
        for(let j=0;j<path.length;j+=2) {
          points.push({x:scale*(offset+path[j]),y:scale*path[j+1]})
        }
        paths.push(points)
      }
    }
    labels[text]=paths
  }
  for(let i=0;i<=20;i++) bake(String(i))
  for(let i=3;i<=9;i++) bake(i+'0')
  bake('00')
  return labels
}
const fastLabels=templates(compact), fullLabels=templates(glyphs)

function numeral(text:string,x:number,y:number,r:number,nx:number,ny:number,nz:number,full:boolean):readonly number[] {
  const strokes:number[]=[]
  const paths=(full?fullLabels:fastLabels)[text]
  const xx=r*(1-nx*nx/(1+nz)), xy=-r*nx*ny/(1+nz), yy=r*(1-ny*ny/(1+nz))
  for(const path of paths) {
    let px=0, py=0, hasPrev=false
    for(const p of path) {
      const qx=r1(x+xx*p.x+xy*p.y), qy=r1(y+xy*p.x+yy*p.y)
      if(hasPrev) strokes.push(px,py,qx,qy)
      px=qx; py=qy; hasPrev=true
    }
  }
  return strokes
}

// Each option has the actual number of dice. The active tile also reverses
// contrast so the highlight remains visible on a monochrome display.
function drawMenu(canvas:Canvas,selection:number,lift:number) {
  const bright=0x98ffae, black=0x000000
  for(let count=1;count<=3;count++) {
    const cx=90+180*(count-1)
    const active=count===selection
    const rise=active?Math.round(6+12*lift):0
    const paper=active?bright:black, ink=active?black:0x74da8d
    canvas.drawRect({style:active?'fill':'stroke',color:active?bright:0x418654,strokeWidth:3},
                    cx-80,28-rise,160,154,22)
    const positions=count===1?[[0,0]]:count===2?[[-31,-18],[31,18]]:[[0,-31],[-32,29],[32,29]]
    for(let i=0;i<count;i++) {
      const x=cx+positions[i][0], y=105-rise+positions[i][1]
      const half=count===1?34:26
      canvas.drawRect({style:'fill',color:ink},x-half,y-half,2*half,2*half,9)
      for(const [a,b] of pips[[4,1,3][i]]) {
        canvas.drawCircle({style:'fill',color:paper},x+a*half*0.52,y+b*half*0.52,half*0.18)
      }
    }
    if(active) {
      const halfWidth=32+Math.round(30*lift)
      canvas.drawRect({style:'fill',color:bright},cx-halfWidth,193,2*halfWidth,7,3)
    }
  }
}
