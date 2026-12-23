extends VBoxContainer

signal topic_requested(topic: String)
const UI = preload("res://time_controls.gd")
const Art = preload("res://visuals.gd")
const Ring = preload("res://share_ring.gd")
const COLORS := {"subsistence":Color("acda7c"),"primary":Color("e9b260"),"processing":Color("7ec5ed"),"heavy":Color("e78579"),
	"luxury":Color("c6a2f1"),"transport":Color("7ac7d8"),"trade":Color("f098c4"),"public":Color("6fdbb9")}
const ICONS := {"subsistence":"b-subsistence","primary":"b-farm","processing":"b-textile","heavy":"b-smelter",
	"luxury":"b-tailor","transport":"b-railway","trade":"b-trading_post","public":"b-admin"}
var selector := OptionButton.new()
var stats := {}
var workers := Ring.new()
var value := Ring.new()
var sectors := VBoxContainer.new()
var market := VBoxContainer.new()
var rows := {}
var types := {}
var goods := {}
var expanded := ""
var signature := ""
var data := {}

func _ready():
	add_theme_constant_override("separation",4)
	var header := HBoxContainer.new()
	add_child(header)
	header.add_child(selector)
	selector.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	selector.custom_minimum_size.y = 32
	selector.get_popup().add_theme_font_override("font",UI.FONT)
	selector.item_selected.connect(func(_index):
		expanded = ""
		signature = ""
		refresh())
	var tiles := HBoxContainer.new()
	add_child(tiles)
	stats.gdp = Art.stat(tiles,tr("연 총생산"),"productivity",Label.new(),tr("주민이 하루에 번 소득을 1년으로 환산한 값입니다."))
	stats.wage = Art.stat(tiles,tr("임금 일자리"),"wages",Label.new(),tr("일하는 사람 가운데 소작지가 아닌 곳에서 일하는 비율입니다."))
	stats.staffing = Art.stat(tiles,tr("일손 충원"),"population",Label.new(),tr("모든 일자리 가운데 사람이 채워진 비율입니다."))
	var charts := HBoxContainer.new()
	add_child(charts)
	for ring in [workers,value]:
		ring.palette = COLORS
		ring.selected.connect(toggle)
		charts.add_child(ring)
	workers.caption = "일하는 사람"
	value.caption = "부가가치"
	for list in [sectors,market]:
		list.add_theme_constant_override("separation",4)
	add_child(sectors)
	var title := Label.new()
	title.text = tr("상품 수급")
	title.add_theme_color_override("font_color",UI.GOLD)
	add_child(title)
	add_child(market)

func update_view(values: Dictionary):
	data = values
	if not selector.item_count:
		for realm in data.realms:
			selector.add_item(realm.name)
			if realm.id == data.home: selector.select(selector.item_count-1)
	refresh()

func toggle(id: String):
	expanded = "" if expanded == id else id
	refresh()

func entry(parent: Control, icon: String, tint: Color, height := 34) -> Array:
	var b := Button.new()
	b.alignment = HORIZONTAL_ALIGNMENT_LEFT
	b.custom_minimum_size.y = height
	b.clip_text = true
	b.add_theme_font_size_override("font_size",13)
	Art.badge(b,icon,26)
	parent.add_child(b)
	var score := Label.new()
	score.mouse_filter = Control.MOUSE_FILTER_IGNORE
	b.add_child(score)
	score.set_anchors_and_offsets_preset(Control.PRESET_CENTER_RIGHT)
	score.offset_right = -12
	score.offset_left = -190
	score.offset_top = -14
	score.offset_bottom = 10
	score.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	score.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	score.add_theme_font_size_override("font_size",13)
	score.add_theme_color_override("font_color",Art.SOFT)
	return [b,score,Art.bottom_bar(b,tint)]

func empty(list: Control):
	for child in list.get_children():
		list.remove_child(child)
		child.queue_free()

func rebuild(realm: Dictionary):
	var key := JSON.stringify([realm.id,realm.sectors.map(func(s): return [s.id,s.types.map(func(t): return t.id)]),
		realm.goods.map(func(g): return g.id)])
	if key == signature: return
	signature = key
	empty(sectors)
	empty(market)
	rows.clear()
	types.clear()
	goods.clear()
	for s in realm.sectors:
		rows[s.id] = entry(sectors,ICONS[s.id],COLORS[s.id])
		rows[s.id][0].toggle_mode = true
		rows[s.id][0].pressed.connect(toggle.bind(s.id))
		var inset := MarginContainer.new()
		inset.add_theme_constant_override("margin_left",18)
		sectors.add_child(inset)
		var list := VBoxContainer.new()
		list.add_theme_constant_override("separation",4)
		inset.add_child(list)
		rows[s.id].append(inset)
		if s.id == "subsistence": continue
		for t in s.types:
			var pair := entry(list,"b-"+t.id,COLORS[s.id])
			pair[0].pressed.connect(func(): topic_requested.emit("building:"+t.id))
			types[t.id] = pair
	# Dearest first; the order holds until another kingdom or a new good appears.
	var ordered: Array = realm.goods.duplicate()
	ordered.sort_custom(func(a,b): return a.price > b.price)
	for g in ordered:
		var pair := entry(market,g.id,Art.MINT)
		pair[0].pressed.connect(func(): topic_requested.emit("good:"+g.id))
		goods[g.id] = pair

func refresh():
	for i in data.realms.size():
		var label := tr("%s 왕국") % tr(data.realms[i].name)
		if selector.get_item_text(i) != label: selector.set_item_text(i,label)
	var realm: Dictionary = data.realms[selector.selected]
	rebuild(realm)
	stats.gdp.text = "ƒ"+UI.number(realm.gdp)
	stats.wage.text = UI.percent(100*realm.wageShare)
	stats.staffing.text = UI.percent(100*realm.staffing)
	var people := []
	var shares := []
	for s in realm.sectors:
		var title := tr(s.name)
		var count := UI.number(s.workers)+tr("명")
		var worker_share: float = 100.0*s.workers/maxf(1,realm.workers)
		var value_share: float = 100.0*maxf(0,s.value)/maxf(1,realm.value)
		if s.workers > 0: people.append({"id":s.id,"name":title,"size":s.workers,"value":count,"explanation":tr("부가가치 %.1f%%") % value_share})
		if s.value > 0: shares.append({"id":s.id,"name":title,"size":s.value,"value":"ƒ"+UI.number(s.value),"explanation":tr("일하는 사람 %.1f%%") % worker_share})
		var line: Array = rows[s.id]
		line[0].text = "%s    %.1f%%" % [title,worker_share]
		line[0].set_pressed_no_signal(expanded == s.id)
		line[1].text = count if s.id == "subsistence" else tr("레벨 %s  ·  ƒ%s") % [UI.number(s.levels),UI.number(s.profit)]
		line[1].add_theme_color_override("font_color",UI.INK if expanded == s.id else (Art.CORAL if s.profit < 0 else Art.SOFT))
		line[2].value = worker_share
		line[3].visible = expanded == s.id and s.id != "subsistence"
		Art.hint(line[0],title,tr("일하는 사람 %s  ·  일자리 %s\n하루 부가가치 ƒ%s  ·  하루 손익 ƒ%s") % [
			UI.full_number(s.workers),UI.full_number(s.slots),UI.number(s.value),UI.number(s.profit)])
		for t in s.types:
			if not types.has(t.id): continue
			var staff: float = 100.0*t.filled/maxf(1,t.slots)
			var pair: Array = types[t.id]
			pair[0].text = "%s  %s" % [tr(t.name),UI.number(t.levels)] + ("  +%s" % UI.number(t.building) if t.building > 0 else "")
			pair[1].text = tr("일손 %.0f%%  ·  ƒ%s") % [staff,UI.number(t.profit)]
			pair[1].add_theme_color_override("font_color",Art.CORAL if t.profit < 0 else Art.SOFT)
			pair[2].value = staff
			Art.hint(pair[0],tr(t.name),tr("레벨 %s  ·  공사 중 %s\n일하는 사람 %s  ·  일자리 %s\n가동률 %.1f%%  ·  하루 손익 ƒ%s") % [
				UI.full_number(t.levels),UI.full_number(t.building),UI.full_number(t.workers),UI.full_number(t.slots),100*t.use,UI.number(t.profit)])
	for g in realm.goods:
		var pair: Array = goods[g.id]
		var met: float = 100.0*g.supply/maxf(0.01,g.demand)
		pair[0].text = tr(g.name)
		pair[1].text = "%s / %s   ×%.2f" % [UI.number(g.supply),UI.number(g.demand),g.price]
		pair[1].add_theme_color_override("font_color",Art.CORAL if met < 90 else Art.SOFT)
		pair[2].value = minf(100,met)
		Art.hint(pair[0],tr(g.name),tr("하루 공급 %s  ·  하루 수요 %s\n기본가의 %.2f배") % [UI.number(g.supply),UI.number(g.demand),g.price])
	workers.total_text = UI.number(realm.workers)
	workers.summary = tr("산업별로 일하는 사람 수입니다. 귀족과 부양가족은 빼고 셉니다.")
	value.total_text = "ƒ"+UI.number(realm.value)
	value.summary = tr("어제 만든 값에서 원료비를 뺀 금액입니다. 소작은 수확한 값, 정부는 지급한 임금으로 셉니다.")
	workers.update_view(people,expanded)
	value.update_view(shares,expanded)
