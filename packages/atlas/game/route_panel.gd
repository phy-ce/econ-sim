extends PanelContainer

const Trade = preload("res://trade_hint.gd")
const Art = preload("res://visuals.gd")
const UI = preload("res://time_controls.gd")
var index := -1
var title := Label.new()
var total := Label.new()
var scroll := ScrollContainer.new()
var rows := VBoxContainer.new()
var last := []

func _ready():
	hide()
	theme = UI.panel_theme(14)
	mouse_force_pass_scroll_events = false
	var frame := Art.box(Color("102128f9"),14,9)
	frame.set_border_width_all(1)
	frame.border_color = UI.GOLD
	add_theme_stylebox_override("panel",frame)
	var stack := VBoxContainer.new()
	stack.add_theme_constant_override("separation",9)
	add_child(stack)
	var head := HBoxContainer.new()
	stack.add_child(head)
	title.size_flags_horizontal = SIZE_EXPAND_FILL
	title.custom_minimum_size.x = 284
	title.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	title.add_theme_color_override("font_color",Art.GOLD)
	title.add_theme_font_size_override("font_size",16)
	head.add_child(title)
	var close := Button.new()
	close.text = "×"
	close.custom_minimum_size = Vector2(30,30)
	close.focus_mode = FOCUS_NONE
	close.pressed.connect(dismiss)
	head.add_child(close)
	stack.add_child(total)
	stack.add_child(scroll)
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	scroll.mouse_force_pass_scroll_events = false
	rows.size_flags_horizontal = SIZE_EXPAND_FILL
	rows.add_theme_constant_override("separation",7)
	scroll.add_child(rows)

func dismiss():
	index = -1
	last.clear()
	hide()

func place(density: float):
	scale = Vector2.ONE*density
	var view := get_viewport_rect().size/density
	position = Vector2(16,96)*density
	var height := minf(440,maxf(90,view.y-300))
	scroll.custom_minimum_size.y = minf(height,rows.get_combined_minimum_size().y+4)
	size = Vector2(352,0)

func row(name_text: String, value: String, tint: Color, icon := ""):
	var line := HBoxContainer.new()
	rows.add_child(line)
	if icon != "": line.add_child(Art.picture(icon,24))
	var label := Label.new()
	label.text = name_text
	label.size_flags_horizontal = SIZE_EXPAND_FILL
	label.add_theme_color_override("font_color",tint)
	line.add_child(label)
	var count := Label.new()
	count.text = value
	count.add_theme_color_override("font_color",tint)
	line.add_child(count)

func render(data: Dictionary, state: Dictionary, density: float):
	if index < 0: return
	var route: Dictionary = data.routes[index]
	var flows := Trade.cargo(route,state)
	var en := TranslationServer.get_locale() == "en"
	var key := [index,en,flows]
	if last == key: return
	if last.is_empty() or last[0] != index: scroll.scroll_vertical = 0
	last = key
	var names := [tr(data.cities[int(route.a)-1].name),tr(data.cities[int(route.b)-1].name)]
	title.text = " ↔ ".join(names)
	total.text = ("In transit  ·  " if en else "운송 중  ·  ") + Trade.amount(Trade.volume(flows))
	Art.hint(total,total.text,"Both directions combined. Delivered goods awaiting resale are excluded." if en else "양방향 운송량의 합계입니다. 도착 후 재판매 중인 물량은 제외합니다.")
	for child in rows.get_children():
		rows.remove_child(child)
		child.queue_free()
	for direction in 2:
		var flow: Dictionary = flows[direction]
		var goods: Dictionary = flow.get("goods",{})
		var ids := goods.keys()
		ids.sort_custom(func(a,b): return goods[a] > goods[b])
		rows.add_child(HSeparator.new())
		row(("→ %s" if en else "→ %s행") % names[1-direction],Trade.amount(flow.get("quantity",0)),Art.MINT if direction == 0 else Art.GOLD)
		if ids.is_empty(): row("No cargo in transit" if en else "운송 중인 화물 없음","",Art.SOFT)
		for id in ids:
			row(Trade.name_for(id,state),Trade.amount(goods[id]),Color("e0eaea"),id)
	show()
	place(density)
	place.call_deferred(density)
