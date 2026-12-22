extends SceneTree

func _initialize():
	run.call_deferred()

func run():
	DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED)
	# Never draw the sweep into the desktop window.
	root.disable_3d = true
	var offscreen := SubViewport.new()
	offscreen.size = Vector2i(480,300)
	offscreen.own_world_3d = true
	offscreen.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	root.add_child(offscreen)
	var data = JSON.parse_string(FileAccess.get_file_as_string("res://atlas.json"))
	var terrain = preload("res://terrain_view.gd").new()
	offscreen.add_child(terrain)
	terrain.build(data,preload("res://regions.png").get_image())
	terrain.camera.environment.background_color = Color.MAGENTA
	var gaps := 0
	var missed := 0
	var jumps := 0
	var samples := 0
	var frames := 0
	var size := Vector2(480,300)
	for tilt in 68:
		terrain.pitch = lerpf(0.32,1.48,tilt/67.0)
		for angle in 360:
			terrain.yaw = deg_to_rad(angle)
			var axis := Vector2(cos(terrain.yaw),-sin(terrain.yaw))
			# Pan toward the rim and cross the old and new deep-water grid boundaries.
			var scale_factor := 1.0
			var center := Vector2(800,500)+axis*380
			terrain.place(center,size,scale_factor)
			await RenderingServer.frame_post_draw
			var img := offscreen.get_texture().get_image()
			if img.get_size()!=Vector2i(480,300):
				quit(2)
				return
			for y in range(0,300,10):
				for x in range(0,480,12):
					var color := img.get_pixel(x,y)
					if color.r>0.9 and color.b>0.9 and color.g<0.1: gaps += 1
			var distance := 1.0/maxf(absf(axis.x)/57,absf(axis.y)/34)
			var p := Vector2i(terrain.camera.unproject_position(Vector3(axis.x,0,axis.y)*distance))
			if p.x>=2 and p.x<478 and p.y>=0 and p.y<300:
				samples += 1
				if absf(img.get_pixel(p.x-1,p.y).g-img.get_pixel(p.x+1,p.y).g)>0.15: jumps += 1
			else:
				missed += 1
			frames += 1
		if tilt%8==0: print("Atlas frames ",frames," gaps ",gaps," jumps ",jumps)
	print("Atlas sweep ",frames," gaps ",gaps," jumps ",jumps," samples ",samples," outside screen ",missed)
	quit(1 if gaps or jumps or missed or not samples else 0)
