extends SceneTree

var draws := 0
var failures := 0

func check(ok:bool, message:String):
	if not ok:
		failures += 1
		push_error(message)

func _initialize():
	run.call_deferred()

func run():
	root.size = Vector2i(1920,1080)
	var atlas = load("res://atlas.tscn").instantiate()
	root.add_child(atlas)
	# Native headless runs skip the web bridge. Attach the controls for cleanup.
	for panel in [atlas.clock_panel,atlas.hud,atlas.options,atlas.help,atlas.details,atlas.management,atlas.trade_policy,atlas.manifest]:
		atlas.add_child(panel)
	atlas.draw.connect(func(): draws += 1)
	atlas.mode = 2
	atlas.refresh()
	for i in 5: await process_frame
	check(draws > 0,"Missing initial overlay")
	draws = 0
	for i in 120: await process_frame
	print("Idle overlay draws in 120 frames: ",draws)
	check(draws == 0,"Idle overlay redrawn")
	var regions := [{"id":1,"jobs":[{"progress":0.5}]}]
	atlas.sync_projects(regions)
	for i in 2: await process_frame
	check(draws == 1 and atlas.projects[1] == 0.5,"Construction overlay missing")
	atlas.sync_projects(regions)
	for i in 2: await process_frame
	check(draws == 1,"Unchanged construction triggered redraw")
	regions[0].jobs.clear()
	atlas.sync_projects(regions)
	for i in 2: await process_frame
	check(draws == 2 and atlas.projects.is_empty(),"Completed project still visible")
	var terrain = atlas.terrain
	var first = atlas.visible_paths[0]
	var road = terrain.ribbons[0]
	terrain.set_freight_days(2.5)
	check(road.get_shader_parameter("freight_days") == 2.5,"Freight time stalled")
	atlas.chosen = 1
	atlas.refresh()
	check(first == atlas.visible_paths[0],"Selection rebuilt road geometry")
	atlas.factor = 2
	atlas.refresh()
	check(first != atlas.visible_paths[0],"Zoom retained stale geometry")
	var route = atlas.data.routes[0]
	var key := "%d:%d" % [route.a,route.b]
	atlas.trade_state = {"transit":{key:{"quantity":42}}}
	atlas.manifest.index = 0
	atlas.queue_redraw()
	for i in 2: await process_frame
	check(road.get_shader_parameter("highlighted") and road.get_shader_parameter("outbound"),"Route focus or cargo missing")
	atlas.manifest.index = -1
	atlas.trade_state = {}
	atlas.queue_redraw()
	for i in 2: await process_frame
	check(not road.get_shader_parameter("highlighted") and not road.get_shader_parameter("outbound"),"Route focus or cargo stuck")
	atlas.countries = true
	atlas.trade_data = {"routes":[{"a":1,"b":2}]}
	atlas.refresh()
	check(atlas.visible_paths.size()==1 and not terrain.routes_layer.visible,"National view reused regional roads")
	atlas.install_terrain()
	atlas.update_routes()
	atlas.refresh()
	for i in 2: await process_frame
	check(atlas.visible_paths.size()==atlas.data.routes.size() and terrain.routes_layer.visible,"Map rebuild lost routes")
	check(terrain.ribbons[0]!=road and not terrain.road_styles[0].is_empty(),"Road cache survived map rebuild")
	atlas.free()
	print("Atlas render failures: ",failures)
	quit(failures)
