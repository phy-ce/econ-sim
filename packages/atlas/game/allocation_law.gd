extends VBoxContainer

# One slider law. "allocation" sets the households-only share, "priceBand" the daily bid range.
signal toggled
signal requested(command: Dictionary)
const Art = preload("res://visuals.gd")
var kind := "allocation"
var header := Button.new()
var form := VBoxContainer.new()
var slider := HSlider.new()
var value_label := Label.new()
var preview := Label.new()
var goods := Label.new()
var impact := Label.new()
var submit := Button.new()
var pending := Label.new()
var policy := {}
var days := 0
var en := false

func configure(values: Dictionary, duration: int, expanded: bool, law := "allocation"):
	policy = values
	days = duration
	kind = law
	en = TranslationServer.get_locale()=="en"
	add_child(header)
	header.toggle_mode = true
	header.alignment = HORIZONTAL_ALIGNMENT_LEFT
	header.custom_minimum_size.y = 36
	Art.badge(header,"grain" if kind=="allocation" else "ev-price",28)
	header.pressed.connect(func(): toggled.emit())
	header.text = title()+"  ·  "+summary(policy.current)
	add_child(pending)
	pending.visible = policy.has("pending")
	pending.add_theme_color_override("font_color",Art.GOLD)
	add_child(form)
	form.add_child(value_label)
	slider.max_value = 100 if kind=="allocation" else 50
	slider.step = 5
	slider.scrollable = false
	slider.custom_minimum_size.y = 22
	slider.value = policy.pending.to if policy.has("pending") else policy.current
	form.add_child(slider)
	Art.hint(header,title(),explanation())
	form.add_child(preview)
	preview.visible = kind=="allocation"
	preview.add_theme_font_size_override("font_size",13)
	preview.add_theme_stylebox_override("normal",Art.box(Color("17384a"),8))
	form.add_child(goods)
	goods.visible = policy.has("goods")
	goods.add_theme_font_size_override("font_size",13)
	goods.add_theme_color_override("font_color",Art.SOFT)
	goods.text = ("Goods  ·  " if en else "적용 품목  ·  ")+", ".join(policy.get("goods",[]).map(func(g): return tr(g)))
	form.add_child(impact)
	impact.visible = kind=="allocation"
	impact.add_theme_font_size_override("font_size",13)
	impact.add_theme_color_override("font_color",Art.MINT)
	for text in [preview,goods,impact]: text.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	var actions := HBoxContainer.new()
	form.add_child(actions)
	actions.add_child(submit)
	submit.size_flags_horizontal = SIZE_EXPAND_FILL
	submit.text = ("Propose · %d days" if en else "개정안 제출 · 심의 %d일") % days
	submit.pressed.connect(func(): requested.emit(command(draft())))
	if policy.has("pending"):
		var cancel := Button.new()
		cancel.text = "Withdraw" if en else "철회"
		cancel.pressed.connect(func(): requested.emit(command(int(policy.current))))
		actions.add_child(cancel)
	slider.value_changed.connect(refresh)
	set_expanded(expanded)
	refresh()

func title() -> String:
	if kind=="allocation": return "Distribution" if en else "생필품 배분법"
	return "Price band" if en else "가격 변동폭법"

func explanation() -> String:
	if kind=="allocation":
		return "Households bid among themselves for this share first. Everyone bids for the rest." if en else "이 비율만큼은 가계끼리 먼저 입찰합니다. 남은 물건은 모두가 입찰합니다."
	return "How far a bid may move from yesterday's price in one day. A narrow band steadies prices but prolongs shortages." if en else "주문가가 어제 가격에서 하루에 움직일 수 있는 폭입니다. 좁으면 물가가 안정되지만 품귀가 오래갑니다."

func command(value: int) -> Dictionary:
	if kind=="allocation": return {"type":"setAllocationLaw","law":{"share":value}}
	return {"type":"setPriceBand","band":value}

func summary(value) -> String:
	if kind=="allocation": return ("Households first %d%%" if en else "가계 먼저 %d%%") % value
	return ("±%d%% a day" if en else "하루 ±%d%%") % value

func set_expanded(value: bool):
	form.visible = value
	header.set_pressed_no_signal(value)

func update_days(tick: int):
	if policy.has("pending"):
		pending.text = ("Pending · %s · %dd" if en else "심의 중  ·  %s  ·  %d일 남음") % [summary(policy.pending.to),maxi(0,policy.pending.endTick-tick)]

func draft() -> int:
	return int(slider.value)

func refresh(_value = null):
	var value := draft()
	value_label.text = summary(value)
	if kind=="priceBand": value_label.text += "   ·   ƒ100 → %d~%d" % [100-value,100+value]
	else:
		var first := mini(60,value)
		preview.text = ("100 offered, households want 60\nHouseholds first %d  ·  Open to all %d" if en else "공급 100개, 가계 필요 60개\n가계 먼저 %d개  ·  모두 입찰 %d개") % [first,100-first]
		var parts := PackedStringArray()
		for group in policy.classes:
			parts.append("%s %+.2f" % [tr(group.name),group.points*(value-policy.current)/50.0+0.0])
		impact.text = ("Approval change on enactment\n" if en else "시행 시 계층별 만족도 변화\n")+"   ".join(parts)
	submit.disabled = value==int(policy.current) or (policy.has("pending") and value==int(policy.pending.to))
