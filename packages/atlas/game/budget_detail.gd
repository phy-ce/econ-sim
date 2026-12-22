extends VBoxContainer

signal requested(key: String, secondary: bool)
signal building(region_id: int, building_id: int)
signal region(id: int)
const UI = preload("res://time_controls.gd")
const Art = preload("res://visuals.gd")
var taxes := VBoxContainer.new()
var tax_rows := {}
var expand := Button.new()
const TAX_LAWS := {"land":"토지세","poll":"인두세","income":"소득세"}
var summary := Label.new()
var alternate := Button.new()
var rows := VBoxContainer.new()
var current := {}

func _ready():
	add_theme_constant_override("separation",9)
	var back := Button.new()
	back.text = tr("예산 전체 보기")
	back.pressed.connect(func(): requested.emit("",false))
	add_child(back)
	summary.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	summary.add_theme_font_size_override("font_size",15)
	add_child(summary)
	add_child(taxes)
	taxes.add_theme_constant_override("separation",6)
	var caption := Label.new()
	caption.text = tr("같은 단계의 주간 세입  ·  현행 대비")
	caption.add_theme_color_override("font_color",Art.SOFT)
	caption.add_theme_font_size_override("font_size",12)
	taxes.add_child(caption)
	for id in TAX_LAWS:
		var name_label := Label.new()
		name_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		taxes.add_child(name_label)
		var bar := Art.meter(Art.MINT)
		taxes.add_child(bar)
		tax_rows[id] = [name_label,bar]
	add_child(alternate)
	expand.text = tr("세부 내역 펼치기")
	expand.toggle_mode = true
	expand.custom_minimum_size.y = 32
	expand.toggled.connect(func(value):
		expand.text = tr("세부 내역 접기") if value else tr("세부 내역 펼치기")
		fill_rows())
	add_child(expand)
	alternate.pressed.connect(func(): requested.emit(current.key,not current.secondary))
	for b in [back,alternate]: b.custom_minimum_size.y = 32
	add_child(rows)
	rows.add_theme_constant_override("separation",8)

func visit(index: int):
	var item: Dictionary = current.items[index]
	if item.has("buildingId"): building.emit(int(item.regionId),int(item.buildingId))
	elif item.has("regionId"): region.emit(int(item.regionId))

func update_view(data: Dictionary, title: String, law_effects: Dictionary):
	if current.get("key") != data.key:
		expand.set_pressed_no_signal(false)
		expand.text = tr("세부 내역 펼치기")
	current = data
	taxes.visible = data.key == "tax" and data.has("laws")
	summary.text = tr("%s  ·  주간 ƒ%s") % [title,UI.number(data.preview)]
	if UI.number(data.preview) != UI.number(data.weekly):
		summary.text += tr("\n세부 합계 ƒ") + UI.number(data.weekly)
	match data.key:
		"interest": summary.text += tr("\n국채 ƒ%s  ·  일 이율 %.4f%%") % [UI.number(data.debt),100*data.dailyRate]
		"mint": summary.text += tr("\n주간 총생산 ƒ%s  ·  비율 %.3f%%") % [UI.number(data.gdpWeek),100*data.rate]
		"tax":
			summary.text += tr("\n징수율 %.1f%%") % (100*data.collection)
			if data.has("laws"):
				var baseline := 0.0
				var highest := 0.001
				for item in data.laws:
					highest = maxf(highest,item.weekly)
					if item.law == data.law: baseline = item.weekly
				for item in data.laws:
					var delta := floori(item.weekly - baseline + 0.5)
					var note := tr("현행") if item.law == data.law else ("+" if delta > 0 else "") + UI.number(delta)
					var pair: Array = tax_rows[item.law]
					pair[0].text = "%s  ƒ%s  ·  %s" % [tr(TAX_LAWS[item.law]),UI.number(item.weekly),note]
					pair[0].add_theme_color_override("font_color",Art.GOLD if item.law == data.law else UI.TEXT)
					pair[1].value = 100.0*item.weekly/highest
					var difference := tr("현행 세법") if item.law == data.law else tr("현행 대비 %sƒ%s") % ["+" if delta > 0 else "",UI.full_number(delta)]
					for control in pair:
						Art.hint(control,tr(TAX_LAWS[item.law])+tr("  ·  주간 ƒ")+UI.full_number(item.weekly),tr(law_effects[item.law])+"\n"+difference+tr("\n현재 세금 단계에서 저축액과 징수율을 반영한 예상치입니다."))
		"build":
			if data.share != null: summary.text += tr("\n왕실 공사 비중 %.1f%%") % (100*data.share)
	if absf(data.smoothing) >= 0.5:
		summary.text += "\n%s ƒ%s" % [tr("상한 조정") if data.key == "welfare" else tr("장부와 현재 추정의 차이"),UI.number(data.smoothing)]
	if data.items.is_empty(): summary.text += tr("\n세부 내역이 없습니다.")
	alternate.visible = data.alternate
	if data.key == "goods": alternate.text = tr("건물별 보기") if data.secondary else tr("상품별 보기")
	else: alternate.text = tr("상품별 보기") if data.secondary else tr("왕국별 보기")
	fill_rows()

func fill_rows():
	var data: Dictionary = current
	expand.visible = data.items.any(func(item):
		return item.has("jobsBy") or item.has("sales") or item.has("payers") or item.has("covered") or item.has("qty"))
	while rows.get_child_count() < data.items.size():
		var b := Button.new()
		b.custom_minimum_size.y = 44
		b.alignment = HORIZONTAL_ALIGNMENT_LEFT
		b.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		b.pressed.connect(visit.bind(rows.get_child_count()))
		rows.add_child(b)
	for i in rows.get_child_count():
		var b: Button = rows.get_child(i)
		b.visible = i < data.items.size()
		if not b.visible: continue
		var item: Dictionary = data.items[i]
		var symbol: String = item.get("prof",item.get("good","coin"))
		if item.has("typeId"): symbol = "b-" + item.typeId
		elif item.has("group"): symbol = "peasant" if item.group == "poor" else "unskilled"
		elif item.has("kingdomId"): symbol = "crest"
		Art.badge(b,symbol,32)
		b.disabled = not item.has("regionId")
		b.flat = b.disabled
		b.add_theme_color_override("font_disabled_color",UI.TEXT)
		b.text = preload("res://language.gd").compound(item.name) + "  ·  ƒ" + UI.number(item.weekly)
		var detail := tr("주간 ƒ")+UI.full_number(item.weekly)
		if item.has("payers"):
			detail += tr("\n%s  ·  납세 인구 %s명") % [tr(TAX_LAWS[item.base]),UI.full_number(item.payers)]
			detail += tr("\n세율 %.2f%%") % (100*item.rate) if item.base == "income" else tr("\n1인 하루 ƒ%.2f") % item.rate
		if item.has("buildingId"): detail += tr("\n누르면 건물을 봅니다.")
		elif item.has("regionId"): detail += tr("\n누르면 해당 지역으로 이동합니다.")
		Art.hint(b,item.name,detail)
		if not expand.button_pressed: continue
		if item.has("jobsBy"):
			for job in item.jobsBy:
				b.text += tr("\n%s %s명  ·  1인 하루 ƒ%.2f") % [tr(job.name),UI.number(job.employed),job.perHead]
		elif item.has("sales"):
			b.text += tr("\n매출 ƒ%s  ·  원료 ƒ%s\n임금 ƒ%s") % [UI.number(item.sales),UI.number(item.inputs),UI.number(item.wages)]
		elif item.has("payers"):
			b.text += tr("\n납세 인구 %s명  ·  ") % UI.number(item.payers)
			b.text += tr("세율 %.2f%%") % (100*item.rate) if item.base == "income" else tr("1인 하루 ƒ%.2f") % item.rate
		elif item.has("covered"):
			b.text += tr("\n%s  ·  필요 ƒ%s") % [tr("지원 대상") if item.covered else tr("미적용"),UI.number(absf(item.need))]
		elif item.has("qty"):
			b.text += tr("\n수량 %s  ·  단가 ƒ%.2f") % [UI.number(item.qty),item.price]
