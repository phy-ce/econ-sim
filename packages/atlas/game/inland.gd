extends RefCounted

const SHEEP = preload("res://inland/sheep.svg")
const DEER = preload("res://inland/deer.svg")
const OX = preload("res://inland/ox.svg")
const LOGS = preload("res://inland/logs.svg")
const HORSE = preload("res://inland/horse.svg")
const DUCK = preload("res://inland/duck.svg")
const SCENES := {2:[OX],3:[SHEEP,SHEEP,SHEEP],4:[DUCK,DUCK],5:[LOGS,DEER],6:[],7:[],8:[DEER,DEER],9:[HORSE],10:[]}
var sites := {}

func configure(data: Dictionary, mask: Image, origin: Vector2, paths: Array):
	sites.clear()
	for city in data.cities:
		var id := int(city.id)
		if not SCENES.has(id): continue
		# Keep each group on its own land, clear of labels and roads.
		for i in 48:
			var p := Vector2(city.x,city.y)+Vector2.RIGHT.rotated((i*7+id)*TAU/24.0)*(111 if i<24 else 155)
			if p.y < 135 or p.y > 855 or p.x < 85 or p.x > 1515: continue
			var clear := true
			for j in 8:
				var pixel := Vector2i(origin+p+Vector2.RIGHT.rotated(j*TAU/8.0)*35)
				if roundi(mask.get_pixelv(pixel).r*255/data.get("maskStep",30)) != id:
					clear = false
					break
			if not clear: continue
			for other in data.cities:
				var offset := p-Vector2(other.x,other.y)
				if absf(offset.x)<120 and offset.y > -66 and offset.y < 102: clear = false
			if not clear: continue
			for path in paths:
				if p.distance_to(path.get_closest_point(p)) < 35:
					clear = false
					break
			if clear:
				sites[id] = p
				break

func mine(c: Node2D):
	c.draw_colored_polygon(PackedVector2Array([Vector2(-32,5),Vector2(-21,-14),Vector2(-6,-28),Vector2(7,-24),Vector2(26,3)]),Color("554c42"))
	c.draw_colored_polygon(PackedVector2Array([Vector2(-32,5),Vector2(-21,-14),Vector2(-6,-28),Vector2(-14,4)]),Color("ae9981"))
	c.draw_rect(Rect2(-13,-14,18,18),Color("211e21"))
	for x in [-15,5]:
		c.draw_rect(Rect2(x,-15,4,21),Color("ad6938"))
		c.draw_line(Vector2(x,-15),Vector2(x,6),Color("f5c889"),1.5)
	c.draw_rect(Rect2(-18,-17,30,4),Color("db9d5d"))
	c.draw_circle(Vector2(3,-10),2,Color("ffdc83"))
	for x in [-10,1]:
		c.draw_line(Vector2(x,2),Vector2(x+17,15),Color("343333"),2)
	for x in [14,24]: c.draw_circle(Vector2(x,10),3,Color("24282b"))
	c.draw_rect(Rect2(11,0,16,9),Color("804827"))
	for j in 3: c.draw_circle(Vector2(14+j*5,0),4,Color("33363b"))
	c.draw_line(Vector2(10,2),Vector2(28,2),Color("e4af64"),2)

func draw(c: Node2D):
	for id in sites:
		var group: Array = SCENES[id]
		if group.is_empty():
			c.draw_set_transform(sites[id])
			mine(c)
		for j in group.size():
			var at: Vector2 = sites[id]+Vector2((j-(group.size()-1)*0.5)*22,8*(j%2))
			var extent := 18.0 if id in [3,4] else 28.0
			c.draw_set_transform(at,0,Vector2(1,0.28))
			c.draw_circle(Vector2.ZERO,extent*0.57,Color("241e1b80"))
			c.draw_set_transform(at,0,Vector2(-1 if j%2 else 1,1))
			c.draw_texture_rect(group[j],Rect2(-extent/2,-extent+3,extent,extent),false,Color(1.0,0.92,0.75))
	c.draw_set_transform(Vector2.ZERO)
