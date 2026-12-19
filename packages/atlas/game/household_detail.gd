extends VBoxContainer

signal market_requested(id: String)
const UI = preload("res://time_controls.gd")
const Art = preload("res://visuals.gd")
const SOURCES := {"wages":"임금","dividends":"배당","rent":"지대","sales":"판매","welfare":"복지","other":"기타","tax":"납세"}
var population := Label.new()
var ledger := Label.new()
var consumed := VBoxContainer.new()
var heading := Label.new()
var items := VBoxContainer.new()
var tabs := HBoxContainer.new()
var cash := VBoxContainer.new()
var income: Label
var costs: Label

func _ready():
	add_child(population)
	population.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	population.add_theme_font_size_override("font_size",12)
	add_child(tabs)
	for title in ["하루 수지","소비 상품"]:
		var b := Button.new()
		b.text = title
		b.toggle_mode = true
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		b.custom_minimum_size.y = 29
		b.pressed.connect(select.bind(tabs.get_child_count()))
		tabs.add_child(b)
	add_child(cash)
	var totals := HBoxContainer.new()
	cash.add_child(totals)
	income = Art.stat(totals,"직종 소득","coin")
	costs = Art.stat(totals,"직종 지출","private-purse")
	cash.add_child(ledger)
	ledger.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	add_child(consumed)
	consumed.add_child(heading)
	heading.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	heading.add_theme_font_size_override("font_size",12)
	consumed.add_child(items)
	select(0)

func select(index: int):
	cash.visible = index == 0
	consumed.visible = index == 1
	for i in 2: tabs.get_child(i).set_pressed_no_signal(i == index)

func update_view(h: Dictionary, share: float):
	population.text = "비중 %.1f%%  ·  식량 %.0f%%  ·  수요 충족 %.0f%%" % [share,h.food*100,h.fulfillment*100]
	income.text = "ƒ" + UI.number(h.cash)
	costs.text = "ƒ" + UI.number(h.spend)
	ledger.text = "수지 ƒ%s  ·  저축 ƒ%s" % [UI.number(h.cash-h.spend),UI.number(h.savings)]
	if h.sources == null:
		ledger.text += "\n소득 출처 기록 없음"
	else:
		for source in SOURCES:
			var amount: float = h.sources.get(source,0)
			if amount: ledger.text += "\n%s  ƒ%s" % [SOURCES[source],UI.number(amount)]
	var goods: Array = h.consumed if h.get("consumed") != null else []
	heading.text = "하루 소비량  ·  현물 포함\n직종 합계 / 1인당"
	if goods.is_empty(): heading.text = "오늘 소비한 상품 없음" if h.get("consumed") != null else "소비량 기록 없음"
	while items.get_child_count() < goods.size():
		var b := Button.new()
		b.custom_minimum_size.y = 36
		b.alignment = HORIZONTAL_ALIGNMENT_LEFT
		b.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		b.pressed.connect(func(): market_requested.emit(b.get_meta("id")))
		items.add_child(b)
	for i in items.get_child_count():
		var button: Button = items.get_child(i)
		button.visible = i < goods.size()
		if button.visible:
			var good: Dictionary = goods[i]
			button.set_meta("id",good.id)
			Art.badge(button,good.id,28)
			button.text = "%s  %.2f / %.4f" % [good.name,good.qty,float(good.qty)/h.size]
