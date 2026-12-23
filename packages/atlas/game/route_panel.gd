extends PanelContainer

signal direction_changed
const SOURCE := Color("ff918b")
const DESTINATION := Color("7fc5ff")

const Trade = preload("res://trade_hint.gd")
const Art = preload("res://visuals.gd")
const UI = preload("res://time_controls.gd")
var index := -1
var title := RichTextLabel.new()
var directions := []
var total := Label.new()
var scroll := ScrollContainer.new()
var rows := VBoxContainer.new()
var last := []
var selected_good := ""
var origin := 0
var comparison := VBoxContainer.new()
var heading := Button.new()
var grid := GridContainer.new()
var difference := Label.new()
var current_state := {}
var endpoints := []
var market_focus := 1
var names := []
var density_now := 1.0

func _ready():
	hide()
	theme = UI.panel_theme(14)
	mouse_force_pass_scroll_events = false
	var frame := Art.box(Color("102128f9"),14,9)
	frame.set_border_width_all(1)
	frame.border_color = UI.GOLD
	add_theme_stylebox_override("panel",frame)
	var stack := VBoxContainer.new()
	stack.add_theme_constant_override("separation",9)
	add_child(stack)
	var head := HBoxContainer.new()
	stack.add_child(head)
	title.size_flags_horizontal = SIZE_EXPAND_FILL
	title.custom_minimum_size.x = 284
	title.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	title.bbcode_enabled = true
	title.fit_content = true
	title.scroll_active = false
	title.add_theme_font_size_override("normal_font_size",16)
	head.add_child(title)
	var close := Button.new()
	close.text = "×"
	close.custom_minimum_size = Vector2(30,30)
	close.focus_mode = FOCUS_NONE
	close.pressed.connect(dismiss)
	head.add_child(close)
	stack.add_child(total)
	stack.add_child(comparison)
	comparison.hide()
	comparison.add_child(heading)
	heading.pressed.connect(select_good.bind("",0))
	grid.columns = 3
	grid.add_theme_constant_override("h_separation",8)
	comparison.add_child(grid)
	for i in 21:
		var cell := Label.new()
		cell.add_theme_font_size_override("font_size",13)
		if i%3:
			cell.size_flags_horizontal = SIZE_EXPAND_FILL
			cell.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
			cell.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
			cell.add_theme_color_override("font_color",SOURCE if i%3 == 1 else DESTINATION)
		grid.add_child(cell)
	difference.add_theme_font_size_override("font_size",13)
	comparison.add_child(difference)
	stack.add_child(scroll)
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	scroll.mouse_force_pass_scroll_events = false
	rows.size_flags_horizontal = SIZE_EXPAND_FILL
	rows.add_theme_constant_override("separation",7)
	scroll.add_child(rows)

func dismiss():
	market_focus = 1
	index = -1
	selected_good = ""
	current_state = {}
	comparison.hide()
	last.clear()
	hide()

func place(density: float):
	density_now = density
	scale = Vector2.ONE*density
	var view := get_viewport_rect().size/density
	position = Vector2(16,96)*density
	var extra := comparison.get_combined_minimum_size().y+9 if comparison.visible else 0.0
	var height := minf(440,maxf(70,view.y-270-extra))
	scroll.custom_minimum_size.y = minf(height,rows.get_combined_minimum_size().y+4)
	size = Vector2(352,0)

func select_good(id: String, direction: int):
	selected_good = id
	if not id.is_empty(): origin = direction
	sync_colors()
	refresh_comparison()
	place(density_now)
	place.call_deferred(density_now)

func sync_colors():
	title.text = "[color=#%s]%s[/color] ↔ [color=#%s]%s[/color]" % [SOURCE.to_html(false),names[origin],DESTINATION.to_html(false),names[1-origin]]
	for i in directions.size():
		for label in directions[i].get_children():
			label.add_theme_color_override("font_color",DESTINATION if i==origin else SOURCE)
	direction_changed.emit()

func refresh_comparison():
	comparison.hide()
	if selected_good.is_empty(): return
	var en := TranslationServer.get_locale() == "en"
	var markets := []
	for side in [origin,1-origin]:
		var id: int = endpoints[side]
		if id<=0:
			var exchange: Dictionary = current_state.get("eastOcean" if id<0 else "ocean",{})
			if not exchange.has(selected_good): return
			markets.append(exchange[selected_good])
			continue
		var regions: Array = current_state.get("regions",[])
		if id > regions.size() or not regions[id-1].market.has(selected_good): return
		markets.append(regions[id-1].market[selected_good])
	var qty: float = last[2][origin].get("goods",{}).get(selected_good,0)
	heading.text = Trade.name_for(selected_good,current_state)+("  ·  In transit %s    ×" if en else "  ·  운송 중 %s    ×") % UI.quantity(qty,2)
	if endpoints[1]<=0 and endpoints[0]>0:
		var sent: float = last[2][0].get("goods",{}).get(selected_good,0)
		var received: float = last[2][1].get("goods",{}).get(selected_good,0)
		heading.text = Trade.name_for(selected_good,current_state)+(" · Out %s / In %s  ×" if en else " · 출고 %s / 입고 %s  ×") % [UI.quantity(sent),UI.quantity(received)]
	Art.badge(heading,selected_good)
	var labels := ["From → To","Price","Demand","Supply","Demand − supply","Sold","Stock"] if en else ["출발 → 도착","가격","수요","공급","수요 − 공급","판매량","재고"]
	var fields := ["price","demand","supply","balance","sold","inventory"]
	for i in labels.size():
		grid.get_child(i*3).text = labels[i]
		for col in 2:
			var cell: Label = grid.get_child(i*3+col+1)
			if i == 0:
				cell.text = names[origin if col == 0 else 1-origin]
				Art.hint(cell,cell.text,labels[0])
			elif i == 4:
				var delta := snappedf(markets[col].demand-markets[col].supply,0.01)
				cell.text = (("+" if delta>0 else "") + UI.quantity(delta,2)) if delta else "0"
				Art.hint(cell,labels[i],"7-day average. Positive means shortage, negative means surplus." if en else "최근 7일 평균입니다. 양수는 수요 초과, 음수는 공급 초과입니다.")
			else:
				var value: float = markets[col][fields[i-1]]
				cell.text = "ƒ%.2f" % value if i == 1 else UI.quantity(value,2)
				if i==6:
					var ocean: bool = endpoints[origin if col==0 else 1-origin]<=0
					Art.hint(cell,labels[i],("Unsold listings in this market." if en else "이 시장에 연결된 항구가 해양 시장에 내놓고 아직 팔지 못한 물량입니다.") if ocean else ("Incoming and unsold trade goods." if en else "도착 예정 물량과 도착 후 팔리지 않은 무역회사 화물의 합계입니다."))
	var gap: float = markets[1].price-markets[0].price
	difference.text = ("Price gap  ƒ%+.2f  ·  before fees" if en else "도착지 가격 차  ƒ%+.2f  ·  운임·관세 차감 전") % gap
	comparison.show()

func row(name_text: String, value: String, tint: Color, icon := ""):
	var line := HBoxContainer.new()
	rows.add_child(line)
	if icon != "": line.add_child(Art.picture(icon,24))
	var label := Label.new()
	label.text = name_text
	label.size_flags_horizontal = SIZE_EXPAND_FILL
	label.add_theme_color_override("font_color",tint)
	line.add_child(label)
	var count := Label.new()
	count.text = value
	count.add_theme_color_override("font_color",tint)
	line.add_child(count)

func render(data: Dictionary, state: Dictionary, density: float):
	if index < 0: return
	var route: Dictionary = data.routes[index]
	var flows := Trade.cargo(route,state)
	var en := TranslationServer.get_locale() == "en"
	var exchange: Dictionary = state.get("eastOcean" if route.b<0 else "ocean",{}) if route.b<=0 else {}
	var key := [index,en,flows,exchange,state.get("ocean",{}) if route.a==0 else {},market_focus]
	current_state = state
	if last == key:
		refresh_comparison()
		return
	if last.is_empty() or last[0] != index or last.back()!=market_focus:
		scroll.scroll_vertical = 0
		selected_good = ""
		origin = 0 if flows[0].get("quantity",0)>=flows[1].get("quantity",0) else 1
		if market_focus<=0: origin = -market_focus
	last = key
	endpoints = [int(route.a),int(route.b)]
	names = [Trade.endpoint(endpoints[0],data.cities,state),Trade.endpoint(endpoints[1],data.cities,state)]
	refresh_comparison()
	directions.clear()
	total.text = Trade.kind_label(route)+("  ·  In transit  " if en else "  ·  운송 중  ") + Trade.amount(Trade.volume(flows))
	if state.get("countries",false): total.text = ("National · mean price · " if en else "나라별 · 지역 평균가 · ")+Trade.amount(Trade.volume(flows))
	if endpoints[1]<=0 and endpoints[0]>0:
		total.text = ("Port · Out %s / In %s" if en else "항구  ·  출고 %s  /  입고 %s") % [UI.quantity(flows[0].get("quantity",0)),UI.quantity(flows[1].get("quantity",0))]
	Art.hint(total,total.text,"Both directions combined. Delivered goods awaiting resale are excluded." if en else "양방향 운송량의 합계입니다. 도착 후 재판매 중인 물량은 제외합니다.")
	for child in rows.get_children():
		rows.remove_child(child)
		child.queue_free()
	for direction in 2:
		var flow: Dictionary = flows[direction]
		var goods: Dictionary = flow.get("goods",{})
		var ids := goods.keys()
		ids.sort_custom(func(a,b): return goods[a] > goods[b])
		rows.add_child(HSeparator.new())
		row(("→ %s" if en else "→ %s행") % names[1-direction],Trade.amount(flow.get("quantity",0)),Art.MINT if direction == 0 else Art.GOLD)
		directions.append(rows.get_child(-1))
		if ids.is_empty(): row("No cargo in transit" if en else "운송 중인 화물 없음","",Art.SOFT)
		for id in ids:
			var button := Button.new()
			Art.badge(button,id)
			button.text = "%s    %s    ›" % [Trade.name_for(id,state),Trade.amount(goods[id])]
			button.alignment = HORIZONTAL_ALIGNMENT_LEFT
			button.custom_minimum_size.y = 34
			button.pressed.connect(select_good.bind(id,direction))
			rows.add_child(button)
	if endpoints[1]<=0:
		rows.add_child(HSeparator.new())
		if market_focus<=0:
			exchange = state.ocean if market_focus==0 else state.eastOcean
			row(names[-market_focus],"Price · Demand · Supply" if en else "시장가 · 수요 · 공급",Art.GOLD)
		else:
			row(("West → East" if en else "서해양 → 동해양") if route.a==0 else names[1],"Price" if en else "시장가",Art.GOLD)
		for id in exchange:
			var product := Button.new()
			Art.badge(product,id)
			product.alignment = HORIZONTAL_ALIGNMENT_LEFT
			product.text = "%s    ƒ%.2f   ›" % [Trade.name_for(id,state),exchange[id].price]
			if route.a==0: product.text = "%s    ƒ%.2f  →  ƒ%.2f   ›" % [Trade.name_for(id,state),state.ocean[id].price,exchange[id].price]
			if market_focus<=0:
				var quote: Dictionary = exchange[id]
				product.text = "%s   ƒ%.2f   %s   %s  ›" % [Trade.name_for(id,state),quote.price,UI.quantity(quote.demand),UI.quantity(quote.supply)]
			product.pressed.connect(select_good.bind(id,maxi(0,-market_focus)))
			rows.add_child(product)
	show()
	sync_colors()
	place(density)
	place.call_deferred(density)
