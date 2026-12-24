extends PanelContainer

signal action(args: Array)
signal research(id: String)
signal tier_changed
const UI = preload("res://time_controls.gd")
const Art = preload("res://visuals.gd")
const Trade = preload("res://trade_hint.gd")
var traits := Label.new()
var portrait := Art.picture("",58)
var back := Button.new()
var grip := preload("res://window_grip.gd").new()
var commodity := Art.picture("",35)
var facility_art := Art.picture("",42)
var balance := Art.meter(Art.MINT,Art.CORAL)
var demand := Label.new()
var invest_toggle := Button.new()
const LAWS := {"nobles":"귀족만","upper":"전문가까지","middle":"기술자까지","lower":"노동자·농부까지"}
var scroll := ScrollContainer.new()
var pending_scroll := {}
var last_closed := {}
var frame := VBoxContainer.new()
var header := VBoxContainer.new()
var body := VBoxContainer.new()
var title := Label.new()
var kingdom := Label.new()
var population := Label.new()
var levels := Label.new()
var resources := VBoxContainer.new()
var resource_rows := []
var neighbors := HFlowContainer.new()
var border_title := Label.new()
var route_caption := Label.new()
var borders := HFlowContainer.new()
var market := OptionButton.new()
var goods_search := preload("res://catalog_search.gd").new()
var build_search := preload("res://catalog_search.gd").new()
var scopes := HBoxContainer.new()
var scope := "local"
var price := Label.new()
var volume := Label.new()
var freight := Label.new()
var foreign := Label.new()
var domestic := VBoxContainer.new()
var building := OptionButton.new()
var tier_picker := preload("res://build_tier.gd").new()
var tier_info := Label.new()
var tier_type := ""
var cost := Label.new()
var forecast := Button.new()
var outlook := Label.new()
var forecast_chart := preload("res://operating_flow.gd").new()
var forecast_note := Label.new()
var forecast_key := []
var requirements := HFlowContainer.new()
var quantity := 1
var count_label := Label.new()
var less := Button.new()
var more := Button.new()
var jobs := VBoxContainer.new()
var law := OptionButton.new()
var build := Button.new()
var apply := Button.new()
var selected := 0
var state := {}
var region := {}
var locked := true
var law_signature := ""
var tab := 0
var tabs: Array[Button] = []
var compare := VBoxContainer.new()
var chart := preload("res://market_chart.gd").new()
var households := preload("res://population.gd").new()
var industry := preload("res://industry.gd").new()
var locations := []
var trade := false
var overview: Array[Control] = []

func _ready():
	hide()
	theme = UI.panel_theme(13)
	add_theme_stylebox_override("panel",Art.window_frame())
	add_child(frame)
	frame.add_theme_constant_override("separation",8)
	header.add_theme_constant_override("separation",8)
	frame.add_child(header)
	frame.add_child(scroll)
	# Match the integer offsets used by focus changes and navigation history.
	scroll.get_v_scroll_bar().step = 1.0
	scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	scroll.mouse_force_pass_scroll_events = false
	scroll.follow_focus = true
	scroll.add_child(body)
	body.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	body.add_theme_constant_override("separation",6)
	var close := Button.new()
	Art.window_button(close)
	close.pressed.connect(func(): action.emit(["pick",0]))
	var heading := HBoxContainer.new()
	header.add_child(heading)
	heading.add_child(portrait)
	var location := VBoxContainer.new()
	location.alignment = BoxContainer.ALIGNMENT_CENTER
	location.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	heading.add_child(location)
	location.add_child(kingdom)
	location.add_child(title)
	Art.window_button(back,false)
	back.pressed.connect(func(): action.emit(["navigate",false]))
	Art.hint(back,"이전 화면","이전에 살펴본 지역, 시장 또는 건물로 돌아갑니다. 시간과 명령은 되돌리지 않습니다.")
	heading.add_child(back)
	back.hide()
	heading.add_child(close)
	title.add_theme_font_size_override("font_size",22)
	title.clip_text = true
	title.resized.connect(fit_location_name)
	title.add_theme_color_override("font_color",UI.TEXT)
	traits.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	traits.add_theme_color_override("font_color",Art.GOLD)
	traits.add_theme_font_size_override("font_size",13)
	header.add_child(traits)
	var pages := HBoxContainer.new()
	header.add_child(pages)
	for caption in ["개요","시장","인구","산업"]:
		var b := Button.new()
		b.toggle_mode = true
		b.text = caption
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		b.custom_minimum_size.y = 29
		b.pressed.connect(set_tab.bind(tabs.size()))
		pages.add_child(b)
		tabs.append(b)
	var totals := HBoxContainer.new()
	body.add_child(totals)
	Art.stat(totals,"인구","population",population,"부양가족을 포함한 주민 수입니다. 인구 탭에서 직종별 소득과 생활수준을 봅니다.")
	Art.stat(totals,"건물 레벨","buildings",levels,"지역 내 모든 건물의 레벨 합계입니다. 산업 탭에서 개별 건물을 확인하세요.")
	overview.assign([totals])
	body.add_child(resources)
	overview.append(resources)
	resources.add_theme_constant_override("separation",3)
	for key in ["grain","b-mine","b-coal_mine","b-lumber"]:
		var line := HBoxContainer.new()
		resources.add_child(line)
		line.add_child(Art.picture(key,19))
		var caption := Label.new()
		caption.custom_minimum_size.x = 66
		line.add_child(caption)
		var main := Label.new()
		main.add_theme_color_override("font_color",Art.GOLD)
		main.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		main.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
		line.add_child(main)
		var extra := Label.new()
		extra.custom_minimum_size.x = 91
		extra.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
		extra.add_theme_color_override("font_color",Art.MINT)
		line.add_child(extra)
		resource_rows.append([caption,main,extra])
	body.add_child(households)
	body.add_child(industry)
	industry.changed.connect(func(cmd): action.emit(["order",JSON.stringify(cmd)]))
	industry.research.connect(research.emit)
	industry.report.market_requested.connect(open_market)
	households.market_requested.connect(open_market)
	households.facility_requested.connect(func(id,facility): action.emit(["building",id,facility,4]))
	households.reveal.connect(reveal_household)
	households.content_ready.connect(content_ready.bind(2))
	industry.content_ready.connect(content_ready.bind(3))
	industry.visit.connect(func(id,facility): action.emit(["building",id,facility]))
	industry.holders.household.connect(func(id,prof): action.emit(["household",id,prof]))
	body.add_child(scopes)
	for area in ["local","kingdom","world"]:
		var b := Button.new()
		b.text = {"local":"이 지역","kingdom":"자국","world":"세계"}[area]
		b.toggle_mode = true
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		b.custom_minimum_size.y = 28
		b.pressed.connect(change_scope.bind(area))
		scopes.add_child(b)
	body.add_child(goods_search)
	goods_search.picked.connect(select_match.bind(market))
	row(body,market,price)
	market.get_parent().add_child(commodity)
	market.get_parent().move_child(commodity,0)
	price.add_theme_font_size_override("font_size",17)
	price.add_theme_color_override("font_color",Art.GOLD)
	body.add_child(balance)
	var amounts_line := HBoxContainer.new()
	body.add_child(amounts_line)
	amounts_line.add_child(volume)
	amounts_line.add_child(demand)
	volume.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	volume.add_theme_color_override("font_color",Art.MINT)
	demand.add_theme_color_override("font_color",Art.CORAL)
	body.add_child(freight)
	freight.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	freight.add_theme_color_override("font_color",Color("9adcc5"))
	market.item_selected.connect(update_market)
	body.add_child(chart)
	chart.facility_selected.connect(func(id,facility): action.emit(["building",id,facility]))
	chart.table_opened.connect(func(_value): sync_comparison())
	chart.quotes.chosen.connect(func(id):
		for i in market.item_count:
			if market.get_item_metadata(i) == id:
				action.emit(["remember_detail"])
				market.select(i)
				chart.select_metric(1)
				update_market(i)
				scroll.scroll_vertical = 0
				break)
	body.add_child(compare)
	body.add_child(foreign)
	foreign.text = "타국 영토"
	Art.hint(foreign,"타국 영토","다른 왕국의 영토입니다.")
	body.add_child(domestic)
	domestic.add_theme_constant_override("separation",5)
	domestic.add_child(HSeparator.new())
	build.text = "건설"
	Art.primary(build)
	domestic.add_child(build_search)
	build_search.picked.connect(select_match.bind(building))
	row(domestic,building,build)
	building.get_parent().add_child(facility_art)
	building.get_parent().move_child(facility_art,0)
	domestic.add_child(tier_picker)
	domestic.add_child(tier_info)
	tier_info.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	tier_info.add_theme_color_override("font_color",Art.SOFT)
	tier_picker.item_selected.connect(func(_i):
		update_cost(building.selected)
		tier_changed.emit())
	var amounts := HBoxContainer.new()
	domestic.add_child(amounts)
	count_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	count_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	amounts.add_child(count_label)
	less.text = "−"
	more.text = "+"
	for b in [less,more]:
		b.custom_minimum_size = Vector2(38,28)
		amounts.add_child(b)
	less.pressed.connect(adjust_count.bind(-1))
	more.pressed.connect(adjust_count.bind(1))
	row(domestic,cost,forecast)
	cost.add_theme_color_override("font_color",Art.GOLD)
	forecast.text = "수익 전망"
	forecast.toggle_mode = true
	forecast.custom_minimum_size.y = 30
	forecast.toggled.connect(func(_value): request_forecast())
	outlook.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	domestic.add_child(outlook)
	domestic.add_child(forecast_chart)
	domestic.add_child(forecast_note)
	forecast_chart.hide()
	forecast_note.hide()
	forecast_note.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	forecast_note.add_theme_color_override("font_color",Art.SOFT)
	forecast_note.add_theme_font_size_override("font_size",12)
	domestic.add_child(requirements)
	cost.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	domestic.add_child(jobs)
	building.item_selected.connect(func(index):
		quantity = 1
		update_cost(index)
		tier_changed.emit())
	build.pressed.connect(func():
		if build.disabled: return
		order({"type":"build","typeId":building.get_selected_metadata(),"methodId":tier_picker.method_id(),"levels":quantity})
		quantity = 1
		update_cost(building.selected))
	domestic.add_child(HSeparator.new())
	domestic.add_child(invest_toggle)
	Art.badge(invest_toggle,"ev-seize")
	invest_toggle.toggle_mode = true
	invest_toggle.toggled.connect(func(value): law.get_parent().visible = value)
	apply.text = "적용"
	row(domestic,law,apply)
	law.get_parent().hide()
	law.item_selected.connect(update_apply)
	apply.pressed.connect(func(): order({"type":"setInvestLaw","law":law.get_selected_metadata()}))
	for picker in [market,building,law]:
		picker.fit_to_longest_item = false
		picker.clip_text = true
		picker.get_popup().max_size = Vector2i(320,330)
		picker.get_popup().add_theme_font_override("font",UI.FONT)
		picker.get_popup().add_theme_font_size_override("font_size",14)
	body.add_child(HSeparator.new())
	body.add_child(route_caption)
	body.add_child(neighbors)
	overview.append_array([body.get_child(-3),route_caption,neighbors])
	border_title.text = "접경 지역 · 직통 교역로 없음"
	body.add_child(border_title)
	body.add_child(borders)
	body.minimum_size_changed.connect(resize_panel,CONNECT_DEFERRED)
	header.minimum_size_changed.connect(resize_panel,CONNECT_DEFERRED)
	Art.hint(market,"상품 선택","선택한 상품의 가격과 수급을 표시합니다. 시장 탭에서 다른 지역과 비교할 수 있습니다.")
	Art.hint(price,"시장 가격","선택한 상품 한 단위의 현재 가격입니다. 자국·세계 가격은 거래량을 반영한 평균입니다.")
	Art.hint(balance,"공급과 수요","민트색은 판매 제안량, 주황색은 구매 주문량의 상대 비중입니다. 실제 거래량은 시장의 거래 탭에서 확인하세요.")
	Art.hint(building,"건물 선택","건물 이름이나 필요 기술을 검색하세요. 연구가 필요한 건물은 아래의 기술 버튼을 통해 연구 화면으로 이동합니다.")
	Art.hint(less,"수량 줄이기","발주할 수량을 한 레벨 줄입니다.")
	Art.hint(more,"수량 늘리기","발주할 수량을 한 레벨 늘립니다. 부지, 매장량, 공사 한도와 예치금에 따라 상한이 달라집니다.")
	Art.hint(forecast,"수익 전망","선택 수량과 선택한 시설 티어에 따른 예상치입니다. 실제 수익은 시장 가격, 원료와 고용에 따라 달라집니다.")
	Art.hint(invest_toggle,"투자법","투자할 수 있는 계층을 정합니다. 누르면 개정안 선택지가 펼쳐집니다.")
	grip.attach(self,"region")
	set_tab(0)

func set_tab(index: int):
	pending_scroll = {}
	tab = index
	if tab != 0: forecast.button_pressed = false
	goods_search.visible = tab == 1
	for i in tabs.size(): tabs[i].set_pressed_no_signal(i == tab)
	for node in overview: node.visible = tab == 0
	border_title.visible = tab == 0 and borders.get_child_count() > 0
	borders.visible = border_title.visible
	sync_comparison()
	scopes.visible = tab == 1
	chart.visible = tab == 1
	if tab != 1:
		scope = "local"
		chart.select_market(0,"")
	households.visible = tab == 2
	households.select_region(selected if tab == 2 else 0)
	industry.select_region(selected if tab == 3 else 0)
	market.get_parent().visible = tab < 2
	volume.get_parent().visible = tab < 2
	balance.visible = tab < 2
	freight.visible = trade and tab < 2
	scroll.scroll_vertical = 0
	render()

func reveal_household(detail: Control):
	await get_tree().process_frame
	await get_tree().process_frame
	if is_instance_valid(detail) and detail.is_visible_in_tree():
		scroll.ensure_control_visible(detail)

func open_market(id: String):
	if locked: return
	action.emit(["remember_detail"])
	select_match(id,market)
	chart.select_metric(1)
	set_tab(1)

func navigation_state() -> Dictionary:
	var view := {"tab":tab,"scroll":scroll.scroll_vertical}
	if market.selected >= 0: view.good = market.get_selected_metadata()
	match tab:
		1:
			view.merge({"scope":scope,"metric":chart.metric,"weeks":chart.weeks,"side":chart.sources.selected,
				"sort_by":chart.quotes.sort_by,"descending":chart.quotes.descending,
				"query":chart.query.text,"field":chart.sort_field.selected,"ascending":chart.direction.button_pressed,
				"producers":chart.producer_toggle.button_pressed,"consumers":chart.consumer_toggle.button_pressed})
		2:
			view.merge({"page":households.page,"expanded":households.expanded,"section":households.selected_section()})
		3:
			view.merge({"facility":industry.selected,"page":industry.page})
	return view

func restore_navigation(view: Dictionary):
	if not selected: return
	if view.has("good"): select_match(view.good,market)
	set_tab(view.tab)
	match tab:
		1:
			change_scope(view.scope)
			chart.select_period(view.weeks)
			chart.sources.selected = view.side
			chart.quotes.sort_by = view.sort_by
			chart.quotes.descending = view.descending
			chart.query.text = view.query
			chart.sort_field.select(view.field)
			chart.direction.set_pressed_no_signal(view.ascending)
			chart.producer_toggle.set_pressed_no_signal(view.producers)
			chart.consumer_toggle.set_pressed_no_signal(view.consumers)
			chart.select_metric(view.metric)
		2:
			households.change_page(view.page)
			households.expanded = view.expanded
			households.restore_section = view.section if view.expanded and view.page == 0 else -1
			households.render()
		3:
			industry.select_region(selected,view.facility)
			industry.page = view.page
	var loading := (tab == 1 and chart.data.is_empty()) or (tab == 2 and households.data.is_empty()) or (tab == 3 and industry.current.is_empty())
	if view.scroll > 0 and loading:
		pending_scroll = view
		return
	restore_scroll(view)

func content_ready(index: int):
	if pending_scroll.is_empty() or tab != index: return
	restore_scroll(pending_scroll)
	pending_scroll = {}

func restore_scroll(view: Dictionary):
	var region_id := selected
	await get_tree().process_frame
	await get_tree().process_frame
	if view.tab == 1 and (chart.metric != view.metric or scope != view.scope or chart.good != view.good): return
	if view.tab == 2 and (households.page != view.page or households.expanded != view.expanded or households.selected_section() != view.section): return
	if view.tab == 3 and (industry.page != view.page or industry.selected != view.facility): return
	if selected == region_id and tab == view.tab: scroll.scroll_vertical = view.scroll

func change_scope(key: String):
	scope = key
	update_market(market.selected)

func update_market_view(data: Dictionary):
	if tab != 1 or data.region != selected or data.scope != scope or data.good != market.get_selected_metadata(): return
	chart.update_view(data)
	if scope != "local": show_quote(data.trade)
	content_ready(1)

func show_quote(value: Dictionary):
	price.text = "ƒ%.2f" % value.price
	var text := tr("현재 시장가")
	if value.get("auction") != null:
		var result: Dictionary = value.auction
		text = tr("어제 ƒ%.2f → 오늘 평균 체결가 ƒ%.2f\n가계 먼저 입찰 %s  ·  가계 구매 합계 %s") % [result.reference,result.price,UI.number(result.reserved),UI.number(result.household)]
	Art.hint(price,price.text,text)
	volume.text = tr("공급 ") + UI.number(value.supply)
	demand.text = tr("수요 ") + UI.number(value.demand)
	if value.has("gate"): demand.text += " *"
	Art.hint(volume,"공급  ·  "+UI.full_number(value.supply),"최근 7일간 일평균 판매 제안량입니다. 미판매분도 포함합니다.")
	Art.hint(demand,"수요  ·  "+UI.full_number(value.demand),tr("최근 7일간 일평균 주문량입니다. 공급이 부족하면 전부 구매하지 못할 수 있습니다.")+preload("res://quotes.gd").demand_help(value))
	balance.value = 100.0*value.supply/maxf(0.00001,value.supply+value.demand)
	balance.modulate.a = 1.0 if value.supply+value.demand > 0 else 0.2

func sync_comparison():
	compare.visible = tab == 1 and scope != "local" and not chart.quotes.visible

func show_markets(good: String):
	for i in scopes.get_child_count():
		scopes.get_child(i).set_pressed_no_signal(scope == ["local","kingdom","world"][i])
	chart.select_market(selected,good,scope)
	sync_comparison()
	if scope == "local": return
	if compare.get_child_count() != state.regions.size():
		clear_rows(compare)
		for r in state.regions:
			var b := Button.new()
			Art.table_row(b)
			b.alignment = HORIZONTAL_ALIGNMENT_LEFT
			b.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			b.custom_minimum_size.y = 35
			b.add_theme_font_size_override("font_size",12)
			b.toggle_mode = true
			var id := int(r.id)
			b.pressed.connect(func():
				b.set_pressed_no_signal(selected == id)
				action.emit(["pick",id,true])
				change_scope("local"))
			compare.add_child(b)
	for i in state.regions.size():
		var r: Dictionary = state.regions[i]
		var value: Dictionary = r.market[good]
		var b: Button = compare.get_child(i)
		var region_key := Art.region_key(locations[int(r.id)-1])
		if b.icon != Art.icon(region_key): Art.badge(b,region_key,28)
		b.visible = scope == "world" or r.realm == state.realm
		if not b.visible: continue
		b.text = tr(locations[int(r.id)-1].name)
		Art.hint(b,locations[int(r.id)-1].name+"  ·  ƒ%.2f" % value.price,tr("공급 %s  ·  수요 %s\n누르면 이 지역의 시장을 엽니다.") % [UI.number(value.supply),UI.number(value.demand)])
		b.set_pressed_no_signal(int(r.id) == selected)
		Art.row_value(b,"ƒ"+UI.quantity(value.price,2))

func row(parent: Control, left: Control, right: Control):
	var line := HBoxContainer.new()
	parent.add_child(line)
	line.add_child(left)
	line.add_child(right)
	left.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	if right is Button:
		right.custom_minimum_size.x = maxf(right.custom_minimum_size.x,48)
	line.custom_minimum_size.y = 30

func resize_panel():
	if not visible: return
	var area := get_viewport_rect().size / scale
	var bottom := area.y - (116 if area.x <= 660 else 90)
	var available := maxf(120,bottom - 124)
	# On short landscape screens leave room to scroll the entire panel.
	var pinned := available >= 240
	var parent: VBoxContainer = frame if pinned else body
	if header.get_parent() != parent:
		header.reparent(parent,false)
		parent.move_child(header,0)
	var extra := header.get_combined_minimum_size().y + 8 if pinned else 0.0
	var height := minf(available,body.get_combined_minimum_size().y + extra + 30)
	# Anchor the tabs while the body grows down to the clock.
	var span := height
	if area.x >= 810:
		span = minf(available,Art.DESKTOP_WINDOW_HEIGHT)
		height = minf(span,height+5)
	elif tab == 3:
		height = minf(available,560)
		span = height
	size = Vector2(320 if area.x >= 1040 else minf(296,area.x - 76),height)
	grip.place(Vector2(10,bottom-span) * scale)

func set_locked(value: bool):
	locked = value
	for search in [goods_search,build_search]:
		search.input.editable = not locked
		if locked: search.reset()
	industry.set_locked(value)
	for picker in [market,building,tier_picker,law]:
		picker.disabled = locked
		if value: picker.get_popup().hide()
	if selected: render()

func order(cmd: Dictionary):
	if not locked and domestic.visible and selected:
		action.emit(["order",JSON.stringify(cmd)])

func clear_rows(container: Control):
	for child in container.get_children():
		container.remove_child(child)
		child.queue_free()

func select_region(id: int, cities: Array, density: float, in_trade: bool):
	var map_changed := not is_same(locations,cities)
	if map_changed:
		last_closed = {}
	elif selected and not id:
		last_closed = {"id":selected,"view":navigation_state()}
	locations = cities
	trade = in_trade
	freight.visible = trade and tab < 2 and scope == "local"
	if scale.x != density:
		scale = Vector2.ONE * density
	if selected == id and not map_changed:
		return
	pending_scroll = {}
	selected = id
	tier_type = ""
	forecast.button_pressed = false
	goods_search.reset()
	build_search.reset()
	quantity = 1
	if tab == 3: industry.select_region(id)
	visible = id != 0
	for picker in [market,building,law]: picker.get_popup().hide()
	if not id:
		set_tab(0)
		return
	refresh_location()
	scroll.scroll_vertical = 0
	render()
	if last_closed.get("id") == id: restore_navigation(last_closed.view)
	last_closed = {}
	resize_panel()

func fit_location_name():
	if title.size.x <= 0 or title.text.is_empty(): return
	var name_text := tr(title.text)
	var font := title.get_theme_font("font")
	var px := 22
	while px > 11 and font.get_string_size(name_text,HORIZONTAL_ALIGNMENT_LEFT,-1,px).x > title.size.x-3:
		px -= 1
	if title.get_theme_font_size("font_size") != px:
		title.add_theme_font_size_override("font_size",px)

func refresh_location():
	if not selected: return
	var city: Dictionary = locations[selected-1]
	title.text = city.name
	fit_location_name()
	portrait.texture = Art.icon(Art.region_key(city))
	kingdom.text = tr("%s 왕국") % tr(city.kingdom)
	kingdom.add_theme_color_override("font_color",preload("res://map_controls.gd").REALMS[int(city.realm)])
	clear_rows(neighbors)
	clear_rows(borders)
	var adjacent: Array = city.get("borders",city.neighbors)
	route_caption.text = "직통 교역로  ·  항구 적합지" if city.get("port") != null else "직통 교역로"
	for id_other in city.neighbors:
		add_destination(neighbors,int(id_other)," · 육로")
	for id_other in adjacent:
		if id_other not in city.neighbors: add_destination(borders,int(id_other),"")
	border_title.visible = tab == 0 and borders.get_child_count() > 0
	borders.visible = border_title.visible

func add_destination(container: Control, id: int, suffix: String):
	var b := Button.new()
	Art.badge(b,Art.region_key(locations[id-1]),25)
	b.text = tr(locations[id-1].name) + (tr(suffix) if not suffix.is_empty() else "")
	b.pressed.connect(action.emit.bind(["pick",id,true]))
	container.add_child(b)

func select_match(id: String, picker: OptionButton):
	if locked: return
	for i in picker.item_count:
		if picker.get_item_metadata(i) == id:
			picker.select(i)
			picker.item_selected.emit(i)
			return

func populate(picker: OptionButton, items: Array, initial: String):
	var previous = picker.get_selected_metadata() if picker.selected >= 0 else initial
	if picker.item_count == items.size():
		var same := true
		for i in items.size():
			if picker.get_item_metadata(i) != items[i].id or picker.get_item_text(i) != tr(items[i].name): same = false
		if same: return
	picker.clear()
	var entries := []
	for item in items:
		var terms: String = item.name + " " + tr(item.name)
		for tech in item.get("options",[]): terms += " " + tech.name + " " + tr(tech.name)
		entries.append({"id":item.id,"label":tr(item.name),"text":terms})
		picker.add_item(tr(item.name))
		picker.set_item_metadata(picker.item_count-1,item.id)
		if item.id == previous: picker.select(picker.item_count-1)
	if picker == building: build_search.configure("건물명·필요 기술 검색",entries)
	else: goods_search.configure("상품명 검색",entries)

func render():
	if not selected or state.is_empty(): return
	for entry in state.regions:
		if int(entry.id) == selected:
			region = entry
			break
	var tags := PackedStringArray()
	for t in region.get("traits",[]):
		tags.append("%s  +%d%%  ·  %s" % [t.nameEn if TranslationServer.get_locale()=="en" else t.name,t.percent,", ".join(t.targets.map(func(x): return tr(x)))])
	traits.text = "\n".join(tags)
	traits.visible = tab==0 and not tags.is_empty()
	population.text = UI.number(region.pop) + ("" if TranslationServer.get_locale() == "en" else " 명")
	resources.visible = tab==0 and region.has("unexplored")
	if resources.visible:
		var english := TranslationServer.get_locale()=="en"
		var forest: Array = resource_rows[3]
		forest[0].text = "Forest" if english else "산림"
		forest[1].text = ("Total %s" if english else "전체 %s칸") % UI.full_number(region.land.get("forest",0))
		forest[2].text = ("Free %s" if english else "여유 %s칸") % UI.full_number(region.get("freeForest",0))
		var fields: Array = resource_rows[0]
		fields[0].text = "Farmland" if english else "경작지"
		fields[1].text = ("Total %s" if english else "전체 %s칸") % UI.full_number(region.land.arable)
		fields[2].text = ("Free %s" if english else "여유 %s칸") % UI.full_number(region.freeFields)
		for i in 2:
			var ore: String = ["iron","coal"][i]
			var line: Array = resource_rows[i+1]
			line[0].text = ["Iron","Coal"][i] if english else ["철 매장량","석탄 매장량"][i]
			line[1].text = ("Known %s" if english else "발견 %s") % UI.full_number(region.deposits[ore])
			line[2].text = ("Unfound %s" if english else "미발견 %s") % UI.full_number(region.unexplored[ore])
	if region.has("land") and region.has("deposits"):
		var en := TranslationServer.get_locale()=="en"
		var summary := "Farmland %d · Forest %d · Plots %d\nKnown iron %d · Coal %d" if en else "농지 %d · 산림 %d · 부지 %d\n발견한 철 %d · 석탄 %d"
		Art.hint(title,tr(title.text),summary % [region.land.arable,region.land.forest,region.land.plot,region.deposits.iron,region.deposits.coal])
	Art.hint(population,tr("인구  ·  %s명") % UI.full_number(region.pop),"부양가족을 포함한 주민 수입니다. 인구 탭에서 직종별 소득과 생활수준을 봅니다.")
	levels.text = UI.number(region.levels)
	populate(market,state.goods,"grain")
	update_market(market.selected)
	domestic.visible = tab == 0 and region.realm == state.realm
	foreign.visible = tab == 0 and region.realm != state.realm
	if tab == 2: households.select_region(selected)
	if not domestic.visible: return
	populate(building,state.buildings,"farm")
	update_cost(building.selected)
	update_jobs()
	update_law()

func update_market(index: int):
	if index < 0: return
	commodity.texture = Art.icon(market.get_item_metadata(index))
	var g: Dictionary = region.market[market.get_item_metadata(index)]
	if tab == 1: show_markets(market.get_item_metadata(index))
	freight.visible = trade and tab < 2 and scope == "local"
	if tab == 1 and scope != "local":
		if chart.trade.is_empty():
			price.text = "…"
			volume.text = ""
			demand.text = ""
			balance.modulate.a = 0
		return
	show_quote(g)
	var incoming := 0.0
	var outgoing := 0.0
	var arrivals := PackedStringArray()
	var departures := PackedStringArray()
	for route in state.transit.values():
		var qty: float = route.goods.get(market.get_item_metadata(index),0.0)
		if qty <= 0: continue
		if route.to == selected:
			incoming += qty
			arrivals.append(tr("%s에서  %s") % [tr(locations[int(route.from)-1].name) if route.from else tr("에스테라양 시장"),Trade.amount(qty)])
		if route.from == selected:
			outgoing += qty
			departures.append(tr("%s행  %s") % [tr(locations[int(route.to)-1].name) if route.to else tr("에스테라양 시장"),Trade.amount(qty)])
	freight.text = tr("운송 중  ·  도착 예정 %s  /  발송 %s") % [Trade.amount(incoming),Trade.amount(outgoing)]
	var lines := PackedStringArray()
	if arrivals.size(): lines.append(tr("도착 예정")+"\n"+"\n".join(arrivals))
	if departures.size(): lines.append(tr("발송")+"\n"+"\n".join(departures))
	if lines.is_empty(): lines.append("이 지역을 오가는 화물이 없습니다.")
	Art.hint(freight,market.get_item_text(index)+"  ·  "+tr("운송 중"),"\n\n".join(lines))

func adjust_count(delta: int):
	quantity += delta
	update_cost(building.selected)

func update_cost(index: int):
	var item: Dictionary = state.buildings[index] if index >= 0 else {}
	var methods: Array = item.get("methods",[])
	var kind: String = item.get("id","")
	tier_picker.configure(methods,tier_picker.method_id() if kind == tier_type else "")
	tier_type = kind
	tier_info.visible = tier_picker.method_id() != ""
	var tier := 1
	if tier_info.visible:
		var method: Dictionary = methods[tier_picker.selected]
		tier = int(method.tier)
		tier_info.text = tr("%d명/레벨") % method.workers
		for product in method.products: tier_info.text += "  ·  "+tr(product)
	facility_art.texture = Art.icon(Art.tier_key("b-"+kind,tier))
	var options: Array = item.get("options",[])
	requirements.visible = not options.is_empty()
	if requirements.get_meta("options",[]) != options or requirements.get_meta("locale","") != TranslationServer.get_locale():
		requirements.set_meta("locale",TranslationServer.get_locale())
		clear_rows(requirements)
		requirements.set_meta("options",options)
		for tech in options:
			var link := Button.new()
			link.text = tr("%s 연구") % tr(tech.name)
			link.custom_minimum_size.y = 30
			link.pressed.connect(research.emit.bind(tech.id))
			requirements.add_child(link)
	for link in requirements.get_children(): link.disabled = locked
	var limit: Dictionary = item.get("capacity",{}).get(str(selected),{"max":0,"reason":"건설 불가"})
	quantity = clampi(quantity,1,maxi(1,int(limit.max)))
	count_label.text = tr("%d / %d 레벨") % [quantity,limit.max] if limit.max > 0 else "건설 불가"
	less.disabled = locked or quantity <= 1
	more.disabled = locked or quantity >= limit.max
	build.disabled = locked or limit.max < 1 or tier_picker.method_id().is_empty()
	Art.hint(build,item.get("name","건설"),cost_reason(item,limit))
	var capacity := capacity_hint(item,limit)
	Art.hint(count_label,tr(item.get("name","건설"))+tr("  ·  발주 한도"),capacity)
	Art.hint(more,tr("수량 늘리기"),tr("발주할 수량을 한 레벨 늘립니다.\n")+capacity)
	if cost.has_meta("hint"): cost.remove_meta("hint")
	forecast.disabled = build.disabled
	if limit.max < 1: forecast.button_pressed = false
	request_forecast()
	if limit.max < 1:
		cost.text = limit.reason if options.is_empty() else ("다음 중 한 기술을 연구하세요." if options.size()>1 else "건설에 필요한 기술")
		return
	cost.text = tr("공사비 ƒ") + UI.number(item.cost*quantity) if item.cost != null else "공사비 산정 대기"
	if item.escrow > 0: cost.text += tr("\n착공 시 별도 예치 ƒ") + UI.number(item.escrow*quantity)
	var estimate := tr("공사비를 산정하고 있습니다.")
	if item.cost != null:
		estimate = tr("공사비 ƒ%s  ·  %d레벨") % [UI.full_number(item.cost*quantity),quantity]
		if item.escrow > 0: estimate += tr("\n별도 예치 ƒ")+UI.full_number(item.escrow*quantity)
		estimate += tr("\n레벨당 ƒ%s입니다. 실제 비용은 건설점과 임금, 원료 가격에 따라 달라집니다.") % UI.full_number(item.cost)
	Art.hint(cost,tr("예상 공사비"),estimate)

func capacity_hint(item: Dictionary, limit: Dictionary) -> String:
	if item.get("options",[]): return cost_reason(item,limit)
	var lines := PackedStringArray()
	if limit.max > 0:
		lines.append(tr("선택 %d레벨  ·  최대 %d레벨") % [quantity,limit.max])
		if limit.get("binding",""): lines.append(tr("제한 요인  ·  ")+tr(limit.binding))
	else:
		lines.append(tr(limit.reason))
	if item.get("escrow",0) > 0:
		lines.append(tr("레벨당 예치금 ƒ")+UI.full_number(item.escrow))
	var elsewhere := PackedStringArray()
	for city in locations:
		if int(city.id) == selected: continue
		var other = item.get("capacity",{}).get(str(int(city.id)))
		if other:
			var note: String = tr("%d레벨") % other.max if other.max > 0 else tr(other.reason)
			elsewhere.append("%s  ·  %s" % [tr(city.name),note])
	if elsewhere.size(): lines.append(tr("\n다른 지역에서 발주할 경우\n")+"\n".join(elsewhere))
	return "\n".join(lines)

func cost_reason(item: Dictionary, limit: Dictionary) -> String:
	if limit.max < 1:
		var options: Array = item.get("options",[])
		if options: return tr("필요 연구  ·  ") + tr(" 또는 ").join(options.map(func(t): return tr(t.name)))
		return tr(limit.reason)
	return tr("%d레벨을 바로 발주합니다. 진행 중인 공사는 왕실 공사 탭에서 관리하세요.") % quantity

func request_forecast():
	outlook.visible = forecast.button_pressed
	var key := [selected,building.get_selected_metadata(),quantity,tier_picker.method_id()] if outlook.visible else []
	if key == forecast_key: return
	forecast_key = key
	forecast_chart.hide()
	forecast_note.hide()
	outlook.add_theme_color_override("font_color",Art.SOFT)
	outlook.text = "계산 중…"
	action.emit(["forecast_request"] + (key if key else [0,"",0,""]))

func update_forecast(data: Dictionary):
	if forecast_key != [int(data.region),data.type,int(data.levels),data.get("methodId","")]: return
	if data.result == null:
		forecast_chart.hide()
		forecast_note.hide()
		outlook.text = "상품 생산 건물만 수익을 추정합니다."
		return
	var f: Dictionary = data.result
	var days := tr("%s일") % UI.number(f.payback) if f.payback != null else tr("산정 불가")
	outlook.text = tr("일 이익 ƒ%s  ·  회수 %s") % [UI.number(f.profit),days]
	outlook.add_theme_color_override("font_color",Art.MINT if f.profit >= 0 else Art.CORAL)
	forecast_chart.show()
	forecast_chart.update(f.revenue,f.inputs,f.wages)
	forecast_note.show()
	forecast_note.text = tr("%s %d레벨  ·  주요 상품 가격 %+.1f%%") % [tr(f.method),quantity,f.priceChange*100]
	if f.has("fill"):
		var en := TranslationServer.get_locale() == "en"
		forecast_note.text += ("\nUtilization %d%% · Inputs %s" if en else "\n가동률 %d%% · 원료 충족 %s") % [roundi(100*f.utilization),UI.percent(100*f.fill)]
		if f.get("bottleneck"):
			forecast_note.text += (" · Shortage: " if en else " · 부족 원료 ") + tr(f.bottleneck)
		if f.revenue == 0 and f.fill > 0:
			forecast_note.text += "\nNo projected sales demand." if en else "\n예상 판매 수요가 없습니다."
		Art.hint(forecast_note,"Input estimate" if en else "원료 충족 추정","Assumes proportional sharing with existing orders. Bids and trade can change actual supply." if en else "기존 주문과 새 주문이 공급을 비례 배분한다고 가정합니다. 실제 배분은 입찰과 교역에 따라 달라집니다.")

func update_jobs():
	var ids := []
	for job in region.jobs: ids.append(job.id)
	if jobs.get_meta("ids",[]) != ids:
		clear_rows(jobs)
		jobs.set_meta("ids",ids)
		for job in region.jobs:
			var pause := Button.new()
			pause.pressed.connect(toggle_job.bind(job.id))
			row(jobs,Label.new(),pause)
	for i in ids.size():
		var line := jobs.get_child(i)
		var job: Dictionary = region.jobs[i]
		line.get_child(0).text = (tr("철거")+" " if job.get("demolition") else (tr("승급")+" " if job.get("upgrade") else ""))+"%s %d%%" % ["T%d " % int(job.get("tier",1))+tr(job.name),floori(job.progress*100)]
		line.get_child(1).text = "재개" if job.paused else "중지"
		line.get_child(1).disabled = locked

func toggle_job(id: int):
	for job in region.jobs:
		if job.id == id:
			order({"type":"pauseConstruction","constructionId":id,"paused":not job.paused})
			return

func update_law():
	var policy: Dictionary = state.invest
	var target: String = policy.pending.to if policy.has("pending") else policy.current
	invest_toggle.text = tr("투자법")+"  ·  " + tr(LAWS[policy.current])
	if policy.has("pending"): invest_toggle.text += " → " + tr(LAWS[target])
	var signature := JSON.stringify([target,policy.options,TranslationServer.get_locale()])
	if signature != law_signature:
		law_signature = signature
		law.clear()
		for option in policy.options:
			law.add_item(tr(LAWS[option.id]) + ("" if option.eligible else " ("+tr("잠김")+")"))
			var index := law.item_count-1
			law.set_item_metadata(index,option.id)
			law.set_item_disabled(index,not option.eligible)
			if option.id == target: law.select(index)
	update_apply(law.selected)

func update_apply(index: int):
	var policy: Dictionary = state.invest
	var target: String = policy.pending.to if policy.has("pending") else policy.current
	apply.text = "취소" if policy.has("pending") and law.get_selected_metadata() == policy.current else "적용"
	apply.disabled = locked or index < 0 or law.is_item_disabled(index) or law.get_item_metadata(index) == target
