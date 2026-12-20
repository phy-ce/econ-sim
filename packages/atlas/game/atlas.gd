extends Node2D

const MASK = preload("res://regions.png")
var mask := MASK.get_image()
var data = JSON.parse_string(FileAccess.get_file_as_string("res://atlas.json"))
var surface := ShaderMaterial.new()
var paths: Array[Curve2D] = []
var freight_days := 0.0
var manifest := preload("res://route_panel.gd").new()
const Trade = preload("res://trade_hint.gd")
var route_index := -1
var route_point := Vector2.INF
var route_zoom := 0.0
var center := Vector2(800, 520)
var origin := Vector2(400, 220)
var zoom := 1.0
var factor := 1.0
var mode := 0
var chosen := 0
var previous_views: Array[Dictionary] = []
var next_views: Array[Dictionary] = []
var hover := 0
var dragging := false
var down := Vector2.ZERO
var browser
var callback
var time := 0.0
var projects := {}
var speed := 0
var clock_panel := preload("res://time_controls.gd").new()
var hud := preload("res://map_controls.gd").new()
var help := preload("res://help.gd").new()
var details := preload("res://region_panel.gd").new()
var management := preload("res://management.gd").new()

var land := Sprite2D.new()
var sea := preload("res://sea.gd").new()
var inland := preload("res://inland.gd").new()

func _ready():
	land.texture = preload("res://landscape.webp")
	land.centered = false
	land.position = -origin
	land.scale = Vector2(mask.get_size()) / land.texture.get_size()
	land.z_index = -1
	surface.shader = preload("res://map.gdshader")
	surface.set_shader_parameter("areas", MASK)
	land.material = surface
	add_child(land)
	update_routes()
	if OS.has_feature("web"):
		add_child(clock_panel)
		clock_panel.requested.connect(change_time)
		add_child(hud)
		hud.install_shortcuts(management)
		help.key = hud.slots.help
		help.map_hint = trade_hint
		add_child(help)
		hud.action.connect(command)
		hud.install_cities(data.cities)
		hud.add_child(details)
		hud.move_child(details,hud.slots.notice.get_index())
		details.action.connect(command)
		details.research.connect(management.choose_tech)
		details.industry.requested.connect(func(id,facility): browser.atlasIndustry(id,facility))
		details.chart.requested.connect(func(id,good,scope): browser.atlasMarket(id,good,scope))
		details.households.requested.connect(func(id): browser.atlasPopulation(id))
		hud.add_child(management)
		hud.move_child(management,hud.slots.notice.get_index())
		hud.add_child(manifest)
		hud.move_child(manifest,hud.slots.notice.get_index())
		management.action.connect(command)
		management.page_requested.connect(func(page):
			browser.atlasPage(page)
			sync_panels())
		browser = JavaScriptBridge.get_interface("window")
		callback = JavaScriptBridge.create_callback(command)
		browser.atlasInit(JSON.stringify(data),callback)
	get_viewport().size_changed.connect(resize_hud)
	resize_hud()

func resize_hud():
	help.dismiss()
	var size := get_viewport_rect().size
	if size.x <= 0 or size.y <= 0: return
	if browser:
		browser.atlasLayout(JSON.stringify(hud.layout(size,float(browser.innerWidth),clock_panel)))
		if manifest.visible: manifest.place(hud.density)
	refresh()

func route_at(screen: Vector2) -> int:
	return Trade.nearest(paths,to_local(screen),(8.0+3.0*sqrt(factor))/zoom)

func trade_hint(screen: Vector2) -> Array:
	if mode != 2 or dragging: return []
	var point := to_local(screen)
	if route_point != point or route_zoom != zoom:
		route_point = point
		route_zoom = zoom
		route_index = route_at(screen)
	if route_index < 0 or route_index == manifest.index: return []
	return Trade.describe(data.routes[route_index],data.cities,details.state)

func update_routes():
	manifest.dismiss()
	var port: Dictionary = data.cities[0]
	sea.configure(mask,origin,Vector2(port.x,port.y))
	route_point = Vector2.INF
	route_index = -1
	paths.clear()
	var realms := PackedInt32Array()
	for city in data.cities: realms.append(int(city.realm))
	realms.resize(10)
	surface.set_shader_parameter("region_scale",255.0/float(data.get("maskStep",30)))
	surface.set_shader_parameter("realms",realms)
	for route in data.routes:
		var path := Curve2D.new()
		for point in route.points:
			path.add_point(Vector2(point[0],point[1]))
		paths.append(path)
	inland.configure(data,mask,origin,paths)

func sync_panels():
	if mode != 2 or chosen != 0 or management.visible: manifest.dismiss()
	var compact := get_viewport_rect().size.x / hud.density < 810
	details.visible = chosen != 0 and not (compact and management.visible)
	details.resize_panel()
	hud.slots.manage.set_pressed_no_signal(management.visible)
	for key in hud.shortcuts:
		hud.shortcuts[key].set_pressed_no_signal(management.visible and management.page == key)
	hud.legend.sync(mode,chosen == 0 and not management.visible)

func refresh(pivot := Vector2.INF):
	var size := get_viewport_rect().size
	if size.x == 0 or size.y == 0: return
	var bounds := Vector2(mask.get_size())
	zoom = maxf(minf(size.x/1580.,size.y/1020.),maxf(size.x/bounds.x,size.y/bounds.y))*factor
	if pivot.is_finite():
		# Keep the world point under the pointer fixed before clamping to the map.
		center = to_local(pivot)-(pivot-size*0.5)/zoom
	var half := size/(2.*zoom)
	center = center.clamp(half-origin,bounds-half-origin)
	scale = Vector2.ONE*zoom
	position = size*.5-center*zoom
	surface.set_shader_parameter("mode",mode)
	surface.set_shader_parameter("chosen",float(chosen))
	surface.set_shader_parameter("hover",float(hover))
	surface.set_shader_parameter("step_uv",Vector2.ONE/bounds*1.5/zoom)
	if browser:
		hud.sync(mode, factor, int(data.seed))
		details.select_region(chosen,data.cities,hud.density,mode == 2)
		management.place(hud.density)
		sync_panels()
		var labels := hud.place_cities(data.cities,position,zoom,size,chosen,hover)
		browser.atlasFrame(JSON.stringify(labels),chosen,mode,factor)

func magnify(amount:float,pivot:Vector2):
	factor = clampf(factor*amount,1.,4.)
	refresh(pivot)

func change_time(rate: int):
	speed = maxi(rate, 0)
	clock_panel.set_rate(speed)
	browser.atlasDispatch(JSON.stringify({"type":"speed","ticksPerSecond":speed*25.0/24.0}))
	if rate == -1:
		browser.atlasDispatch(JSON.stringify({"type":"stepOnce"}))

func map_view() -> Dictionary:
	return {"chosen":chosen,"center":center,"factor":factor,"mode":mode,"detail":details.navigation_state()}

func sync_navigation():
	details.back.visible = not previous_views.is_empty() and previous_views.back().chosen != 0
	details.portrait.custom_minimum_size.x = 38 if details.back.visible else 58
	browser.atlasNavigation(not previous_views.is_empty(),not next_views.is_empty())

func remember_view(target: int):
	if target == chosen or not target: return
	remember_detail()

func remember_detail():
	previous_views.append(map_view())
	if previous_views.size() > 60: previous_views.pop_front()
	next_views.clear()
	sync_navigation()

func navigate(forward: bool):
	var source := next_views if forward else previous_views
	var destination := previous_views if forward else next_views
	if source.is_empty(): return
	management.close()
	destination.append(map_view())
	var view: Dictionary = source.pop_back()
	chosen = view.chosen
	center = view.center
	factor = view.factor
	mode = view.mode
	sync_navigation()
	refresh()
	if chosen: details.restore_navigation(view.detail)

func command(args:Array):
	match str(args[0]):
		"language":
			var code := "ko" if TranslationServer.get_locale() == "en" else "en"
			hud.set_language(code)
			browser.atlasLanguage(code)
			hud.install_cities(data.cities)
			manifest.render(data,details.state,hud.density)
			details.refresh_location()
			details.render()
			if details.tab == 1:
				details.chart.refresh()
				if not details.chart.trade.is_empty(): details.show_quote(details.chart.trade)
			elif details.tab == 2:
				details.households.render()
			elif details.tab == 3 and not details.industry.current.is_empty():
				details.industry.update_view(details.industry.current,data.cities)
			management.refresh_language()
			browser.atlasDate(clock_panel.set_calendar(clock_panel.last_tick,clock_panel.last_hour))
			if details.state.has("cash"):
				browser.atlasDisplay(speed,clock_panel.set_treasury(details.state.name,details.state.cash))
			refresh()
			help.dismiss()
			return
		"shortcut":
			if not management.locked:
				if management.visible and management.page == args[1]: management.close()
				else: management.open(args[1])
			return
		"unread":
			hud.update_unread(int(args[1]))
			return
		"help":
			help.toggle()
			return
		"trend_topic":
			browser.atlasTrend(args[1])
			return
		"forecast_request":
			browser.atlasForecast(args[1],args[2],args[3])
			return
		"forecast":
			details.update_forecast(JSON.parse_string(args[1]))
			return
		"budget_detail":
			browser.atlasBudget(args[1],args[2])
			return
		"danger_pause":
			browser.atlasDangerPause(args[1])
			return
		"news_company":
			browser.atlasNewsCompany(args[1])
			return
		"news":
			browser.atlasNews(args[1],args[2],args[3],args[4],args[5])
			return
		"building":
			if chosen and chosen == int(args[1]): remember_detail()
			command(["pick",args[1],true])
			details.set_tab(3)
			details.industry.select_region(chosen,int(args[2]))
			if args.size() > 3: details.industry.page = int(args[3])
			return
		"household":
			if chosen == int(args[1]): remember_detail()
			command(["pick",args[1],true])
			details.set_tab(2)
			details.households.change_page(0)
			details.households.expand(args[2])
			return
		"population":
			details.households.update_view(JSON.parse_string(args[1]))
			return
		"market":
			details.update_market_view(JSON.parse_string(args[1]))
			return
		"industry":
			details.industry.update_view(JSON.parse_string(args[1]),data.cities)
			return
		"escape":
			if help.inspecting or help.pinned:
				help.dismiss()
				return
			if manifest.visible:
				manifest.dismiss()
				return
			if management.visible:
				management.close()
				return
			chosen = 0
		"technologies":
			previous_views.clear()
			next_views.clear()
			sync_navigation()
			management.reset(JSON.parse_string(args[1]),data.cities)
			return
		"regions":
			hud.open_regions(not previous_views.is_empty(),not next_views.is_empty())
			return
		"navigate":
			navigate(args[1])
			return
		"remember_detail":
			remember_detail()
			return
		"manage":
			if management.visible:
				management.close()
			else:
				management.open(management.page)
			return
		"management":
			management.update(args[1],JSON.parse_string(args[2]))
			return
		"royal":
			if not management.locked:
				browser.atlasDispatch(JSON.stringify({"type":"command","cmd":JSON.parse_string(args[1])}))
			return
		"message":
			hud.show_message(args[1],args[2])
			return
		"newGame":
			browser.atlasNewGame()
			return
		"calendar":
			freight_days = float(args[1]) + float(args[2])/24.0
			browser.atlasDate(clock_panel.set_calendar(int(args[1]),int(args[2])))
			return
		"clockLock":
			clock_panel.set_locked(args[1])
			hud.set_locked(args[1])
			details.set_locked(args[1])
			management.locked = args[1]
			return
		"clockKey":
			clock_panel.choose(int(args[1]))
			return
		"speed":
			change_time(int(args[1]))
			return
		"save":
			browser.atlasDispatch(JSON.stringify({"type":"save"}))
			return
		"restore":
			browser.atlasSaves()
			return
		"slots":
			hud.open_saves(JSON.parse_string(args[1]))
			return
		"monthly":
			browser.atlasMonthly(args[1])
			return
		"load_slot":
			browser.atlasDispatch(JSON.stringify({"type":"restore","slot":args[1]}))
			return
		"order":
			if chosen:
				var order = JSON.parse_string(args[1])
				order.regionId = chosen
				browser.atlasDispatch(JSON.stringify({"type":"command","cmd":order}))
		"economy":
			var state = JSON.parse_string(args[1])
			if int(state.seed)!=int(data.seed): return
			details.state = state
			manifest.render(data,state,hud.density)
			details.render()
			projects.clear()
			for region_data in state.regions:
				if region_data.jobs.size():
					projects[int(region_data.id)] = region_data.jobs[0]
			browser.atlasDisplay(speed,clock_panel.set_treasury(state.name,state.cash))
			return
		"generate":
			var generator = preload("res://geography.gd").new()
			var graph: Dictionary = JSON.parse_string(args[2])
			var result = generator.generate(int(args[1]),graph.edges,graph.expanded)
			if result.is_empty():
				browser.atlasRetry()
			else:
				browser.atlasPaint(JSON.stringify(result),Marshalls.raw_to_base64(generator.fields.to_byte_array()))
			return
		"install":
			var pixels := JavaScriptBridge.js_buffer_to_packed_byte_array(args[2])
			var regions := JavaScriptBridge.js_buffer_to_packed_byte_array(args[3])
			var size := Vector2i(int(args[4]),int(args[5]))
			if pixels.size()!=size.x*size.y*4 or regions.size()!=2400*1440*4:
				browser.atlasFail()
				return
			var image := Image.create_from_data(size.x,size.y,false,Image.FORMAT_RGBA8,pixels)
			mask = Image.create_from_data(2400,1440,false,Image.FORMAT_RGBA8,regions)
			land.texture = ImageTexture.create_from_image(image)
			land.scale = Vector2(mask.get_size()) / Vector2(size)
			surface.set_shader_parameter("areas",ImageTexture.create_from_image(mask))
			data = JSON.parse_string(args[1])
			details.state = {}
			hud.install_cities(data.cities)
			speed = 0
			clock_panel.set_rate(0)
			projects.clear()
			update_routes()
			center = Vector2(800,520)
			factor = 1.
			chosen = 0
			dragging = false
			browser.atlasInit(args[1],callback)
		"mode": mode = int(args[1])
		"city":
			remember_view(int(args[1]))
			var toggle := details.visible and chosen == int(args[1])
			if management.visible and get_viewport_rect().size.x / hud.density < 810:
				management.close()
			chosen = 0 if toggle else int(args[1])
		"pick":
			remember_view(int(args[1]))
			management.close()
			chosen = int(args[1])
			if chosen and args.size()>2:
				var city = data.cities[chosen-1]
				center = Vector2(city.x,city.y)
		"zoom":
			hover = 0
			magnify(float(args[1]),get_viewport_rect().size*.5)
			return
		"reset":
			center = Vector2(800,520)
			factor = 1.
			chosen = 0
	hover = 0
	refresh()

func region(point:Vector2)->int:
	var p := Vector2i((to_local(point)+origin).floor())
	if not Rect2i(Vector2i.ZERO,mask.get_size()).has_point(p): return 0
	var id := roundi(mask.get_pixelv(p).r*255.0/float(data.get("maskStep",30)))
	return id if id<=data.cities.size() else 0

func _input(e):
	if browser and e is InputEventMouseButton and e.pressed and e.button_index == MOUSE_BUTTON_LEFT:
		# Keep both desktop panels above map labels and below notices.
		var hit := get_viewport().gui_get_hovered_control()
		for panel in [details,management]:
			if hit and (panel == hit or panel.is_ancestor_of(hit)):
				hud.move_child(panel,hud.slots.notice.get_index()-1)
				break
	if not browser or not e is InputEventKey or not e.pressed: return
	if e.ctrl_pressed or e.meta_pressed or e.alt_pressed or e.shift_pressed: return
	if help.inspecting or help.pinned or clock_panel.locked: return
	var owner := get_viewport().gui_get_focus_owner()
	if owner is LineEdit or owner is TextEdit:
		if e.keycode == KEY_ESCAPE:
			owner.release_focus()
			get_viewport().set_input_as_handled()
		return
	var key: int = e.physical_keycode if e.physical_keycode else e.keycode
	if e.echo:
		if key == KEY_SPACE or key == KEY_PERIOD: get_viewport().set_input_as_handled()
		return
	if clock_panel.shortcut(key):
		get_viewport().set_input_as_handled()
	elif management.HOTKEYS.has(key):
		command(["shortcut",management.HOTKEYS[key]])
		get_viewport().set_input_as_handled()

func _unhandled_input(e):
	if e is InputEventKey and e.is_action_pressed("ui_cancel"):
		command(["escape"])
		get_viewport().set_input_as_handled()
		return
	if e is InputEventMouseButton:
		if e.button_index == MOUSE_BUTTON_LEFT:
			if e.pressed: down = e.position
			elif dragging and down.distance_to(e.position)<5:
				var road := route_at(e.position) if mode == 2 else -1
				if road >= 0:
					dragging = false
					help.dismiss()
					if manifest.index == road:
						manifest.dismiss()
						return
					if chosen: remember_detail()
					chosen = 0
					if management.visible: management.close()
					manifest.index = road
					manifest.render(data,details.state,hud.density)
					refresh()
					return
				manifest.dismiss()
				if management.visible and get_viewport_rect().size.x / hud.density < 810:
					management.close()
				var target := region(e.position)
				remember_view(target)
				chosen = target
				refresh()
			dragging = e.pressed
		elif e.pressed and e.button_index in [MOUSE_BUTTON_WHEEL_UP,MOUSE_BUTTON_WHEEL_DOWN]:
			magnify(1.18 if e.button_index==MOUSE_BUTTON_WHEEL_UP else 1./1.18,e.position)
	elif e is InputEventMouseMotion:
		if dragging and e.button_mask & MOUSE_BUTTON_MASK_LEFT:
			center -= e.relative/zoom
			hover = 0
			refresh()
		else:
			dragging = false
			var id := region(e.position)
			if hover != id:
				if browser:
					if hover: hud.slots["city%d" % hover].set_pressed_no_signal(hover == chosen)
					if id: hud.slots["city%d" % id].set_pressed_no_signal(true)
				hover = id
				surface.set_shader_parameter("hover",float(hover))

func _process(delta):
	time += delta
	queue_redraw()

func draw_freight(path: Curve2D, a: int, b: int, reverse: bool, width: float):
	var flow = details.state.get("transit",{}).get("%d:%d" % [a,b])
	if flow == null: return
	var length := path.get_baked_length()
	if length <= 0: return
	var fraction := fmod(freight_days * 0.15 + a * 0.17, 1.0)
	var distance := length * (1.0 - fraction if reverse else fraction)
	var direction := path.sample_baked_with_rotation(distance).x
	if reverse: direction = -direction
	var normal := direction.orthogonal()
	var point := path.sample_baked(distance) + normal * (4.0 + width*0.5) / zoom
	var radius := clampf(4.0 + log(1.0 + float(flow.quantity)) * 0.55,4,10) / zoom
	var tip := point + direction * radius
	var tail := point - direction * radius
	var wing := normal * radius * 0.65
	draw_colored_polygon(PackedVector2Array([tip,tail+wing,tail-wing]),Color("fff2bb"))
	draw_polyline(PackedVector2Array([tip,tail+wing,tail-wing,tip]),Color("482910"),1.2/zoom,true)

func _draw():
	if mode==2:
		# Draw the selected road last so overlapping segments remain visible.
		for slot in paths.size():
			var i := (slot + manifest.index + 1) % paths.size()
			var route = data.routes[i]
			var selected := manifest.index == i
			var active:bool = selected if manifest.index >= 0 else chosen==0 or chosen==int(route.a) or chosen==int(route.b)
			var path := paths[i]
			var points := path.get_baked_points()
			var width := Trade.width(Trade.volume(Trade.cargo(route,details.state)),factor)
			var highlighted := selected or (help.over_map and help.card.visible and i == route_index)
			var tint := Color("91ffe3") if highlighted else (Color("ffc560") if active else Color("907653"))
			draw_polyline(points,Color("422815"),(width+2.6)/zoom,true)
			draw_polyline(points,tint,width/zoom,true)
			if active:
				draw_freight(path,int(route.a),int(route.b),false,width)
				draw_freight(path,int(route.b),int(route.a),true,width)
	for city in data.cities:
		var p := Vector2(city.x,city.y)
		if projects.has(int(city.id)):
			var job = projects[int(city.id)]
			var bar := p+Vector2(-23,-60)/zoom
			draw_rect(Rect2(bar,Vector2(46,6)/zoom),Color("122229"))
			draw_rect(Rect2(bar+Vector2.ONE/zoom,Vector2(44*job.progress,4)/zoom),Color("ab9680") if job.paused else Color("ffcf68"))
		if chosen==city.id:
			draw_arc(p,47.+sin(time*2.),0.,TAU,64,Color("ffdd85"),2./zoom,true)
		if mode == 2: continue
		for i in 5:
			var t := fmod(time*.32+i*.2+city.id*.35,1.)
			draw_circle(p+Vector2(13.+18.*t+2.*sin(time+t*7.),-22.-40.*t),2.+5.*t,Color(.98,.94,.86,.38*(1.-t)))
	if mode == 0:
		inland.draw(self)
		sea.draw(self,time)
