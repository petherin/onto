# The things that consensus drift can put in the street, one cut-out each, seen
# from the same camera. Run by scene.py (python3 scene.py overlays W H SPP DIR),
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

R=sc.render; R.use_border=True; R.use_crop_to_border=True
boxes={}
for fn in (fountain,map_wrong,renamed,unobserved,mismatched_exit,always_been,plaque):
    name=fn.__name__.replace('_','-')
    if fn is renamed:
        x0_,y0_,x1_,y1_=box_
    else:
        before=set(sc.collection.objects)
        fn(); bpy.context.view_layer.update()
        new=[o for o in sc.collection.objects if o not in before]
        pts=[px(*(o.matrix_world@Vector(c))) for o in new if o.type!='LIGHT' for c in o.bound_box]
        x0_,y0_,x1_,y1_=min(p[0] for p in pts),min(p[1] for p in pts),max(p[0] for p in pts),max(p[1] for p in pts)
    # Room round it for shadow and glow; more below, where they fall.
    X0,Y0,X1,Y1=max(0,int(x0_*W)-14),max(0,int(y0_*H)-14),min(W,int(x1_*W)+22),min(H,int(y1_*H)+28)
    boxes[name]=[X0,Y0,X1-X0,Y1-Y0]
    R.border_min_x=X0/W; R.border_max_x=X1/W; R.border_min_y=1-Y1/H; R.border_max_y=1-Y0/H
    def shoot(tag):
        R.filepath=os.path.join(out,f'{name}_{tag}.png'); bpy.ops.render.render(write_still=True)
    if fn is renamed:
        shoot('without'); fn(); shoot('with')
        for o in sc.collection.objects:
            if o.type=='FONT' and o.data.body=="MARCHBANK'S BAKERY": o.data.body="HOLROYD'S BAKERY"
    else:
        shoot('with')
        for o in new: bpy.data.objects.remove(o,do_unlink=True)
        shoot('without')
    print('overlay',name,boxes[name],flush=True)
json.dump(boxes,open(os.path.join(out,'boxes.json'),'w'))
