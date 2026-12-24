extends VBoxContainer

signal requested(id: int)
const UI = preload("res://time_controls.gd")
const Art = preload("res://visuals.gd")
const CLASS_COLORS := {"unskilled":Color("76ddbd"),"farmer":Color("f7ca71"),"skilled":Color("87b9ff"),"expert":Color("f28f78"),"gentry":Color("c2a0ef"),"peasant":Color("aed575"),"capitalist":Color("ef98c0"),"aristocrat":Color("72cdda")}
signal market_requested(id: String)
signal facility_requested(region_id: int, building_id: int)
signal reveal(detail: Control)
signal content_ready
var region := 0
var data := {}
var tabs: Array[Button] = []
var page := 0
var rows := VBoxContainer.new()
var ring := preload("res://share_ring.gd").new()
var expanded := ""
var restore_section := -1
var signature := ""

func _ready():
	var header := HBoxContainer.new()
	add_child(header)
	for title in ["가계","임금","교육"]:
		var b := Button.new()
		b.text = title
		b.toggle_mode = true
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		b.custom_minimum_size.y = 30
		b.pressed.connect(change_page.bind(tabs.size()))
		tabs.append(b)
		header.add_child(b)
	ring.palette = CLASS_COLORS
	ring.caption = "총인구"
	add_child(ring)
	ring.selected.connect(expand)
	add_child(rows)
	rows.add_theme_constant_override("separation",8)
	change_page(0)

func change_page(index: int):
	if page != index: expanded = ""
	page = index
	for i in tabs.size(): tabs[i].set_pressed_no_signal(i == page)
	render()

func select_region(id: int):
	if region == id: return
	region = id
	data = {}
	expanded = ""
	restore_section = -1
	if not id: page = 0
	change_page(page)
	requested.emit(id)

func selected_section() -> int:
	if page != 0 or expanded.is_empty(): return 0
	for i in rows.get_child_count()/2:
		var details = rows.get_child(i*2+1)
		if details.visible: return details.section
	return 0

func update_view(values: Dictionary):
	if values.id != region or not region: return
	var first := data.is_empty() and restore_section < 0
	data = values
	render()
	if first and expanded and page == 0: reveal_selected()
	content_ready.emit()

func expand(id: String):
	expanded = "" if expanded == id else id
	render()
	reveal_selected()

func reveal_selected():
	if page == 0 and expanded:
		for i in rows.get_child_count()/2:
			var detail := rows.get_child(2*i+1)
			if detail.visible: reveal.emit(detail)

func label():
	var text := Label.new()
	text.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	rows.add_child(text)

func render():
	if page == 2:
		render_schools()
		return
	var entries: Array = data.get("households" if page == 0 else "wages",[])
	var slices := []
	var total := 0.0
	if page == 0:
		for h in entries:
			total += h.size
			slices.append({"id":h.id,"name":tr(h.name),"size":h.size,"value":UI.full_number(h.size)+tr("명"),
				"explanation":tr("생활수준 %.1f  ·  1인 소득 ƒ%.2f") % [h.sol,h.income]})
	ring.total_text = UI.number(total) if total > 0 else ""
	ring.summary = UI.full_number(total)+tr("명  ·  아래 목록에서도 계층을 선택할 수 있습니다.")
	ring.update_view(slices,expanded)
	var key := JSON.stringify([page,entries.map(func(h): return h.name)])
	if signature != key:
		signature = key
		for child in rows.get_children():
			rows.remove_child(child)
			child.queue_free()
		if page == 1: label()
		for h in entries:
			var b := Button.new()
			b.toggle_mode = true
			b.alignment = HORIZONTAL_ALIGNMENT_LEFT
			b.custom_minimum_size.y = 37 if page == 0 else 59
			Art.badge(b,h.id,26 if page == 0 else 44)
			var tint: Color = ring.palette.get(h.id,Art.SOFT)
			Art.bottom_bar(b,tint if page == 0 else Art.GOLD)
			if page == 0:
				Art.table_row(b)
				var swatch := ColorRect.new()
				swatch.mouse_filter = Control.MOUSE_FILTER_IGNORE
				swatch.color = tint
				b.add_child(swatch)
				swatch.set_anchors_and_offsets_preset(Control.PRESET_CENTER_RIGHT)
				swatch.position = Vector2(b.size.x-17,b.size.y/2-5)
				swatch.size = Vector2(8,8)
			b.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			b.pressed.connect(expand.bind(h.id))
			rows.add_child(b)
			if page == 1: label()
			else:
				var info := preload("res://household_detail.gd").new()
				info.market_requested.connect(market_requested.emit)
				info.facility_requested.connect(facility_requested.emit)
				rows.add_child(info)
	if data.is_empty(): return
	if page == 1:
		rows.get_child(0).text = tr("소작 1인 소득  ") + money(data.tenant) if entries else tr("임금 기록 없음")
		var highest := 0.001
		for w in entries: highest = maxf(highest,w.wage)
		for i in entries.size():
			var w: Dictionary = entries[i]
			var direction := tr("상승") if w.direction == "up" else (tr("하락") if w.direction == "down" else tr("유지"))
			var button: Button = rows.get_child(1+i*2)
			button.text = tr("%s   ·   실업 %.1f%%\n시장 %s  ·  국영 %s") % [tr(w.name),w.idle*100,money(w.wage),money(w.get("state"))]
			button.get_child(0).value = 100.0*w.wage/highest
			button.set_pressed_no_signal(w.id == expanded)
			var text := tr("52주 평균 ") + money(w.get("average"))
			if w.has("target"): text += tr("\n목표 %s  ·  %s") % [money(w.target),direction]
			rows.get_child(2+i*2).text = text
			rows.get_child(2+i*2).visible = w.id == expanded
		return
	for i in entries.size():
		var h: Dictionary = entries[i]
		var entry: Button = rows.get_child(i*2)
		var details := rows.get_child(i*2+1)
		var share: float = 100*h.size/maxf(total,1)
		entry.text = tr(h.name)
		Art.hint(entry,tr(h.name),ring.description(i))
		entry.get_child(0).value = 100*h.size/maxf(total,1)
		entry.set_pressed_no_signal(h.id == expanded)
		var count := UI.number(h.size) + ("" if TranslationServer.get_locale() == "en" else "명")
		Art.row_value(entry,count,86)
		Art.row_value(entry,UI.percent(share),24,"Share")
		details.visible = h.id == expanded
		if not details.visible: continue
		if restore_section >= 0:
			details.select(restore_section)
			restore_section = -1
		details.update_view(h,share)

func render_schools():
	var courses: Array = data.get("education",{}).get("courses",[])
	ring.total_text = ""
	ring.update_view([],"")
	if signature != "schools":
		signature = "schools"
		for child in rows.get_children():
			rows.remove_child(child)
			child.queue_free()
		if courses.is_empty():
			signature = ""
			return
		label()
		for course in courses:
			label()
			rows.add_child(Art.meter(ring.palette[course.id]))
	if courses.is_empty(): return
	rows.get_child(0).text = tr("학교 정원  %s명") % UI.full_number(data.education.seats)
	for i in courses.size():
		var course: Dictionary = courses[i]
		var text: Label = rows.get_child(1+i*2)
		text.text = tr("%s   %.2f%%\n졸업자 %s명  ·  한 해 +%s명\n%s 일자리 %s개") % [tr(course.name),course.share*100,
			UI.full_number(course.done),UI.full_number(course.year),tr("기술자" if course.id == "skilled" else "전문가"),UI.full_number(course.jobs)]
		rows.get_child(2+i*2).value = course.share*100

func money(value) -> String:
	return "ƒ%.2f" % value if value != null else "—"
