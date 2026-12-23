extends Node3D

# Coordinates in the atlas (including the 400,220 mask padding) stay authoritative.
const STEP := 4
const STRIDE := 2400 / STEP + 1
const ROWS := 1440 / STEP + 1
const CELL_SCALE := STEP / 6.0
const UNIT := 20.0
const ORIGIN := Vector2(400,220)
const MID := Vector2(800,500)
var camera := Camera3D.new()
var yaw := 0.0
var pitch := 0.91
var heights := PackedFloat32Array()
var owners := PackedInt32Array()
var world: Node3D
var sites := PackedVector3Array()
var screen_points := PackedVector2Array()
var focus := Vector2.ZERO
var ground := ShaderMaterial.new()
var roads: Array[PackedVector3Array] = []
var ribbons: Array[ShaderMaterial] = []
var road_styles: Array[Dictionary] = []
var last_freight_days := NAN
var routes_layer: Node3D

func _ready():
	ground.shader = preload("res://terrain_land.gdshader")
	var env := Environment.new()
	env.background_mode = Environment.BG_COLOR
	env.background_color = Color("#20465e")
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color("#d9e6fa")
	env.ambient_light_energy = 0.47
	camera.environment = env
	camera.projection = Camera3D.PROJECTION_ORTHOGONAL
	camera.far = 600
	add_child(camera)
	var light := DirectionalLight3D.new()
	light.rotation_degrees = Vector3(-42,-48,0)
	light.light_color = Color("#fff1cf")
	light.light_energy = 0.59
	light.shadow_enabled = true
	light.directional_shadow_max_distance = 342
	add_child(light)

func cell(p:Vector2) -> int:
	var v := (p+ORIGIN)/float(STEP)
	return clampi(roundi(v.y),0,ROWS-1)*STRIDE+clampi(roundi(v.x),0,STRIDE-1)

func build(data:Dictionary, mask:Image):
	if world: world.queue_free()
	world = Node3D.new()
	add_child(world)
	var noise := FastNoiseLite.new()
	noise.seed = int(data.seed)
	noise.frequency = 0.15
	var ridge := FastNoiseLite.new()
	ridge.seed = int(data.seed)+23
	ridge.frequency = 0.18
	ridge.fractal_type = FastNoiseLite.FRACTAL_RIDGED
	var rng := RandomNumberGenerator.new()
	rng.seed = int(data.seed)+941
	var count := STRIDE*ROWS
	owners.resize(count)
	heights.resize(count)
	var shore := PackedFloat32Array()
	shore.resize(count)
	shore.fill(32)
	var channel := PackedFloat32Array()
	channel.resize(count)
	channel.fill(32)
	var terrain := PackedVector3Array([Vector3.ZERO])
	var centers := PackedVector2Array([Vector2.ZERO])
	for city in data.cities:
		var t:Dictionary = city.terrain
		centers.append((Vector2(city.x,city.y)-MID)/UNIT)
		terrain.append(Vector3(t.elevation,float(t.mountain),0.86 if t.forest else 0.13))
	for line in data.rivers:
		for point in line:
			var index := cell(Vector2(point[0],point[1]))
			channel[index] = 0
	for row in ROWS:
		for col in STRIDE:
			var k := row*STRIDE+col
			var pixel := mask.get_pixel(mini(col*STEP,2399),mini(row*STEP,1439))
			owners[k] = roundi(pixel.r*255/data.maskStep)
	# Distances are measured on the same raster used for region selection.
	for direction in [1,-1]:
		for i in count:
			var k := i if direction==1 else count-1-i
			for j in [k-direction,k-direction*STRIDE,k-direction*(STRIDE+1),k-direction*(STRIDE-1)]:
				if j<0 or j>=count or absi(k%STRIDE-j%STRIDE)>1: continue
				var cost := CELL_SCALE*(1.0 if absi(k-j) in [1,STRIDE] else 1.414)
				shore[k] = minf(shore[k],0.5*CELL_SCALE if (owners[k]==0)!=(owners[j]==0) else shore[j]+cost)
				channel[k] = minf(channel[k],channel[j]+cost)
	var points := PackedVector3Array()
	var water := PackedVector3Array()
	var depths := PackedVector2Array()
	var indices := PackedInt32Array()
	var colors := PackedColorArray()
	var normals := PackedVector3Array()
	var trees: Array[Transform3D] = []
	var growth := PackedFloat32Array()
	growth.resize(count)
	for row in ROWS:
		for col in STRIDE:
			var k := row*STRIDE+col
			var pos := (Vector2(col,row)*STEP-ORIGIN-MID)/UNIT
			var h := -minf(6,shore[k]*0.27)
			if owners[k]:
				# Smooth the regional elevation field around borders while retaining ID boundaries.
				var s := Vector3.ZERO
				var total := 0.0
				for id in range(1,centers.size()):
					var d := 1.0+pos.distance_squared_to(centers[id])/45.0
					var weight := 1.0/(d*d)
					s += terrain[id]*weight
					total += weight
				s /= total
				var f := noise.get_noise_2dv(pos)
				var mountain := s.y*(2.2+6.8*ridge.get_noise_2dv(pos))
				var relief := maxf(0.65,s.x+mountain+f*(1.8+s.y*2))
				var distance := minf(shore[k],channel[k]-1.28)
				var slope := smoothstep(0,14.0+6.0*s.y,distance)
				h = minf(distance*0.48,0.85)+slope*maxf(0.0,relief-0.85)
				h += f*0.4*smoothstep(0,3,distance)
				growth[k] = s.z
			heights[k] = h
			points.append(Vector3(pos.x,h,pos.y))
			var sx := pos.x+signf(pos.x)*pow(maxf(0,absf(pos.x)-57)/3,3)*600
			var sz := pos.y+signf(pos.y)*pow(maxf(0,absf(pos.y)-34)/2,3)*600
			water.append(Vector3(sx,0,sz))
			depths.append(Vector2(lerpf(-h,6.0,smoothstep(0,1,maxf(absf(pos.x)-56,absf(pos.y)-33))),0))
			if row<ROWS-1 and col<STRIDE-1:
				indices.append_array(PackedInt32Array([k,k+1,k+STRIDE,k+1,k+STRIDE+1,k+STRIDE]))
	for k in count:
		var p := points[k]
		var normal := Vector3.UP
		if k>STRIDE and k<count-STRIDE and k%STRIDE not in [0,STRIDE-1]:
			normal = (points[k+STRIDE]-points[k-STRIDE]).cross(points[k+1]-points[k-1]).normalized()
		normals.append(normal)
		var f := noise.get_noise_2d(p.z+32,p.x)
		var grove := f+growth[k]*0.8-0.23
		var color := Color("#bfb976").lerp(Color("#46724d"),smoothstep(-0.6,0.65,grove))
		color = color.lerp(Color("#867761"),smoothstep(0.23,0.61,1-normal.y+p.y*0.05))
		color = color.lerp(Color("#c3cbd0"),smoothstep(7.4,9.6,p.y+1.6*f))
		color = color.lerp(Color("#dfc58f"),1-smoothstep(0,0.6,p.y))
		colors.append(color)
		if p.y>0.5 and p.y<5.7 and normal.y>0.77 and grove>0 and rng.randf()<growth[k]*0.68*CELL_SCALE*CELL_SCALE:
			# Leave the narrow district line clear of tree trunks.
			if k>STRIDE and k<count-STRIDE and (owners[k]!=owners[k-1] or owners[k]!=owners[k+1] or owners[k]!=owners[k-STRIDE] or owners[k]!=owners[k+STRIDE]):
				continue
			var basis := Basis(Vector3.UP,rng.randf()*TAU).scaled(Vector3.ONE*rng.randf_range(0.45,1))
			trees.append(Transform3D(basis,p-Vector3.UP*0.08))
	surface("Land",points,indices,ground,normals,colors)
	var sea := ShaderMaterial.new()
	sea.shader = preload("res://terrain_water.gdshader")
	surface("Water",water,indices,sea,[],[],depths)
	forest(trees)
	sites.clear()
	for city in data.cities:
		var xy := Vector2(city.x,city.y)
		sites.append(on_land(xy))
	roads.clear()
	ribbons.clear()
	road_styles.clear()
	last_freight_days = NAN
	routes_layer = Node3D.new()
	routes_layer.visible = false
	world.add_child(routes_layer)
	for route in data.routes:
		road_styles.append({})
		var samples := PackedVector3Array()
		for xy in route.points:
			samples.append(on_land(Vector2(xy[0],xy[1])))
		var road := PackedVector3Array()
		# Smooth across the route, keeping both urban endpoints fixed.
		for i in samples.size():
			var radius := mini(3,mini(i,samples.size()-1-i))
			var point := Vector3.ZERO
			for j in range(-radius,radius+1):
				point += samples[i+j]*(radius+1-absi(j))
			road.append(point/float((radius+1)*(radius+1)))
		roads.append(road)
		if road.size()>1:
			add_road(road)
			ribbons.back().set_shader_parameter("maritime",route.get("kind") in ["sea","ocean"])
		else: ribbons.append(null)
	reset()

func add_road(road:PackedVector3Array):
	var vertices := PackedVector3Array()
	var tangents := PackedVector3Array()
	var uv := PackedVector2Array()
	var length := 0.0
	for i in road.size():
		if i: length += road[i].distance_to(road[i-1])
		var tangent := (road[mini(i+1,road.size()-1)]-road[maxi(0,i-1)]).normalized()
		for side in 2:
			vertices.append(road[i])
			tangents.append(tangent)
			uv.append(Vector2(side,length))
	for i in uv.size(): uv[i].y /= maxf(length,0.001)
	var arrays := []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = vertices
	arrays[Mesh.ARRAY_NORMAL] = tangents
	arrays[Mesh.ARRAY_TEX_UV] = uv
	var mesh := ArrayMesh.new()
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLE_STRIP,arrays)
	var material := ShaderMaterial.new()
	material.shader = preload("res://trade_road.gdshader")
	material.set_shader_parameter("distance_along",length)
	material.set_shader_parameter("offset",ribbons.size()*0.17)
	ribbons.append(material)
	var strip := MeshInstance3D.new()
	strip.mesh = mesh
	strip.material_override = material
	strip.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	routes_layer.add_child(strip)

# Freight arrows advance on the simulation clock even when the overlay is cached.
func set_freight_days(days:float):
	if last_freight_days == days: return
	last_freight_days = days
	for material in ribbons:
		if material: material.set_shader_parameter("freight_days",days)

func style_road(i:int, flows:Array, width:float, highlighted:bool, active:bool):
	var material := ribbons[i]
	if not material: return
	var priority := 2 if highlighted else (1 if active else 0)
	if material.render_priority != priority: material.render_priority = priority
	var previous := road_styles[i]
	var style := {"road_width":width+(1.5 if highlighted else 0.0),
		"outbound":not flows[0].is_empty(),"inbound":not flows[1].is_empty(),
		"highlighted":highlighted,"muted":not active and not highlighted}
	for key in style:
		if previous.get(key) != style[key]: material.set_shader_parameter(key,style[key])
	road_styles[i] = style

func on_land(xy:Vector2) -> Vector3:
	var p := (xy-MID)/UNIT
	var grid := ((xy+ORIGIN)/STEP).clamp(Vector2.ZERO,Vector2(STRIDE-1.001,ROWS-1.001))
	var k := cell(grid.floor()*STEP-ORIGIN)
	var uv := grid-grid.floor()
	# Match the diagonal used by the two triangles in each terrain cell.
	var h := heights[k]*(1-uv.x-uv.y)+heights[k+1]*uv.x+heights[k+STRIDE]*uv.y
	if uv.x+uv.y>1:
		h = heights[k+STRIDE+1]*(uv.x+uv.y-1)+heights[k+1]*(1-uv.y)+heights[k+STRIDE]*(1-uv.x)
	return Vector3(p.x,maxf(0,h),p.y)

func project_road(road:PackedVector3Array, offset:Vector2, scale_factor:float) -> Curve2D:
	var path := Curve2D.new()
	for point in road:
		path.add_point((camera.unproject_position(point)-offset)/scale_factor)
	return path

func project_roads(offset:Vector2, scale_factor:float) -> Array[Curve2D]:
	var result: Array[Curve2D] = []
	for road in roads:
		result.append(project_road(road,offset,scale_factor))
	return result

func reset():
	yaw = 0
	pitch = 0.91

func place(center:Vector2, size:Vector2, factor:float):
	focus = (center-MID)/UNIT
	camera.size = clampf(maxf(64,106*size.y/size.x),64,150)/factor
	var target := Vector3(focus.x,1.4,focus.y)
	camera.position = target+Vector3(sin(yaw)*cos(pitch),sin(pitch),cos(yaw)*cos(pitch))*260
	camera.look_at(target)
	screen_points.clear()
	for p in sites: screen_points.append(camera.unproject_position(p))

func pan(delta:Vector2) -> Vector2:
	return Vector2(delta.x,delta.y/sin(pitch)).rotated(-yaw)*camera.size*UNIT/get_viewport().get_visible_rect().size.y

func pick(screen:Vector2) -> int:
	var ray := camera.project_ray_normal(screen)
	var start := camera.project_ray_origin(screen)
	var step := ray/(-ray.y)
	var point := start+step*(start.y-16.0)
	for i in 130:
		var xy := Vector2(point.x,point.z)*UNIT+MID
		if Rect2(-400,-220,2400,1440).has_point(xy):
			var k := cell(xy)
			if heights[k]>=point.y and heights[k]>0: return owners[k]
		point += step*0.125
	return 0

func surface(label, vertices: PackedVector3Array, triangles: PackedInt32Array, mat, normals: PackedVector3Array=[], colors: PackedColorArray=[], uv: PackedVector2Array=[]):
	var data := []
	data.resize(Mesh.ARRAY_MAX)
	data[Mesh.ARRAY_VERTEX] = vertices
	data[Mesh.ARRAY_INDEX] = triangles
	if normals.size(): data[Mesh.ARRAY_NORMAL] = normals
	if colors.size(): data[Mesh.ARRAY_COLOR] = colors
	if uv.size(): data[Mesh.ARRAY_TEX_UV] = uv
	var instance := MeshInstance3D.new()
	instance.name = label
	instance.mesh = ArrayMesh.new()
	instance.mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES,data)
	instance.material_override = mat
	if label == "Water":
		instance.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	world.add_child(instance)

func forest(trees: Array[Transform3D]):
	for tier in 2:
		var cone := CylinderMesh.new()
		cone.top_radius = 0
		cone.bottom_radius = 0.27-tier*0.075
		cone.height = 0.83-tier*0.18
		cone.radial_segments = 6
		cone.rings = 0
		var mat := StandardMaterial3D.new()
		mat.albedo_color = Color("#264e3a") if tier==0 else Color("#426949")
		cone.material = mat
		var batch := MultiMesh.new()
		batch.transform_format = MultiMesh.TRANSFORM_3D
		batch.mesh = cone
		batch.instance_count = trees.size()
		for i in trees.size():
			batch.set_instance_transform(i,trees[i].translated_local(Vector3.UP*(0.415+0.26*tier)))
		var group := MultiMeshInstance3D.new()
		group.multimesh = batch
		world.add_child(group)
