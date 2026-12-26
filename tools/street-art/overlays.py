# The things another reality can put in the street (consensus drift, quantum
# branches, simulations), one cut-out each, seen from the same camera. Run by scene.py (python3 scene.py overlays W H SPP DIR),
# which has built the scene; OUT is a directory. For each thing it renders its
# patch of the picture without and with it, for cutout.py to tell apart.
# The names are the visuals in internal/domain/universe/lens.go.
os.makedirs(out,exist_ok=True)
water_=mat('glass_water',(90,140,160),.03,bump=.01,bscale=14,spec=1.2)

def fountain():
    x,y=-.9,-1.75
    cyl((x,y,0),(x,y,.34),.62,stone,32); cyl((x,y,.34),(x,y,.36),.55,water_,32)
    cyl((x,y,.3),(x,y,.95),.1,stone,16); cyl((x,y,.95),(x,y,1.05),.18,stone,24,r1=.3); cyl((x,y,1.05),(x,y,1.07),.27,water_,24)
    jet=mat('jet',(214,232,240),.1,spec=1.2)
    for i in range(10):
        a=i*.628; prev=Vector((x,y,1.45))
        for k in range(1,9):
            t=k/8; p=Vector((x+.42*t*math.cos(a),y+.42*t*math.sin(a),1.45+.2*t-1.3*t*t))
            cyl(prev,p,.012,jet,5); prev=p
    cyl((x,y,1.05),(x,y,1.47),.022,jet,8)

def map_wrong():
    x,y=-2.55,-1.7
    for dx in (-.42,.42): cyl((x+dx,y,0),(x+dx,y,1.75),.035,iron)
    box(x-.55,x+.55,y-.04,y+.02,.75,1.72,navy,.02)
    box(x-.48,x+.48,y-.052,y-.04,.82,1.56,mat('lr_map',(226,214,180),.7,var=.15),0)
    road_=mat('lr_road',(150,50,40),.7); river=mat('lr_river',(50,100,150),.7)
    rg=random.Random(3)
    for i in range(7):
        zz=.9+i*.1; o=box(-.46,.46,-.002,.002,-.008,.008,road_,0); o.location=(x,y-.055,zz); o.rotation_euler.y=rg.uniform(-.35,.35)
    for i in range(12):
        t=i/12; o=box(-.05,.05,-.002,.002,-.02,.02,river,0); o.location=(x-.4+t*.8,y-.058,1.0+.45*t+.09*math.sin(t*11))
    text('YOU ARE HERE',x,y-.05,1.64,.1,paint,.001)

def renamed():
    for o in sc.collection.objects:
        if o.type=='FONT' and o.data.body=="HOLROYD'S BAKERY": o.data.body="MARCHBANK'S BAKERY"

def unobserved():
    x,y=.55,-2.05
    red_=mat('lr_chair',(176,30,28),.35,var=.1)
    for dx in (-.24,.24):
        for dy in (-.22,.22): cyl((x+dx,y+dy,0),(x+dx,y+dy,.5),.028,red_,8)
    box(x-.3,x+.3,y-.28,y+.28,.5,.57,red_,.012)
    for dx in (-.25,.25): cyl((x+dx,y+.24,.5),(x+dx,y+.3,1.22),.028,red_,8)
    for zz in (.82,1.02,1.18): box(x-.27,x+.27,y+.25,y+.3,zz,zz+.07,red_,.01)

def mismatched_exit():
    blue=mat('door_blue',(30,80,140),.3,var=.1)
    box(-1.55,-1.45,-.08,.05,3.78,5.62,paint,.008); box(-.73,-.63,-.08,.05,3.78,5.62,paint,.008); box(-1.55,-.63,-.08,.05,5.52,5.62,paint,.008)
    box(-1.45,-.73,-.05,.04,3.8,5.52,blue,.006)
    for a,b,c,d in ((-1.36,-1.13,3.95,4.55),(-1.05,-.82,3.95,4.55),(-1.36,-1.13,4.75,5.38),(-1.05,-.82,4.75,5.38)): box(a,b,-.075,-.05,c,d,blue,.018)
    blob((-.82,-.09,4.65),(.045,.045,.045),brass,0); box(-1.65,-.53,-.3,.05,3.68,3.78,stone,.012)

def always_been():
    x,y=6.0,-1.5
    red_=mat('lr_box',(170,22,20),.3,var=.15)
    box(x-.5,x+.5,y-.5,y+.5,0,.14,red_,.012)
    for dx in (-.46,.36):
        for dy in (-.46,.36): box(x+dx,x+dx+.1,y+dy,y+dy+.1,.14,2.3,red_,.012)
    for dx,dy in ((0,-1),(0,1),(-1,0),(1,0)):
        for zz in (.14,.55,.98,1.41,1.84,2.22):
            box(x+dx*.43-(.4 if dy else .025),x+dx*.43+(.4 if dy else .025),y+dy*.43-(.4 if dx else .025),y+dy*.43+(.4 if dx else .025),zz,zz+(.4 if zz<.2 else .045),red_,.006)
    box(x-.52,x+.52,y-.52,y+.52,2.3,2.56,red_,.03); blob((x,y,2.56),(.5,.5,.2),red_,0)
    box(x-.36,x+.36,y-.53,y-.5,2.34,2.5,emis((255,230,180),2.5),0); text('TELEPHONE',x,y-.54,2.42,.1,dark,.001)
    area((x,y,2.2),14,(1,.75,.45),.4,0)

def plaque():
    x,z=3.88,2.15
    cyl((x,-.06,z),(x,.02,z),.34,mat('door_plaque',(24,58,150),.3),40)
    for i,(s,sz) in enumerate((('IN MEMORY OF',.062),('THE GREAT',.085),('SILENCE',.085),('1911',.07))):
        text(s,x,-.065,z+.17-i*.11,sz,paint,.001)

# ---------- quantum branches: the same street, one thing otherwise ----------
def door_colour():
    doorm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value=lin((28,110,72))
    for l in list(doorm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].links): doorm.node_tree.links.remove(l)

def sign_misspelt():
    for o in sc.collection.objects:
        if o.type=='FONT' and o.data.body=="HOLROYD'S BAKERY": o.data.body="HOLROYD'S BAKREY"

def extra_window():
    window(.72,1.46,4.05,5.75,-.14,True)

def extra_tree():
    x,y=4.25,-1.7
    bark=mat('lr_bark',(86,62,44),.9,bump=.02,bscale=30,var=.3)
    cyl((x,y,0),(x,y,2.1),.13,bark,12,r1=.08)
    rg=random.Random(5)
    for i in range(7):
        cyl((x,y,1.7+i*.05),(x+rg.uniform(-.6,.6),y+rg.uniform(-.4,.4),2.6+rg.uniform(0,.7)),.035,bark,7,r1=.012)
    leaves=[mat(f'lr_lf{i}',c,.55,var=.3) for i,c in enumerate(((70,110,44),(104,132,52),(52,88,36)))]
    for i in range(2600):
        while True:
            u=Vector((rg.uniform(-1,1),rg.uniform(-1,1),rg.uniform(-1,1)))
            if u.length<=1: break
        card((x+u.x*.82,y+u.y*.65,2.75+u.z*.72),.075,rg.choice(leaves))

def clock_fast():
    x,z=3.95,3.25
    cyl((x,.02,z+.5),(x,-.45,z+.5),.025,iron); cyl((x,-.45,z+.5),(x,-.45,z+.36),.02,iron)
    cyl((x,-.51,z),(x,-.39,z),.4,iron,40); cyl((x,-.525,z),(x,-.51,z),.35,emis((235,225,195),.9),40)
    for i in range(12):
        a=i*.5236; blob((x+.29*math.sin(a),-.53,z+.29*math.cos(a)),(.018,.006,.018),dark,0,2)
    cyl((x,-.535,z),(x+.2*math.sin(.6),-.535,z+.2*math.cos(.6)),.018,dark,6)
    cyl((x,-.54,z),(x+.3*math.sin(3.7),-.54,z+.3*math.cos(3.7)),.012,dark,6)

def chairs_shifted():
    top=mat('lr_table',(214,208,196),.35)
    seat=mat('lr_seat',(34,92,108),.4,var=.1)
    def chair(x,y,turn):
        c,s_=math.cos(turn),math.sin(turn)
        def at(dx,dy,z): return (x+dx*c-dy*s_,y+dx*s_+dy*c,z)
        for dx in (-.19,.19):
            for dy in (-.19,.19): cyl(at(dx,dy,0),at(dx,dy,.46),.022,iron,8)
        cyl(at(0,0,.45),at(0,0,.5),.25,seat,20)
        for dx in (-.18,.18): cyl(at(dx,.19,.46),at(dx,.24,1.0),.022,iron,8)
        for zz in (.8,.95): cyl(at(-.2,.23,zz),at(.2,.23,zz),.035,seat,8)
    x,y=-1.9,-1.9
    cyl((x,y,0),(x,y,.74),.035,iron); cyl((x,y,.74),(x,y,.78),.38,top,28); cyl((x,y,0),(x,y,.04),.25,iron,20)
    chair(x-.85,y+.1,1.2); chair(x+.42,y-.12,-2.4)

def music():
    case=mat('lr_radio',(150,44,36),.3)
    x,y,z=-2.1,-.2,.7
    box(x-.3,x+.3,y-.1,y+.08,z,z+.34,case,.04)
    cyl((x-.13,y-.115,z+.17),(x-.13,y-.1,z+.17),.11,iron,20)
    box(x+.04,x+.25,y-.112,y-.1,z+.18,z+.26,emis((255,210,130),3),0)
    cyl((x+.24,y,z+.34),(x+.44,y,z+.72),.008,iron,6)
    glow=emis((255,214,120),3.5)
    for dx,dz,sz in ((-.2,.72,.2),(.16,.98,.25),(-.34,1.2,.17)):
        nx,nz=x+dx,z+dz
        blob((nx,y-.2,nz),(sz*.3,sz*.14,sz*.22),glow,0,3); cyl((nx+sz*.27,y-.2,nz),(nx+sz*.27,y-.2,nz+sz),.014,glow,6)
        cyl((nx+sz*.27,y-.2,nz+sz),(nx+sz*.6,y-.2,nz+sz*.68),.018,glow,6)

def strange_dog():
    x,y=2.05,-1.55
    fur=mat('lr_fur',(178,124,66),.85,bump=.02,bscale=90,var=.35,vscale=14)
    black=mat('lr_nose',(16,12,10),.3)
    blob((x,y+.14,.22),(.24,.3,.22),fur,.08)                                   # haunches
    o=blob((x,y-.02,.42),(.2,.2,.34),fur,.08); o.rotation_euler.x=.25          # chest
    for dx in (-.1,.1):
        cyl((x+dx,y-.14,.4),(x+dx,y-.2,.03),.055,fur,10,r1=.042); blob((x+dx,y-.23,.035),(.06,.085,.045),fur,0,3)
        blob((x+dx*2,y+.08,.06),(.08,.17,.06),fur,0,3)
    blob((x,y-.12,.82),(.17,.16,.16),fur,.06)                                  # head
    blob((x,y-.28,.77),(.085,.11,.075),fur,0,3); blob((x,y-.385,.79),(.038,.028,.03),black,0,3)
    for dx in (-.065,.065): blob((x+dx,y-.262,.86),(.022,.016,.022),black,0,2)
    for dx in (-.16,.16):
        o=blob((x+dx,y-.1,.82),(.05,.075,.14),mat('lr_ear',(120,78,44),.85),0,3); o.rotation_euler.y=-dx*1.8
    cyl((x,y+.4,.1),(x+.3,y+.5,.3),.05,fur,8,r1=.02)
    cyl((x,y-.1,.66),(x,y-.1,.69),.135,mat('lr_collar',(150,30,30),.4),20)

# ---------- simulations: the street, not quite finished ----------
def passer_by(x,y,coat,skin,legs,hat):
    for dx,lean in ((-.09,-.16),(.09,.16)):
        cyl((x+dx+lean,y,.04),(x+dx*.6,y,.86),.075,legs,10); blob((x+dx+lean,y-.05,.05),(.08,.14,.055),legs,0,3)
    blob((x,y,1.18),(.24,.17,.42),coat,.04); cyl((x,y,.78),(x,y,1.05),.23,coat,20,r1=.19)
    for dx in (-.27,.27): cyl((x+dx*.8,y,1.45),(x+dx*1.15,y-.04,.92),.055,coat,8)
    blob((x,y,1.74),(.135,.135,.15),skin,0); cyl((x,y,1.84),(x,y,2.0),.13,hat,20); cyl((x,y,1.84),(x,y,1.86),.2,hat,24)

def repeat_walker():
    coat=mat('lr_coat',(190,150,40),.7,var=.15); skin=mat('lr_skin',(176,124,96),.6)
    legs=mat('lr_legs',(34,36,48),.8); hat=mat('lr_hat',(60,34,30),.6)
    for x in (1.25,3.75): passer_by(x,-2.05,coat,skin,legs,hat)

def reflection_lag():
    ghost=mat('lr_ghost',(190,214,240),.3)
    b=ghost.node_tree.nodes['Principled BSDF']; b.inputs['Alpha'].default_value=.5
    b.inputs['Emission Color'].default_value=lin((150,180,220)); b.inputs['Emission Strength'].default_value=.5
    passer_by(-1.7,-.3,ghost,ghost,ghost,ghost)

def brick_repeat():
    pale=mat('lr_pale',(214,190,160),.8,var=.0); dim=mat('lr_dim',(92,48,36),.85)
    for i in range(3):
        for k in range(4):
            x,z=5.55+i*.5,3.55+k*.36
            box(x,x+.22,-.035,.01,z,z+.075,pale,.004); box(x+.23,x+.45,-.03,.01,z,z+.075,dim,.004); box(x+.11,x+.33,-.033,.01,z+.085,z+.16,pale,.004)

def fan_hum():
    x,z=3.0,5.3
    metal=mat('lr_metal',(150,156,162),.35,.8,var=.2)
    box(x-.42,x+.42,-.2,.02,z-.42,z+.42,metal,.02)
    cyl((x,-.21,z),(x,-.19,z),.36,dark,36)
    for i in range(5):
        a=i*1.2566
        blob((x+.17*math.cos(a),-.23,z+.17*math.sin(a)),(.13,.015,.085),metal,0,3)
    blob((x,-.25,z),(.07,.04,.07),metal,0,3)
    for r in (.12,.21,.3,.37):
        for i in range(36):
            a,b_=i*.1745,(i+1)*.1745
            cyl((x+r*math.cos(a),-.27,z+r*math.sin(a)),(x+r*math.cos(b_),-.27,z+r*math.sin(b_)),.008,metal,5)

def placeholder():
    x,z=-3.9,2.75
    box(x-.78,x+.78,-.12,-.04,z-.22,z+.22,mat('lr_board',(232,232,226),.5),.01)
    text('PLACEHOLDER',x,-.135,z,.21,dark,.002)

def missing_doors():
    mort=mat('lr_mort',(120,108,98),.9)
    reds=[mat(f'lr_brick{i}',c,.85,bump=.02,bscale=60,var=.25) for i,c in enumerate(((128,80,56),(146,96,66),(108,68,50)))]
    x0,x1=6.92,8.18
    box(x0,x1,-.1,.02,0,2.9,mort,0)
    rg=random.Random(11); row=0; z=.01
    while z<2.87:
        x=x0-(.11 if row%2 else 0)
        while x<x1:
            box(max(x,x0),min(x+.215,x1),-.125,-.09,z,min(z+.065,2.9),rg.choice(reds),.004); x+=.225
        z+=.075; row+=1

R=sc.render; R.use_border=True; R.use_crop_to_border=True
def green_box():
    return (*px(1.45,.1,2.22),*px(2.35,.1,.08))
def door_undo():
    doorm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value=lin((138,22,24))
def relabel(was):
    def undo():
        for o in sc.collection.objects:
            if o.type=='FONT' and o.data.body==was: o.data.body="HOLROYD'S BAKERY"
    return undo
# name of the change: (where it is, how to undo it)
ALTERED={renamed:(lambda: box_, relabel("MARCHBANK'S BAKERY")), sign_misspelt:(lambda: box_, relabel("HOLROYD'S BAKREY")), door_colour:(green_box, door_undo)}

bucket.clear()
boxes={}
ONLY=[n for n in os.environ.get('ONLY','').split(',') if n]
for fn in (fountain,map_wrong,renamed,unobserved,mismatched_exit,always_been,plaque,
           door_colour,sign_misspelt,extra_window,extra_tree,clock_fast,chairs_shifted,music,strange_dog,
           repeat_walker,reflection_lag,brick_repeat,fan_hum,placeholder,missing_doors):
    if ONLY and fn.__name__ not in ONLY: continue
    name=fn.__name__.replace('_','-')
    if fn in ALTERED:
        x0_,y0_,x1_,y1_=ALTERED[fn][0]()
    else:
        before=set(sc.collection.objects)
        fn()
        for m_,(v,f) in list(bucket.items()): obj('walls',v,f,m_,.005)
        bucket.clear(); bpy.context.view_layer.update()
        new=[o for o in sc.collection.objects if o not in before]
        pts=[px(*(o.matrix_world@Vector(c))) for o in new if o.type!='LIGHT' for c in o.bound_box]
        x0_,y0_,x1_,y1_=min(p[0] for p in pts),min(p[1] for p in pts),max(p[0] for p in pts),max(p[1] for p in pts)
    # Room round it for shadow and glow; more below, where they fall.
    X0,Y0,X1,Y1=max(0,int(x0_*W)-14),max(0,int(y0_*H)-14),min(W,int(x1_*W)+22),min(H,int(y1_*H)+28)
    boxes[name]=[X0,Y0,X1-X0,Y1-Y0]
    R.border_min_x=X0/W; R.border_max_x=X1/W; R.border_min_y=1-Y1/H; R.border_max_y=1-Y0/H
    def shoot(tag):
        R.filepath=os.path.join(out,f'{name}_{tag}.png'); bpy.ops.render.render(write_still=True)
    if fn in ALTERED:
        shoot('without'); fn(); shoot('with'); ALTERED[fn][1]()
    else:
        shoot('with')
        for o in new: bpy.data.objects.remove(o,do_unlink=True)
        shoot('without')
    print('overlay',name,boxes[name],flush=True)
json.dump(boxes,open(os.path.join(out,'boxes.json'),'w'))
