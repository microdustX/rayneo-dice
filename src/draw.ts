import {State,type Canvas,type DrawHandler} from 'rapp'
import {visibleFaces,solids,pips,type Sides,type Mode} from './cube'

export type MenuItem = {readonly sides:Mode, readonly size:number, readonly title:string, readonly tag:string}
export const menuItems:readonly MenuItem[]=[
  {sides:6,size:6,title:'六面骰 · 6 颗',tag:'6'},
  {sides:6,size:5,title:'六面骰 · 5 颗',tag:'5'},
  {sides:6,size:4,title:'六面骰 · 4 颗',tag:'4'},
  {sides:6,size:3,title:'六面骰 · 3 颗',tag:'3'},
  {sides:6,size:2,title:'六面骰 · 2 颗',tag:'2'},
  {sides:6,size:1,title:'六面骰 · 1 颗',tag:'1'},
  {sides:4,size:1,title:'数字四面骰 D4',tag:'4'},
  {sides:'6n',size:1,title:'数字六面骰 D6',tag:'6'},
  {sides:8,size:1,title:'数字八面骰 D8',tag:'8'},
  {sides:10,size:1,title:'数字十面骰 D10',tag:'10'},
  {sides:12,size:1,title:'数字十二面骰 D12',tag:'12'},
  {sides:20,size:1,title:'数字二十面骰 D20',tag:'20'},
  {sides:100,size:2,title:'百分骰 D100',tag:'00'}
]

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
      round:r1(5+7*nz**6),hud:color(0x83ff99),phone:color(0xe6c98f)})
  }
  return faces
}

@State
export class Frame {
  readonly dice:readonly (readonly ReturnType<typeof project>[number][])[]
  readonly menuPos:number
  constructor(dice:readonly Pose[],readonly selection=0,menuPos=0,readonly serial=0,alwaysFull=false) {
    this.menuPos=r3(menuPos)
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
    drawMenu(canvas,frame.selection,frame.menuPos)
    return
  }
  if(!glasses) edges(canvas,0x3a3429)
  const dot={style:'fill' as const,color:glasses?0x000000:0x16161b}
  for(const faces of frame.dice) {
    const lead=faces[0]
    if(!lead) continue
    if(lead.edges) {
      const bright=glasses?0x98ffae:0xe6c98f
      const leadStroke={color:bright,strokeWidth:3}
      const sideStroke={color:glasses?0x53b575:0x6f634c,strokeWidth:2}
      for(const f of faces) {
        if(!f.edges) continue
        const stroke=f===lead?leadStroke:sideStroke
        for(let i=0;i<f.edges.length;i+=4)
          canvas.drawLine(stroke,f.edges[i],f.edges[i+1],f.edges[i+2],f.edges[i+3])
        if(!f.label.length) continue
        const ink={color:f===lead?bright:glasses?0x63be80:0x8e7e60,strokeCap:'round' as const,strokeWidth:f.lw}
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

function drawPolyIcon(canvas:Canvas,sides:Mode,tag:string,cx:number,cy:number,r:number,color:number,strokeWidth:number) {
  const stroke={color,strokeWidth}
  const poly=(pts:readonly [number,number][])=>{
    for(let i=0;i<pts.length;i++) {
      const a=pts[i], b=pts[(i+1)%pts.length]
      canvas.drawLine(stroke,cx+a[0]*r,cy+a[1]*r,cx+b[0]*r,cy+b[1]*r)
    }
  }
  const drawTag=(text:string,tx:number,ty:number,size:number)=>{
    const paths=fastLabels[text]
    if(!paths) return
    const ink={color,strokeCap:'round' as const,strokeWidth:Math.max(1.6,strokeWidth*0.95)}
    for(const path of paths) {
      for(let i=1;i<path.length;i++) {
        canvas.drawLine(ink,tx+path[i-1].x*size,ty+path[i-1].y*size,tx+path[i].x*size,ty+path[i].y*size)
      }
    }
  }
  if(sides===100) {
    const s=r*0.58, off=r*0.56
    for(const [dx,label] of [[-off,'00'],[off,'0']] as const) {
      const x=cx+dx
      const pts:readonly [number,number][]=[[0,-1],[0.86,0],[0,1],[-0.86,0]]
      for(let i=0;i<pts.length;i++) {
        const a=pts[i], b=pts[(i+1)%pts.length]
        canvas.drawLine(stroke,x+a[0]*s,cy+a[1]*s,x+b[0]*s,cy+b[1]*s)
      }
      drawTag(label,x,cy,s*1.35)
    }
    return
  }
  if(sides===4) {
    poly([[0,-0.95],[0.92,0.72],[-0.92,0.72]])
    drawTag(tag,cx,cy+r*0.18,r*1.15)
  } else if(sides==='6n') {
    poly([[-0.76,-0.76],[0.76,-0.76],[0.76,0.76],[-0.76,0.76]])
    drawTag(tag,cx,cy,r*1.35)
  } else if(sides===8) {
    poly([[0,-0.98],[0.88,0],[0,0.98],[-0.88,0]])
    drawTag(tag,cx,cy,r*1.25)
  } else if(sides===10) {
    poly([[0,-0.98],[0.92,-0.12],[0,0.98],[-0.92,-0.12]])
    drawTag(tag,cx,cy-r*0.04,r*1.25)
  } else if(sides===12) {
    const pts:[number,number][]=[]
    for(let i=0;i<5;i++) {
      const a=-Math.PI/2+i*2*Math.PI/5
      pts.push([Math.cos(a)*0.95,Math.sin(a)*0.95])
    }
    poly(pts)
    drawTag(tag,cx,cy+r*0.04,r*1.3)
  } else {
    const pts:[number,number][]=[]
    for(let i=0;i<6;i++) {
      const a=-Math.PI/2+i*Math.PI/3
      pts.push([Math.cos(a)*0.96,Math.sin(a)*0.96])
    }
    poly(pts)
    poly([[0,-0.62],[0.56,0.4],[-0.56,0.4]])
    drawTag(tag,cx,cy+r*0.08,r*1.12)
  }
}

function drawPippedIcon(canvas:Canvas,count:number,cx:number,cy:number,scale:number,ink:number,paper:number,detailed:boolean) {
  const layouts:Record<number,readonly [number,number][]>={
    1:[[0,0]],
    2:[[-28,-14],[28,14]],
    3:[[0,-26],[-29,24],[29,24]],
    4:[[-24,-22],[24,-22],[-24,22],[24,22]],
    5:[[-30,-22],[0,-22],[30,-22],[-17,22],[17,22]],
    6:[[-32,-22],[0,-22],[32,-22],[-32,22],[0,22],[32,22]]
  }
  const half=(count===1?30:count<=3?21:count===4?17:13)*scale
  const r=Math.max(4,Math.round(half*0.28))
  const faces=[4,1,3,5,2,0]
  const pts=layouts[count]??layouts[1]
  const box={style:'fill' as const,color:ink}
  const dot={style:'fill' as const,color:paper}
  const dotR=Math.max(1.6,half*0.18)
  for(let i=0;i<count;i++) {
    const x=cx+pts[i][0]*scale, y=cy+pts[i][1]*scale
    canvas.drawRect(box,x-half,y-half,2*half,2*half,r)
    if(!detailed) continue
    for(const [a,b] of pips[faces[i%faces.length]]) {
      canvas.drawCircle(dot,x+a*half*0.52,y+b*half*0.52,dotR)
    }
  }
}

// Smooth centered carousel menu. Left of default (D6 × 1) are 2–6 pipped D6;
// right of default are numeric polyhedra D4, D6, D8, D10, D12, D20, D100.
function drawMenu(canvas:Canvas,selection:number,pos:number) {
  const bright=0x98ffae, black=0x000000, mid=0x5bc27c, dim=0x35754a
  const stride=172
  const activeIdx=selection-1
  for(let i=0;i<menuItems.length;i++) {
    const delta=i-pos
    if(Math.abs(delta)>1.35) continue
    const focus=Math.max(0,1-Math.abs(delta))
    const scale=0.76+0.24*focus
    const cx=270+delta*stride
    const cy=88-8*focus
    const w=152*scale, h=132*scale
    const highlighted=focus>0.55
    const paper=highlighted?bright:black
    const ink=highlighted?black:mid
    canvas.drawRect(
      highlighted?{style:'fill',color:bright}:{style:'stroke',color:dim,strokeWidth:2.5},
      cx-w/2,cy-h/2,w,h,Math.round(20*scale)
    )
    const item=menuItems[i]
    if(item.sides===6) drawPippedIcon(canvas,item.size,cx,cy,scale,ink,paper,highlighted)
    else drawPolyIcon(canvas,item.sides,item.tag,cx,cy,44*scale,ink,highlighted?2.8:2)
  }
  // Directional edge chevrons indicate remaining items on each side.
  const chevron={color:mid,strokeWidth:2.5,strokeCap:'round' as const}
  if(activeIdx>0) {
    canvas.drawLine(chevron,18,76,10,84)
    canvas.drawLine(chevron,10,84,18,92)
  }
  if(activeIdx<menuItems.length-1) {
    canvas.drawLine(chevron,522,76,530,84)
    canvas.drawLine(chevron,530,84,522,92)
  }
  // Compact 2-rect progress track + sliding thumb (replaces 13 individual dots).
  const trackW=180, trackX=270-trackW/2, thumbW=24
  canvas.drawRect({style:'fill',color:0x2a5c3b},trackX,172,trackW,4,2)
  const thumbX=trackX+(trackW-thumbW)*(pos/(menuItems.length-1))
  canvas.drawRect({style:'fill',color:bright},thumbX,171,thumbW,6,3)
}

@State
export class PickerState {
  constructor(readonly mode:Mode, readonly count:number, readonly disabled:boolean) {}
}

// Graphical dice tile for the phone-side 2×4 shape selector.
export function drawDiceTile(canvas:Canvas,rect:{x:number,y:number,width:number,height:number},mode:Mode,tag:string,s:Readonly<PickerState>) {
  const active=s.mode===mode
  const bg=active?0x262119:0x1a1a20
  const gold=0xe6c98f, muted=s.disabled?0x464440:0x7e7b74
  canvas.drawRect({style:'fill',color:bg},rect.x,rect.y,rect.width,rect.height,16)
  if(active) {
    canvas.drawRect({style:'stroke',color:gold,strokeWidth:1.8},
      rect.x+1,rect.y+1,rect.width-2,rect.height-2,15)
  }
  const cx=rect.x+rect.width/2, cy=rect.y+rect.height*0.44
  const r=Math.min(rect.width,rect.height)*0.27
  const color=active?gold:muted
  if(mode===6) {
    const half=r*0.86
    canvas.drawRect({style:'fill',color},cx-half,cy-half,2*half,2*half,Math.max(4,Math.round(half*0.3)))
    const dot={style:'fill' as const,color:bg}
    const dotR=Math.max(1.5,half*0.18)
    for(const [a,b] of pips[4]) canvas.drawCircle(dot,cx+a*half*0.52,cy+b*half*0.52,dotR)
  } else {
    drawPolyIcon(canvas,mode,tag,cx,cy,r,color,active?2.1:1.7)
  }
}

// Graphical count pill (1–6) for the phone-side dice count row.
export function drawCountPill(canvas:Canvas,rect:{x:number,y:number,width:number,height:number},n:number,s:Readonly<PickerState>) {
  const max=s.mode===6?6:s.mode==='6n'?3:0
  const allowed=n<=max && !s.disabled
  const active=allowed && s.count===n
  const bg=active?0xe6c98f:allowed?0x1b1b22:0x141419
  const fg=active?0x121215:allowed?0xc5c0b6:0x3e3d3a
  canvas.drawRect({style:'fill',color:bg},rect.x,rect.y,rect.width,rect.height,11)
  const paths=fullLabels[String(n)]
  if(!paths) return
  const cx=rect.x+rect.width/2, cy=rect.y+rect.height/2
  const size=Math.min(rect.width,rect.height)*0.56
  const ink={color:fg,strokeCap:'round' as const,strokeWidth:active?2.2:1.7}
  for(const path of paths) {
    for(let i=1;i<path.length;i++) {
      canvas.drawLine(ink,cx+path[i-1].x*size,cy+path[i-1].y*size,cx+path[i].x*size,cy+path[i].y*size)
    }
  }
}
