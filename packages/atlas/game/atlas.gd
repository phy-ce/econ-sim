extends Node2D

const MASK = preload("res://regions.png")
var mask := MASK.get_image()
var data = JSON.parse_string(FileAccess.get_file_as_string("res://atlas.json"))
var visible_paths: Array[Curve2D] = []
var projection_key := []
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
var options := preload("res://map_options.gd").new()
var countries := false
var trade_data := {}
var trade_state := {}
var mode := 0
var chosen := 0
var previous_views: Array[Dictionary] = []
var next_views: Array[Dictionary] = []
var hover := 0
var dragging := false
var down := Vector2.ZERO
var browser
var callback
var projects := {}
var speed := 0
var clock_panel := preload("res://time_controls.gd").new()
var hud := preload("res://map_controls.gd").new()
var help := preload("res://help.gd").new()
var details := preload("res://region_panel.gd").new()
var trade_policy := preload("res://trade_policy.gd").new()
var management := preload("res://management.gd").new()

var terrain := preload("res://terrain_view.gd").new()
var projected := PackedVector2Array()
var label_update_pending := false

func install_terrain():
	terrain.build(data,mask)
	var language = preload("res://language.gd")
	if language.english:
		for city in data.cities:
			language.english.add_message(city.name,city.nameEn)

func _ready():
	add_child(terrain)
	update_routes()
	if OS.has_feature("web"):
		add_child(clock_panel)
		clock_panel.requested.connect(change_time)
		add_child(hud)
		hud.install_shortcuts(management)
		hud.add_child(options)
		options.changed.connect(refresh)
		hud.add_child(trade_policy)
		trade_policy.action.connect(command)
		trade_policy.closed.connect(func():
			if not management.visible: browser.atlasPage("")
			sync_panels())
		options.imports_requested.connect(func():
			if management.locked: return
			if trade_policy.visible:
				trade_policy.close()
				return
			if management.visible: management.close()
			manifest.dismiss()
			hud.move_child(trade_policy,hud.slots.notice.get_index()-1)
			trade_policy.open(hud.density)
			browser.atlasPage("trade_policy")
			sync_panels())
		options.switch_scope.connect(func(n):
			manifest.dismiss()
			countries = n
			chosen = 0
			sync_trade()
			refresh())
		options.build.connect(func(id,method): command(["order",JSON.stringify({"type":"build","typeId":id,"methodId":method,"levels":1})]))
		details.tier_changed.connect(sync_options)
		options.tier_changed.connect(func(id,method):
			details.set_tab(0)
			details.select_match(id,details.building)
			details.select_match(method,details.tier_picker))
		help.key = hud.slots.help
		help.map_hint = trade_hint
		add_child(help)
		help.card.visibility_changed.connect(func():
			if mode == 2: queue_redraw())
		hud.action.connect(command)
		install_terrain()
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
		for panel in [details,management,manifest,trade_policy]:
			hud.legend.watch_window(panel)
			panel.item_rect_changed.connect(schedule_labels)
			panel.visibility_changed.connect(schedule_labels)
		manifest.visibility_changed.connect(sync_route_focus)
		manifest.direction_changed.connect(sync_route_focus)
		hud.move_child(manifest,hud.slots.notice.get_index())
		management.action.connect(command)
		management.page_requested.connect(func(page):
			if page != "":
				trade_policy.close()
				hud.move_child(management,hud.slots.notice.get_index()-1)
				var owner := get_viewport().gui_get_focus_owner()
				if owner and details.is_ancestor_of(owner): owner.release_focus()
			browser.atlasPage(page)
			sync_panels())
		browser = JavaScriptBridge.get_interface("window")
		callback = JavaScriptBridge.create_callback(command)
		browser.atlasInit(JSON.stringify(data),callback)
	else:
		install_terrain()
	get_viewport().size_changed.connect(resize_hud)
	resize_hud()

func resize_hud():
	help.dismiss()
	var size := get_viewport_rect().size
	if size.x <= 0 or size.y <= 0: return
	if browser:
		browser.atlasLayout(JSON.stringify(hud.layout(size,float(browser.innerWidth),clock_panel)))
		if manifest.visible: manifest.place(hud.density)
		if trade_policy.visible: trade_policy.place(hud.density)
	refresh()

func sync_options():
	options.sync(mode,countries,details.state,chosen,hud.density,terrain.ground,details.locked,details.tier_type,details.tier_picker.method_id())
	options.visible = options.visible and not management.visible

func sync_trade():
	trade_data = data
	trade_state = details.state
	if not countries or not details.state.has("national"): return
	var n: Dictionary = details.state.national
	trade_data = {"cities":[],"routes":n.routes}
	for c in data.cities: trade_data.cities.append({"name":c.kingdom})
	trade_state = {"regions":n.regions,"transit":n.transit,"ocean":details.state.ocean,"eastOcean":details.state.eastOcean,"twin":details.state.twin,"goods":details.state.goods,"countries":true}

func market_point(id: int) -> Vector2:
	var node: Dictionary = data.markets[-id]
	return to_local(terrain.camera.unproject_position(terrain.on_land(Vector2(node.x,node.y))))

func national_paths():
	visible_paths.clear()
	for route in trade_data.routes:
		var path := Curve2D.new()
		if route.a==0:
			visible_paths.append(terrain.project_road(terrain.roads.back(),position,zoom))
			continue
		var a := to_local(projected[int(route.a)-1])
		if route.b>0 or data.has("markets"):
			var b := to_local(projected[int(route.b)-1]) if route.b>0 else market_point(int(route.b))
			var offset := (b-a).orthogonal().normalized()*32/zoom
			for j in 25:
				var t := j/24.0
				path.add_point(a.lerp(b,t)+offset*sin(PI*t))
		else:
			path.add_point(a+Vector2(29,-8)/zoom)
		visible_paths.append(path)

func market_at(screen: Vector2) -> int:
	if data.has("markets"):
		for node in data.markets:
			var d := screen-to_global(market_point(int(node.id)))
			var y := d.y if node.id<0 else -d.y
			if d.length()<19 or (absf(d.x)<70 and y>15 and y<46): return int(node.id)
	return 1

func route_at(screen: Vector2) -> int:
	if market_at(screen)<=0: return trade_data.routes.find_custom(func(r): return r.kind=="ocean")
	return Trade.nearest(visible_paths,to_local(screen),(8.0+3.0*sqrt(factor))/zoom)

func trade_hint(screen: Vector2) -> Array:
	if mode != 2 or dragging: return []
	var point := to_local(screen)
	if route_point != point or route_zoom != zoom:
		route_point = point
		route_zoom = zoom
		var next := route_at(screen)
		if next != route_index and help.card.visible: queue_redraw()
		route_index = next
	if route_index < 0 or route_index == manifest.index: return []
	return Trade.describe(trade_data.routes[route_index],trade_data.cities,trade_state)

func update_routes():
	projection_key.clear()
	countries = false
	sync_trade()
	manifest.dismiss()
	route_point = Vector2.INF
	route_index = -1
	var realms := PackedInt32Array()
	for city in data.cities: realms.append(int(city.realm))
	realms.resize(16)
	terrain.ground.set_shader_parameter("districts",ImageTexture.create_from_image(mask))
	terrain.ground.set_shader_parameter("id_scale",255.0/float(data.get("maskStep",30)))
	terrain.ground.set_shader_parameter("kingdoms",realms)


func sync_route_focus():
	var ids := Vector2.ZERO
	if manifest.visible and manifest.index >= 0:
		var route: Dictionary = trade_data.routes[manifest.index]
		ids = Vector2(route.a,route.b) if manifest.origin==0 else Vector2(route.b,route.a)
	terrain.ground.set_shader_parameter("route_ends",ids)
	for city in data.cities:
		var label: Button = hud.slots.get("city%d" % city.id)
		if not label: continue
		if city.id==ids.x or city.id==ids.y:
			label.add_theme_color_override("font_color",manifest.SOURCE if city.id==ids.x else manifest.DESTINATION)
		else: label.remove_theme_color_override("font_color")
	queue_redraw()

func sync_panels():
	if mode != 2 or chosen != 0 or management.visible: manifest.dismiss()
	var compact := get_viewport_rect().size.x / hud.density < 810
	details.visible = chosen != 0 and not (compact and management.visible)
	details.resize_panel()
	hud.sync_shortcuts(management.page if management.visible else "",get_viewport_rect().size.x)
	sync_options()
	hud.legend.countries = countries
	hud.legend.sync(mode,chosen == 0 and not management.visible)

func refresh():
	var size := get_viewport_rect().size
	if size.x == 0 or size.y == 0: return
	queue_redraw()
	var bounds := Vector2(mask.get_size())
	zoom = maxf(minf(size.x/1580.,size.y/1020.),maxf(size.x/bounds.x,size.y/bounds.y))*factor
	var half := size/(2.*zoom)
	center = center.clamp(half-origin,bounds-half-origin)
	scale = Vector2.ONE*zoom
	position = size*.5-center*zoom
	terrain.routes_layer.visible = mode==2 and not countries
	projected.clear()
	terrain.place(center,size,factor)
	projected = terrain.screen_points.duplicate()
	terrain.ground.set_shader_parameter("layer_mode",mode)
	terrain.ground.set_shader_parameter("selected",chosen)
	terrain.ground.set_shader_parameter("hovered",hover)
	route_point = Vector2.INF
	route_index = -1
	refresh_paths(size)
	if browser:
		hud.sync(mode, factor, int(data.seed))
		details.select_region(chosen,data.cities,hud.density,mode == 2)
		management.place(hud.density)
		sync_panels()
		sync_route_focus()
		hud.legend.heading = terrain.yaw
		hud.legend.queue_redraw()
		hud.countries = countries
		update_labels()

func schedule_labels():
	if not browser or label_update_pending: return
	label_update_pending = true
	update_labels.call_deferred(true)

func update_labels(deferred := false):
	if deferred and not label_update_pending: return
	label_update_pending = false
	var labels := hud.place_cities(data.cities,position,zoom,get_viewport_rect().size,chosen,hover,projected)
	browser.atlasFrame(JSON.stringify(labels),chosen,mode,factor)
	if deferred: queue_redraw()

func refresh_paths(size: Vector2):
	if mode != 2:
		projection_key.clear()
		visible_paths.clear()
		return
	var key := [size,center,factor,terrain.yaw,terrain.pitch,countries]
	if countries:
		for route in trade_data.routes: key.append(Vector2(route.a,route.b))
	if key == projection_key: return
	projection_key = key
	route_point = Vector2.INF
	route_index = -1
	queue_redraw()
	if countries: national_paths()
	else: visible_paths = terrain.project_roads(position,zoom)

func magnify(amount:float,pivot:Vector2):
	var delta := pivot-get_viewport_rect().size*.5
	center += terrain.pan(delta)*(1.0-factor/clampf(factor*amount,1.,4.))
	factor = clampf(factor*amount,1.,4.)
	refresh()

func change_time(rate: int):
	speed = maxi(rate, 0)
	clock_panel.set_rate(speed)
	browser.atlasDispatch(JSON.stringify({"type":"speed","ticksPerSecond":speed*25.0/24.0}))
	if rate == -1:
		browser.atlasDispatch(JSON.stringify({"type":"stepOnce"}))

func map_view() -> Dictionary:
	return {"chosen":chosen,"center":center,"factor":factor,"mode":mode,"countries":countries,"detail":details.navigation_state(),"yaw":terrain.yaw,"pitch":terrain.pitch}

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
	trade_policy.close()
	management.close()
	destination.append(map_view())
	var view: Dictionary = source.pop_back()
	chosen = view.chosen
	center = view.center
	factor = view.factor
	mode = view.mode
	manifest.dismiss()
	countries = mode==2 and view.get("countries",false)
	sync_trade()
	terrain.yaw = view.yaw
	terrain.pitch = view.pitch
	sync_navigation()
	refresh()
	if chosen: details.restore_navigation(view.detail)

func sync_projects(regions:Array):
	var progress := {}
	for region_data in regions:
		if not region_data.jobs.is_empty():
			progress[int(region_data.id)] = region_data.jobs[0].progress
	if progress != projects:
		projects = progress
		queue_redraw()

func command(args:Array):
	match str(args[0]):
		"language":
			var code := "ko" if TranslationServer.get_locale() == "en" else "en"
			hud.set_language(code)
			browser.atlasLanguage(code)
			hud.install_cities(data.cities)
			manifest.render(trade_data,trade_state,hud.density)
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
			if trade_policy.visible and not trade_policy.data.is_empty(): trade_policy.update_policy(trade_policy.data)
			browser.atlasDate(clock_panel.set_calendar(clock_panel.last_tick,clock_panel.last_hour))
			if details.state.has("cash"):
				browser.atlasDisplay(speed,clock_panel.set_treasury(details.state.name,details.state.cash))
			refresh()
			help.dismiss()
			return
		"researchRequired":
			help.dismiss()
			management.require_research()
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
			browser.atlasForecast(args[1],args[2],args[3],args[4])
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
			if trade_policy.visible and not region_in_front():
				trade_policy.close()
				return
			if management.visible and not region_in_front():
				management.close()
				return
			chosen = 0
		"technologies":
			previous_views.clear()
			next_views.clear()
			sync_navigation()
			trade_policy.close()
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
			if args[1] == "trade_policy": trade_policy.update_policy(JSON.parse_string(args[2]))
			else: management.update(args[1],JSON.parse_string(args[2]))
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
			if mode == 2 and not countries: terrain.set_freight_days(freight_days)
			browser.atlasDate(clock_panel.set_calendar(int(args[1]),int(args[2])))
			return
		"clockLock":
			clock_panel.set_locked(args[1])
			hud.set_locked(args[1])
			details.set_locked(args[1])
			management.locked = args[1]
			trade_policy.set_locked(args[1])
			sync_options()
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
				if order.type in ["upgradeBuilding","demolish","build"]: order.priority = Input.is_key_pressed(KEY_CTRL) or Input.is_key_pressed(KEY_SHIFT)
				browser.atlasDispatch(JSON.stringify({"type":"command","cmd":order}))
		"economy":
			var state = JSON.parse_string(args[1])
			if int(state.seed)!=int(data.seed): return
			details.state = state
			var first: bool = details.state.get("capitals",[])!=data.get("capitals",[])
			data.capitals = state.capitals
			if first:
				for c in data.cities:
					c.capital = c.id in state.capitals
					var r: Dictionary = state.regions[int(c.id)-1]
					if r.has("traits"): c.bonuses = r.traits
				hud.install_cities(data.cities)
			var previous_transit = trade_state.get("transit",{})
			sync_trade()
			if first: refresh()
			elif mode == 2:
				if countries: refresh_paths(get_viewport_rect().size)
				if previous_transit != trade_state.get("transit",{}): queue_redraw()
			sync_options()
			manifest.render(trade_data,trade_state,hud.density)
			details.render()
			sync_projects(state.regions)
			browser.atlasDisplay(speed,clock_panel.set_treasury(state.name,state.cash))
			return
		"generate":
			var generator = preload("res://geography.gd").new()
			var graph: Dictionary = JSON.parse_string(args[2])
			var result = generator.generate(int(args[1]),graph.expanded)
			if result.is_empty():
				browser.atlasRetry()
			else:
				result.regionCount = graph.count
				result.islands = graph.get("islands",1)
				browser.atlasPaint(JSON.stringify(result),Marshalls.raw_to_base64(generator.fields.to_byte_array()))
			return
		"install":
			var regions := JavaScriptBridge.js_buffer_to_packed_byte_array(args[2])
			if regions.size()!=2400*1440:
				browser.atlasFail()
				return
			mask = Image.create_from_data(2400,1440,false,Image.FORMAT_R8,regions)
			data = JSON.parse_string(args[1])
			install_terrain()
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
		"mode":
			trade_policy.close()
			mode = int(args[1]) if mode!=int(args[1]) else 0
			countries = false
			manifest.dismiss()
			sync_trade()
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
			terrain.reset()
			center = Vector2(800,520)
			factor = 1.
			chosen = 0
	hover = 0
	refresh()

func region(point:Vector2)->int:
	return terrain.pick(point)

func region_in_front() -> bool:
	if not details.visible: return false
	var right: Control = trade_policy if trade_policy.visible else management
	if not right.visible: return true
	var owner := get_viewport().gui_get_focus_owner()
	if owner and details.is_ancestor_of(owner): return true
	if owner and right.is_ancestor_of(owner): return false
	return details.get_index() > right.get_index()

func _input(e):
	if browser and e is InputEventMouseButton and e.pressed and e.button_index == MOUSE_BUTTON_LEFT:
		# Keep both desktop panels above map labels and below notices.
		var hit := get_viewport().gui_get_hovered_control()
		for panel in [details,management,trade_policy]:
			if hit and (panel == hit or panel.is_ancestor_of(hit)):
				hud.move_child(panel,hud.slots.notice.get_index()-1)
				break
	if not browser or not e is InputEventKey or not e.pressed: return
	if e.ctrl_pressed or e.meta_pressed or e.alt_pressed or e.shift_pressed: return
	if help.inspecting or help.pinned or clock_panel.locked: return
	var owner := get_viewport().gui_get_focus_owner()
	if not owner and e.keycode == KEY_TAB:
		var first: Control
		if region_in_front(): first = details.tabs[details.tab]
		elif trade_policy.visible: first = trade_policy.grip
		elif management.visible: first = management.tabs[management.page]
		elif manifest.visible: first = manifest.grip
		if first and first.is_visible_in_tree():
			first.grab_focus()
			get_viewport().set_input_as_handled()
			return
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
					var focus := market_at(e.position)
					if manifest.index == road and manifest.market_focus==focus:
						manifest.dismiss()
						return
					if chosen: remember_detail()
					chosen = 0
					if management.visible: management.close()
					trade_policy.close()
					manifest.market_focus = focus
					manifest.index = road
					manifest.render(trade_data,trade_state,hud.density)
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
		if e.button_mask & MOUSE_BUTTON_MASK_RIGHT:
			terrain.yaw -= e.relative.x*0.006
			terrain.pitch = clampf(terrain.pitch+e.relative.y*0.006,0.32,1.48)
			refresh()
		elif dragging and e.button_mask & MOUSE_BUTTON_MASK_LEFT:
			center -= terrain.pan(e.relative)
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
				terrain.ground.set_shader_parameter("hovered",hover)
				queue_redraw()

func _draw():
	if mode==2:
		draw_routes()
		if not countries: terrain.set_freight_days(freight_days)
		for node in data.get("markets",[]):
			var p := market_point(int(node.id))
			var ink := Color("07202f")
			var cyan := Color("89ecff")
			draw_circle(p,18/zoom,ink)
			draw_arc(p,17/zoom,0,TAU,40,cyan,2/zoom,true)
			draw_texture_rect(preload("res://sea/anchor.svg"),Rect2(p-Vector2.ONE*12/zoom,Vector2.ONE*24/zoom),false,Color(3,3,3))
			draw_set_transform(p,0,Vector2.ONE/zoom)
			var font = preload("res://time_controls.gd").FONT
			var title := tr(node.name)
			var width := font.get_string_size(title,HORIZONTAL_ALIGNMENT_LEFT,-1,14).x+20
			var top := 18 if node.id<0 else -44
			draw_rect(Rect2(-width/2,top,width,26),ink)
			draw_string(font,Vector2(-width/2+10,top+19),title,HORIZONTAL_ALIGNMENT_LEFT,-1,14,cyan)
			draw_set_transform(Vector2.ZERO)
		for city in data.cities:
			if countries or city.get("port")==null: continue
			var site := Vector2(city.port[0],city.port[1])
			site = to_local(terrain.camera.unproject_position(terrain.on_land(site)))
			var radius := 10.0/zoom
			draw_circle(site,radius,Color("092631"))
			draw_arc(site,radius,0,TAU,32,Color("81dafa"),1.3/zoom,true)
			draw_texture_rect(preload("res://sea/anchor.svg"),Rect2(site-Vector2.ONE*radius*.75,Vector2.ONE*radius*1.5),false,Color(3,3,3))
	for i in projected.size():
		var p := to_local(projected[i])
		var id := i+1
		var capital: bool = data.cities[i].get("capital",false)
		if countries and not capital: continue
		var tint := Color("ffe292") if chosen==id or hover==id else Color("f6d79a")
		if manifest.visible and id in manifest.endpoints:
			tint = manifest.SOURCE if id==manifest.endpoints[manifest.origin] else manifest.DESTINATION
		if browser:
			var label: Button = hud.slots["city%d" % id]
			if label.visible:
				draw_line(p,to_local(label.get_rect().get_center()),Color("443823"),3/zoom,true)
				draw_line(p,to_local(label.get_rect().get_center()),tint,1/zoom,true)
		if capital:
			draw_circle(p,15/zoom,Color("15232b"))
			draw_arc(p,14/zoom,0,TAU,40,tint,2/zoom,true)
			var crown := PackedVector2Array()
			for v in [Vector2(-9,-5),Vector2(-4,0),Vector2(0,-8),Vector2(4,0),Vector2(9,-5),Vector2(6,5),Vector2(-6,5)]: crown.append(p+v/zoom)
			draw_colored_polygon(crown,tint)
			draw_line(p+Vector2(-6,7)/zoom,p+Vector2(6,7)/zoom,tint,2/zoom)
		else:
			draw_circle(p,6/zoom,Color("162b2c"))
			draw_circle(p,4/zoom,tint)
		if chosen==id or (manifest.visible and id in manifest.endpoints):
			draw_arc(p,(18 if capital else 10)/zoom,0,TAU,36,tint,2/zoom,true)
		if projects.has(id):
			var bar := p+Vector2(-23,-20)/zoom
			draw_rect(Rect2(bar,Vector2(46,5)/zoom),Color("122229"))
			draw_rect(Rect2(bar,Vector2(46*projects[id],5)/zoom),tint)

func draw_routes():
	# Draw the selected road last so overlapping segments remain visible.
	for slot in visible_paths.size():
		var i := (slot + manifest.index + 1) % visible_paths.size()
		var route = trade_data.routes[i]
		if route.get("kind")=="sea" and not data.has("markets"):
			if countries:
				var port := visible_paths[i].get_point_position(0)
				draw_circle(port,12/zoom,Color("092631"))
				draw_texture_rect(preload("res://sea/anchor.svg"),Rect2(port-Vector2.ONE*9/zoom,Vector2.ONE*18/zoom),false,Color(3,3,3))
			continue
		var selected := manifest.index == i
		var active:bool = selected if manifest.index >= 0 else chosen==0 or chosen==int(route.a) or chosen==int(route.b)
		var flows := Trade.cargo(route,trade_state)
		var width := Trade.width(Trade.volume(flows),factor)
		var highlighted := selected or (help.over_map and help.card.visible and i == route_index)
		if countries:
			var path := visible_paths[i]
			var tint := Color("fff2b4") if highlighted else (Color("71eaff") if route.b<=0 else Color("efc66d"))
			if Trade.volume(flows)==0: tint.a = 0.48
			draw_polyline(path.get_baked_points(),Color("1a2229"),(width+2)/zoom,true)
			draw_polyline(path.get_baked_points(),tint,width/zoom,true)
			for way in 2:
				if not flows[way].get("quantity",0): continue
				var j := clampi(roundi(path.point_count*(0.4 if way==0 else 0.6)),0,path.point_count-2)
				var p := path.get_point_position(j)
				var v := (path.get_point_position(j+1)-p).normalized()*(1 if way==0 else -1)/zoom
				draw_colored_polygon(PackedVector2Array([p+v*9,p-v*6+v.orthogonal()*6,p-v*6-v.orthogonal()*6]),tint)
		else: terrain.style_road(i,flows,width,highlighted,active)
