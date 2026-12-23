extends Control

signal selected(id: String)
const Art = preload("res://visuals.gd")
const UI = preload("res://time_controls.gd")
const HEIGHT := 52
const LANES := ["milling","food_machinery","iron_tools","agri_mech","spinning","power_loom","bloomery","ironworking","coking","steam_engine","steam_pump","guilds","scaffolding","steel_frame","wagonway","steam_rail","navigation","shipyards","printing","accounting","joint_stock","savings_banks","census","poll_register","income_reporting"]
var techs := {}
var nodes := {}
var tiers := []
var depths := {}
var focus_id := ""
var path := {}
var known := []

func depth(id: String) -> int:
	if depths.has(id): return depths[id]
	var value := 0
	for parent in techs[id].requires: value = maxi(value,1+depth(parent))
	depths[id] = value
	return value

func configure(catalog: Dictionary, state: Dictionary, target: String):
	techs = catalog
	known = state.known
	var ordered := techs.keys()
	ordered.sort_custom(func(a,b): return LANES.find(a)<LANES.find(b))
	for id in ordered:
		var level := depth(id)
		while tiers.size() <= level: tiers.append([])
		tiers[level].append(id)
		var tech: Dictionary = techs[id]
		var b := Button.new()
		b.toggle_mode = true
		b.text = tr(tech.name)
		var rewards: Array = tech.get("rewards",[])
		if rewards:
			var first: Dictionary = rewards[0]
			var en := TranslationServer.get_locale() == "en"
			var label: String = first.titleEn if en else first.title
			if first.kind == "tier": label += " T%d" % first.tier
			if rewards.size()>1: label += "  +%d" % (rewards.size()-1)
			b.text = ""
			for i in 2:
				var line := Label.new()
				line.mouse_filter = Control.MOUSE_FILTER_IGNORE
				line.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED
				line.text = tr(tech.name) if i == 0 else label
				line.add_theme_font_size_override("font_size",14 if i == 0 else 12)
				line.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT
				line.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
				line.anchor_right = 1
				line.offset_left = 35
				line.offset_right = -4
				line.offset_top = 6 if i == 0 else 28
				line.offset_bottom = 26 if i == 0 else 47
				b.add_child(line)
		b.autowrap_mode = TextServer.AUTOWRAP_OFF
		b.clip_text = true
		b.add_theme_font_size_override("font_size",13)
		b.custom_minimum_size = Vector2.ZERO
		b.icon_alignment = HORIZONTAL_ALIGNMENT_LEFT
		b.vertical_icon_alignment = VERTICAL_ALIGNMENT_CENTER
		b.add_theme_constant_override("v_separation",0)
		var icons: Array = tech.get("icons",[])
		Art.badge(b,icons[0] if icons else "ev-research",22)
		var status := "완료" if id in known else ("연구 중" if state.current == id else ("가능" if id in state.available else "잠김"))
		var tint: Color = {"완료":Art.MINT,"연구 중":Art.GOLD,"가능":UI.TEXT,"잠김":Art.SOFT}[status]
		b.set_meta("tint",tint)
		var border := Art.box(Color("1a343c") if status != "잠김" else Color("10252c"),2,5)
		border.border_color = tint if status != "잠김" else Color("36515a")
		border.set_border_width_all(2 if status == "연구 중" else 1)
		b.add_theme_stylebox_override("normal",border)
		b.add_theme_color_override("font_color",tint)
		var hint := tr("연구 비용 %s점") % UI.number(tech.cost)
		if tech.requires:
			var names: Array = tech.requires.map(func(p): return tr(techs[p].name))
			hint += tr("\n선행 기술  ·  ") + ", ".join(names)
		if tech.unlocks: hint += "\n\n" + "\n".join(tech.unlocks.map(func(t): return tr(t)))
		Art.hint(b,tr(tech.name)+"  ·  "+tr(status),hint)
		b.pressed.connect(select_node.bind(id))
		add_child(b)
		nodes[id] = b
	for tier in tiers: custom_minimum_size.y = maxf(custom_minimum_size.y,tier.size()*(HEIGHT+6))
	resized.connect(arrange)
	arrange()
	select_node(target)

func arrange():
	for level in tiers.size():
		var ids: Array = tiers[level]
		var step := size.x/tiers.size()
		for i in ids.size():
			var b: Button = nodes[ids[i]]
			b.size = Vector2(maxf(0,step-27),HEIGHT)
			b.position = Vector2(level*step+12,(size.y-ids.size()*(HEIGHT+6))/2+i*(HEIGHT+6)).round()
	queue_redraw()

func trace(id: String):
	if path.has(id): return
	path[id] = true
	for parent in techs[id].requires: trace(parent)

func select_node(id: String):
	focus_id = id
	path.clear()
	trace(id)
	for key in nodes:
		nodes[key].set_pressed_no_signal(id == key)
		for i in nodes[key].get_child_count():
			var tone: Color = nodes[key].get_meta("tint") if i == 0 else Art.SOFT
			nodes[key].get_child(i).add_theme_color_override("font_color",UI.INK if id == key else tone)
		nodes[key].modulate.a = 1.0 if path.has(key) or id in techs[key].requires else 0.84
	queue_redraw()
	selected.emit(id)

func _draw():
	# Draw the selected route last so it stays legible over crossing paths.
	for highlighted in [false,true]:
		for id in techs:
			for parent in techs[id].requires:
				if (path.has(id) or parent == focus_id) != highlighted: continue
				var a: Rect2 = nodes[parent].get_rect()
				var b: Rect2 = nodes[id].get_rect()
				var start := Vector2(a.end.x,a.get_center().y)
				var end := Vector2(b.position.x,b.get_center().y)
				var points := PackedVector2Array([start,start+Vector2(13,0)])
				if depths[id] > depths[parent]+1:
					var side := 1.0 if start.y < size.y/2 else size.y-1
					points.append_array(PackedVector2Array([Vector2(start.x+13,side),Vector2(end.x-13,side)]))
				points.append(end-Vector2(13,0))
				points.append(end)
				var color := Art.MINT if parent in known else Art.GOLD
				draw_polyline(points,color if highlighted else Color("36515a"),2 if highlighted else 1,true)
				if highlighted: draw_circle(end,3,color)
