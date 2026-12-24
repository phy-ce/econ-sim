extends RefCounted

const SHEET = preload("res://icons.webp")
const MINT := Color("83ddbb")
const CORAL := Color("ff997d")
const GOLD := Color("edca85")
const SOFT := Color("a7c3c5")
const DESKTOP_WINDOW_HEIGHT := 870
static var slots: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://icons.json"))
static var cache := {}

static func hint(control: Control, title: String, text: String):
	if control.mouse_filter == Control.MOUSE_FILTER_IGNORE:
		control.mouse_filter = Control.MOUSE_FILTER_PASS
	control.set_meta("hint",[title,text])

const TERRAIN_ICONS := {
	"산맥":"terrain-range", "고원":"terrain-highlands", "평원":"terrain-plains",
	"삼림":"terrain-forest", "강변":"terrain-river", "해안":"terrain-coast"
}

static func region_key(city: Dictionary) -> String:
	var terrain: Dictionary = city.get("terrain",{})
	var kind: String = terrain.get("type","")
	if TERRAIN_ICONS.has(kind): return TERRAIN_ICONS[kind]
	# Older maps can have a generated name without the terrain record.
	var suffix := str(city.get("name","")).get_slice(" ",1)
	if TERRAIN_ICONS.has(suffix): return TERRAIN_ICONS[suffix]
	if terrain.get("mountain",false): return "terrain-range"
	if terrain.get("river",false): return "terrain-river"
	if terrain.get("forest",false): return "terrain-forest"
	if city.get("port") != null: return "terrain-coast"
	return "terrain-plains"

static func tier_key(key: String, tier: int) -> String:
	return "b-steam-rail" if key == "b-railway" and tier >= 2 else key

static func icon(key: String) -> Texture2D:
	if not slots.has(key): return null
	if not cache.has(key):
		var sprite := AtlasTexture.new()
		var i := int(slots[key])
		sprite.atlas = SHEET
		sprite.region = Rect2((i%8)*96,floori(i/8.0)*96,96,96)
		sprite.filter_clip = true
		cache[key] = sprite
	return cache[key]

static func picture(key: String, px: int) -> TextureRect:
	var art := TextureRect.new()
	art.texture = icon(key)
	art.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	art.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	art.custom_minimum_size = Vector2(px,px)
	art.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return art

static func badge(button: Button, key: String, px := 24):
	button.icon = icon(key)
	button.add_theme_constant_override("icon_max_width",px)
	button.add_theme_color_override("icon_normal_color",Color.WHITE)
	button.add_theme_color_override("icon_pressed_color",Color.WHITE)

static func box(fill: Color, padding := 6, radius := 6) -> StyleBoxFlat:
	var style := StyleBoxFlat.new()
	style.bg_color = fill
	style.set_corner_radius_all(radius)
	style.set_content_margin_all(padding)
	return style

static func window_frame() -> StyleBoxFlat:
	var frame := box(Color("102128"),12,7)
	frame.content_margin_top = 15
	frame.border_color = Color("c9ac71")
	frame.set_border_width_all(1)
	frame.shadow_color = Color("00000065")
	frame.shadow_size = 5
	frame.shadow_offset = Vector2(0,3)
	return frame

static func window_button(b: Button, closing := true):
	b.text = "×" if closing else "←"
	b.custom_minimum_size = Vector2(30,30)
	b.size_flags_vertical = Control.SIZE_SHRINK_BEGIN
	b.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	b.add_theme_font_size_override("font_size",17)
	if closing:
		b.add_theme_stylebox_override("hover",box(Color("713a32"),4,4))
		b.add_theme_color_override("font_hover_color",Color.WHITE)

static func empty_state(label: Label, empty := true):
	if label.has_meta("empty_state") == empty: return
	if empty:
		label.set_meta("empty_state",true)
		label.add_theme_stylebox_override("normal",box(Color("0b1c23"),8,4))
		label.add_theme_color_override("font_color",SOFT)
		label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	else:
		label.remove_meta("empty_state")
		label.remove_theme_stylebox_override("normal")
		label.remove_theme_color_override("font_color")
		label.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT

static func table_row(b: Button):
	b.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	for state in ["pressed","hover_pressed"]:
		var selected := box(Color("16483f") if state == "pressed" else Color("20594c"),4,4)
		selected.border_color = MINT
		selected.border_width_left = 3
		b.add_theme_stylebox_override(state,selected)
		b.add_theme_color_override("font_"+state+"_color",Color.WHITE)

# A separate value column keeps prices aligned as names and selection change.
static func row_value(b: Button, value: String, inset := 9, column := "Metric") -> Label:
	var label := b.get_node_or_null(NodePath(column)) as Label
	if not label:
		if column == "Metric":
			# Reserve the numeric column in every button state, including hover.
			b.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			for state in ["normal","hover","pressed","hover_pressed","disabled"]:
				var style := b.get_theme_stylebox(state).duplicate() as StyleBox
				style.content_margin_right = inset + 68
				b.add_theme_stylebox_override(state,style)
		label = Label.new()
		label.name = column
		label.mouse_filter = Control.MOUSE_FILTER_IGNORE
		label.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
		label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		b.add_child(label)
		label.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		label.offset_right = -inset
		label.offset_bottom = -2
	label.text = value
	label.add_theme_color_override("font_color",MINT if b.button_pressed else Color("e2f3f2"))
	return label

static func primary(b: Button):
	b.add_theme_stylebox_override("normal",box(GOLD,5))
	b.add_theme_stylebox_override("hover",box(Color("ffe2a3"),5))
	b.add_theme_color_override("font_color",Color("132730"))
	b.add_theme_color_override("font_hover_color",Color("132730"))

static func meter(tint: Color, background := Color("0b1920"), height := 7) -> ProgressBar:
	var bar := ProgressBar.new()
	bar.show_percentage = false
	bar.custom_minimum_size.y = height
	bar.add_theme_stylebox_override("fill",box(tint,0,4))
	bar.add_theme_stylebox_override("background",box(background,0,4))
	bar.step = 0.01
	bar.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return bar

static func bottom_bar(parent: Button, tint: Color) -> ProgressBar:
	var bar := meter(tint,Color("0b1d22"),4)
	parent.add_child(bar)
	bar.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_WIDE)
	bar.offset_left = 6
	bar.offset_right = -6
	bar.offset_top = -6
	bar.offset_bottom = -2
	return bar

static func stat(parent: Control, caption: String, key: String, value := Label.new(), explanation := "") -> Label:
	var tile := PanelContainer.new()
	if explanation: hint(tile,caption,explanation)
	tile.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	tile.add_theme_stylebox_override("panel",box(Color("1a343c")))
	parent.add_child(tile)
	var row := HBoxContainer.new()
	tile.add_child(row)
	if key: row.add_child(picture(key,28))
	var col := VBoxContainer.new()
	col.add_theme_constant_override("separation",1)
	col.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	row.add_child(col)
	var label := Label.new()
	label.text = caption
	label.add_theme_font_size_override("font_size",11)
	label.add_theme_color_override("font_color",SOFT)
	col.add_child(label)
	value.add_theme_color_override("font_color",Color("fff2d6"))
	value.add_theme_font_size_override("font_size",14)
	value.clip_text = true
	col.add_child(value)
	return value
