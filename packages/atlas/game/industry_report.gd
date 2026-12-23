extends VBoxContainer

signal market_requested(id: String)
const UI = preload("res://time_controls.gd")
const Art = preload("res://visuals.gd")
var signature := ""
var fields := {}

func rebuild(key: Array) -> bool:
	var next := JSON.stringify(key)
	if next == signature: return false
	signature = next
	fields.clear()
	for child in get_children():
		remove_child(child)
		child.queue_free()
	return true

func label(text: String) -> Label:
	var line := Label.new()
	line.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	line.text = text
	line.add_theme_color_override("font_color",Art.SOFT)
	line.add_theme_font_size_override("font_size",12)
	add_child(line)
	return line

func add_flows(items: Array, prefix: String, tint: Color):
	for item in items:
		var b := Button.new()
		b.alignment = HORIZONTAL_ALIGNMENT_LEFT
		b.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		b.custom_minimum_size.y = 45
		Art.badge(b,item.id,36)
		Art.hint(b,tr("시장 보기"),tr("이 상품의 가격 추이와 지역별 수급을 확인합니다."))
		b.pressed.connect(market_requested.emit.bind(item.id))
		add_child(b)
		var bar := Art.meter(tint)
		add_child(bar)
		fields[prefix+item.id] = [b,bar]

func production(current: Dictionary):
	var p: Dictionary = current.production
	if rebuild(["flow",current.id,current.method,p.inputs.map(func(g): return g.id),p.outputs.map(func(g): return g.id),p.points != null]):
		var stats := HBoxContainer.new()
		add_child(stats)
		fields.cost = Art.stat(stats,tr("일 원료비"),"coin")
		if p.inputs.is_empty():
			label(tr("원료 투입 없음"))
		else:
			fields.fill = Art.stat(stats,tr("원료 충족"),"materials")
			label(tr("추정 투입 / 필요량"))
			add_flows(p.inputs,"in",Art.GOLD)
		if not p.outputs.is_empty():
			label(tr("산출 / 기준 생산량"))
			add_flows(p.outputs,"out",Art.MINT)
		elif p.points != null:
			fields.points = label("")
			fields.bar = Art.meter(Art.MINT)
			add_child(fields.bar)
		else:
			label(tr("상품 산출 없음"))
	fields.cost.text = "ƒ" + UI.number(current.econ.day.inputs)
	if fields.has("fill"): fields.fill.text = "%.1f%%" % (100*p.fill)
	if fields.has("points"):
		fields.points.text = tr("건설점 %s / %s") % [UI.quantity(p.points.amount),UI.quantity(p.points.capacity)]
		fields.bar.value = 100.0*p.points.amount/maxf(0.0001,p.points.capacity)
	for prefix in ["in","out"]:
		for item in (p.inputs if prefix == "in" else p.outputs):
			var pair: Array = fields[prefix+item.id]
			pair[0].text = "%s   ƒ%.2f\n%s / %s" % [tr(item.name),item.price,UI.quantity(item.amount),UI.quantity(item.capacity)]
			pair[1].value = 100.0*item.amount/maxf(0.0001,item.capacity)

func workers(current: Dictionary):
	if rebuild(["workers",current.id,current.workers.map(func(g): return g.id)]):
		if current.workers.is_empty():
			label(tr("배정된 인구 없음"))
		else:
			label(tr("부양가족 포함  ·  1인당 하루 기준"))
		for group in current.workers:
			var b := Button.new()
			b.toggle_mode = true
			b.alignment = HORIZONTAL_ALIGNMENT_LEFT
			b.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			b.custom_minimum_size.y = 52
			Art.badge(b,group.id,40)
			add_child(b)
			var extra := label("")
			extra.hide()
			b.toggled.connect(extra.set_visible)
			fields[group.id] = [b,extra]
	for group in current.workers:
		var pair: Array = fields[group.id]
		pair[0].text = tr("%s  %s명\n생활수준 %.1f  ·  수지 ƒ%.2f") % [
			tr(group.name),UI.number(group.size),group.sol,group.income-group.spend]
		pair[1].text = tr("소득 ƒ%.2f  ·  지출 ƒ%.2f\n문해력 %.1f%%  ·  식량 충족 %.1f%%") % [
			group.income,group.spend,group.literacy*100,group.food*100]
		if group.get("fulfillment") != null: pair[1].text += tr("\n소비 충족률 %.1f%%") % (group.fulfillment*100)
