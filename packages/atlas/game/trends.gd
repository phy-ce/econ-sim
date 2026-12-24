extends VBoxContainer

const UI = preload("res://time_controls.gd")
const Art = preload("res://visuals.gd")
var picture := Art.picture("royal-crown",44)
const COLORS = preload("res://map_controls.gd").REALMS
signal requested(topic: String)
signal visit(region: int, facility: int)
var holdings := Button.new()
var owners := preload("res://owner_list.gd").new()
var topics := OptionButton.new()
const KINDS := {"royal":"왕국","class":"직종","good":"상품","building":"건물","labor":"노동"}
const ROYAL_ICONS := {"construction":"b-builder","assets":"b-finance","budget":"coin","productivity":"productivity"}
const ROYAL_HELP := {
	"construction":"건축사무소가 담당하는 왕실·민간 공사를 합산합니다. 남은 건설점은 각 공사의 목표에서 투입한 점수를 뺀 합계입니다.",
	"assets":"저택과 금융가의 자산은 보유한 시설의 주간 산출 가치를 기준으로 합니다. 금고에는 현재 보유한 현금이 표시됩니다.",
	"budget":"월말 기준 지난주의 금액입니다. 민간 공사 수수료는 건축사무소 매출이며 국고 수입에서 제외됩니다.",
	"productivity":"생활비는 노동자 1명과 부양가족이 부 단계 5로 지내는 하루 비용입니다. 부가가치는 생산 건물의 매출에서 원료비를 뺀 값입니다."}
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
	add_theme_constant_override("separation",6)
	add_child(categories)
	for kind in KINDS:
		var tab := Button.new()
		tab.text = KINDS[kind]
		tab.toggle_mode = true
		tab.custom_minimum_size.y = 30
		tab.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		tab.pressed.connect(select_category.bind(kind))
		Art.hint(tab,tr("%s 통계") % tr(KINDS[kind]),tr(HELP[kind]))
		categories.add_child(tab)
	topics.get_popup().add_theme_font_override("font",UI.FONT)
	topics.get_popup().max_size = Vector2i(330,320)
	topics.custom_minimum_size.y = 34
	topics.item_selected.connect(func(i): requested.emit(topics.get_item_metadata(i)))
	var subject := HBoxContainer.new()
	add_child(subject)
	subject.add_child(picture)
	subject.add_child(topics)
	subject.add_child(holdings)
	holdings.text = "보유 시설"
	holdings.toggle_mode = true
	holdings.custom_minimum_size.y = 34
	holdings.toggled.connect(func(_on): redraw())
	Art.hint(holdings,"현재 보유 시설","왕국별 저택과 금융가가 지분을 갖거나 지대를 받는 시설을 봅니다. 첫 월말 전에도 확인할 수 있습니다.")
	add_child(owners)
	owners.visit.connect(visit.emit)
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
	plot.custom_minimum_size.y = 138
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
	if data.kind == "building": key = "b-"+key
	if data.kind == "royal": key = ROYAL_ICONS.get(key,"royal-crown")
	picture.texture = Art.icon(key)
	previous_topics[data.kind] = data.topic
	for i in categories.get_child_count():
		var kind: String = KINDS.keys()[i]
		Art.hint(categories.get_child(i),tr("%s 통계") % tr(KINDS[kind]),tr(HELP[kind]))
		categories.get_child(i).set_pressed_no_signal(KINDS.keys()[i] == data.kind)
	if history.get("kind") != data.kind:
		topics.clear()
		for item in data.options:
			if item.id.get_slice(":",0) != data.kind: continue
			topics.add_item(item.name.trim_prefix(KINDS[data.kind]+" · "))
			topics.set_item_metadata(topics.item_count-1,item.id)
		topics.get_parent().visible = topics.item_count > 1
	for i in topics.item_count:
		if topics.get_item_metadata(i) == data.topic: topics.select(i)
	if history.get("labels") != data.labels:
		selector.clear()
		for title in data.labels: selector.add_item(title)
	var explanation: String = ROYAL_HELP.get(data.topic.get_slice(":",1),HELP.royal) if data.kind == "royal" else HELP[data.kind]
	Art.hint(selector,tr("%s 통계") % tr(KINDS[data.kind]),tr(explanation))
	if history.get("topic") != data.topic: cursor = -1
	history = data
	holdings.visible = data.topic == "royal:assets" and data.has("owners")
	if not holdings.visible: holdings.set_pressed_no_signal(false)
	if legend.get_child_count() != data.realms.size():
		for child in legend.get_children():
			legend.remove_child(child)
			child.queue_free()
		for realm in data.realms:
			var label := Label.new()
			label.add_theme_color_override("font_color",COLORS[int(realm.id)])
			label.custom_minimum_size.y = 29
			label.draw.connect(draw_comparison.bind(label))
			legend.add_child(label)
	redraw()

func draw_comparison(label: Label):
	if not label.has_meta("bar"): return
	var bar: Vector2 = label.get_meta("bar")
	var y := label.size.y-4
	label.draw_line(Vector2(0,y),Vector2(label.size.x,y),Color("243e47"),4)
	var start := label.size.x*bar.x
	if bar.x != bar.y:
		label.draw_line(Vector2(start,y),Vector2(label.size.x*bar.y,y),label.get_theme_color("font_color"),4)
	if bar.x > 0: label.draw_line(Vector2(start,y-4),Vector2(start,y+4),Art.SOFT,1)

func point_at(e: InputEvent):
	if last < 0: return
	if e is InputEventMouseMotion or e is InputEventMouseButton:
		var t := clampf((e.position.x - 8) / maxf(plot.size.x-16,1),0,1)
		cursor = roundi(lerpf(first,last,t))
		redraw()

func format_value(value: float) -> String:
	match history.units[selector.selected]:
		"people": return UI.number(value) + tr("명")
		"percent": return "%.1f%%" % value
		"decimal": return "%.2f" % value
		"amount": return UI.number(value)
		"wage": return "ƒ%.2f" % value
		"levels": return UI.number(value) + (" levels" if TranslationServer.get_locale()=="en" else "레벨")
		"slots": return UI.number(value) + tr("자리")
		"count": return UI.number(value) + tr("건")
		"points": return tr("%.2f점") % value
		_: return "ƒ" + UI.number(value)

func redraw():
	if history.is_empty(): return
	owners.visible = holdings.visible and holdings.button_pressed
	selector.visible = not owners.visible
	period_buttons[0].get_parent().visible = not owners.visible
	date.visible = not owners.visible
	if owners.visible:
		plot.hide()
		legend.hide()
		owners.update_view(history)
		return
	for i in period_buttons.size():
		period_buttons[i].set_pressed_no_signal(i == period)
	last = history.ticks.size()-1
	first = maxi(0,last+1-PERIODS[period])
	plot.visible = last > 0
	legend.visible = last >= 0
	Art.empty_state(date,last < 0)
	if last < 0:
		date.text = tr("30일 간격  ·  기록 0건")
		return
	var index := last if cursor < 0 else clampi(cursor,first,last)
	var tick := int(history.ticks[index])
	date.text = tr("%d년 %d월 말  ·  %d개월 기록") % [1+floori((tick-1)/360.0),1+floori((tick-1)%360/30.0),last-first+1]
	if last == 0: Art.hint(date,tr("첫 월말 기록"),tr("두 번째 월말부터 시간에 따른 변화가 선으로 표시됩니다."))
	elif date.has_meta("hint"): date.remove_meta("hint")
	var lo := 0.0
	var hi := 0.0
	for realm in history.realms:
		lo = minf(lo,realm.values[index][selector.selected])
		hi = maxf(hi,realm.values[index][selector.selected])
	var span := maxf(0.000001,hi-lo)
	for i in history.realms.size():
		var realm: Dictionary = history.realms[i]
		var label: Label = legend.get_child(i)
		var value: float = realm.values[index][selector.selected]
		label.add_theme_color_override("font_color",COLORS[int(realm.id)])
		var realm_label := tr(str(realm.name).trim_suffix(" 왕국")) if TranslationServer.get_locale() == "en" else str(realm.name)
		label.text = "%s     %s" % [realm_label,format_value(value)]
		label.set_meta("bar",Vector2(-lo/span,(value-lo)/span))
		var info := tr("기간 시작  ")+format_value(realm.values[first][selector.selected])
		if index > first:
			var delta: float = value-realm.values[index-1][selector.selected]
			var change := "%.2f%%p" % absf(delta) if history.units[selector.selected] == "percent" else format_value(absf(delta))
			info += tr("\n직전 기록 대비  ") + ("+" if delta > 0 else ("-" if delta < 0 else "")) + change
		Art.hint(label,realm_label+" · "+tr(selector.text),info)
		label.queue_redraw()
	plot.queue_redraw()

func draw_chart():
	if last < 0: return
	var metric := selector.selected
	var bounds := Rect2(8,21,plot.size.x-16,plot.size.y-42)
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
	if cursor >= 0 and last > first:
		var x := bounds.position.x + bounds.size.x*(index-first)/(last-first)
		plot.draw_line(Vector2(x,bounds.position.y),Vector2(x,bounds.end.y),Art.SOFT)
	for realm in history.realms:
		var points := PackedVector2Array()
		for i in range(first,last+1):
			var x := 1.0 if last == first else float(i-first)/(last-first)
			var y := 1.0 - inverse_lerp(lo,hi,realm.values[i][metric])
			points.append(bounds.position + bounds.size*Vector2(x,y))
		var color: Color = COLORS[int(realm.id)]
		if points.size() > 1: plot.draw_polyline(points,color,2,true)
		plot.draw_circle(points[index-first],4,color,true,-1,true)
