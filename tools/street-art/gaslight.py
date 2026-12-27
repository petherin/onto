# The street in the 1800s. Run by scene.py (python3 scene.py gaslight W H SPP
# OUT.png), which has built the street without its modern things. Adds the
# period's own, and writes OUT.png.finds.json: where on the 900×1200 picture
# each thing there is to find has landed, for static/street/eras.js.
rg=random.Random(1860)
CART=(-2.75,-6.35)                      # low on the right, clear of most cut-outs
finds={}
def find(name,pts):
    q=[px(*p) for p in pts]; x0=max(0,min(a for a,_ in q))*900; y0=max(0,min(b for _,b in q))*1200
    x1=min(1,max(a for a,_ in q))*900; y1=min(1,max(b for _,b in q))*1200
    finds[name]=[round(x0),round(y0),round(x1-x0),round(y1-y0)]
def corners(new): return [tuple(o.matrix_world@Vector(c)) for o in new for c in o.bound_box]
def added(fn):
    before=set(sc.collection.objects); fn(); bpy.context.view_layer.update()
    return [o for o in sc.collection.objects if o not in before]

# setts, laid across the road, crowned and worn
bucket.clear()
setts=[mat(f'fl_sett{i}',c,.5,bump=.006,bscale=30,var=.35,vscale=4,wet=True) for i,c in enumerate(((92,88,86),(76,74,76),(104,98,90),(84,78,72)))]
y=-2.66; row=0
while y>-9.5:
    x=-13-(.11 if row%2 else 0)
    while x<(46 if y>-6 else 12):
        w_=rg.uniform(.17,.23); h_=-.085+.012*noise.noise(Vector((x*1.3,y*1.3,0)))+rg.uniform(-.007,.007)
        v,f=bucket.setdefault(rg.choice(setts),([],[])); k=len(v)
        i_=.018                                                 # rounded over: narrower on top
        v+=[(x,y,-.13),(x+w_-.012,y,-.13),(x+w_-.012,y-.108,-.13),(x,y-.108,-.13)]
        v+=[(x,y,h_-.016),(x+w_-.012,y,h_-.016),(x+w_-.012,y-.108,h_-.016),(x,y-.108,h_-.016)]
        v+=[(x+i_,y-i_,h_),(x+w_-.012-i_,y-i_,h_),(x+w_-.012-i_,y-.108+i_,h_),(x+i_,y-.108+i_,h_)]
        for a in (0,4):
            for q in range(4): f.append((k+a+q,k+a+(q+1)%4,k+a+4+(q+1)%4,k+a+4+q))
        f.append((k+8,k+9,k+10,k+11)); x+=w_
    y-=.12; row+=1
for m_,(v,f) in bucket.items(): obj('setts',v,f,m_)
bucket.clear()
straw=[mat(f'straw{i}',c,.8) for i,c in enumerate(((190,160,90),(150,122,66)))]
for i in range(420):
    a=Vector((rg.gauss(CART[0]-.4,1.5),rg.gauss(CART[1]+.5,.7),-.07)); t=rg.random()*6.3; q=rg.uniform(.04,.11)
    cyl(a,a+Vector((math.cos(t)*q,math.sin(t)*q,.008)),.0025,rg.choice(straw),4)

def tube(pts,r_,m,seg=8):
    for p,q in zip(pts,pts[1:]): cyl(p,q,r_,m,seg)

def handcart():
    # Its shafts towards the shop, loaded with flour sacks.
    cx,cy=CART; paint_=mat('door_cart',(42,82,62),.5,var=.3); red_=mat('door_wheel',(132,44,30),.5,var=.3)
    box(cx-.75,cx+.75,cy-.42,cy+.42,.62,.68,wood,.008)
    for yy in (cy-.42,cy+.39):
        for zz in (.7,.83,.96): box(cx-.75,cx+.75,yy,yy+.03,zz,zz+.1,paint_,.006,.003)
        for xx in (-.72,0,.68): box(cx+xx,cx+xx+.045,yy-.02,yy+.05,.62,1.1,paint_,.006)
    for xx in (cx-.75,cx+.72): box(xx,xx+.03,cy-.42,cy+.42,.7,1.04,paint_,.006)
    for yy in (cy-.56,cy+.56):
        R_=.52; c=Vector((cx,yy,R_-.09)); n_=40
        for rad,th,m in ((R_,.022,iron),(R_-.035,.032,red_)):
            tube([c+Vector((rad*math.cos(i/n_*math.tau),0,rad*math.sin(i/n_*math.tau))) for i in range(n_+1)],th,m)
        for i in range(12):
            t=i/12*math.tau; cyl(c,c+Vector((math.cos(t)*(R_-.03),0,math.sin(t)*(R_-.03))),.02,red_,8,r1=.014)
        cyl(c-Vector((0,.09,0)),c+Vector((0,.09,0)),.075,red_,18); cyl(c-Vector((0,.11,0)),c+Vector((0,.11,0)),.035,iron,12)
    cyl((cx,cy-.56,.43),(cx,cy+.56,.43),.028,iron)
    for yy in (cy-.34,cy+.34):
        cyl((cx-.7,yy,.64),(cx-1.75,yy,.78),.032,wood,10,r1=.024); cyl((cx-.68,yy,.62),(cx-.72,yy,-.08),.028,wood,8)
    cyl((cx-1.7,cy-.36,.775),(cx-1.7,cy+.36,.775),.022,wood,10)
    text("HOLROYD'S",cx-.36,cy-.45,.88,.13,gold,.002)
    hess=mat('sack_',(188,166,126),.95,bump=.007,bscale=70,var=.25)
    for dx,dy,dz,rz in ((-.42,-.1,.86,.2),(.12,-.12,.86,-.1),(.5,.12,.86,.4),(-.12,.16,.87,.0),(-.14,0,1.14,.3),(.32,.05,1.12,-.4)):
        o=blob((cx+dx,cy+dy,dz),(.3,.21,.17),hess,.16,4); o.rotation_euler.z=rz
        t=Vector((math.cos(rz),math.sin(rz),0)); e_=Vector((cx+dx,cy+dy,dz))+t*.28; cyl(e_,e_+t*.1,.035,hess,8,r1=.06)

def ladder():
    # The lamplighter's, against the bar of the lamp.
    a,b=Vector((lx-.85,ly-.25,0)),Vector((lx-.08,ly-.04,3.1)); s_=Vector((.05,-.19,0))
    for q in (-1,1): cyl(a+s_*q,b+s_*q*.75,.026,wood,10)
    for i in range(1,11):
        t=i/11; c=a.lerp(b,t); k=1-.25*t; cyl(c-s_*k,c+s_*k,.017,wood,8)
    cyl((lx-.3,ly,3.0),(lx+.3,ly,3.0),.018,iron,10)
    for q in (-.3,.3): blob((lx+q,ly,3.0),(.03,.03,.03),iron,0,2)

def barrels():
    band=mat('iron',(60,54,48),.5,metal=.7)
    for x_,y_ in ((-4.25,-.5),(-4.75,-.42)):
        for i in range(8):
            f0,f1=i/8,(i+1)/8; rr=lambda t:.27+.07*math.sin(math.pi*t)
            cyl((x_,y_,f0*.95),(x_,y_,f1*.95),rr(f0),wood,26,r1=rr(f1))
        for t in (.08,.3,.7,.92): cyl((x_,y_,t*.95-.02),(x_,y_,t*.95+.02),.276+.07*math.sin(math.pi*t),band,28)

def bracket_lamp():
    # A gas globe over the shop door.
    cyl((1.9,-.1,3.9),(1.9,-.62,3.98),.018,brass); cyl((1.9,-.62,3.98),(1.9,-.62,3.86),.014,brass)
    cyl((1.9,-.02,3.9),(1.9,-.1,3.9),.06,brass)
    blob((1.9,-.62,3.7),(.13,.13,.15),emis((255,206,130),7),0,3); cyl((1.9,-.62,3.84),(1.9,-.62,3.88),.09,brass,20,r1=.04)
    l=bpy.data.lights.new('g','POINT'); l.energy=22; l.color=(1,.66,.34); l.shadow_soft_size=.13
    o=bpy.data.objects.new('g',l); o.location=(1.9,-.85,3.66); sc.collection.objects.link(o)

def smoke(x,y,z,k):
    # Coal smoke: a leaning, widening plume of noise.
    H_=3.6; lean=.62
    m=bpy.data.materials.new('smoke'); m.use_nodes=True; nt=m.node_tree; n=nt.nodes; L=nt.links; n.clear()
    out_=n.new('ShaderNodeOutputMaterial'); vol=n.new('ShaderNodeVolumePrincipled'); L.new(vol.outputs[0],out_.inputs['Volume'])
    vol.inputs['Color'].default_value=(.16,.15,.16,1); vol.inputs['Anisotropy'].default_value=.2
    def math_(op,a,b=None,clamp=False):
        q=n.new('ShaderNodeMath'); q.operation=op; q.use_clamp=clamp
        for i,v in enumerate((a,b)):
            if v is None: continue
            if isinstance(v,(int,float)): q.inputs[i].default_value=v
            else: L.new(v,q.inputs[i])
        return q.outputs[0]
    g=n.new('ShaderNodeNewGeometry'); sp=n.new('ShaderNodeSeparateXYZ'); L.new(g.outputs['Position'],sp.inputs[0])
    up=math_('SUBTRACT',sp.outputs['Z'],z)
    t=n.new('ShaderNodeTexNoise'); t.inputs['Scale'].default_value=1.7; t.inputs['Detail'].default_value=7; t.inputs['Roughness'].default_value=.62
    mp_=n.new('ShaderNodeMapping'); mp_.inputs['Location'].default_value=(k*3.1,k,0); L.new(g.outputs['Position'],mp_.inputs[0]); L.new(mp_.outputs[0],t.inputs['Vector'])
    wob=math_('MULTIPLY',math_('SUBTRACT',t.outputs['Fac'],.5),math_('MULTIPLY',up,.9))
    dx=math_('ADD',math_('SUBTRACT',math_('SUBTRACT',sp.outputs['X'],x),math_('MULTIPLY',math_('POWER',math_('MAXIMUM',up,0),1.35),lean)),wob)
    dy=math_('SUBTRACT',sp.outputs['Y'],y)
    r_=math_('SQRT',math_('ADD',math_('MULTIPLY',dx,dx),math_('MULTIPLY',dy,dy)))
    wide=math_('ADD',.1,math_('MULTIPLY',up,.24))
    core=math_('SUBTRACT',1,math_('DIVIDE',r_,wide),True)
    fade=math_('SUBTRACT',1,math_('DIVIDE',up,H_),True)
    puff=math_('MULTIPLY',math_('SUBTRACT',t.outputs['Fac'],.36,True),4.5)
    dens=math_('MULTIPLY',math_('MULTIPLY',core,puff),math_('MULTIPLY',math_('MULTIPLY',fade,fade),15))
    L.new(dens,vol.inputs['Density'])
    box(x-.7,x+4.6,y-1.1,y+1.1,z,z+H_,m,0)
barrels(); bracket_lamp()
cart=added(handcart); find('handcart',corners(cart))
find('ladder',corners(added(ladder)))
for i,(x_,z_) in enumerate(((-2.85,9.35),(2.85,9.35))): smoke(x_,2.05,z_,i+1)
sc.cycles.volume_bounces=1
find('coal-smoke',[(-3.0,2,9.4),(-.3,2,12.6)])
find('bare-wall',[(-3.35,-.1,5.05),(-2.7,-.1,6.0)])
find('cobbles',[(-7.2,-5.2,-.1),(-3.2,-3.9,-.1)])
# The cart stands in front of the pavement, so the page draws it again over the
# cut-outs: its shape, for front.py to cut from the finished picture.
hidden=[o for o in sc.collection.objects if o not in cart and o is not co]
for o in hidden: o.hide_render=True
c.samples=32; sc.render.film_transparent=True; sc.render.image_settings.color_mode='RGBA'
sc.render.filepath=out+'.front.png'; bpy.ops.render.render(write_still=True)
for o in hidden: o.hide_render=False
c.samples=SPP; sc.render.film_transparent=False; sc.render.image_settings.color_mode='RGB'; sc.render.filepath=out
json.dump(finds,open(out+'.finds.json','w')); print('finds',finds,flush=True)
