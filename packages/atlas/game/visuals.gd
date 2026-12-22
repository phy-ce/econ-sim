extends RefCounted

const SHEET = preload("res://icons.webp")
const MINT := Color("83ddbb")
const CORAL := Color("ff997d")
const GOLD := Color("edca85")
const SOFT := Color("a7c3c5")
static var slots: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://icons.json"))
static var cache := {}

static func hint(control: Control, title: String, text: String):
	if control.mouse_filter == Control.MOUSE_FILTER_IGNORE:
		control.mouse_filter = Control.MOUSE_FILTER_PASS
	control.set_meta("hint",[title,text])

static func icon(key: String) -> Texture2D:
	if key in ["b-harbor","sea_transport"]: return preload("res://sea/anchor.svg")
	key = {"b-tailor":"b-textile","b-cabinet":"b-furniture","region-8":"b-lumber","region-9":"b-farm","region-10":"b-smelter"}.get(key,key)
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
