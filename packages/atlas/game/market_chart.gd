extends VBoxContainer

signal requested(region: int, good: String, scope: String)
signal table_opened(value: bool)
signal producer_selected(region_id: int, building_id: int)
var producer_toggle := Button.new()
var producers := VBoxContainer.new()
var scope := "local"
const UI = preload("res://time_controls.gd")
var region := 0
var good := ""
var points := []
var data := {}
var trade := {}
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
	add_child(sources)
	producer_toggle.toggle_mode = true
	producer_toggle.custom_minimum_size.y = 32
	producer_toggle.toggled.connect(func(_value): refresh())
	add_child(producer_toggle)
	add_child(producers)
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
	caption.visible = metric not in [3,5]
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

func visit_producer(index: int):
	var item: Dictionary = data.producers[index]
	producer_selected.emit(int(item.region),int(item.id))

func refresh_producers():
	producer_toggle.visible = metric == 3 and data.has("producers")
	producers.visible = producer_toggle.visible and producer_toggle.button_pressed
	if not producer_toggle.visible: return
	producer_toggle.text = "생산 건물 %d곳  ·  최근 생산량" % data.producers.size()
	producer_toggle.disabled = data.producers.is_empty()
	if not producers.visible: return
	while producers.get_child_count() < data.producers.size():
		var link := Button.new()
		link.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		link.custom_minimum_size.y = 36
		link.pressed.connect(visit_producer.bind(producers.get_child_count()))
		producers.add_child(link)
	for i in producers.get_child_count():
		var link: Button = producers.get_child(i)
		link.visible = i < data.producers.size()
		if link.visible:
			var item: Dictionary = data.producers[i]
			link.text = "%s #%d  ·  %.2f" % [item.name,item.id,item.amount]

func refresh():
	refresh_producers()
	sources.visible = metric == 3 and data.has("supply")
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
		caption.text = ""
		if trade.has("sold"):
			caption.text = "오늘 거래량 %s  ·  평균 %s\n생산자 재고 %s\n상인 판매 물량 %s (재판매 포함)\n오늘 발송 %s" % [UI.number(trade.sold),UI.number(trade.volume),UI.number(trade.inventory),UI.number(trade.inbound),UI.number(trade.outbound)]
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
