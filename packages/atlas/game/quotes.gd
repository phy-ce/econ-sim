extends VBoxContainer

static func demand_help(item: Dictionary) -> String:
	if not item.has("gate"): return ""
	var gate: Dictionary = item.gate
	if TranslationServer.get_locale() == "en":
		var names = preload("res://language.gd")
		var regions := "this region"
		if gate.total > 1:
			regions = "all regions" if gate.places.size() == gate.total else ", ".join(gate.places.map(names.translated))
		return "\nHouseholds in %s cannot buy this yet. Their kingdom must research %s. Buildings and trade can still order it." % [regions," or ".join(gate.techs.map(names.translated))]
	var places := "이 지역"
	if gate.total > 1:
		places = "전체 지역" if gate.places.size() == gate.total else ", ".join(gate.places)
	return "\n%s 주민은 아직 구매할 수 없습니다. 해당 왕국이 %s 기술을 연구하면 주민 수요가 열립니다. 건물 주문과 교역은 별도입니다." % [places," 또는 ".join(gate.techs)]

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
	Art.hint(buttons.scale,tr("시장 규모"),"평균 공급량과 평균 수요량의 중간값에 현재가를 곱합니다. 다시 누르면 순서가 바뀝니다.")
	Art.hint(buttons.price,tr("현재가"),"상품 한 단위의 가격순입니다. 자국과 세계 가격은 지역별 거래량에 따라 가중평균합니다. 거래가 없으면 단순평균합니다.")
	Art.hint(buttons.ratio,tr("기준가 대비"),"중앙이 기준가 100%입니다. 왼쪽 민트색은 기준가보다 저렴하고 오른쪽 주황색은 비쌉니다. 다시 누르면 순서가 바뀝니다.")
	add_child(rows)

func sort_quotes(key: String):
	descending = not descending if sort_by == key else true
	sort_by = key
	render()

func update_view(values: Array, good: String):
	quotes = values.duplicate()
	selected = good
	render()

func draw_difference(bar: Control):
	var middle := bar.size.x/2
	var length: float = middle*bar.get_meta("fraction",0.0)
	bar.draw_rect(Rect2(Vector2.ZERO,bar.size),Color("0b1d22"))
	if length:
		bar.draw_rect(Rect2(middle+minf(0,length),0,absf(length),bar.size.y),Art.MINT if length < 0 else Art.CORAL)
	bar.draw_rect(Rect2(middle-1,0,2,bar.size.y),Art.GOLD)

func render():
	for key in buttons:
		var b: Button = buttons[key]
		b.set_pressed_no_signal(sort_by == key)
		b.text = tr(SORT[key]) + ((" ↓" if descending else " ↑") if key == sort_by else "")
	quotes.sort_custom(func(a,b):
		if a[sort_by] == b[sort_by]: return a.id < b.id
		return a[sort_by] > b[sort_by] if descending else a[sort_by] < b[sort_by])
	while rows.get_child_count() < quotes.size():
		var b := Button.new()
		Art.table_row(b)
		b.toggle_mode = true
		b.alignment = HORIZONTAL_ALIGNMENT_LEFT
		b.custom_minimum_size.y = 36
		b.pressed.connect(func(): chosen.emit(b.get_meta("good")))
		rows.add_child(b)
		var bar := Control.new()
		bar.mouse_filter = Control.MOUSE_FILTER_IGNORE
		b.add_child(bar)
		bar.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_WIDE)
		bar.offset_left = 6
		bar.offset_right = -6
		bar.offset_top = -6
		bar.offset_bottom = -2
		bar.draw.connect(draw_difference.bind(bar))
	var peak := 0.001
	if sort_by == "ratio":
		for item in quotes: peak = maxf(peak,absf(item.ratio-1.0))
	for i in rows.get_child_count():
		var b: Button = rows.get_child(i)
		b.visible = i < quotes.size()
		if not b.visible: continue
		var item: Dictionary = quotes[i]
		b.set_meta("good",item.id)
		Art.badge(b,item.id,28)
		b.set_pressed_no_signal(item.id == selected)
		var metric := "ƒ"+UI.quantity(item.price,2)
		if sort_by == "ratio": metric = "%.1f%%" % (item.ratio*100)
		if sort_by == "scale": metric = "ƒ%s" % UI.number(item.scale)
		b.text = tr(item.name)
		Art.row_value(b,metric)
		if item.has("gate"): b.text += "  *"
		var bar := b.get_child(0)
		bar.visible = sort_by == "ratio"
		if bar.visible:
			bar.set_meta("fraction",(item.ratio-1.0)/peak)
			bar.queue_redraw()
		var description := tr("현재가 ƒ%.2f") % item.price
		if item.has("base"): description += tr("  ·  기준가 ƒ%.2f") % item.base
		description += tr("\n기준가 대비 %+.1f%%\n시장 규모 ƒ%s") % [(item.ratio-1)*100,UI.full_number(item.scale)]
		Art.hint(b,tr(item.name),description+demand_help(item)+tr("\n누르면 이 상품의 가격 추이를 봅니다."))
		b.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
