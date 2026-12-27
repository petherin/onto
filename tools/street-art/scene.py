# Renders one view of the street with Blender's path tracer (pip install bpy).
#   python3 scene.py VARIANT WIDTH HEIGHT SAMPLES OUT.png
# Also writes OUT.png.json: where the screen, sign, water and flowers landed.
import bpy, bmesh, math, random, sys, os
from mathutils import Vector, noise
args=sys.argv[1:]; variant=args[0]; W=int(args[1]); H=int(args[2]); SPP=int(args[3]); out=os.path.abspath(args[4])
FLOOD=variant.startswith("flood")
GAS=variant=="gaslight"   # the 1800s: nothing modern here, gaslight.py adds the rest
Q1=variant.startswith("q1")
random.seed(7)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc=bpy.context.scene

# ---------- materials ----------
def lin(c): return tuple((v/255)**2.2 for v in c)+(1,)
def mat(name,col,rough=.6,metal=0,bump=0,bscale=30,var=0,vscale=3,spec=.5,wet=False):
    m=bpy.data.materials.new(name); m.use_nodes=True; nt=m.node_tree; n=nt.nodes; L=nt.links
    p=n['Principled BSDF']
    p.inputs['Base Color'].default_value=lin(col); p.inputs['Roughness'].default_value=rough; p.inputs['Metallic'].default_value=metal
    p.inputs['Specular IOR Level'].default_value=spec
    geo=n.new('ShaderNodeNewGeometry')
    def nz(scale,detail=8):
        t=n.new('ShaderNodeTexNoise'); t.inputs['Scale'].default_value=scale; t.inputs['Detail'].default_value=detail; t.inputs['Roughness'].default_value=.65
        L.new(geo.outputs['Position'],t.inputs['Vector']); return t.outputs['Fac']
    def rng(src,a,b,lo,hi):
        r=n.new('ShaderNodeMapRange'); r.inputs[1].default_value=a; r.inputs[2].default_value=b; r.inputs[3].default_value=lo; r.inputs[4].default_value=hi
        L.new(src,r.inputs[0]); return r.outputs[0]
    if var:
        mix=n.new('ShaderNodeMix'); mix.data_type='RGBA'; mix.blend_type='MULTIPLY'; mix.inputs[0].default_value=1
        mix.inputs[6].default_value=lin(col)
        g=rng(nz(vscale),.3,.7,1-var,1+var*.5); L.new(g,mix.inputs[7]); L.new(mix.outputs[2],p.inputs['Base Color'])
    if not name.startswith(('e','glass','chalk')):
        def tex(scale,stretch=(1,1,1),detail=9):
            sp=n.new('ShaderNodeMapping'); sp.inputs['Scale'].default_value=stretch; L.new(geo.outputs['Position'],sp.inputs[0])
            t=n.new('ShaderNodeTexNoise'); t.inputs['Scale'].default_value=scale; t.inputs['Detail'].default_value=detail; t.inputs['Roughness'].default_value=.72
            L.new(sp.outputs[0],t.inputs['Vector']); return t.outputs['Fac']
        def layer(src,fac,colour=None,mult=None):
            g=n.new('ShaderNodeMix'); g.data_type='RGBA'; g.blend_type='MULTIPLY' if mult else 'MIX'
            if src is None: g.inputs[6].default_value=lin(col)
            else: L.new(src,g.inputs[6])
            if mult: g.inputs[0].default_value=1; L.new(fac,g.inputs[7])
            else: L.new(fac,g.inputs[0]); g.inputs[7].default_value=lin(colour)
            return g.outputs[2]
        src=p.inputs['Base Color'].links[0].from_socket if p.inputs['Base Color'].is_linked else None
        src=layer(src,rng(tex(1.1),.36,.62,.42,1.08),mult=True)                  # soot blotches
        src=layer(src,rng(tex(1,(7,7,.45)),.5,.68,1,.45),mult=True)              # streaks running down
        sz=n.new('ShaderNodeSeparateXYZ'); L.new(geo.outputs['Position'],sz.inputs[0])
        ad=n.new('ShaderNodeMath'); L.new(sz.outputs['Z'],ad.inputs[0]); L.new(rng(tex(3),.3,.7,-.35,.35),ad.inputs[1])
        src=layer(src,rng(ad.outputs[0],0,.9,.5,1),mult=True)                    # splash and damp at the foot
        if name.startswith(('sl','stone','mortar','fl')): src=layer(src,rng(tex(2.4),.54,.66,0,.8),(52,62,30))   # moss
        if name.startswith(('white','navy','door','nd','aw','bin')): src=layer(src,rng(tex(5.5),.56,.64,0,.75),(92,80,66))  # flaking, grime
        if name.startswith(('iron','bin','navy')): src=layer(src,rng(tex(9),.6,.68,0,.8),(108,58,30))            # rust
        L.new(src,p.inputs['Base Color'])
        if not wet: L.new(rng(tex(6),.35,.65,max(.02,rough-.14),min(1,rough+.3)),p.inputs['Roughness'])
    if wet:
        L.new(rng(nz(.55,4),.49,.58,.015,rough*.8),p.inputs['Roughness'])
    if bump:
        b=n.new('ShaderNodeBump'); b.inputs['Strength'].default_value=1; b.inputs['Distance'].default_value=bump
        L.new(nz(bscale),b.inputs['Height']); L.new(b.outputs[0],p.inputs['Normal'])
    return m
def emis(col,strength):
    m=bpy.data.materials.new('e'); m.use_nodes=True; n=m.node_tree.nodes
    e=n.new('ShaderNodeEmission'); e.inputs[0].default_value=lin(col); e.inputs[1].default_value=strength
    m.node_tree.links.new(e.outputs[0],n['Material Output'].inputs[0]); return m
def room_light(col,strength):
    m=emis(col,strength); nt=m.node_tree; n=nt.nodes; e=next(x for x in n if x.type=='EMISSION')
    g=n.new('ShaderNodeNewGeometry'); t=n.new('ShaderNodeTexNoise'); t.inputs['Scale'].default_value=.8; t.inputs['Detail'].default_value=1
    nt.links.new(g.outputs['Position'],t.inputs['Vector']); mr=n.new('ShaderNodeMapRange')
    mr.inputs[1].default_value=.25; mr.inputs[2].default_value=.75; mr.inputs[3].default_value=strength*.45; mr.inputs[4].default_value=strength
    nt.links.new(t.outputs['Fac'],mr.inputs[0]); nt.links.new(mr.outputs[0],e.inputs[1]); return m
def glass():
    m=bpy.data.materials.new('glass'); m.use_nodes=True; n=m.node_tree.nodes; L=m.node_tree.links
    t=n.new('ShaderNodeBsdfTransparent'); g=n.new('ShaderNodeBsdfGlossy'); g.inputs['Roughness'].default_value=.015
    lw=n.new('ShaderNodeLayerWeight'); lw.inputs[0].default_value=.25
    r=n.new('ShaderNodeMapRange'); r.inputs[3].default_value=.07; r.inputs[4].default_value=.8
    L.new(lw.outputs['Fresnel'],r.inputs[0])
    x=n.new('ShaderNodeMixShader'); L.new(r.outputs[0],x.inputs[0]); L.new(t.outputs[0],x.inputs[1]); L.new(g.outputs[0],x.inputs[2])
    L.new(x.outputs[0],n['Material Output'].inputs[0]); return m

def bricks(base,n,name): return [mat(f'{name}{i}',(lambda k:tuple(min(255,int(c*k*random.uniform(.97,1.03))) for c in base))(random.uniform(.74,1.16)),.82,bump=.004,bscale=90,var=.3,vscale=6) for i in range(n)]
red=bricks((138,82,66),9,'red'); brown=bricks((112,82,66),6,'brn'); buff=bricks((168,142,108),6,'buf')
mortar=mat('mortar',(150,140,126),.95,bump=.003,bscale=200)
stone=mat('stone',(184,170,146),.8,bump=.008,bscale=25,var=.3,vscale=5)
paint=mat('white',(222,216,200),.45,bump=.0006,bscale=60,var=.12)
navy=mat('navy',(24,34,56),.28,bump=.001,bscale=8,var=.2)
doorm=mat('door',(92,62,52) if FLOOD else (28,104,70) if Q1 else (138,22,24),.55 if FLOOD else .22,bump=.0015 if FLOOD else .0005,bscale=50,var=.35 if FLOOD else .1)
gold=mat('gold',(214,168,82),.28,metal=1)
brass=mat('brass',(190,150,80),.25,metal=1)
iron=mat('iron',(22,23,25),.4,metal=.6,bump=.001,bscale=80)
slate=[mat(f'sl{i}',(c,c+4,c+14),.45,bump=.004,bscale=35,var=.3) for i,c in enumerate((50,60,44,68))]
wood=mat('wood',(128,88,54),.6,bump=.002,bscale=60,var=.4,vscale=9)
bread=[mat(f'br{i}',c,.6,bump=.008,bscale=45,var=.45,vscale=22) for i,c in enumerate(((184,112,44),(150,82,30),(208,146,72)))]
flag=[mat(f'fl{i}',(c,c-4,c-10),.55,bump=.004,bscale=40,var=.35,vscale=2.5,wet=True) for i,c in enumerate((118,104,128,110))]
road=mat('road',(48,48,52),.6,bump=.006,bscale=110,var=.3,vscale=1.3,wet=True)
glassm=glass()
dark=mat('dark',(14,12,12),.9)
curtain=mat('curt',(170,130,96),.9,var=.2)

# ---------- geometry helpers ----------
def obj(name,verts,faces,m,bevel=0):
    me=bpy.data.meshes.new(name); me.from_pydata(verts,[],faces); me.update()
    o=bpy.data.objects.new(name,me); sc.collection.objects.link(o); me.materials.append(m)
    if bevel:
        b=o.modifiers.new('b','BEVEL'); b.width=bevel; b.segments=2
    return o
def box(x0,x1,y0,y1,z0,z1,m,bevel=.004,jit=0):
    j=lambda: random.uniform(-jit,jit)
    v=[(x+j(),y+j(),z+j()) for x in (x0,x1) for y in (y0,y1) for z in (z0,z1)]
    f=[(0,1,3,2),(4,6,7,5),(0,4,5,1),(2,3,7,6),(0,2,6,4),(1,5,7,3)]
    return obj('b',v,f,m,bevel)
def cyl(p0,p1,r,m,seg=20,r1=None):
    p0=Vector(p0); p1=Vector(p1); d=p1-p0
    bm=bmesh.new(); bmesh.ops.create_cone(bm,cap_ends=True,segments=seg,radius1=r,radius2=r if r1 is None else r1,depth=d.length)
    me=bpy.data.meshes.new('c'); bm.to_mesh(me); bm.free(); me.materials.append(m)
    for p in me.polygons: p.use_smooth=len(p.vertices)==4
    o=bpy.data.objects.new('c',me); o.location=(p0+p1)/2; o.rotation_euler=d.to_track_quat('Z','Y').to_euler(); sc.collection.objects.link(o); return o
def blob(c,s,m,rough=.12,sub=4):
    bm=bmesh.new(); bmesh.ops.create_icosphere(bm,subdivisions=sub,radius=1)
    for v in bm.verts:
        k=1+rough*noise.noise(v.co*2.3+Vector(c))
        v.co=Vector((v.co.x*s[0]*k,v.co.y*s[1]*k,max(v.co.z,-.55)*s[2]*k))
    me=bpy.data.meshes.new('o'); bm.to_mesh(me); bm.free(); me.materials.append(m)
    for p in me.polygons: p.use_smooth=True
    o=bpy.data.objects.new('o',me); o.location=c; sc.collection.objects.link(o); return o

bucket={}
def brick(x0,x1,y0,y1,z0,z1,m,jit):
    j=lambda: random.uniform(-jit,jit)
    v,f=bucket.setdefault(m,([],[])); k=len(v)
    v+=[(x+j(),y+j(),z+j()) for x in (x0,x1) for y in (y0,y1) for z in (z0,z1)]
    f+=[tuple(k+i for i in q) for q in ((0,1,3,2),(4,6,7,5),(0,4,5,1),(2,3,7,6),(0,2,6,4),(1,5,7,3))]
def rects(x0,x1,z0,z1,holes):
    zs=sorted({z0,z1,*[v for h in holes for v in h[2:] if z0<v<z1]})
    for a,b in zip(zs,zs[1:]):
        x=x0
        for h in sorted(h for h in holes if h[2]<b-1e-6 and h[3]>a+1e-6):
            if h[0]>x: yield (x,h[0],a,b)
            x=max(x,h[1])
        if x1>x: yield (x,x1,a,b)
def wall(x0,x1,z0,z1,y,holes,mats):
    for a,b,c,d in rects(x0,x1,z0,z1,holes): box(a,b,y+.012,y+.22,c,d,mortar,0)
    row=0; z=z0
    while z<z1-.01:
        x=x0-(.1125 if row%2 else 0)
        while x<x1:
            for a,b,c,d in rects(max(x,x0),min(x+.215,x1),z,min(z+.065,z1),holes):
                if b-a>.02 and d-c>.015:
                    off=random.uniform(-.004,.004)
                    sag=.014*noise.noise(Vector((a*.7,z*.25,y+3)));brick(a,b,y+off,y+.1,c+sag,d+sag,random.choice(mats),.0035)
            x+=.225
        z+=.075; row+=1

def window(x0,x1,z0,z1,y,lit,boarded=False):
    d=y+.14
    box(x0-.1,x1+.1,y-.07,y+.2,z0-.14,z0,stone,.012)           # sill
    # brick-on-end arch course
    x=x0-.08
    while x<x1+.08-.02:
        box(x,x+.068,y-.012,y+.1,z1,z1+.22,random.choice(red),.005,.002); x+=.076
    t=.07
    for a,b,c,e in ((x0,x0+t,z0,z1),(x1-t,x1,z0,z1),(x0,x1,z0,z0+t+.02),(x0,x1,z1-t,z1),(x0,x1,(z0+z1)/2-.03,(z0+z1)/2+.03),((x0+x1)/2-.012,(x0+x1)/2+.012,z0,z1)):
        box(a,b,d-.04,d+.02,c,e,paint,.008)
    obj('g',[(x0,d,z0),(x1,d,z0),(x1,d,z1),(x0,d,z1)],[(0,1,2,3)],glassm)
    back=y+.75
    obj('r',[(x0-.2,back,z0-.2),(x1+.2,back,z0-.2),(x1+.2,back,z1+.2),(x0-.2,back,z1+.2)],[(0,1,2,3)],
        room_light((255,176,96),random.uniform(1.2,2.0)) if lit else dark)
    if random.random()<.5:
        h=random.uniform(.25,.6)*(z1-z0); box(x0+.05,x1-.05,d+.07,d+.075,z1-h,z1,mat('blind',(196,176,142),.9,var=.15),0)
    for side in (x0,x1):                                           # curtains with folds
        sgn=1 if side==x0 else -1; pts=[]; faces=[]
        for i in range(17):
            u=i/16; cx=side+sgn*u*(x1-x0)*.27; cy=d+.14+.035*math.sin(u*22)
            pts+=[(cx,cy,z0),(cx,cy,z1)]
        faces=[(2*i,2*i+2,2*i+3,2*i+1) for i in range(16)]
        obj('cu',pts,faces,curtain)
    if boarded:
        for i in range(4):
            zz=z0+.12+i*(z1-z0-.2)/4; tilt=random.uniform(-.07,.07)
            o=box(-(x1-x0)/2-.08,(x1-x0)/2+.08,-.012,.012,0,.2,wood,.006,.004); o.location=((x0+x1)/2,y-.02,zz); o.rotation_euler.y=tilt

# ---------- the bakery ----------
upper=[(-2.75,-1.6,4.05,5.75),(-.58,.58,4.05,5.75),(1.6,2.75,4.05,5.75)]
shop=(-2.9,.75,.62,2.72); door=(1.35,2.45,0,2.75)
wall(-3.5,3.5,0,6.6,0,[*upper,shop,door,(-3.3,3.3,2.95,3.65)],red)
box(-3.5,3.5,.02,.22,2.95,3.65,mortar,0)
for i,h in enumerate(upper): window(*h,0,(i==1 if Q1 else i!=1) if not FLOOD else i==2,FLOOD and i==1)
# shopfront
for x in (-3.22,.9,1.12,2.68):
    box(x,x+.2,-.09,.06,0,2.95,navy,.012)
    box(x-.02,x+.22,-.11,.06,0,.32,navy,.012); box(x-.02,x+.22,-.12,.06,2.76,2.95,navy,.012)
box(-3.3,3.3,-.13,.05,3.0,3.6,navy,.015)                      # fascia
box(-3.45,3.45,-.32,.05,3.6,3.7,paint,.02); box(-3.4,3.4,-.22,.05,3.7,3.76,paint,.012); box(-3.4,3.4,-.18,.05,2.93,3.0,paint,.01)
fontp=next((p for p in ('/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf','/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf') if os.path.exists(p)),None)
def text(s,x,y,z,size,m,ex=.012):
    cu=bpy.data.curves.new('t','FONT'); cu.body=s; cu.size=size; cu.align_x='CENTER'; cu.align_y='CENTER'; cu.extrude=ex; cu.bevel_depth=.003
    if fontp: cu.font=bpy.data.fonts.load(fontp)
    o=bpy.data.objects.new('t',cu); o.location=(x,y,z); o.rotation_euler.x=math.pi/2; cu.materials.append(m); sc.collection.objects.link(o)
text("H LROYD'S   AKERY" if FLOOD else "HOLROYD'S BAKREY" if Q1 else "HOLROYD'S BAKERY",0,-.145,3.3,.4,gold)
# shop window
x0,x1,z0,z1=shop
box(x0-.05,x1+.05,-.05,.2,0,z0,navy,.01)
for a in (x0+.1,x0+1.95): box(a,a+1.5,-.068,-.05,.12,z0-.12,navy,.012)
box(x0-.08,x1+.08,-.11,.2,z0-.05,z0+.03,paint,.012)
for x in (x0,x0+1.2,x0+2.41,x1-.06): box(x,x+.06,.04,.11,z0,z1,paint,.008)
for z in (z0,2.22,z1-.07): box(x0,x1,.04,.11,z,z+.06,paint,.008)
obj('g',[(x0,.08,z0),(x1,.08,z0),(x1,.08,z1),(x0,.08,z1)],[(0,1,2,3)],glassm)
room=mat('room',(196,150,100),.9,var=.2)
box(x0-.2,x1+.2,1.5,1.55,0,3,room,0); box(x0-.2,x0-.15,.25,1.5,0,3,room,0); box(x1+.15,x1+.2,.25,1.5,0,3,room,0)
box(x0,x1,.2,1.5,z0-.1,z0,wood,0)
for sh in (1.02,1.5,1.98):
    box(x0+.05,x1-.05,.55,.95,sh-.04,sh,wood,.006)
    if FLOOD: continue
    x=x0+.25
    while x<x1-.25:
        k=random.random()
        if k<.5: blob((x,.72,sh+.075),(.14,.1,.11),random.choice(bread),.2)
        elif k<.8:
            for q in (0,1): blob((x,.66+q*.16,sh+.05),(.09,.08,.075),random.choice(bread),.18,3)
        else:
            o=blob((x,.72,sh+.07),(.07,.24,.075),random.choice(bread),.1); o.rotation_euler.z=random.uniform(.9,1.3)
        x+=.31
if FLOOD:
    for i in range(7):
        o=box(-1.95,1.95,-.014,.014,0,.24,wood,.008,.005); o.location=((x0+x1)/2,-.03,z0+.06+i*.3); o.rotation_euler.y=random.uniform(-.035,.035)
# door
box(1.35,1.45,-.02,.2,0,2.75,paint,.008); box(2.35,2.45,-.02,.2,0,2.75,paint,.008); box(1.35,2.45,-.02,.2,2.22,2.3,paint,.008); box(1.35,2.45,-.02,.2,2.68,2.75,paint,.008)
obj('g',[(1.45,.1,2.3),(2.35,.1,2.3),(2.35,.1,2.68),(1.45,.1,2.68)],[(0,1,2,3)],glassm)
box(1.45,2.35,.1,.16,.08,2.22,doorm,.006)
for a,b,c,d in ((1.57,1.86,.3,.95),(1.94,2.23,.3,.95),(1.57,2.23,1.12,1.22)):
    box(a,b,.075,.11,c,d,doorm,.02)
for a,b,c,d in ((1.56,2.24,1.3,1.34),(1.56,2.24,2.04,2.08),(1.56,1.6,1.3,2.08),(2.2,2.24,1.3,2.08),(1.885,1.915,1.3,2.08)): box(a,b,.08,.11,c,d,doorm,.006)
for a in (1.6,1.915):
    obj('dg',[(a,.095,1.34),(a+.285,.095,1.34),(a+.285,.095,2.04),(a,.095,2.04)],[(0,1,2,3)],dark if FLOOD else emis((255,180,100),1.3))
blob((2.2,.05,1.1),(.04,.04,.04),brass,0); box(1.72,2.08,.085,.102,.98,1.04,brass,.004)
box(1.25,2.55,-.35,.2,0,.09,stone,.012)
if FLOOD:
    box(1.5,2.3,-.01,.015,1.55,1.95,paint,.004); text('TO LET',1.9,-.02,1.75,.2,mat('lr',(130,28,24),.6),.002)
# gutter, roof, chimney
cyl((-3.55,-.1,6.66),(3.55,-.1,6.66),.075,iron); box(-3.5,3.5,-.05,.2,6.5,6.62,stone,.01)
cyl((-3.38,-.09,0),(-3.38,-.09,6.6),.05,iron)
def roof(x0,x1,eave,depth=3.2,rise=1.9,mats=None):
    mats=mats or red; rg=random.Random(int(abs(x0)*100)+11); state=random.getstate()
    # end wall, brick by brick, up into the point of the roof
    z=3.9; row=0
    while z<eave+rise-.04:
        inset=max(0,z+.065-eave)/rise*depth
        ya=.1+inset; yb=2*depth-inset; y=ya-(.11 if row%2 else 0)
        while y<yb:
            a=max(y,ya); b=min(y+.215,yb)
            if b-a>.03: brick(x0+rg.uniform(-.004,.004),x0+.12,a,b,z,z+.065,rg.choice(mats),0)
            y+=.225
        z+=.075; row+=1
    obj('gm',[(x0+.02,0,3.9),(x0+.02,2*depth,3.9),(x0+.02,2*depth,eave),(x0+.02,depth,eave+rise),(x0+.02,0,eave)],[(0,1,2,3,4)],mortar)
    for m_,(v,f) in bucket.items():
        if m_ in mats: obj('gable',v,f,m_,.005)
    bucket.clear()
    obj('back',[(x0,depth,eave+rise),(x1,depth,eave+rise),(x1,2*depth,eave),(x0,2*depth,eave)],[(0,1,2,3)],slate[0])
    for ya,yb in ((-.12,depth),(2*depth+.1,depth)):            # coping stones up each verge
        cyl((x0+.02,ya,eave+.03),(x0+.02,yb,eave+rise+.05),.065,stone,8)
    cyl((x0-.07,1.55,eave+.55),(x0+.03,1.55,eave+.55),.17,iron,16)   # attic vent
    lead=mat('lead_',(120,124,132),.45,metal=.6,bump=.004,bscale=25)
    cyl((x0-.01,-.1,eave-.74),(x0-.01,3,eave+.9),.04,lead,6)        # flashing over the lower roof next door
    random.setstate(state)
    ang=math.atan2(rise,depth)
    obj('rb',[(x0,-.1,eave-.02),(x1,-.1,eave-.02),(x1,depth,eave+rise-.02),(x0,depth,eave+rise-.02)],[(0,1,2,3)],dark)
    L=math.hypot(depth+.1,rise); rows=int(L/.17)
    for r in range(rows):
        t=r/rows; x=x0-(r%2)*.13
        while x<x1:
            a=max(x,x0); b=min(x+.25,x1)
            if b-a>.03:
                o=box(0,b-a,0,.27,0,.014,random.choice(slate),.003,.003)
                o.location=(a,-.12+t*(depth+.1),eave+t*(rise+.06)+.012); o.rotation_euler.x=ang-.04
            x+=.262
    cyl((x0,depth,eave+rise+.05),(x1,depth,eave+rise+.05),.09,stone)
for m_,(v,f) in list(bucket.items()): obj('walls',v,f,m_,.005)
bucket.clear()
roof(-3.55,3.55,6.7)
def chimney(x,z):
    wall(x,x+.9,z,z+1.5,1.9,[],red); box(x-.06,x+.96,1.84,2.3,z+1.5,z+1.62,stone,.01)
    for i in (.25,.65): cyl((x+i,2.05,z+1.6),(x+i,2.05,z+2.05),.12,mat('pot',(156,84,56),.8,bump=.003),r1=.09)
chimney(-3.1,7.3); chimney(2.2,7.3)
# the rest of the terrace
cream=bricks((186,170,140),5,'buf'); dk=bricks((124,66,54),6,'red')
doors=[mat(f'nd{i}',c,.4,var=.2) for i,c in enumerate(((34,52,84),(30,70,52),(96,86,72),(112,40,36),(44,44,48),(170,150,110)))]
def house(x0,x1,m,top,yy,k):
    for m_,(v,f) in list(bucket.items()): obj('walls',v,f,m_,.005)
    bucket.clear()
    wid=x1-x0; dx=x0+.45 if k%2 else x1-1.45
    wx=x1-1.9 if k%2 else x0+.7
    hs=[(wx,wx+1.2,.95,2.55)]+[(x0+wid*f-.55,x0+wid*f+.55,3.75,5.2) for f in (.27,.73)]
    wall(x0,x1,0,top,yy,[*hs,(dx,dx+1,0,2.4)],m)
    for i,h in enumerate(hs): window(*h,yy,not FLOOD and random.random()<.35)
    d=random.choice(doors); box(dx+.06,dx+.94,yy+.1,yy+.16,.08,2.36,d,.006)
    for za,zb in ((.3,.95),(1.15,2.0)):
        for a in (.14,.54): box(dx+a,dx+a+.32,yy+.075,yy+.11,za,zb,d,.018)
    box(dx,dx+.07,yy-.02,yy+.2,0,2.42,paint,.006); box(dx+.93,dx+1,yy-.02,yy+.2,0,2.42,paint,.006)
    box(dx-.08,dx+1.08,yy-.06,yy+.2,2.38,2.55,stone,.012); box(dx-.05,dx+1.05,yy-.32,yy+.2,0,.09,stone,.012)
    cyl((x0,yy-.08,top+.06),(x1,yy-.08,top+.06),.07,iron); roof(x0,x1,top+.08,3,1.6,m)
    cyl((x0+.1,yy-.08,0),(x0+.1,yy-.08,top),.048,iron)
    cx=x0+.2
    wall(cx,cx+.8,top+.5,top+2.0,yy+1.8,[],m); box(cx-.05,cx+.85,yy+1.75,yy+2.15,top+2.0,top+2.1,stone,.01)
    for i in (.2,.55): cyl((cx+i,yy+1.95,top+2.1),(cx+i,yy+1.95,top+2.45),.11,mat('pot',(150,84,58),.8,bump=.003),r1=.085)
    ax=x0+wid*random.uniform(.4,.8); az=top+2.2+random.random()*.6; ay=yy+2
    if GAS: return
    cyl((ax,ay,top+1),(ax,ay,az),.02,iron,6); cyl((ax-.45,ay,az),(ax+.45,ay,az),.012,iron,6)
    for i in range(6): cyl((ax-.45+i*.18,ay-.2,az),(ax-.45+i*.18,ay+.2,az),.008,iron,5)
x=-3.52
for k,(wd,m,top) in enumerate(((5.0,brown,5.9),(4.8,dk,6.3),(5.2,buff,5.7),(5,red,6.1))):
    house(x-wd,x,m,top,.04*(k%3),k+1); x-=wd
x=3.52
for k,(wd,m,top) in enumerate(((5.0,buff,6.2),(4.6,brown,5.8),(5.2,cream,6.5),(4.8,dk,5.9),(5.5,red,6.3),(5,brown,5.7),(6,buff,6.4),(6,dk,6),(7,brown,6.2))):
    house(x,x+wd,m,top,.1*(k%3),k); x+=wd
for m,(v,f) in bucket.items(): obj('walls',v,f,m,.005)
leaf2=[mat(f'lv{i}',c,.55,var=.3) for i,c in enumerate(((96,92,40),(128,96,44),(60,84,36)))]
def card(c,r,m):
    a=Vector((random.gauss(0,1),random.gauss(0,1),random.gauss(0,1))).normalized(); b=a.orthogonal().normalized(); c=Vector(c)
    obj('l',[c+a*r,c+b*r*.55,c-a*r,c-b*r*.55],[(0,1,2,3)],m)
# ---------- street ----------
y=-2.4
while y<-.0:
    x=-24+random.random()*.5
    while x<56:
        w=random.uniform(.55,.95)
        box(x+.006,x+w-.006,y+.006,min(y+.6,0)-.006,-.1,random.uniform(-.004,.004),random.choice(flag),.007,.002); x+=w
    y+=.6
box(-24,56,-2.45,.3,-.3,-.06,dark,0)
x=-24
while x<56: box(x+.005,x+.9,-2.62,-2.41,-.3,.005,stone,.02,.003); x+=.91
box(-60,90,-40,-2.6,-.4,-.12,road,0)
for yy in () if GAS else (-2.82,-2.98): box(-30,60,yy-.04,yy+.04,-.13,-.116,mat('yl',(170,128,30),.6,bump=.004,bscale=110,var=.4,wet=True),0)
# street lamp
lx=3.15; ly=-2.05
cyl((lx,ly,0),(lx,ly,.55),.13,iron,r1=.09); cyl((lx,ly,.55),(lx,ly,3.35),.06,iron,r1=.04)
for z in (.55,2.9,3.35): cyl((lx,ly,z),(lx,ly,z+.06),.1,iron)
for dx,dy in ((-.19,-.19),(.19,-.19),(-.19,.19),(.19,.19)): cyl((lx+dx*.6,ly+dy*.6,3.42),(lx+dx,ly+dy,3.95),.012,iron,8)
cyl((lx,ly,3.95),(lx,ly,4.18),.3,iron,4,r1=.03); cyl((lx,ly,3.38),(lx,ly,3.43),.15,iron,4)
if not FLOOD:
    blob((lx,ly,3.66),(.07,.07,.12),emis((255,196,110),60),0,2)
    l=bpy.data.lights.new('lamp','POINT'); l.energy=130; l.color=(1,.62,.3); l.shadow_soft_size=.1
    o=bpy.data.objects.new('lamp',l); o.location=(lx,ly-.02,3.66); sc.collection.objects.link(o)
# planter with leaves and flowers
box(-3.15,-2.0,-.55,-.2,0,.42,wood,.012)
leaf=[mat(f'lf{i}',c,.5,var=.3) for i,c in enumerate(((52,92,40),(78,114,48),(40,72,34)))]
petal=[mat(f'pt{i}',c,.5) for i,c in enumerate(((225,215,220),(188,70,110),(232,190,70)))]
def card(c,r,m):
    a=Vector((random.gauss(0,1),random.gauss(0,1),random.gauss(0,1))).normalized(); b=a.orthogonal().normalized(); c=Vector(c)
    obj('l',[c+a*r,c+b*r*.55,c-a*r,c-b*r*.55],[(0,1,2,3)],m)
for i in range(900):
    card((random.uniform(-3.1,-2.05),random.uniform(-.52,-.23),.45+abs(random.gauss(0,.09))),.045,random.choice(leaf))
if not FLOOD:
    for i in range(45):
        c=(random.uniform(-3.08,-2.08),random.uniform(-.56,-.3),random.uniform(.55,.72))
        for k in range(5): card(c,.025,petal[i%3])

# ---------- street clutter, the set in the window, Q1 extras ----------
def tilt(o,c,ry=0,rz=0): o.location=c; o.rotation_euler=(0,ry,rz); return o
chalk=mat('chalk',(34,38,36),.8,var=.3,vscale=30)
if not FLOOD:
    for dy,rx in ((-.14,-.2),(.14,.2)):
        o=box(-.27,.27,-.015,.015,0,.82,wood,.008); o.location=(.55,-1.25+dy,0); o.rotation_euler.x=rx
    o=box(-.22,.22,-.004,.004,.14,.72,chalk,0); o.location=(.55,-1.415,.0); o.rotation_euler.x=-.2
    text('FRESH\nBREAD',.55,-1.54,.5,.11,paint,.001)
binm=mat('bin',(30,44,34),.42,bump=.002,bscale=40,var=.25)
if not GAS: box(-4.55,-3.9,-.75,-.12,.08,1.05,binm,.05); box(-4.58,-3.87,-.8,-.1,1.05,1.13,binm,.03)
for i in range(160):
    x=random.uniform(-6,6); yy=random.uniform(-2.35,-.1)
    card((x,yy,.007),random.uniform(.008,.028),random.choice(leaf2))
# the lead on the hook by the door
pts=[(2.56+.07*math.sin(i*.55),-.09,1.45-i*.045) for i in range(16)]
for a,b in zip(pts,pts[1:]): cyl(a,b,.011,mat('lead',(150,34,30),.5),8)
if Q1:
    awn=[mat('aw1',(42,86,150),.8,var=.15),mat('aw2',(226,218,196),.8,var=.15)]
    n_=14; aw=(shop[1]-shop[0]+.2)/n_
    for i in range(n_):
        a=shop[0]-.1+i*aw
        obj('aw',[(a,-.06,2.92),(a+aw,-.06,2.92),(a+aw,-.75,2.5),(a,-.75,2.5),(a,-.75,2.34),(a+aw,-.75,2.34)],[(0,1,2,3),(3,2,5,4)],awn[i%2])
    box(2.65,3.0,-.6,-.25,0,.42,wood,.012)
    for i in range(260): card((random.uniform(2.67,2.98),random.uniform(-.57,-.28),.45+abs(random.gauss(0,.16))),.05,random.choice(leaf2))
# a small set left on in the shop window, turned to face you
TH=math.radians(38); sy=-.5 if FLOOD else .4
def turned(o,x,y,z): o.location=(x,y,z); o.rotation_euler.z=-TH; return o
turned(box(-.56,.56,0,.1,-.73,.72,gold if GAS else iron,.02),.05,sy,1.44)
turned(box(-.3,.3,0,.14,-.14,.0,wood if GAS else iron,.01),.05,sy,.73)
turned(obj('scr',[(-.495,-.004,-.66),(.495,-.004,-.66),(.495,-.004,.66),(-.495,-.004,.66)],[(0,1,2,3)],emis((60,90,120),.6)),.05,sy,1.44)

# ---------- wear and clutter ----------
def scatter(n_,xa,xb,ya,yb,z,r0,r1,mats):
    for i in range(n_):
        rr=random.uniform(r0,r1)
        card((random.uniform(xa,xb),random.uniform(ya,yb),z+random.random()*rr*.4),rr,random.choice(mats))
paper=[mat(f'pp{i}',c,.7,var=.3,vscale=20) for i,c in enumerate(((196,190,176),(150,120,80),(170,150,110)))]
foil=[mat(f'fo{i}',c,.3,metal=.7,bump=.01,bscale=40) for i,c in enumerate(((180,40,40),(60,90,170),(190,190,196)))]
if not FLOOD:
    scatter(650,-12,20,-2.4,-.05,.006,.006,.02,leaf2)
    scatter(500,-12,20,-2.95,-2.63,-.11,.012,.04,leaf2)        # banked in the gutter
    scatter(130,-9,12,-.35,-.02,.01,.01,.035,paper+leaf2)     # blown against the wall
    scatter(34,-8,9,-2.4,-.1,.012,.03,.075,paper)
    for i in range(0 if GAS else 14):
        a=Vector((random.uniform(-7,8),random.uniform(-2.4,-.2),.035)); ang=random.random()*6.3
        cyl(a,a+Vector((math.cos(ang)*.12,math.sin(ang)*.12,0)),.033,random.choice(foil),10)
    for i in range(260):
        gx,gy=random.uniform(-6,8),random.uniform(-2.35,-.2); cyl((gx,gy,0),(gx,gy,.007),random.uniform(.012,.028),dark,8)
    milk=mat('milk',(216,216,204),.15)
    for i in range(0 if GAS else 3):
        bx=1.45+i*.11; cyl((bx,-.24,.09),(bx,-.24,.27),.038,milk,14); cyl((bx,-.24,.27),(bx,-.24,.34),.038,milk,14,r1=.018)
    # stacked bread crates
    crate=wood if GAS else mat('nd9',(46,70,120),.5,var=.3)
    for i in range(4):
        ox,oz=-3.6+random.uniform(-.03,.03),i*.2
        for dz in (0,.14): box(ox,ox+.62,-1.0,-.55,oz+dz,oz+dz+.04,crate,.008)
        for a in (0,.19,.39,.58):
            for b in (-1.0,-.59): box(ox+a,ox+a+.04,b,b+.04,oz,oz+.18,crate,.005)
# bin bags and a flattened box
bag=mat('sack',(150,122,82),.95,bump=.006,bscale=60,var=.3) if GAS else mat('bag',(20,20,22),.22,bump=.012,bscale=7,spec=.8)
for bx,by,sz in ((-4.6,-1.05,.34),(-4.15,-1.2,.27),(-4.9,-.7,.3),(4.3,-.55,.3)):
    blob((bx,by,sz*.55),(sz,sz*.9,sz*.95),bag,.22,5); blob((bx,by,sz*1.45),(.06,.06,.09),bag,.3,3)
card_=mat('card',(150,112,74),.85,var=.3)
o=box(-.4,.4,-.015,.015,0,.7,card_,.004,.008); o.location=(-5.4,-.16,0); o.rotation_euler=(-.16,.04,0)
# a bike against the wall
def ring(cx,cz,rr,th,m,y=-.3):
    pts=[(cx+rr*math.cos(i/28*6.283),y,cz+rr*math.sin(i/28*6.283)) for i in range(29)]
    for a,b in zip(pts,pts[1:]): cyl(a,b,th,m,6)
bike=mat('iron',(36,60,58),.4,metal=.5); tyre=mat('nd8',(16,16,16),.8)
bx=4.6
if not GAS:
    for cx in (bx,bx+1.05):
        ring(cx,.34,.32,.022,tyre); ring(cx,.34,.29,.008,iron)
        for i in range(10): cyl((cx,-.3,.34),(cx+.29*math.cos(i*.628),-.3,.34+.29*math.sin(i*.628)),.002,iron,4)
    for a,b in (((0,.34),(.42,.3)),((.42,.3),(.3,.82)),((.3,.82),(0,.34)),((.3,.82),(.83,.8)),((.42,.3),(.86,.72)),((.83,.8),(1.05,.34)),((.83,.8),(.8,.98)),((.3,.82),(.27,.92))):
        cyl((bx+a[0],-.3,a[1]),(bx+b[0],-.3,b[1]),.018,bike,8)
    box(bx+.17,bx+.38,-.34,-.26,.92,.96,tyre,.015); cyl((bx+.8,-.45,.98),(bx+.8,-.15,.98),.012,iron,8)
# posters, half torn, and a tag
post=[mat(f'pp{i+5}',c,.75,var=.5,vscale=9) for i,c in enumerate(((198,180,136),(186,160,112),(188,184,170),(170,150,118)) if GAS else ((206,188,70),(176,62,50),(188,184,170),(60,110,120)))]
def poster(x,y,z,w,h,m,t=None):
    o=box(-w/2,w/2,-.002,.002,-h/2,h/2,m,0,.006); o.location=(x,y,z); o.rotation_euler.y=random.uniform(-.09,.09)
    if t: text(t,x,y-.006,z+h*.12,w*.19,dark,.0005)
for x,z,t in ((-4.3,1.55,'MUSIC\nHALL' if GAS else 'GIG\nFRIDAY'),(-4.95,1.6,'LOST\nHORSE' if GAS else 'LOST\nCAT'),(-4.62,1.05,None),(5.6,1.5,'ROOMS\nTO LET'),(6.2,1.4,None)):
    poster(x,-.012 if x<0 else -.01,z,.5,.68,random.choice(post),t)
    scatter(10,x-.3,x+.3,-.025,-.012,z-.3,.02,.06,paper)
spray=mat('e_spray',(200,206,214),.35)
if not GAS: text('SKOZ',-6.3,-.02,1.0,.5,spray,.0005); text('LS6',6.9,-.01,.8,.34,spray,.0005)
# alarm box, meter cupboard, vent, satellite dish, cables, hanging sign
if not GAS:
  box(2.75,3.15,-.09,.02,5.3,5.72,mat('nd7',(190,70,40),.5),.04); box(-3.3,-2.95,-.06,.02,5.1,5.4,paint,.02)
  box(2.78,3.2,-.09,.02,.25,.85,paint,.02); box(.95,1.2,-.1,.02,3.9,4.15,iron,.02)
  cyl((-3.0,-.3,5.55),(-2.96,-.42,5.57),.34,paint,24,r1=.3); cyl((-3.0,-.02,5.4),(-3.0,-.4,5.55),.02,iron)
def cable(a,b,sag,rr=.008):
    a,b=Vector(a),Vector(b); pts=[a.lerp(b,i/14)+Vector((0,0,-sag*math.sin(math.pi*i/14))) for i in range(15)]
    for p,q in zip(pts,pts[1:]): cyl(p,q,rr,dark,5)
if not GAS:
  cable((-18,-.06,3.9),(-3.3,-.14,4.0),.12); cable((-3.3,-.14,4.0),(3.3,-.14,3.9),.07); cable((3.4,-.1,3.9),(22,.0,4.1),.2)
  cable((-3.4,-.1,5.9),(-9,-7,7.6),.5,.006); cable((3.5,-.1,6.0),(9,-8,7.4),.6,.006); cable((3.2,-.1,5.3),(3.16,-.1,3.7),0)
cyl((3.0,-.08,4.0),(3.0,-.95,4.0),.022,iron); cyl((3.0,-.08,3.65),(3.0,-.7,4.0),.014,iron)
box(2.97,3.03,-.9,-.28,3.18,3.88,navy,.02)
cu=bpy.data.curves.new('hs','FONT'); cu.body='BREAD\n&\nCAKES'; cu.size=.14; cu.align_x='CENTER'; cu.align_y='CENTER'; cu.materials.append(gold)
if fontp: cu.font=bpy.data.fonts.load(fontp)
o=bpy.data.objects.new('hs',cu); o.location=(2.962,-.59,3.53); o.rotation_euler=(math.pi/2,0,-math.pi/2); sc.collection.objects.link(o)
# drain cover and road patches
box(.9,1.5,-2.3,-1.85,.001,.008,mat('iron',(44,40,36),.5,metal=.7,bump=.008,bscale=30),.004)
patch=mat('road_patch',(26,26,30),.4,bump=.004,bscale=130,var=.3)
for a,b,c,d in () if GAS else ((-3,-.6,-4.6,-3.5),(1.8,4.4,-6,-4.9),(5,9,-4,-3.3)): box(a,b,c,d,-.125,-.119,patch,0)

# ---------- light, weather, water ----------
w=bpy.data.worlds.new('w'); sc.world=w; w.use_nodes=True; n=w.node_tree.nodes; L=w.node_tree.links
tc=n.new('ShaderNodeTexCoord'); sep=n.new('ShaderNodeSeparateXYZ'); L.new(tc.outputs['Generated'],sep.inputs[0])
ramp=n.new('ShaderNodeValToRGB'); e=ramp.color_ramp.elements
cols=((0,(160,162,172)),(.3,(112,122,148)),(1,(48,58,88))) if FLOOD else ((0,(255,214,140)),(.28,(104,160,152)),(.55,(52,108,128)),(1,(18,50,72))) if Q1 else ((0,(255,168,112)),(.28,(170,128,164)),(.55,(74,96,160)),(1,(26,40,92)))
while len(e)<len(cols): e.new(.5)
for el,(p,c) in zip(e,cols): el.position=p; el.color=lin(c)
L.new(sep.outputs['Z'],ramp.inputs[0])
cl=n.new('ShaderNodeTexNoise'); cl.inputs['Scale'].default_value=2.2; cl.inputs['Detail'].default_value=10; cl.inputs['Roughness'].default_value=.68
mp=n.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value=(1,1,3.5); L.new(tc.outputs['Generated'],mp.inputs[0]); L.new(mp.outputs[0],cl.inputs['Vector'])
mr=n.new('ShaderNodeMapRange'); mr.inputs[1].default_value=.46; mr.inputs[2].default_value=.72; L.new(cl.outputs['Fac'],mr.inputs[0])
mix=n.new('ShaderNodeMix'); mix.data_type='RGBA'; L.new(mr.outputs[0],mix.inputs[0]); L.new(ramp.outputs[0],mix.inputs[6])
mix.inputs[7].default_value=lin((70,74,92) if FLOOD else (224,170,128) if Q1 else (206,126,140))
bg=n['Background']; L.new(mix.outputs[2],bg.inputs[0]); bg.inputs[1].default_value=1.25 if FLOOD else 1.0
su=bpy.data.lights.new('sun','SUN'); su.energy=1.0 if FLOOD else 1.1; su.angle=math.radians(12); su.color=(.7,.78,1) if FLOOD else (1,.62,.45)
o=bpy.data.objects.new('sun',su); o.rotation_euler=(math.radians(68),0,math.radians(-38)); sc.collection.objects.link(o)
def area(loc,e,col,size,rx):
    l=bpy.data.lights.new('a','AREA'); l.energy=e; l.color=col; l.size=size
    o=bpy.data.objects.new('a',l); o.location=loc; o.rotation_euler.x=rx; sc.collection.objects.link(o)
if not FLOOD:
    area((-1.1,.6,2.65),55,(1,.68,.36),1.6,0); area((1.9,-.05,2.55),6,(1,.65,.35),.3,0)
else:
    area((-1,-6,6),260,(.62,.72,1),4,math.radians(52))
    water=mat('water',(52,58,48),.02,bump=.007,bscale=3.2,spec=1.2)
    obj('wa',[(-60,-40,.34),(90,-40,.34),(90,.16,.34),(-60,.16,.34)],[(0,1,2,3)],water)
    for i in range(60):
        x=random.uniform(-4,4); yy=random.uniform(-5,-.2)
        card((x,yy,.345),random.uniform(.02,.07),random.choice(leaf+[wood]))
    blob((-.4,-1.6,.37),(.19,.13,.13),bread[0],.2)
    TH_=math.radians(38); fwd=Vector((math.sin(TH_),math.cos(TH_),0)); side=Vector((math.cos(TH_),-math.sin(TH_),0))
    eye=Vector((.3-13.8*math.sin(TH_),-13.8*math.cos(TH_),1.7))
    for u,v,rad,c in ((.2,.13,1.9,(235,232,214)),(.66,.19,.95,(214,150,190))):
        D=62; pos=eye+fwd*D+side*((u-.5)*.75*36/34*D); pos.z=1.7+(.5+.205-v)*36/34*D
        m=emis(c,1.0); nt=m.node_tree; e=next(x for x in nt.nodes if x.type=='EMISSION')
        g=nt.nodes.new('ShaderNodeNewGeometry'); t=nt.nodes.new('ShaderNodeTexNoise'); t.inputs['Scale'].default_value=.9; t.inputs['Detail'].default_value=9
        nt.links.new(g.outputs['Position'],t.inputs['Vector']); mr=nt.nodes.new('ShaderNodeMapRange'); mr.inputs[1].default_value=.4; mr.inputs[2].default_value=.62; mr.inputs[3].default_value=.35; mr.inputs[4].default_value=1.25
        nt.links.new(t.outputs['Fac'],mr.inputs[0]); nt.links.new(mr.outputs[0],e.inputs[1])
        blob(pos,(rad,rad,rad),m,0,5)

# ---------- camera ----------
cam=bpy.data.cameras.new('c'); cam.lens=34; cam.sensor_fit='VERTICAL'; cam.sensor_height=36
cam.shift_y=.205; cam.dof.use_dof=True; cam.dof.focus_distance=13; cam.dof.aperture_fstop=2.8
co=bpy.data.objects.new('cam',cam); co.location=(.3-13.8*math.sin(math.radians(38)),-13.8*math.cos(math.radians(38)),1.7); co.rotation_euler=(math.pi/2,0,-math.radians(38)); sc.collection.objects.link(co); sc.camera=co
sc.render.engine='CYCLES'; c=sc.cycles; c.device='CPU'; c.samples=SPP; c.use_adaptive_sampling=True; c.adaptive_threshold=.02
c.use_denoising=True; c.max_bounces=6; c.sample_clamp_indirect=6; c.transparent_max_bounces=12
sc.render.resolution_x=W; sc.render.resolution_y=H
sc.view_settings.view_transform='AgX'; sc.view_settings.look='AgX - Medium High Contrast'; sc.view_settings.exposure=.8 if FLOOD else .15
sc.render.image_settings.file_format='PNG'; sc.render.filepath=out
from bpy_extras.object_utils import world_to_camera_view as w2c
import json
bpy.context.view_layer.update()
def px(x,y,z):
    v=w2c(sc,co,Vector((x,y,z))); return [round(v.x,4),round(1-v.y,4)]
c_=Vector((.05,sy,1.44)); sd=Vector((math.cos(TH),-math.sin(TH),0))*.495
a=px(*(c_-sd+Vector((0,0,.66)))); b=px(*(c_+sd-Vector((0,0,.66))))
base=[px(-18+i*.5,0,.34) for i in range(110)]
json.dump({'screen':[a[0],a[1],round(b[0]-a[0],4),round(b[1]-a[1],4)], 'water':[q for q in base if -.1<q[0]<1.1],'flowers':[px(-3.0+i*.11,-.4,.62) for i in range(9)]},open(out+'.json','w'))
if variant=='overlays':
    exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'overlays.py')).read())
    sys.exit(0)
if GAS: exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'gaslight.py')).read())
bpy.ops.render.render(write_still=True)
