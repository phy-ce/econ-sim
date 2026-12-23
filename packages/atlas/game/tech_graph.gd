extends Control

signal selected(id: String)
const Art = preload("res://visuals.gd")
const UI = preload("res://time_controls.gd")
const HEIGHT := 58
# Background, border, status label background and foreground.
const COLORS := {
	"완료":[Color("104c3d"),Color("56d5a0"),Color("8cf2bc"),Color("07392b")],
	"연구 중":[Color("583c18"),Color("ffbc4e"),Color("ffd277"),Color("392209")],
	"가능":[Color("193953"),Color("609dd2"),Color("2a567e"),Color("edf7ff")],
	"잠김":[Color("13242c"),Color("40535b"),Color("2a3b42"),Color("c6d4da")]
}
var compact := false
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

func text_line(b: Button, caption: String, px: int, y: int, tint: Color) -> Label:
	var line := Label.new()
	line.mouse_filter = Control.MOUSE_FILTER_IGNORE
	line.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED
	line.text = caption
	line.add_theme_font_size_override("font_size",px)
	line.add_theme_color_override("font_color",tint)
	line.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	b.add_child(line)
	line.anchor_right = 1
	line.offset_left = 35
	line.offset_right = -7
	line.offset_top = y
	line.offset_bottom = y+22
	return line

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
		add_child(b)
		b.toggle_mode = true
		var status := "완료" if id in known else ("연구 중" if state.current == id else ("가능" if id in state.available else "잠김"))
		var palette: Array = COLORS[status]
		b.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
		b.icon_alignment = HORIZONTAL_ALIGNMENT_LEFT
		var rewards: Array = tech.get("rewards",[])
		var icons: Array = tech.get("icons",[])
		var tier := int(rewards[0].get("tier",1)) if rewards else 1
		Art.badge(b,Art.tier_key(icons[0] if icons else "ev-research",tier),23)
		# Selection changes only the outline. The research state stays readable on hover and press.
		for mode in ["normal","hover","pressed","hover_pressed"]:
			var selected_style: bool = mode.contains("pressed")
			var style := Art.box(palette[0],6,6)
			if mode.contains("hover"): style.bg_color = style.bg_color.lightened(0.09)
			style.border_color = Color.WHITE if selected_style else palette[1]
			style.set_border_width_all(3 if selected_style else 1)
			b.add_theme_stylebox_override(mode,style)
		var title := text_line(b,tr(tech.name),16,6,Color("ccdadd") if status=="잠김" else Color.WHITE)
		var summary := tr("추가 해금 없음")
		if rewards:
			var first: Dictionary = rewards[0]
			summary = first.titleEn if TranslationServer.get_locale()=="en" else first.title
			if first.kind == "tier": summary += " T%d" % first.tier
			if rewards.size()>1: summary += "  +%d" % (rewards.size()-1)
		elif tech.unlocks:
			summary = tr(tech.unlocks[0])
		text_line(b,summary,14,31,Color("a8bfc7") if status=="잠김" else Color("e1efef"))
		var badge := Label.new()
		badge.name = "Status"
		badge.text = tr(status)
		badge.mouse_filter = Control.MOUSE_FILTER_IGNORE
		badge.add_theme_font_size_override("font_size",13)
		badge.add_theme_color_override("font_color",palette[3])
		var chip := Art.box(palette[2],2,4)
		chip.content_margin_left = 20 if status=="완료" else 5
		chip.content_margin_right = 5
		badge.add_theme_stylebox_override("normal",chip)
		b.add_child(badge)
		badge.set_anchors_and_offsets_preset(Control.PRESET_TOP_RIGHT,Control.PRESET_MODE_MINSIZE)
		badge.position += Vector2(-8,6)
		title.offset_right = -badge.get_combined_minimum_size().x-12
		if status=="완료":
			badge.draw.connect(func():
				var mid := badge.size.y/2
				badge.draw_polyline(PackedVector2Array([Vector2(5,mid),Vector2(9,mid+4),Vector2(16,mid-4)]),Color("07392b"),2.5,true))
		var parents: Array = tech.requires.map(func(p): return tr(techs[p].name))
		var prerequisites := text_line(b,tr("선행 기술")+" · "+", ".join(parents),13,53,Color("bdd3dd"))
		prerequisites.name = "Parents"
		prerequisites.hide()
		var hint := tr("연구 비용 %s점") % UI.number(tech.cost)
		if tech.requires:
			var names: Array = tech.requires.map(func(p): return tr(techs[p].name))
			hint += tr("\n선행 기술  ·  ") + ", ".join(names)
		if tech.unlocks: hint += "\n\n" + "\n".join(tech.unlocks.map(func(t): return tr(t)))
		Art.hint(b,tr(tech.name)+"  ·  "+tr(status),hint)
		b.pressed.connect(select_node.bind(id))
		nodes[id] = b
	resized.connect(arrange)
	arrange()
	select_node(target)

func arrange():
	if tiers.is_empty() or size.x <= 0: return
	compact = size.x < tiers.size()*203
	var columns := maxi(1,floori(size.x/280))
	var y := 0
	for level in tiers.size():
		var ids: Array = tiers[level]
		var step := size.x/tiers.size()
		var height := HEIGHT+21 if compact and level>0 else HEIGHT
		for i in ids.size():
			var b: Button = nodes[ids[i]]
			b.get_node("Parents").visible = compact and level>0
			if compact:
				var stride := size.x/columns
				b.size = Vector2(stride-6,height)
				b.position = Vector2(i%columns*stride+3,y+floorf(float(i)/columns)*(height+6)).round()
			else:
				b.size = Vector2(step-27,HEIGHT)
				b.position = Vector2(level*step+12,(size.y-ids.size()*(HEIGHT+6))/2+i*(HEIGHT+6)).round()
		if compact: y += ceili(float(ids.size())/columns)*(height+6)+6
		else: y = maxi(y,ids.size()*(HEIGHT+6))
	custom_minimum_size.y = y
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
	queue_redraw()
	selected.emit(id)

func _draw():
	if compact: return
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
