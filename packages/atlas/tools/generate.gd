extends SceneTree

func _initialize():
	var args := OS.get_cmdline_user_args()
	var edges = JSON.parse_string(FileAccess.get_file_as_string("res://../.cache/edges.json"))
	var generator = preload("res://geography.gd").new()
	var result = generator.generate(int(args[0]) if args.size() else 52,edges,true)
	if result.is_empty():
		push_error("No connected settlements, try another seed")
		quit(1)
		return
	var output := FileAccess.open("res://../.cache/geography.json",FileAccess.WRITE)
	output.store_string(JSON.stringify(result))
	var binary := FileAccess.open("res://../.cache/fields.bin",FileAccess.WRITE)
	binary.store_buffer(generator.fields.to_byte_array())
	print("Generated ",result.cities.size()," regions, ",result.routes.size()," routes, seed ",result.seed)
	quit()
