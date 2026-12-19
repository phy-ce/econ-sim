extends VBoxContainer

const UI = preload("res://time_controls.gd")
const Art = preload("res://visuals.gd")
var picture := Art.picture("royal-crown",44)
const COLORS = preload("res://map_controls.gd").REALMS
signal requested(topic: String)
var topics := OptionButton.new()
const KINDS := {"royal":"왕국","class":"직종","good":"상품","building":"건물","labor":"노동"}
const HELP := {
	"royal":"왕국별 월말 지표입니다. 연간 GDP는 1년 단위로 환산한 값입니다.",
	"class":"직종별 인구에는 부양가족이 포함됩니다. 생활수준과 부 단계는 인구를 반영한 평균입니다.",
	"good":"대륙 전체의 하루 공급·수요·판매는 이동평균입니다. 평균 가격은 기본가를 100%로 봅니다.",
	"building":"건물이 위치한 왕국별 합계입니다. 하루 손익은 이동평균이며 적자 레벨은 손익이 음수인 건물의 레벨 합계입니다.",
	"labor":"평균 일당은 고용 인원으로 가중한 임금입니다. 고용이 없으면 0으로 기록됩니다. 실업 인원에는 부양가족을 포함하지 않습니다."}
var categories := HBoxContainer.new()
var previous_topics := {}
const PERIODS := [12,60,360]
var selector := OptionButton.new()
var period_buttons: Array[Button] = []
var plot := Control.new()
var date := Label.new()
var legend := VBoxContainer.new()
var history := {}
var period := 0
var first := 0
var last := -1
var cursor := -1

func _ready():
	add_theme_constant_override("separation",10)
	add_child(categories)
	for kind in KINDS:
		var tab := Button.new()
		tab.text = KINDS[kind]
		tab.toggle_mode = true
		tab.custom_minimum_size.y = 30
		tab.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		tab.pressed.connect(select_category.bind(kind))
		Art.hint(tab,KINDS[kind]+" 통계",HELP[kind])
		categories.add_child(tab)
	topics.get_popup().add_theme_font_override("font",UI.FONT)
	topics.get_popup().max_size = Vector2i(330,320)
	topics.custom_minimum_size.y = 34
	topics.item_selected.connect(func(i): requested.emit(topics.get_item_metadata(i)))
	var subject := HBoxContainer.new()
	add_child(subject)
	subject.add_child(picture)
	subject.add_child(topics)
	topics.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	topics.fit_to_longest_item = false
	topics.clip_text = true
	selector.get_popup().add_theme_font_override("font",UI.FONT)
	selector.custom_minimum_size.y = 34
	selector.item_selected.connect(func(_index): redraw())
	add_child(selector)
	var group := HBoxContainer.new()
	add_child(group)
	for title in ["1년","5년","전체"]:
		var b := Button.new()
		b.text = title
		b.toggle_mode = true
		b.custom_minimum_size.y = 30
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		b.pressed.connect(set_period.bind(period_buttons.size()))
		period_buttons.append(b)
		group.add_child(b)
	plot.custom_minimum_size.y = 193
	plot.mouse_force_pass_scroll_events = true
	plot.draw.connect(draw_chart)
	plot.gui_input.connect(point_at)
	plot.mouse_exited.connect(func():
		cursor = -1
		redraw())
	add_child(plot)
	date.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	add_child(date)
	add_child(legend)

func select_category(kind: String):
	if history.is_empty(): return
	if kind == history.kind:
		categories.get_child(KINDS.keys().find(kind)).set_pressed_no_signal(true)
		return
	if previous_topics.has(kind):
		requested.emit(previous_topics[kind])
		return
	for option in history.options:
		if option.id.get_slice(":",0) == kind:
			requested.emit(option.id)
			return

func set_period(index: int):
	period = index
	cursor = -1
	redraw()

func set_history(data: Dictionary):
	var key: String = data.topic.get_slice(":",1) if data.topic.contains(":") else "royal-crown"
	picture.texture = Art.icon("b-"+key if data.kind == "building" else key)
	previous_topics[data.kind] = data.topic
	for i in categories.get_child_count():
		categories.get_child(i).set_pressed_no_signal(KINDS.keys()[i] == data.kind)
	if history.get("kind") != data.kind:
		topics.clear()
		for item in data.options:
			if item.id.get_slice(":",0) != data.kind: continue
			topics.add_item(item.name.trim_prefix(KINDS[data.kind]+" · "))
			topics.set_item_metadata(topics.item_count-1,item.id)
		topics.get_parent().visible = data.kind != "royal"
		Art.hint(selector,KINDS[data.kind]+" 통계",HELP[data.kind])
	for i in topics.item_count:
		if topics.get_item_metadata(i) == data.topic: topics.select(i)
	if history.get("kind") != data.kind:
		selector.clear()
		for title in data.labels: selector.add_item(title)
	if history.get("topic") != data.topic: cursor = -1
	history = data
	if legend.get_child_count() != data.realms.size():
		for child in legend.get_children():
			legend.remove_child(child)
			child.queue_free()
		for realm in data.realms:
			var label := Label.new()
			label.add_theme_color_override("font_color",COLORS[int(realm.id)])
			legend.add_child(label)
	redraw()

func point_at(e: InputEvent):
	if last < 0: return
	if e is InputEventMouseMotion or e is InputEventMouseButton:
		var t := clampf((e.position.x - 8) / maxf(plot.size.x-16,1),0,1)
		cursor = roundi(lerpf(first,last,t))
		redraw()

func format_value(value: float) -> String:
	match history.units[selector.selected]:
		"people": return UI.number(value) + "명"
		"percent": return "%.1f%%" % value
		"decimal": return "%.2f" % value
		"amount": return UI.number(value)
		"wage": return "ƒ%.2f" % value
		"levels": return UI.number(value) + "레벨"
		"slots": return UI.number(value) + "자리"
		_: return "ƒ" + UI.number(value)

func redraw():
	if history.is_empty(): return
	for i in period_buttons.size():
		period_buttons[i].set_pressed_no_signal(i == period)
	last = history.ticks.size()-1
	first = maxi(0,last+1-PERIODS[period])
	plot.visible = last > 0
	legend.visible = last >= 0
	if last < 0:
		date.text = "통계는 30일마다 기록됩니다. 아직 이 항목의 기록이 없습니다."
		return
	var index := last if cursor < 0 else clampi(cursor,first,last)
	var tick := int(history.ticks[index])
	date.text = "%d년 %d월 말  ·  %d개월 기록" % [1+floori((tick-1)/360.0),1+floori((tick-1)%360/30.0),last-first+1]
	if last == 0: date.text += "\n다음 달부터 추이를 표시합니다."
	for i in history.realms.size():
		var realm: Dictionary = history.realms[i]
		legend.get_child(i).add_theme_color_override("font_color",COLORS[int(realm.id)])
		legend.get_child(i).text = "%s     %s" % [realm.name,format_value(realm.values[index][selector.selected])]
	plot.queue_redraw()

func draw_chart():
	if last < 0: return
	var metric := selector.selected
	var bounds := Rect2(8,26,plot.size.x-16,plot.size.y-52)
	var lo := INF
	var hi := -INF
	for realm in history.realms:
		for i in range(first,last+1):
			var value: float = realm.values[i][metric]
			lo = minf(lo,value)
			hi = maxf(hi,value)
	if hi <= lo:
		lo -= 1
		hi += 1
	for i in 5:
		var y := bounds.position.y + bounds.size.y*i/4.0
		plot.draw_line(Vector2(8,y),Vector2(bounds.end.x,y),Color("355159"))
	plot.draw_string(UI.FONT,Vector2(8,16),format_value(hi),0,-1,12,UI.TEXT)
	plot.draw_string(UI.FONT,Vector2(8,plot.size.y-5),format_value(lo),0,-1,12,UI.TEXT)
	var index := last if cursor < 0 else clampi(cursor,first,last)
	for realm in history.realms:
		var points := PackedVector2Array()
		for i in range(first,last+1):
			var x := 1.0 if last == first else float(i-first)/(last-first)
			var y := 1.0 - inverse_lerp(lo,hi,realm.values[i][metric])
			points.append(bounds.position + bounds.size*Vector2(x,y))
		var color: Color = COLORS[int(realm.id)]
		if points.size() > 1: plot.draw_polyline(points,color,2,true)
		plot.draw_circle(points[index-first],4,color,true,-1,true)
