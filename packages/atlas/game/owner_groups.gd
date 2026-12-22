extends VBoxContainer

signal household(region: int, prof: String)
const UI = preload("res://time_controls.gd")
const Art = preload("res://visuals.gd")
var cities := []
var summary := Label.new()
var ring := preload("res://share_ring.gd").new()
var rows := VBoxContainer.new()
var groups := []
var focus_prof := ""
var facility := 0

func _ready():
	summary.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	add_child(summary)
	add_child(ring)
	add_child(rows)
	ring.selected.connect(func(prof):
		focus_prof = "" if focus_prof == prof else prof
		filter_rows())

func filter_rows():
	ring.active = focus_prof
	ring.queue_redraw()
	for i in groups.size():
		rows.get_child(i).visible = not focus_prof or groups[i].prof == focus_prof

func update_view(id: int, data: Dictionary):
	if facility != id: focus_prof = ""
	facility = id
	groups = data.rows.filter(func(item): return item.weight > 0)
	var units: bool = data.stats != null
	var total := 0.0
	for item in groups: total += item.weight
	var rule := tr("이 저택에서 일하는 인구에 직종별 배당 가중치를 적용한 몫입니다.")
	if units:
		rule = tr("좌는 지분을 세는 단위입니다. 보유 좌수를 전체 %.3f좌로 나누면 지분율이 됩니다.") % total
		summary.text = tr("발행 좌수  ")+UI.number(total)
		if data.stats.get("nav") != null:
			summary.text += tr("  ·  좌당 ƒ%.2f") % data.stats.nav
		rule += tr("\n1좌당 주간 예상 배당 ƒ%.4f") % data.stats.weekly
		if data.stats.get("yield") != null: rule += "  ·  %.2f%%" % (data.stats["yield"]*100)
	else:
		summary.text = tr("직종별 배당 비중")
	if total <= 0: summary.text = tr("현재 배당을 받을 보유자가 없습니다.")
	Art.hint(summary,tr("지분 계산") if units else tr("배당 계산"),rule)
	var classes := {}
	ring.palette = preload("res://population.gd").CLASS_COLORS
	for i in groups.size():
		var item: Dictionary = groups[i]
		var title: String = tr(cities[int(item.region)-1].name)+" · "+tr(item.name)
		var share := 100.0*float(item.weight)/total
		var ratio := "<0.01%" if share < 0.01 else "%.2f%%" % share
		if share > 99.99 and share < 100: ratio = ">99.99%"
		if not classes.has(item.prof):
			classes[item.prof] = {"id":item.prof,"name":tr(item.name),"size":0.0,"value":tr("지분") if units else tr("배당"),"explanation":rule}
		classes[item.prof].size += item.weight
		if i == rows.get_child_count():
			var button := Button.new()
			button.custom_minimum_size.y = 36
			button.alignment = HORIZONTAL_ALIGNMENT_LEFT
			button.pressed.connect(func():
				household.emit(button.get_meta("region"),button.get_meta("prof")))
			rows.add_child(button)
		var b: Button = rows.get_child(i)
		b.show()
		Art.badge(b,item.prof,24)
		b.text = title+"  "+ratio
		b.set_meta("region",int(item.region))
		b.set_meta("prof",item.prof)
		var text := (tr("보유 %.3f좌\n") % item.weight if units else "")+rule
		Art.hint(b,title+"  "+ratio,text+tr("\n누르면 이 지역의 가계를 봅니다."))
	for i in range(groups.size(),rows.get_child_count()): rows.get_child(i).hide()
	ring.caption = "계층별"
	ring.summary = rule
	ring.total_text = tr("지분") if units else tr("배당")
	if not classes.has(focus_prof) or classes.size() <= 1: focus_prof = ""
	ring.update_view(classes.values(),focus_prof)
	ring.visible = classes.size() > 1
	filter_rows()
