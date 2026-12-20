extends Control

signal selected(id: String)
const Art = preload("res://visuals.gd")
const UI = preload("res://time_controls.gd")
const SHORT := {"milling":"제분","guilds":"길드","ironworking":"철가공","scaffolding":"비계","coking":"코크스","iron_tools":"농기구","steam_engine":"증기기관","steam_pump":"양수기","power_loom":"직기","food_machinery":"식품","agri_mech":"기계화","steam_rail":"철도","steel_frame":"철골"}
const STEP := 78
const SHORT_EN := {"milling":"Milling","spinning":"Spin","bloomery":"Bloom","guilds":"Guilds","printing":"Print","wagonway":"Roads","ironworking":"Iron","scaffolding":"Scaffold","coking":"Coke","iron_tools":"Tools","steam_engine":"Steam","steam_pump":"Pumps","power_loom":"Loom","food_machinery":"Food","agri_mech":"Farms","steam_rail":"Rail","steel_frame":"Frames"}
const HEIGHT := 52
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
	for id in techs:
		var level := depth(id)
		while tiers.size() <= level: tiers.append([])
		tiers[level].append(id)
		var tech: Dictionary = techs[id]
		var b := Button.new()
		b.toggle_mode = true
		b.text = SHORT_EN.get(id,tr(tech.name)) if TranslationServer.get_locale() == "en" else SHORT.get(id,tech.name)
		b.clip_text = true
		b.add_theme_font_size_override("font_size",11)
		b.icon_alignment = HORIZONTAL_ALIGNMENT_CENTER
		b.vertical_icon_alignment = VERTICAL_ALIGNMENT_TOP
		b.add_theme_constant_override("v_separation",0)
		var icons: Array = tech.get("icons",[])
		Art.badge(b,icons[0] if icons else "ev-research",26)
		var status := "완료" if id in known else ("연구 중" if state.current == id else ("가능" if id in state.available else "잠김"))
		var tint: Color = {"완료":Art.MINT,"연구 중":Art.GOLD,"가능":UI.TEXT,"잠김":Art.SOFT}[status]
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
	custom_minimum_size.y = (tiers.size()-1)*STEP+HEIGHT
	resized.connect(arrange)
	arrange()
	select_node(target)

func arrange():
	for level in tiers.size():
		var ids: Array = tiers[level]
		var spacing := minf(74.0,size.x/ids.size())
		for i in ids.size():
			var b: Button = nodes[ids[i]]
			b.size = Vector2(maxf(0,spacing-4),HEIGHT)
			b.position = Vector2((size.x-ids.size()*spacing)/2+i*spacing+2,level*STEP).round()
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
		nodes[key].modulate.a = 1.0 if path.has(key) or id in techs[key].requires else 0.62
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
				var start := Vector2(a.get_center().x,a.end.y)
				var end := Vector2(b.get_center().x,b.position.y)
				var points := PackedVector2Array([start])
				if depths[id] > depths[parent]+1:
					var side := 2.0 if start.x < size.x/2 else size.x-2.0
					points.append_array(PackedVector2Array([start+Vector2(0,8),Vector2(side,start.y+8),Vector2(side,end.y-9),end-Vector2(0,9)]))
				points.append(end)
				var color := Art.MINT if parent in known else Art.GOLD
				draw_polyline(points,color if highlighted else Color("36515a"),2 if highlighted else 1,true)
				if highlighted: draw_circle(end,3,color)
