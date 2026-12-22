extends VBoxContainer

signal toggled
signal requested(command: Dictionary)
const Art = preload("res://visuals.gd")
const MODES := ["auction","quota","priority"]
var header := Button.new()
var form := VBoxContainer.new()
var mode := OptionButton.new()
var reserve := HSlider.new()
var spread := HSlider.new()
var reserve_label := Label.new()
var spread_label := Label.new()
var impact := Label.new()
var submit := Button.new()
var pending := Label.new()
var policy := {}
var days := 0
var en := false

func configure(values: Dictionary, duration: int, expanded: bool):
	policy = values
	days = duration
	en = TranslationServer.get_locale()=="en"
	add_child(header)
	header.toggle_mode = true
	header.alignment = HORIZONTAL_ALIGNMENT_LEFT
	header.custom_minimum_size.y = 36
	Art.badge(header,"grain",28)
	header.pressed.connect(func(): toggled.emit())
	header.text = ("Distribution" if en else "생필품 배분법")+"  ·  "+summary(policy.current)
	add_child(pending)
	pending.visible = policy.has("pending")
	pending.add_theme_color_override("font_color",Art.GOLD)
	add_child(form)
	form.add_child(mode)
	for title in (["Highest bids","Partial household reserve","Households first"] if en else ["상위 입찰 우선","가계 일부 우선 배분","가계 전량 우선 배분"]):
		mode.add_item(title)
	var initial: Dictionary = policy.pending.to if policy.has("pending") else policy.current
	mode.select(MODES.find(initial.mode))
	for slider in [reserve,spread]:
		form.add_child(reserve_label if slider==reserve else spread_label)
		slider.min_value = 1 if slider==reserve else 0
		slider.max_value = 99 if slider==reserve else 50
		slider.step = 1
		slider.scrollable = false
		slider.custom_minimum_size.y = 22
		form.add_child(slider)
	reserve.value = initial.share if initial.mode=="quota" else 50
	spread.value = initial.spread
	var explanation := Label.new()
	explanation.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	explanation.add_theme_font_size_override("font_size",13)
	explanation.text = "Reserve for household living needs. Remaining goods go to the highest bids. All winners pay the lowest accepted price." if en else "현재 생활수준에 필요한 가계 소비에 먼저 배분합니다. 남은 물량은 입찰가순으로 배분하며 모두 마지막 낙찰가를 냅니다."
	form.add_child(explanation)
	form.add_child(impact)
	impact.add_theme_font_size_override("font_size",13)
	impact.add_theme_color_override("font_color",Art.MINT)
	impact.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	var actions := HBoxContainer.new()
	form.add_child(actions)
	actions.add_child(submit)
	submit.size_flags_horizontal = SIZE_EXPAND_FILL
	submit.text = ("Propose · %d days" if en else "개정안 제출 · 심의 %d일") % days
	submit.pressed.connect(func(): requested.emit({"type":"setAllocationLaw","law":draft()}))
	if policy.has("pending"):
		var cancel := Button.new()
		cancel.text = "Withdraw" if en else "철회"
		cancel.pressed.connect(func(): requested.emit({"type":"setAllocationLaw","law":policy.current}))
		actions.add_child(cancel)
	mode.item_selected.connect(refresh)
	reserve.value_changed.connect(refresh)
	spread.value_changed.connect(refresh)
	set_expanded(expanded)
	refresh()

func summary(law: Dictionary) -> String:
	return ("Reserve %d%%  ·  ±%d%%" if en else "가계 %d%%  ·  ±%d%%") % [law.share,law.spread]

func set_expanded(value: bool):
	form.visible = value
	header.set_pressed_no_signal(value)

func update_days(tick: int):
	if policy.has("pending"):
		pending.text = ("Pending · %s · %dd" if en else "심의 중  ·  %s  ·  %d일 남음") % [summary(policy.pending.to),maxi(0,policy.pending.endTick-tick)]

func draft() -> Dictionary:
	return {"mode":MODES[mode.selected],"share":[0,int(reserve.value),100][mode.selected],"spread":int(spread.value)}

func refresh(_value = null):
	var law := draft()
	reserve.visible = mode.selected==1
	reserve_label.text = ("Household reserve  %d%%" if en else "가계 우선 배분율  %d%%") % law.share
	spread_label.text = ("Price band  ±%d%%   ·   ƒ100 → %d–%d" if en else "낙찰가 범위  ±%d%%   ·   ƒ100 → %d~%d") % [law.spread,100-law.spread,100+law.spread]
	var parts := PackedStringArray()
	for group in policy.classes:
		var delta: float = group.points*(law.share-policy.current.share)/50.0
		parts.append("%s %+.2f" % [tr(group.name),delta])
	impact.text = ("Approval change on enactment\n" if en else "시행 시 계층별 만족도 변화\n")+"   ".join(parts)
	submit.disabled = summary(law)==summary(policy.current) or (policy.has("pending") and summary(law)==summary(policy.pending.to))
