extends VBoxContainer

signal market_requested(id: String)
signal facility_requested(region: int, id: int)
var portfolio := VBoxContainer.new()
var section := 0
const UI = preload("res://time_controls.gd")
const Art = preload("res://visuals.gd")
const SOURCES := {"wages":"임금","dividends":"배당","rent":"지대","sales":"판매","welfare":"복지","other":"기타"}
const EXPLANATIONS := {
	"wages":"일한 대가로 받은 급여입니다.","dividends":"보유한 지분에 따라 받은 이익 분배금입니다.",
	"rent":"토지를 빌려주고 받은 돈입니다.","sales":"상품을 팔아 받은 돈입니다.",
	"welfare":"왕실에서 받은 생활 지원금입니다.","other":"다른 소득 항목에 속하지 않는 수입입니다."}
var sources := preload("res://share_ring.gd").new()
var breakdown := Label.new()
var current_source := ""
var population := Label.new()
var ledger := Label.new()
var period := Label.new()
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
	for title in ["하루 수지","소비 상품","지분"]:
		var b := Button.new()
		b.text = title
		b.toggle_mode = true
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		b.custom_minimum_size.y = 29
		b.pressed.connect(select.bind(tabs.get_child_count()))
		tabs.add_child(b)
	add_child(cash)
	cash.add_child(period)
	period.add_theme_color_override("font_color",Art.SOFT)
	period.add_theme_font_size_override("font_size",12)
	var totals := HBoxContainer.new()
	cash.add_child(totals)
	income = Art.stat(totals,"세후 소득","coin")
	costs = Art.stat(totals,"직종 지출","private-purse")
	cash.add_child(ledger)
	ledger.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	sources.palette = {"wages":Art.MINT,"dividends":Art.GOLD,"rent":Color("bca3ed"),"sales":Color("89c0f5"),"welfare":Color("b2da70"),"other":Art.CORAL}
	sources.caption = "세전 소득"
	sources.selected.connect(func(id):
		current_source = "" if current_source == id else id
		show_source())
	cash.add_child(sources)
	breakdown.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	cash.add_child(breakdown)
	add_child(consumed)
	consumed.add_child(heading)
	heading.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	heading.add_theme_font_size_override("font_size",12)
	consumed.add_child(items)
	add_child(portfolio)
	Art.hint(tabs.get_child(2),"보유 지분","이 지역의 같은 직종 주민이 가진 저택과 금융가 지분을 합산합니다.")
	select(0)

func select(index: int):
	section = index
	cash.visible = index == 0
	consumed.visible = index == 1
	portfolio.visible = index == 2
	for i in 3: tabs.get_child(i).set_pressed_no_signal(i == index)

func show_portfolio(assets: Array):
	assets = assets.filter(func(item): return item.share > 0 and item.units > 0)
	tabs.get_child(2).visible = not assets.is_empty()
	if assets.is_empty() and section == 2: select(0)
	while portfolio.get_child_count() < assets.size():
		var b := Button.new()
		b.custom_minimum_size.y = 40
		b.alignment = HORIZONTAL_ALIGNMENT_LEFT
		b.pressed.connect(func(): facility_requested.emit(b.get_meta("region"),b.get_meta("facility")))
		portfolio.add_child(b)
	for i in portfolio.get_child_count():
		var b: Button = portfolio.get_child(i)
		b.visible = i < assets.size()
		if not b.visible: continue
		var item: Dictionary = assets[i]
		b.set_meta("region",int(item.region))
		b.set_meta("facility",int(item.id))
		Art.badge(b,"b-"+item.type,26)
		var title: String = tr(item.name) + (tr(" 저택") if item.type == "manor" else tr(" 금융가"))
		b.text = title+"  "+UI.percent(item.share*100)
		var details := tr("보유 %.3f좌") % item.units
		if item.get("nav") != null: details += tr("\n좌당 ƒ%.3f  ·  평가액 ƒ%s") % [item.nav,UI.full_number(item.units*item.nav)]
		Art.hint(b,title,details+tr("\n누르면 이 시설의 전체 지분 구성을 봅니다."))

func show_source():
	breakdown.visible = false
	sources.active = current_source
	sources.queue_redraw()
	for item in sources.entries:
		if item.id == current_source:
			breakdown.text = "%s  ·  %s\n%s" % [item.name,item.value,item.explanation]
			breakdown.show()
			return
	current_source = ""

func update_view(h: Dictionary, share: float):
	show_portfolio(h.get("portfolio",[]))
	population.text = tr("비중 %s  ·  식량 %.0f%%  ·  수요 충족 %.0f%%") % [UI.percent(share),h.food*100,h.fulfillment*100]
	var daily: Dictionary = h.get("daily",h)
	var divisor := 1.0 if h.has("daily") else float(h.size)
	var net := float(daily.cash)/divisor
	var spent := float(daily.spend)/divisor
	period.text = tr("1인당  ·  최근 %d일 일평균  ·  저축은 현재액") % int(daily.get("days",1))
	income.text = "ƒ%.2f" % net
	costs.text = "ƒ%.2f" % spent
	Art.hint(income,tr("세후 소득  ·  ƒ")+"%.4f" % net,period.text)
	Art.hint(costs,tr("직종 지출  ·  ƒ")+"%.4f" % spent,period.text)
	ledger.text = tr("수지 ƒ%s  ·  저축 ƒ%s") % ["%.2f" % (net-spent),"%.2f" % (float(h.savings)/h.size)]
	var description := ledger.text
	var components := []
	var gross := 0.0
	if daily.sources == null:
		ledger.text += tr("\n소득 출처 기록 없음")
	else:
		var tax: float = daily.sources.get("tax",0)/divisor
		for source in SOURCES:
			var amount: float = daily.sources.get(source,0)/divisor
			if amount <= 0: continue
			gross += amount
			components.append({"id":source,"name":tr(SOURCES[source]),"size":amount,
				"value":"ƒ%.4f" % amount,"explanation":tr(EXPLANATIONS[source])})
			description += "\n%s  ƒ%s" % [tr(SOURCES[source]),"%.4f" % amount]
		if tax > 0: ledger.text += "\n"+tr("납세 ƒ")+"%.2f" % tax
		description += tr("\n납세 ƒ")+"%.4f" % tax+tr("  ·  세후 소득에 이미 반영했습니다.")
	Art.hint(ledger,period.text,description)
	sources.total_text = "ƒ%.2f" % gross if daily.sources != null else "—"
	sources.summary = description
	sources.update_view(components,current_source)
	show_source()
	var goods: Array = h.consumed if h.get("consumed") != null else []
	heading.text = tr("1인당 하루 소비량  ·  현물 포함")
	if goods.is_empty(): heading.text = tr("오늘 소비한 상품 없음") if h.get("consumed") != null else tr("소비량 기록 없음")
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
			button.text = "%s  %s" % [tr(good.name),UI.quantity(float(good.qty)/h.size,4)]
