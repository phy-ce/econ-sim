extends RefCounted

const SAIL = preload("res://sea/sail.svg")
const WHALE = preload("res://sea/whale.svg")
const ANCHOR = preload("res://sea/anchor.svg")
var courses: Array[Vector2] = []
var harbor := Vector2.INF

static func water(mask: Image, origin: Vector2, p: Vector2) -> bool:
	var pixel := Vector2i((p+origin).floor())
	return Rect2i(Vector2i.ZERO,mask.get_size()).has_point(pixel) and mask.get_pixelv(pixel).r == 0

func configure(mask: Image, origin: Vector2, port: Vector2):
	courses.clear()
	harbor = Vector2.INF
	# Test the full sailing corridor only when replacing a world.
	for start in [Vector2(123,209),Vector2(223,800),Vector2(1420,193),Vector2(1450,815)]:
		var outward := -1 if start.x < 800 else 1
		for attempt in 16:
			var at: Vector2 = start + Vector2(outward*attempt*14,0)
			var clear := true
			for dx in range(-75,76,10):
				for dy in range(-36,25,10):
					if not water(mask,origin,at+Vector2(dx,dy)):
						clear = false
						break
				if not clear: break
			if clear:
				courses.append(at)
				break
	for radius in range(70,340,10):
		for i in 24:
			var p := port + Vector2.LEFT.rotated(i*TAU/24.0)*radius
			if not water(mask,origin,p): continue
			var free := true
			for j in 8:
				if not water(mask,origin,p+Vector2.RIGHT.rotated(j*TAU/8.0)*21):
					free = false
					break
			for lane in courses:
				if lane.distance_to(p)<95: free = false
			if free:
				harbor = p
				return

func draw(canvas: Node2D, time: float):
	if harbor.is_finite():
		canvas.draw_circle(harbor,17,Color("092631d9"))
		canvas.draw_arc(harbor,16,0,TAU,36,Color("e3bf74"),1.7,true)
		canvas.draw_texture_rect(ANCHOR,Rect2(harbor-Vector2(11,11),Vector2(22,22)),false,Color(4,2.3,1.5))
	for i in courses.size():
		var phase := time*0.14+float(i)*1.9
		var at := courses[i]+Vector2(42*sin(phase),1.6*sin(phase*9))
		var direction := 1.0 if cos(phase)>0 else -1.0
		var speed := absf(cos(phase))
		var whale := i==3
		var extent := 44.0 if whale else 34.0
		var alpha := smoothstep(-0.6,0.5,sin(phase*2.0))*0.78 if whale else 1.0
		if alpha <= 0: continue
		for j in 3:
			var age := fposmod(time*0.42+j/3.0,1.0)
			var p := at-Vector2(direction*(6+age*24)*speed,0)
			canvas.draw_arc(p,5+age*13,0.18,PI-0.18,16,Color(0.77,0.96,0.93,(1-age)*0.55*alpha*speed),1.3,true)
		var texture: Texture2D = WHALE if whale else SAIL
		var height := 36.0 if whale else 30.0
		var h := extent*height/36.0
		canvas.draw_set_transform(at,0.045*sin(time*1.3+i),Vector2(-direction,1))
		var source := Rect2(0,0,36,height)
		canvas.draw_texture_rect_region(texture,Rect2(-extent/2,1,extent,h*0.36),Rect2(0,height,36,-height),Color(0.45,0.69,0.75,0.23*alpha))
		canvas.draw_texture_rect_region(texture,Rect2(-extent/2,-h+3,extent,h),source,Color(0.74,0.97,0.97,alpha) if whale else Color(1,1.25,1.55))
		canvas.draw_set_transform(Vector2.ZERO)
