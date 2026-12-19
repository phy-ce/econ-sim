extends VBoxContainer

signal requested(region: int, good: String, scope: String)
signal table_opened(value: bool)
signal facility_selected(region_id: int, building_id: int)
const Art = preload("res://visuals.gd")
var facility_controls := HBoxContainer.new()
var producer_toggle := Button.new()
var consumer_toggle := Button.new()
var facilities := VBoxContainer.new()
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
	Art.hint(producer_toggle,"생산 건물","현재 생산 방식으로 이 상품을 만드는 건물을 최근 생산량순으로 봅니다.")
	Art.hint(consumer_toggle,"소비 건물","이 상품을 원료로 쓰는 건물을 예상 투입량순으로 봅니다. 가계 소비와 거래 주문은 제외됩니다.")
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
	facility_controls.visible = metric == 3 and data.has("producers")
	facilities.visible = facility_controls.visible and (producer_toggle.button_pressed or consumer_toggle.button_pressed)
	if not facility_controls.visible: return
	var consumers: Array = data.get("consumers",[])
	producer_toggle.text = "생산 %d곳" % data.producers.size()
	consumer_toggle.text = "소비 %d곳" % consumers.size()
	producer_toggle.disabled = data.producers.is_empty()
	consumer_toggle.disabled = consumers.is_empty()
	if producer_toggle.disabled: producer_toggle.set_pressed_no_signal(false)
	if consumer_toggle.disabled: consumer_toggle.set_pressed_no_signal(false)
	facilities.visible = producer_toggle.button_pressed or consumer_toggle.button_pressed
	if not facilities.visible:
		for link in facilities.get_children(): link.hide()
		return
	var inputs := consumer_toggle.button_pressed
	var entries: Array = consumers if inputs else data.producers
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
			link.text = "%s  ·  %s%.2f" % [item.name,"약 " if inputs else "",item.amount]
			var detail := "최근 생산량 %.2f" % item.amount
			if inputs:
				detail = "필요량 %.2f  ·  예상 투입량 %.2f\n가동 규모와 원료 충족률로 계산한 추정치입니다." % [item.capacity,item.amount]
			Art.hint(link,"%s #%d" % [item.name,item.id],detail+"\n누르면 해당 건물로 이동합니다.")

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
		caption.text = "첫 주간 집계 후 추이가 표시됩니다."
		return
	var point: Array = points[cursor]
	var day := int(point[0])
	caption.text = "%d년 %d월 %d일  ·  %s  ·  최근 %d주" % [1+floori(day/360.0),1+floori(day%360/30.0),1+day%30,format_value(point[metric]),points.size()]
	if scope != "local" and metric == 1: caption.text += "\n현재가 거래량 가중 · 추이 지역 단순 평균"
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
	var bounds := "최저 %s    최고 %s" % [format_value(low),format_value(high)]
	plot.draw_string(UI.FONT,Vector2(6,13),bounds,HORIZONTAL_ALIGNMENT_LEFT,area.x-12,11,ink)
