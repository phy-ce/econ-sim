extends RefCounted

# A warped continental shelf. World coordinates are shared with the game camera.
const SIZE := Vector2i(600,360)
const OFFSET := Vector2i(400,220)
const STEP := 4
var grid := AStarGrid2D.new()
var cities: Array[Vector2i] = []
var fields := PackedFloat32Array()
var rng := RandomNumberGenerator.new()

func field(frequency:float)->FastNoiseLite:
	var n := FastNoiseLite.new()
	n.seed = rng.randi()
	n.frequency = frequency
	n.fractal_octaves = 6
	return n

func world(p:Vector2i)->Vector2i:
	return p*STEP-OFFSET

func value(p:Vector2i, channel:int)->float:
	return fields[3*(p.y*SIZE.x+p.x)+channel]

func coordinates(path:Array[Vector2i])->Array:
	var result := []
	for p in path:
		var v := world(p)
		result.append([v.x,v.y])
	return result

func generate(world_seed:int, edges:Array, expanded := false)->Dictionary:
	rng.seed = world_seed
	var continent := field(.0038)
	continent.domain_warp_enabled = true
	continent.domain_warp_amplitude = 80.
	continent.domain_warp_frequency = .004
	var ridge := field(.0031)
	ridge.fractal_type = FastNoiseLite.FRACTAL_RIDGED
	var moisture := field(.005)
	grid.region = Rect2i(Vector2i.ZERO,SIZE)
	grid.diagonal_mode = AStarGrid2D.DIAGONAL_MODE_ONLY_IF_NO_OBSTACLES
	grid.update()
	for y in SIZE.y:
		for x in SIZE.x:
			var p := Vector2i(x,y)
			var v := Vector2(world(p))
			var q := (v-Vector2(800,500))/Vector2(788,482)
			var shelf := 1.-q.length_squared()+continent.get_noise_2dv(v)*1.43
			var rock := clampf((ridge.get_noise_2dv(v)-.16)*1.7,0.,1.)*smoothstep(0.,.42,shelf)
			fields.append(shelf)
			fields.append(rock)
			fields.append(moisture.get_noise_2dv(v))
			grid.set_point_solid(p,shelf<.065)
			grid.set_point_weight_scale(p,1.+rock*rock*8.)
	# Locate settlements within sectors so the economic graph stays legible.
	var sectors := [Vector2(-.58,-.50),Vector2(-.59,.09),Vector2(-.08,-.17),Vector2(-.32,.55),Vector2(.22,.51),Vector2(.50,-.52),Vector2(.61,.13)]
	if expanded:
		sectors.append_array([Vector2(.02,-.69),Vector2(-.32,.04),Vector2(.56,.57)])
	for i in sectors.size():
		var target:Vector2 = Vector2(800,500)+sectors[i]*Vector2(788,482)+Vector2(rng.randf_range(-45,45),rng.randf_range(-38,38))
		var best := INF
		var site := Vector2i.ZERO
		for y in range(99,264,2):
			for x in range(152,451,2):
				var p := Vector2i(x,y)
				var dist := target.distance_to(world(p))
				if dist>(265. if i>=7 else 215.) or value(p,0)<.17: continue
				var clear := true
				for d in [Vector2i.LEFT,Vector2i.RIGHT,Vector2i.UP,Vector2i.DOWN]:
					if grid.is_point_solid(p+d*12): clear=false
				for other in cities:
					if other.distance_to(p)<(43. if i>=7 else 54.): clear=false
				if not clear: continue
				var score := dist+value(p,1)*100.
				if i==0: score+=absf(value(p,0)-.20)*350.
				if i==4: score-=value(p,2)*80.
				if score<best:
					best=score
					site=p
		if best==INF:
			return {}
		cities.append(site)
	var routes := []
	for pair in edges:
		var a := int(pair[0])
		var b := int(pair[1])
		var path := grid.get_id_path(cities[a-1],cities[b-1])
		if path.is_empty():
			return {}
		routes.append({"a":a,"b":b,"points":coordinates(path)})
	# Drain high ground toward the nearest coast through low-cost valleys.
	var rivers := []
	for i in [2,4,5]:
		var source := cities[i]
		var peak := 0.
		for y in range(-32,33):
			for x in range(-32,33):
				var p := cities[i]+Vector2i(x,y)
				if value(p,1)>peak and p.distance_to(cities[i])>16.:
					peak=value(p,1)
					source=p
		var nearest := INF
		var mouth := source
		for y in SIZE.y:
			for x in SIZE.x:
				var p := Vector2i(x,y)
				if source.distance_to(p)>=nearest or value(p,0)>0.: continue
				nearest=source.distance_to(p)
				mouth=p
		var path := grid.get_id_path(source,mouth,true)
		path.append(mouth)
		rivers.append(coordinates(path))
	return {"cities":coordinates(cities),"routes":routes,"rivers":rivers,"seed":rng.seed}
