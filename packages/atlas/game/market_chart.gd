extends VBoxContainer

signal requested(region: int, good: String, scope: String)
signal table_opened(value: bool)
signal facility_selected(region_id: int, building_id: int)
const Art = preload("res://visuals.gd")
const Language = preload("res://language.gd")
var facility_controls := HBoxContainer.new()
var producer_toggle := Button.new()
var consumer_toggle := Button.new()
var facilities := VBoxContainer.new()
var filters := HBoxContainer.new()
var query := LineEdit.new()
var sort_field := OptionButton.new()
var direction := Button.new()
var no_results := Label.new()
const SORTS := {"amount":"수량","level":"레벨","utilization":"가동률","profit":"손익","title":"이름","owner":"소유주"}
var scope := "local"
const UI = preload("res://time_controls.gd")
var region := 0
var good := ""
var points := []
var data := {}
var trade := {}
var transactions := VBoxContainer.new()
var amounts: Array[Label] = []
var meters := [Art.meter(Art.MINT),Art.meter(Art.GOLD)]
var metric := 1
var cursor := -1
var buttons: Array[Button] = []
var plot := Control.new()
var periods := HBoxContainer.new()
var weeks := 30
var caption := Label.new()
var quotes := preload("res://quotes.gd").new()
var sources := preload("res://market_sources.gd").new()

func _ready():
	var line := HBoxContainer.new()
	add_child(line)
	for title in ["가격","재고","출처","거래","시세"]:
		var b := Button.new()
		b.toggle_mode = true
		b.text = title
		b.custom_minimum_size.y = 28
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		b.pressed.connect(select_metric.bind(buttons.size()+1))
		buttons.append(b)
		line.add_child(b)
	add_child(periods)
	for count in [12,30,104,260]:
		var period := Button.new()
		period.text = "%d주" % count
		period.toggle_mode = true
		period.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		period.custom_minimum_size.y = 28
		period.set_meta("weeks",count)
		period.pressed.connect(select_period.bind(count))
		periods.add_child(period)
	select_period(weeks)
	plot.custom_minimum_size.y = 78
	plot.draw.connect(draw_plot)
	plot.gui_input.connect(point_at)
	plot.mouse_exited.connect(func():
		cursor = -1
		refresh())
	add_child(plot)
	caption.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	add_child(caption)
	add_child(transactions)
	var labels := ["오늘 거래량","이동평균","생산자 재고","상인 판매분","오늘 발송"]
	var hints := [
		"오늘 실제로 팔린 수량입니다. 아래 이동평균과 같은 눈금으로 비교합니다.",
		"최근 거래량에 더 큰 가중치를 두는 지수 이동평균입니다.",
		"생산자가 보유하고 있는 이 상품의 재고입니다.",
		"상인이 판매에 내놓은 물량입니다. 도착 후 팔리지 않아 다시 내놓은 물량도 포함합니다.",
		"오늘 새로 출발한 물량입니다. 교역 지도에서는 현재 운송 중인 물량을 확인할 수 있습니다."]
	for i in labels.size():
		var row := HBoxContainer.new()
		transactions.add_child(row)
		var title := Label.new()
		title.text = labels[i]
		title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		row.add_child(title)
		var value := Label.new()
		row.add_child(value)
		amounts.append(value)
		Art.hint(row,labels[i],hints[i])
		if i < meters.size():
			transactions.add_child(meters[i])
			Art.hint(meters[i],labels[i],hints[i])
	add_child(facility_controls)
	for toggle in [producer_toggle,consumer_toggle]:
		toggle.toggle_mode = true
		toggle.custom_minimum_size.y = 32
		toggle.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		toggle.toggled.connect(switch_facilities.bind(toggle))
		facility_controls.add_child(toggle)
	Art.hint(producer_toggle,"생산 건물","현재 시설 티어에서 이 상품을 만드는 건물을 최근 생산량순으로 봅니다.")
	Art.hint(consumer_toggle,"소비 건물","이 상품을 원료로 쓰는 건물을 예상 투입량순으로 봅니다. 가계 소비와 거래 주문은 제외됩니다.")
	add_child(filters)
	filters.add_child(query)
	query.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	query.placeholder_text = tr("건물·지역·소유주")
	query.clear_button_enabled = true
	query.text_changed.connect(func(_value): refresh_facilities())
	filters.add_child(sort_field)
	sort_field.get_popup().add_theme_font_override("font",UI.FONT)
	for key in SORTS:
		sort_field.add_item(SORTS[key])
		sort_field.set_item_metadata(sort_field.item_count-1,key)
	sort_field.item_selected.connect(func(_index): refresh_facilities())
	filters.add_child(direction)
	direction.toggle_mode = true
	direction.custom_minimum_size = Vector2(32,30)
	direction.toggled.connect(func(_on): refresh_facilities())
	Art.hint(query,tr("관련 건물 검색"),tr("지역, 건물명, 번호 또는 국가·저택·금융가 등 소유주로 검색합니다."))
	Art.hint(sort_field,tr("정렬 기준"),tr("손익은 일 이익의 이동평균입니다. 소비 건물 수량은 예상 투입량입니다."))
	add_child(no_results)
	no_results.text = "검색 결과가 없습니다."
	add_child(facilities)
	add_child(sources)
	add_child(quotes)
	select_metric(1)

func select_period(count: int):
	weeks = count
	for b in periods.get_children(): b.set_pressed_no_signal(b.get_meta("weeks") == weeks)
	points = data.get("points",[]).slice(-weeks)
	cursor = -1
	refresh()

func select_metric(index: int):
	metric = index
	quotes.visible = metric == 5
	caption.visible = metric not in [3,4,5]
	table_opened.emit(metric == 5)
	for i in buttons.size(): buttons[i].set_pressed_no_signal(i+1 == metric)
	refresh()

func select_market(id: int, key: String, area := "local"):
	if region == id and good == key and area == scope: return
	scope = area
	region = id
	good = key
	points = []
	data = {}
	trade = {}
	cursor = -1
	refresh()
	requested.emit(id,key,scope)

func update_view(values: Dictionary):
	if int(values.region) != region or values.good != good or values.get("scope","local") != scope: return
	data = values
	trade = values.get("trade",{})
	points = data.points.slice(-weeks)
	cursor = mini(cursor,points.size()-1)
	refresh()

func point_at(event: InputEvent):
	if points.is_empty(): return
	if event is InputEventMouseMotion or event is InputEventMouseButton:
		var fraction := clampf((event.position.x-6)/maxf(1,plot.size.x-12),0,1)
		cursor = roundi(fraction*(points.size()-1))
		refresh()

func format_value(value: float) -> String:
	return "ƒ%.2f" % value if metric == 1 else UI.number(value)

func switch_facilities(enabled: bool, toggle: Button):
	if enabled:
		var other := consumer_toggle if toggle == producer_toggle else producer_toggle
		other.set_pressed_no_signal(false)
	refresh()

func visit_facility(link: Button):
	var item: Dictionary = link.get_meta("facility")
	facility_selected.emit(int(item.region),int(item.id))

func refresh_facilities():
	no_results.hide()
	facility_controls.visible = metric == 3 and data.has("producers")
	facilities.visible = facility_controls.visible and (producer_toggle.button_pressed or consumer_toggle.button_pressed)
	if not facility_controls.visible:
		filters.hide()
		return
	var consumers: Array = data.get("consumers",[])
	producer_toggle.text = tr("생산 %d곳") % data.producers.size()
	consumer_toggle.text = tr("소비 %d곳") % consumers.size()
	producer_toggle.disabled = data.producers.is_empty()
	consumer_toggle.disabled = consumers.is_empty()
	if producer_toggle.disabled: producer_toggle.set_pressed_no_signal(false)
	if consumer_toggle.disabled: consumer_toggle.set_pressed_no_signal(false)
	facilities.visible = producer_toggle.button_pressed or consumer_toggle.button_pressed
	if not facilities.visible:
		filters.hide()
		for link in facilities.get_children(): link.hide()
		return
	var inputs := consumer_toggle.button_pressed
	filters.show()
	var key: String = sort_field.get_selected_metadata()
	var ascending := direction.button_pressed
	direction.text = "↑" if ascending else "↓"
	Art.hint(direction,tr("오름차순") if ascending else tr("내림차순"),tr("누르면 정렬 방향을 바꿉니다."))
	var all: Array = consumers if inputs else data.producers
	var needle := query.text.strip_edges()
	var entries := all.filter(func(item):
		if needle.is_empty(): return true
		var owner: String = item.get("owner","")
		return ("%s #%d %s %s %s" % [item.name,item.id,owner,Language.compound(item.name,true),Language.compound(owner,true)]).containsn(needle))
	entries.sort_custom(func(a,b):
		var left = a.get(key,0)
		var right = b.get(key,0)
		if key in ["title","owner"]:
			left = Language.compound(str(left))
			right = Language.compound(str(right))
		if left == right: return a.id < b.id
		return left < right if ascending else left > right)
	no_results.visible = entries.is_empty()
	while facilities.get_child_count() < entries.size():
		var link := Button.new()
		link.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		link.custom_minimum_size.y = 36
		link.pressed.connect(visit_facility.bind(link))
		facilities.add_child(link)
	for i in facilities.get_child_count():
		var link: Button = facilities.get_child(i)
		link.visible = i < entries.size()
		if link.visible:
			var item: Dictionary = entries[i]
			link.set_meta("facility",item)
			Art.badge(link,"b-"+item.get("type",""),28)
			var value := "%s%.2f" % [tr("약 ") if inputs else "",item.amount]
			if absf(item.amount) >= 1000: value = (tr("약 ") if inputs else "")+UI.number(item.amount)
			match key:
				"level": value = tr("%d레벨") % item.level
				"utilization": value = UI.percent(100*item.utilization)
				"profit": value = "ƒ"+UI.number(item.profit)
				"owner": value = Language.compound(item.owner)
			link.text = "%s  ·  %s" % [Language.compound(item.name),value]
			var detail := tr("최근 생산량 %.2f") % item.amount
			if inputs:
				detail = tr("필요량 %.2f  ·  예상 투입량 %.2f\n가동 규모와 원료 충족률로 계산한 추정치입니다.") % [item.capacity,item.amount]
			if item.has("owner"):
				detail += tr("\n%s  ·  %d레벨  ·  가동률 %s\n일평균 손익 ƒ%s") % [Language.compound(item.owner),item.level,UI.percent(100*item.utilization),UI.full_number(item.profit)]
			Art.hint(link,"%s #%d" % [Language.compound(item.name),item.id],detail+tr("\n누르면 해당 건물로 이동합니다."))

func refresh():
	transactions.visible = metric == 4 and trade.has("sold")
	refresh_facilities()
	sources.visible = metric == 3 and not facilities.visible and data.has("supply")
	periods.visible = metric <= 2 and data.get("points",[]).size() > 12
	plot.visible = metric <= 2 and points.size() > 1
	if metric == 5:
		quotes.update_view(data.get("quotes",[]),good)
		return
	if metric == 3:
		caption.text = ""
		if sources.visible:
			sources.update_view(data.supply,data.demand)
		return
	if metric == 4:
		if transactions.visible:
			var values := [trade.sold,trade.volume,trade.inventory,trade.inbound,trade.outbound]
			var peak := maxf(trade.sold,trade.volume)
			for i in amounts.size():
				amounts[i].text = preload("res://trade_hint.gd").amount(values[i])
				if i < meters.size():
					meters[i].value = 100.0*values[i]/peak if peak > 0 else 0.0
		return
	if points.is_empty():
		caption.text = tr("첫 주간 집계 후 추이가 표시됩니다.")
		return
	var point: Array = points[cursor]
	var day := int(point[0])
	caption.text = tr("%d년 %d월 %d일  ·  %s  ·  최근 %d주") % [1+floori(day/360.0),1+floori(day%360/30.0),1+day%30,format_value(point[metric]),points.size()]
	if scope != "local" and metric == 1: caption.text += tr("\n현재가 거래량 가중 · 추이 지역 단순 평균")
	plot.queue_redraw()

func draw_plot():
	if metric > 2 or points.is_empty(): return
	var values := PackedFloat64Array()
	for point in points: values.append(point[metric])
	var low := values[0]
	var high := low
	for value in values:
		low = minf(low,value)
		high = maxf(high,value)
	var area := plot.size
	var ink := Color("9adcc5") if metric == 2 else UI.GOLD
	plot.draw_rect(Rect2(Vector2.ZERO,area),Color("10222d"))
	var line := PackedVector2Array()
	for i in values.size():
		var x := float(i)/maxi(1,values.size()-1)
		var y := 0.5 if low == high else inverse_lerp(high,low,values[i])
		line.append(Vector2(6+x*(area.x-12),20+y*(area.y-26)))
	if line.size()>1: plot.draw_polyline(line,ink,2,true)
	plot.draw_circle(line[cursor],4,ink)
	var bounds := tr("최저 %s    최고 %s") % [format_value(low),format_value(high)]
	plot.draw_string(UI.FONT,Vector2(6,13),bounds,HORIZONTAL_ALIGNMENT_LEFT,area.x-12,11,ink)
