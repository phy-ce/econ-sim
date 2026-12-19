extends VBoxContainer

signal chosen(id: String)
const UI = preload("res://time_controls.gd")
const Art = preload("res://visuals.gd")
const SORT := {"scale":"규모","price":"가격","ratio":"기준가 대비"}
var sort_by := "scale"
var descending := true
var buttons := {}
var rows := VBoxContainer.new()
var quotes := []
var selected := ""

func _ready():
	var controls := HBoxContainer.new()
	add_child(controls)
	for key in SORT:
		var b := Button.new()
		b.custom_minimum_size.y = 30
		b.add_theme_font_size_override("font_size",12)
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		b.toggle_mode = true
		b.pressed.connect(sort_quotes.bind(key))
		controls.add_child(b)
		buttons[key] = b
	Art.hint(buttons.scale,"시장 규모","(평균 공급 + 평균 수요) ÷ 2 × 현재가")
	Art.hint(buttons.price,"현재가","상품 한 단위의 가격순으로 정렬합니다.")
	Art.hint(buttons.ratio,"기준가 대비","100%보다 높으면 기준가보다 비쌉니다.")
	add_child(rows)

func sort_quotes(key: String):
	descending = not descending if sort_by == key else true
	sort_by = key
	render()

func update_view(values: Array, good: String):
	quotes = values.duplicate()
	selected = good
	render()

func render():
	for key in buttons:
		var b: Button = buttons[key]
		b.set_pressed_no_signal(sort_by == key)
		b.text = SORT[key] + ((" ↓" if descending else " ↑") if key == sort_by else "")
	quotes.sort_custom(func(a,b):
		if a[sort_by] == b[sort_by]: return a.id < b.id
		return a[sort_by] > b[sort_by] if descending else a[sort_by] < b[sort_by])
	while rows.get_child_count() < quotes.size():
		var b := Button.new()
		b.toggle_mode = true
		b.alignment = HORIZONTAL_ALIGNMENT_LEFT
		b.custom_minimum_size.y = 42
		b.pressed.connect(func(): chosen.emit(b.get_meta("good")))
		rows.add_child(b)
	for i in rows.get_child_count():
		var b: Button = rows.get_child(i)
		b.visible = i < quotes.size()
		if not b.visible: continue
		var item: Dictionary = quotes[i]
		b.set_meta("good",item.id)
		Art.badge(b,item.id,34)
		b.set_pressed_no_signal(item.id == selected)
		var metric := "ƒ%.2f" % item.price
		if sort_by == "ratio": metric = "%.1f%%" % (item.ratio*100)
		if sort_by == "scale": metric = "ƒ%s" % UI.number(item.scale)
		b.text = "%s   %s" % [item.name,metric]
		Art.hint(b,item.name,"현재가 ƒ%.2f  ·  기준가 대비 %.1f%%\n시장 규모 ƒ%s" % [item.price,item.ratio*100,UI.number(item.scale)])
		b.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
