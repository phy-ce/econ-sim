extends SceneTree

const Clock = preload("res://time_controls.gd")
const PanelUI = preload("res://region_panel.gd")
const Art = preload("res://visuals.gd")
var failures := 0
var sent := []

func check(ok: bool, message: String):
	if not ok:
		push_error(message)
		failures += 1

func _initialize():
	run.call_deferred()

func check_map_numbers():
	var panel := preload("res://map_options.gd").new()
	root.add_child(panel)
	var grain := {"demand":1200000,"supply":12345}
	var state := {"goods":[{"id":"grain","name":"곡물"}],"realm":1,
		"regions":[{"id":1,"realm":1,"market":{"grain":grain}}],
		"buildings":[{"id":"farm","name":"농장","methods":[{"tier":1,"id":"manual","name":"맨손","workers":100,"products":["곡물"],"requires":null},{"tier":2,"id":"tools","name":"도구","workers":80,"products":["곡물"],"requires":null},{"tier":3,"id":"machines","name":"기계","workers":40,"products":["곡물"],"requires":"증기기관"}],"products":["grain"],"capacity":{"1":{"max":1}},"cost":148436}]}
	var ground := ShaderMaterial.new()
	ground.shader = preload("res://terrain_land.gdshader")
	panel.sync(3,false,state,1,1.0,ground,false)
	check(panel.info.text=="수요 1.2M   공급 12.3k   차이 +1.2M","supply map compact quantities")
	var order: Button = panel.offer.get_child(0)
	check(order.text.contains("ƒ148.4k") and order.get_meta("hint")[1].contains("148,436"),"compact map cost with full tooltip")
	var map_orders := []
	panel.build.connect(func(id,method): map_orders.append([id,method]))
	panel.offer.get_child(1).select(1)
	order.pressed.emit()
	check(map_orders == [["farm","tools"]],"map orders the chosen tier")
	grain.demand = 0.5
	panel.sync(3,false,state,1,1.0,ground,false)
	check(panel.info.text.contains("0.5") and panel.info.text.ends_with("-12.3k"),"fractional demand and surplus")
	panel.free()

func run():
	var regions := {}
	for kind in ["산맥","고원","평원","삼림","강변","해안"]:
		var key := Art.region_key({"id":14,"terrain":{"type":kind}})
		check(Art.icon(key)!=null and key.begins_with("terrain-"),"Missing terrain "+kind)
		check(key==Art.region_key({"id":1,"terrain":{"type":kind}}),"Terrain depends on ID")
		regions[Art.icon(key)] = true
	check(regions.size()==6,"Terrain types must have distinct icons")
	for pair in [["b-tailor","b-textile"],["b-cabinet","b-furniture"],["b-harbor","sea_transport"],["b-railway","b-steam-rail"]]:
		check(Art.icon(pair[0])!=null and Art.icon(pair[1])!=null and Art.icon(pair[0])!=Art.icon(pair[1]),"Shared facility art "+pair[0])
	check(Art.tier_key("b-railway",1)=="b-railway" and Art.tier_key("b-railway",2)=="b-steam-rail","Relay and steam tiers")
	# The CI runner and local desktop may have different OS locales.
	preload("res://language.gd").select("ko")
	check_map_numbers()
	var trade = preload("res://trade_hint.gd")
	var line := Curve2D.new()
	line.add_point(Vector2.ZERO)
	line.add_point(Vector2(100,0))
	check(trade.nearest([line],Vector2(50,5),10)==0 and trade.nearest([line],Vector2(50,12),10)==-1,"trade proximity")
	var towns := [{"name":"동"},{"name":"서"}]
	var road := {"a":1,"b":2}
	check(trade.describe(road,towns,{})[1].contains("없습니다"),"empty route")
	var cargo := {"goods":[{"id":"grain","name":"곡물"}],"transit":{
		"1:2":{"quantity":17,"goods":{"a":1,"b":2,"c":3,"grain":11}},
		"2:1":{"quantity":0.2,"goods":{"grain":0.2}}}}
	var tip: String = trade.describe(road,towns,cargo)[1]
	var volume: float = trade.volume(trade.cargo(road,cargo))
	check(is_equal_approx(volume,17.2) and trade.width(volume,1)>trade.width(0,1) and trade.width(volume,4)>trade.width(volume,1),"route width tracks both directions and zoom")
	check(tip.contains("서행  ·  17\n곡물 11") and tip.contains("외 1종") and tip.contains("동행  ·  <1"),"both trade directions and top goods")
	var controller: Script = load("res://atlas.gd")
	check(controller != null and controller.can_instantiate(),"map controller compiles")
	var clock := Clock.new()
	root.add_child(clock)
	clock.place(Rect2(0,0,276,54))
	clock.place_line(clock.calendar,Rect2(0,0,176,24))
	clock.place_line(clock.treasury,Rect2(0,24,176,20))
	check(clock.set_calendar(29,23) == "1년 1월 30일 23시","month end")
	check(clock.set_calendar(30,0) == "1년 2월 1일 00시","month start")
	check(clock.set_calendar(359,23) == "1년 12월 30일 23시","year end")
	check(clock.set_calendar(360,0) == "2년 1월 1일 00시","year start")
	check(clock.set_treasury("왕실",-123456.5) == "왕실  ·  ƒ-123.5k" and clock.treasury.get_meta("hint")[0].contains("-123,456"),"currency")
	check(Clock.number(999)=="999" and Clock.number(1000)=="1.0k" and Clock.number(68643)=="68.6k","thousands")
	check(Clock.number(-0.35)=="-0.35" and Clock.number(-0.002)==">-0.01" and Clock.number(0.003)=="<0.01","preserve small gains and losses")
	var long_row := Button.new()
	long_row.theme = Clock.panel_theme(13)
	long_row.text = "아주 긴 지역 이름과 넓은 산업 단지의 공공 시설"
	root.add_child(long_row)
	Art.row_value(long_row,"ƒ"+Clock.quantity(-1200000000,2))
	check(long_row.get_node("Metric").text=="ƒ-1.2B" and long_row.get_theme_stylebox("hover").content_margin_right >= 76 and long_row.autowrap_mode != TextServer.AUTOWRAP_OFF,"long labels reserve room for signed values")
	long_row.free()
	check(Clock.number(999950)=="1.0M" and Clock.number(11104629)=="11.1M" and Clock.number(-1200000000)=="-1.2B" and Clock.number(1e12)=="1.0T","large units")
	check(Clock.FONT.has_char("왕".unicode_at(0)) and ThemeDB.fallback_font.has_char(402),"font coverage")
	clock.requested.connect(func(rate): sent.append(rate))
	clock.choose(4)
	check(sent.is_empty(),"locked time controls")
	clock.set_locked(false)
	clock.choose(-1)
	check(sent == [-1],"step once")
	sent.clear()
	clock.shortcut(KEY_3)
	check(sent.pop_back() == 3,"third speed")
	clock.set_rate(3)
	clock.shortcut(KEY_SPACE)
	check(sent.pop_back() == 0,"keyboard pause")
	clock.set_rate(0)
	clock.shortcut(KEY_SPACE)
	check(sent.pop_back() == 3,"resume last speed")

	var hud := preload("res://map_controls.gd").new()
	root.add_child(hud)
	var workspace := preload("res://management.gd").new()
	root.add_child(workspace)
	hud.install_shortcuts(workspace)
	check(workspace.tabs.research.get_theme_stylebox("focus").border_width_left == 2,"clear keyboard focus on panel tabs")
	workspace.show()
	check(hud.keep_rail_compact,"shortcut labels stay clear of open management panels")
	workspace.hide()
	check(not hud.keep_rail_compact,"restore shortcut expansion on close")
	var key_strip := preload("res://map_legend.gd").new()
	root.add_child(key_strip)
	key_strip.size = Vector2(1920,1080)
	for rect in [Rect2(9,240,280,760),Rect2(999,240,847,760)]:
		var window := Control.new()
		key_strip.add_child(window)
		window.position = rect.position
		window.size = rect.size
		key_strip.watch_window(window)
	check(key_strip.legend_x(320) >= 289 and key_strip.legend_x(320)+320 < 999 and key_strip.legend_x(720)<0,"legend fits between both panels or yields")
	key_strip.queue_free()
	var desktop_layout: Dictionary = hud.layout(Vector2(1920,1080),1920,clock)
	var panes: Array[Rect2] = [Rect2(9,240,280,480),Rect2(1493,240,354,720)]
	var aren := Rect2(1423,632,86,32)
	var marker := Vector2(1466,614)
	var fitted := hud.fit_city_label(aren,marker,panes,1915)
	check(fitted.end.x < panes[1].position.x and fitted.end.x >= marker.x,"budget clears Aren label")
	check(hud.fit_city_label(Rect2(259,500,90,32),Vector2(304,482),panes,1915).position.x > panes[0].end.x,"region clears label")
	check(hud.fit_city_label(aren,marker,[],1915)==aren,"restore original label after close")
	check(is_equal_approx(hud.density,0.875) and desktop_layout.quick_news[2]==36.75,"compact desktop shortcuts")
	check(desktop_layout.mode0[3]==35 and desktop_layout.controls[2]==241.5,"compact tabs and time controls")
	hud.sync_shortcuts("budget",1920)
	check(hud.shortcuts.budget.visible and hud.shortcuts.budget.button_pressed,"desktop keeps selected shortcut")
	hud.update_unread(128)
	check(hud.unread_badge.visible and hud.unread_badge.text == "99+","news overflow badge")
	hud.update_unread(0)
	check(not hud.unread_badge.visible,"clear badge")
	workspace.queue_free()
	hud.action.connect(func(args): sent.append(args))
	hud.open_saves({"monthly":false,"slots":[{"tick":30,"seed":42},null,{"error":true}]})
	check(hud.saves.get_item_text(0).contains("2월 1일"),"manual save date")
	check(hud.saves.is_item_disabled(1) and hud.saves.is_item_disabled(2),"missing and broken save slots disabled")
	hud.saves.id_pressed.emit(3)
	check(sent.pop_back() == ["monthly",true],"enable monthly saves")
	hud.saves.id_pressed.emit(0)
	check(sent.pop_back() == ["load_slot","manual"],"manual slot")
	hud.saves.hide()
	hud.set_language("en")
	check(clock.set_calendar(360,0) == "Y2 M1 D1  00:00","English year start")
	check(trade.describe(road,towns,{})[1].contains("No cargo in transit."),"English empty route")
	check(trade.describe(road,towns,cargo)[1].contains("+1 more"),"English trade summary")
	var route_panel := preload("res://route_panel.gd").new()
	root.add_child(route_panel)
	route_panel.index = 0
	var route_sample := {"cities":[{"name":"West"},{"name":"East"}],"routes":[road]}
	route_panel.render(route_sample,cargo,1)
	check(route_panel.title.get_parsed_text() == "West ↔ East" and route_panel.total.text.contains("In transit") and route_panel.rows.get_child_count()==9,"English route details include minor goods in both directions")
	var market_a := {"price":3.0,"demand":5,"supply":20,"sold":4,"inventory":1}
	var market_b := {"price":4.0,"demand":8,"supply":7,"sold":6,"inventory":9}
	cargo.regions = [{"market":{"grain":market_a}},{"market":{"grain":market_b}}]
	route_panel.render(route_sample,cargo,1)
	route_panel.rows.get_child(2).pressed.emit()
	check(route_panel.comparison.visible and route_panel.grid.get_child(4).text=="ƒ3.00" and route_panel.grid.get_child(8).text=="8.00","click cargo to compare price and demand")
	market_b.price = 6.0
	check(route_panel.grid.get_child(13).text=="-15.00" and route_panel.grid.get_child(14).text=="+1.00","signed demand less supply")
	route_panel.render(route_sample,cargo,1)
	check(route_panel.grid.get_child(5).text=="ƒ6.00","live quote with unchanged cargo")
	route_panel.rows.get_child(8).pressed.emit()
	check(route_panel.grid.get_child(1).text=="East" and route_panel.difference.text.contains("-3.00"),"reverse direction")
	route_panel.render(route_sample,{"regions":cargo.regions},1)
	check(route_panel.comparison.visible and route_panel.heading.text.contains("0.00"),"tracking after delivery")
	route_panel.heading.pressed.emit()
	check(not route_panel.comparison.visible,"collapse product comparison")
	check(route_panel.total.text.ends_with("0") and route_panel.rows.get_child_count()==6,"delivered cargo disappears while route stays open")
	route_panel.dismiss()
	check(not route_panel.visible and route_panel.index == -1,"dismiss route")
	route_panel.queue_free()
	check(hud.tr("저장") == "Save" and hud.slots.language.text == "한","English HUD")
	var english_flow := preload("res://operating_flow.gd").new()
	root.add_child(english_flow)
	english_flow.update(70,12,5)
	check(english_flow.sales.text == "Daily sales ƒ70" and english_flow.chart.get_meta("hint")[1].contains("Net ƒ53"),"format flow hints after translation")
	check(hud.tr("승급 예약 완료") == "All levels queued for upgrade" and hud.tr("%s행  %s") % ["West","25"] == "To West  25","English construction and cargo labels")
	english_flow.free()
	for key in ["검색 결과 0건","저택·금융가 0곳","건물 0개","소식 0건","공사 0건","30일 간격  ·  기록 0건"]:
		check(hud.tr(key) != key,"English empty label "+key)
	var placeholder := Label.new()
	Art.empty_state(placeholder)
	check(placeholder.horizontal_alignment == HORIZONTAL_ALIGNMENT_CENTER,"empty row centered")
	Art.empty_state(placeholder,false)
	check(placeholder.horizontal_alignment == HORIZONTAL_ALIGNMENT_LEFT and not placeholder.has_theme_stylebox_override("normal"),"normal row restored after data arrives")
	placeholder.free()
	for key in ["좌는 지분을 세는 단위입니다. 보유 좌수를 전체 %.2f좌로 나누면 지분율이 됩니다.", "\n1좌당 주간 예상 배당 ƒ%.2f", "보유 %.2f좌\n", "\n국채 ƒ%s  ·  일 이율 %.2f%%", "\n주간 총생산 ƒ%s  ·  비율 %.2f%%", "보유 %.2f좌", "\n좌당 ƒ%.2f  ·  평가액 ƒ%s"]:
		check(hud.tr(key) != key and hud.tr(key).contains("%.2f"),"English two-decimal translation: "+key)
	hud.open_saves({"monthly":false,"slots":[{"tick":30,"seed":42},null,null]})
	check(hud.saves.get_item_text(0).contains("Manual save   ·   Y1 M2 D1"),"English save calendar")
	hud.saves.hide()
	hud.set_language("ko")
	check(hud.tr("저장") == "저장","return to Korean without English fallback")
	hud.queue_free()

	var panel := PanelUI.new()
	root.add_child(panel)
	panel.action.connect(func(args): sent.append(args))
	var cities := [{"id":1,"name":"도시","kingdom":"왕국","realm":1,"neighbors":[2]},
		{"id":2,"name":"마을","kingdom":"이웃","realm":2,"neighbors":[1]}]
	var home := {"id":1,"realm":1,"pop":2345,"levels":10,"jobs":[{"id":5,"name":"농장","progress":0.25,"paused":false}],
		"market":{"grain":{"price":1.25,"supply":120,"demand":90}}}
	var away := home.duplicate(true)
	away.id = 2
	away.realm = 2
	panel.state = {"regions":[home,away],"realm":1,"goods":[{"id":"grain","name":"곡물"}],
		"buildings":[{"id":"farm","name":"농장","methods":[{"tier":1,"id":"manual","name":"맨손","workers":100,"products":["곡물"],"requires":null},{"tier":2,"id":"tools","name":"도구","workers":80,"products":["곡물"],"requires":null},{"tier":3,"id":"machines","name":"기계","workers":40,"products":["곡물"],"requires":"증기기관"}],"cost":1250.5,"escrow":0,"capacity":{"1":{"max":3}}}],
		"transit":{"1:2":{"from":1,"to":2,"goods":{"grain":4}}},
		"invest":{"current":"nobles","options":[{"id":"nobles","eligible":true},{"id":"upper","eligible":false}]}}
	cities[0].terrain = {"type":"삼림"}
	cities[1].terrain = {"type":"산맥"}
	panel.select_region(1,cities,1,true)
	check(panel.portrait.texture==Art.icon("terrain-forest") and panel.neighbors.get_child(0).icon==Art.icon("terrain-range"),"Region portrait and destination")
	for invalid in [null,{},[0],["0",0],[0,2],[NAN,0]]:
		panel.grip.restore(invalid)
		check(not panel.grip.custom,"ignore corrupt window coordinates")
	panel.grip.restore([0.25,0.75])
	check(panel.grip.custom and panel.grip.relative == Vector2(0.25,0.75),"restore saved window position")
	panel.grip.reset_position()
	check(not panel.grip.custom and panel.position == panel.grip.default_position,"reset saved window position")
	check(panel.population.text == "2.3k 명" and panel.price.text == "ƒ1.25","population and price")
	check(panel.portrait.texture != null and panel.commodity.texture != null and panel.facility_art.texture != null,"region artwork")
	check(absf(panel.balance.value - 12000.0/210) < 0.01,"supply share")
	check(not panel.law.get_parent().visible,"collapsed investment")
	panel.invest_toggle.button_pressed = true
	check(panel.law.get_parent().visible,"expand investment")
	check(panel.freight.text.ends_with("발송 4"),"outbound")
	check(panel.freight.get_meta("hint")[1] == "발송\n마을행  4","outbound destination")
	check(panel.law.is_item_disabled(1),"locked law")
	panel.toggle_job(5)
	check(sent.is_empty(),"locked construction")
	panel.set_locked(false)
	var links := []
	panel.research.connect(func(id): links.append(id))
	panel.state.buildings.append({"id":"paper_mill","name":"종이 공장 · 연구 필요","options":[{"id":"printing","name":"인쇄술"}]})
	panel.render()
	panel.build_search.refresh("인쇄술")
	panel.build_search.results.get_child(0).pressed.emit()
	check(panel.building.get_selected_metadata() == "paper_mill","find building by prerequisite")
	check(panel.build.disabled and panel.requirements.visible,"locked construction research")
	check(panel.count_label.get_meta("hint")[1].contains("인쇄술"),"capacity explains required research")
	panel.build.pressed.emit()
	panel.requirements.get_child(0).pressed.emit()
	check(sent.is_empty() and links.pop_back() == "printing","open tech without building")
	panel.build_search.refresh("농장")
	panel.build_search.results.get_child(0).pressed.emit()
	check(panel.building.get_selected_metadata() == "farm" and sent.is_empty(),"search without construction")
	check(panel.tier_picker.method_id()=="manual" and panel.tier_picker.is_item_disabled(2) and panel.tier_picker.get_item_text(2).contains("증기기관"),"default tier and research gate")
	panel.select_match("tools",panel.tier_picker)
	check(panel.tier_info.text.contains("80") and panel.tier_info.text.contains("곡물"),"selected tier workforce and output")
	panel.more.pressed.emit()
	var limits = panel.capacity_hint({"capacity":{"2":{"max":0,"reason":"건설 부지 부족"}}},{"max":3,"binding":"남은 매장량"})
	check(limits.contains("선택 2레벨") and limits.contains("남은 매장량") and limits.contains("마을  ·  건설 부지 부족"),"local limit and other regions")
	check(panel.cost.text.ends_with("2.5k") and panel.cost.get_meta("hint")[1].contains("2,501"),"two-level cost")
	panel.forecast.button_pressed = true
	check(sent.pop_back() == ["forecast_request",1,"farm",2,"tools"],"forecast selected quantity")
	panel.update_forecast({"methodId":"tools","region":1,"type":"farm","levels":2,"result":{"method":"재배","profit":90,"payback":28,
		"revenue":120,"inputs":10,"wages":20,"priceChange":-0.01}})
	panel.update_forecast({"methodId":"tools","region":1,"type":"farm","levels":1,"result":null})
	check(panel.outlook.text.contains("회수 28일") and panel.outlook.text.contains("이익 ƒ90"),"ignore stale forecast")
	check(panel.forecast_chart.visible and panel.forecast_chart.amounts == Vector3(120,10,20),"forecast chart")
	panel.update_forecast({"methodId":"tools","region":1,"type":"farm","levels":2,"result":{"method":"재배","profit":-20,"payback":null,
		"revenue":0.2,"inputs":0.2,"wages":20,"priceChange":0,"utilization":0.25,"fill":0.375,"bottleneck":"공구"}})
	check(panel.forecast_chart.sales.text.contains("<1") and panel.forecast_note.text.contains("37.5%") and panel.forecast_note.text.contains("공구"),"Small forecast revenue and limiting input")
	panel.forecast.button_pressed = false
	check(sent.pop_back() == ["forecast_request",0,"",0,""],"release forecast")
	panel.build.pressed.emit()
	var cmd = JSON.parse_string(sent.pop_back()[1])
	check(cmd.typeId == "farm" and cmd.methodId == "tools" and cmd.levels == 2 and panel.quantity == 1,"build")
	panel.toggle_job(5)
	check(JSON.parse_string(sent.pop_back()[1]).paused,"pause")
	home.jobs[0].paused = true
	panel.render()
	panel.toggle_job(5)
	check(not JSON.parse_string(sent.pop_back()[1]).paused,"resume")
	panel.state.invest.pending = {"to":"upper"}
	panel.render()
	panel.law.select(0)
	panel.update_apply(0)
	check(panel.apply.text == "취소" and not panel.apply.disabled,"cancel pending law")
	panel.neighbors.get_child(0).pressed.emit()
	check(sent.pop_back() == ["pick",2,true],"neighbor")
	panel.select_region(2,cities,1,true)
	check(panel.foreign.visible and not panel.domestic.visible,"foreign")
	check(panel.freight.text.contains("도착 예정 4"),"inbound")
	check(panel.freight.get_meta("hint")[1] == "도착 예정\n도시에서  4","inbound origin")
	panel.state.transit.clear()
	panel.update_market(0)
	check(panel.freight.get_meta("hint")[1].contains("없습니다"),"expired freight cleared")
	panel.toggle_job(5)
	check(sent.is_empty(),"foreign command guard")
	panel.set_tab(1)
	panel.goods_search.refresh("곡물")
	check(panel.goods_search.visible and panel.goods_search.results.get_child(0).text == "곡물","market search")
	panel.goods_search.results.get_child(0).pressed.emit()
	check(not panel.goods_search.results.visible and panel.market.get_selected_metadata() == "grain","select market result")
	check(not panel.compare.visible,"local market hides all comparison prices")
	panel.change_scope("kingdom")
	check(panel.compare.visible and panel.compare.get_child(0).visible and not panel.compare.get_child(1).visible,"home realm only even from a foreign region")
	panel.change_scope("world")
	check(panel.compare.visible and panel.compare.get_child_count()==2 and panel.compare.get_child(1).visible,"world shows both markets")
	check(panel.compare.get_child(1).icon==Art.icon("terrain-range"),"Market comparison uses terrain")
	cities[1].terrain.type = "강변"
	panel.show_markets("grain")
	check(panel.compare.get_child(1).icon==Art.icon("terrain-river"),"Reused market rows refresh terrain")
	panel.change_scope("local")
	check(not panel.compare.visible,"local hides comparison after world")
	var chart = panel.chart
	check(chart.region == 2 and chart.good == "grain" and not chart.plot.visible,"empty market")
	chart.update_view({"region":1,"good":"grain","points":[[0,99,22]]})
	check(chart.points.is_empty(),"discard late market response")
	chart.update_view({"region":2,"good":"grain","points":[[359,1.25,0]]})
	check(chart.caption.text.begins_with("1년 12월 30일  ·  ƒ1.25"),"single day")
	await process_frame
	chart.update_view({"region":2,"good":"grain","points":[[359,1.25,0],[360,2.5,0]]})
	chart.buttons[1].pressed.emit()
	check(chart.caption.text.begins_with("2년 1월 1일  ·  0  ·  최근 2주"),"flat inventory")
	var samples := []
	for i in 140: samples.append([i*7,i,2*i])
	chart.update_view({"region":2,"good":"grain","points":samples})
	check(chart.points.size() == 30 and chart.points[0][1] == 110,"default market window")
	chart.periods.get_child(2).pressed.emit()
	check(chart.points.size() == 104 and chart.points[0][1] == 36,"long market window")
	chart.periods.get_child(3).pressed.emit()
	check(chart.points.size() == 140 and chart.cursor == -1,"partial market window")
	chart.select_metric(4)
	var sample := {"sold":10,"volume":20,"inventory":12,"inbound":3,"outbound":1}
	chart.update_view({"region":2,"good":"grain","points":[],"trade":sample})
	check(chart.transactions.visible and chart.meters[0].value == 50 and chart.meters[1].value == 100,"volume comparison")
	check(chart.amounts[3].text == "3" and chart.amounts[3].get_parent().has_meta("hint"),"merchant explanation")
	sample.sold = 0
	sample.volume = 0
	chart.refresh()
	check(chart.meters[0].value == 0 and chart.meters[1].value == 0,"no transactions")
	chart.update_view({"region":2,"good":"grain","points":[],"quotes":[
		{"id":"grain","name":"곡물","price":1,"ratio":1,"scale":300,"gate":{"places":["동부"],"total":2,"techs":["농업"]}},
		{"id":"tools","name":"공구","price":5,"base":2.5,"ratio":2,"scale":150}]})
	chart.select_metric(5)
	var top = chart.quotes.rows.get_child(0)
	check(top.button_pressed and top.get_theme_stylebox("pressed").border_color == Art.MINT and chart.quotes.buttons.scale.text.ends_with("↓"),"selected row and sort direction are distinct")
	check(top.get_node("Metric").text.begins_with("ƒ") and top.get_meta("good") == "grain" and not panel.compare.visible,"market size sort")
	check(top.text.ends_with("*") and top.get_meta("hint")[1].contains("동부 주민") and top.get_meta("hint")[1].contains("농업"),"partial demand gate")
	chart.quotes.sort_quotes("ratio")
	check(not top.text.ends_with("*") and not top.get_meta("hint")[1].contains("농업"),"clear demand gate on row reuse")
	check(top.get_node("Metric").text.ends_with("%") and top.get_child(0).visible and top.get_child(0).get_meta("fraction")==1 and top.get_meta("hint")[1].contains("기준가 ƒ2.50"),"relative price and base")
	chart.quotes.sort_quotes("price")
	check(not top.get_child(0).visible,"clear price difference bar")
	check(top.get_meta("good") == "tools","descending price")
	chart.quotes.sort_quotes("price")
	var sorted_quotes = panel.navigation_state()
	check(chart.quotes.buttons.price.text.ends_with("↑") and not chart.quotes.buttons.scale.button_pressed,"ascending sort moves the active header")
	top.pressed.emit()
	check(chart.metric == 1 and not panel.compare.visible,"opening a local quote keeps regional comparison hidden")
	check(sent.pop_back() == ["remember_detail"],"opening a quote creates a history entry")
	chart.quotes.sort_quotes("scale")
	panel.restore_navigation(sorted_quotes)
	check(chart.metric == 5 and chart.quotes.sort_by == "price" and not chart.quotes.descending,"restore quote sort direction")
	var long_list := []
	for i in 24: long_list.append({"id":"grain","name":"곡물","price":1+i,"ratio":1,"scale":300})
	chart.data = {}
	sorted_quotes.scroll = 240
	panel.restore_navigation(sorted_quotes)
	for i in 4: await process_frame
	check(not panel.pending_scroll.is_empty(),"wait for quote data before restoring scroll")
	panel.update_market_view({"region":2,"scope":"local","good":"grain","points":[],"quotes":long_list})
	for i in 4: await process_frame
	check(panel.scroll.scroll_vertical == 240 and panel.pending_scroll.is_empty(),"restore scroll on late market response")
	panel.select_region(0,cities,1,true)
	panel.select_region(2,cities,1,true)
	panel.update_market_view({"region":2,"scope":"local","good":"grain","points":[],"quotes":long_list})
	for i in 4: await process_frame
	check(panel.tab == 1 and chart.metric == 5 and chart.quotes.sort_by == "price" and not chart.quotes.descending and panel.scroll.scroll_vertical == 240,"reopening the same region restores its table and offset")
	panel.scroll.scroll_vertical = 0
	chart.select_metric(3)
	var supply := {"total":4,"averaged":true,"rows":[{"label":"생산","value":3},{"label":"수입","value":1}]}
	chart.update_view({"region":2,"good":"grain","points":[],"supply":supply,"demand":{"total":0,"averaged":false,"rows":[]}})
	check(chart.sources.rows[0][3].text == "75.0%","share chart")
	check(chart.sources.charts.get_child(0).get_meta("hint")[1].contains("생산  ·  75.0%"),"source composition")
	check(chart.sources.rows[0][0].get_meta("hint")[1].contains("이동평균"),"source average explanation")
	chart.sources.charts.get_child(1).pressed.emit()
	check(not chart.sources.rows[0][0].visible,"empty demand")
	check(chart.sources.charts.get_child(1).get_meta("hint")[1].contains("없습니다"),"no orders")
	await process_frame
	chart.update_view({"region":2,"good":"grain","points":[],"producers":[{"region":2,"id":9,"name":"농장","amount":12.5}],
		"consumers":[{"region":3,"id":11,"name":"식품 공장","amount":3.5,"capacity":7}]})
	chart.producer_toggle.button_pressed = true
	chart.facilities.get_child(0).pressed.emit()
	check(sent.pop_back() == ["building",2,9],"open market producer")
	chart.consumer_toggle.button_pressed = true
	var consumer = chart.facilities.get_child(0)
	check(not chart.producer_toggle.button_pressed and consumer.text.contains("약 3.50") and consumer.get_meta("hint")[1].contains("7.00"),"input estimate")
	consumer.pressed.emit()
	check(sent.pop_back() == ["building",3,11],"open market consumer")
	var production_rows := [{"id":26,"name":"서부 · 농장","title":"농장","owner":"저택","level":1,"profit":35,"utilization":0.7,"region":2,"amount":90},
		{"id":27,"name":"동부 · 농장","title":"농장","owner":"국가","level":3,"profit":-200,"utilization":0.8,"region":3,"amount":12}]
	chart.update_view({"region":2,"good":"grain","points":[],"producers":production_rows})
	chart.producer_toggle.button_pressed = true
	chart.sort_field.select(1)
	chart.refresh_facilities()
	check(consumer.text.contains("동부") and consumer.text.contains("3레벨"),"facility level sort")
	chart.direction.button_pressed = true
	check(consumer.text.contains("서부"),"reverse facility sort")
	chart.query.text = "국가"
	chart.refresh_facilities()
	check(consumer.text.contains("동부") and not chart.facilities.get_child(1).visible,"ownership search")
	var selected_good: String = chart.good
	preload("res://language.gd").select("en")
	check(panel.tr(panel.balance.get_meta("hint")[1]).contains("relative shares"),"English supply and demand bar uses the actual hint")
	check(panel.tr(chart.quotes.buttons.ratio.get_meta("hint")[1]).contains("reverse the order"),"English price comparison includes repeat sorting")
	chart.refresh_facilities()
	check(chart.query.text == "국가" and consumer.text.contains("Lv.3") and not chart.facilities.get_child(1).visible,"retain Korean filter in English")
	chart.query.text = "Manor"
	chart.refresh_facilities()
	check(consumer.text.contains("서부") and consumer.get_meta("hint")[1].contains("Manor"),"English owner search")
	check(preload("res://quotes.gd").demand_help({"gate":{"places":["동부"],"total":2,"techs":["농업"]}}).contains("Households in 동부"),"translated demand gate")
	preload("res://language.gd").select("ko")
	chart.refresh_facilities()
	check(chart.good == selected_good and consumer.text.contains("서부"),"retain English filter in Korean")
	chart.query.text = "누락"
	chart.refresh_facilities()
	check(not consumer.visible and chart.no_results.visible,"empty facility search")
	chart.query.clear()
	chart.update_view({"region":2,"good":"grain","points":[],"producers":[]})
	check(chart.producer_toggle.disabled and chart.consumer_toggle.disabled and not consumer.visible,"clear stale facilities")
	await process_frame
	var family := {"id":"farmer","name":"농부","size":100,"sol":2,"food":1,"fulfillment":1,"income":1.25,
		"cash":100,"spend":120,"savings":510,"sources":null,"consumed":[{"id":"grain","name":"곡물","qty":25}]}
	panel.set_tab(2)
	check(chart.region == 0 and chart.points.is_empty(),"release market")
	var people = panel.households
	people.update_view({"id":2,"households":[family],"tenant":2,"wages":[
		{"id":"farmer","name":"농부","wage":3,"target":4,"direction":"up","idle":0.2}]})
	check(people.rows.get_child(0).get_node("Metric").text == "100명" and people.rows.get_child(0).get_node("Share").text == "100.0%","household count and share columns")
	var ring = people.ring
	var origin: Vector2 = ring.size/2
	check(ring.visible and ring.total == 100 and ring.sector(origin) == -1,"population ring center")
	var minority = ring.entries[0].duplicate()
	minority.id = "expert"
	minority.size = 25
	ring.update_view([ring.entries[0],minority],"")
	ring.point_at(origin+Vector2(-26,-43))
	check(ring.hovered == 1 and ring.get_meta("hint")[1].contains("20.0%"),"minority population slice")
	people.render()
	people.rows.get_child(0).pressed.emit()
	var info = people.rows.get_child(1)
	check(info.ledger.text.contains("기록 없음") and info.ledger.text.contains("ƒ-0.20") and info.ledger.text.contains("ƒ5.10"),"per capita old ledger")
	var mixed := family.duplicate()
	mixed.sources = {"wages":90,"rent":30,"tax":20}
	info.update_view(mixed,100)
	check(is_equal_approx(info.sources.total,1.2) and info.sources.entries.size() == 2 and info.ledger.text.contains("납세 ƒ0.20"),"tax excluded from gross shares")
	info.sources.selected.emit("rent")
	check(info.breakdown.visible and info.breakdown.text.contains("지대"),"income source explanation")
	preload("res://language.gd").select("en")
	info.update_view(mixed,100)
	check(info.breakdown.visible and info.breakdown.text.contains("Rent") and info.breakdown.text.contains("leasing land"),"selected income explanation changes language")
	check(is_equal_approx(info.sources.total,1.2) and info.ledger.text.contains("Tax ƒ0.20"),"income translation preserves gross and tax")
	preload("res://language.gd").select("ko")
	mixed.sources = {"wages":120,"tax":20}
	info.update_view(mixed,100)
	check(info.sources.visible and not info.breakdown.visible and info.sources.entries.size()==1,"single source ring")
	mixed.daily = {"days":7,"cash":1.23,"spend":0.32,"sources":{"wages":1.23}}
	info.update_view(mixed,100)
	check(info.income.text=="ƒ1.23" and info.costs.text=="ƒ0.32" and info.period.text.contains("7일"),"daily averages per person")
	mixed.daily.sources = {}
	info.update_view(mixed,100)
	check(info.sources.visible and info.sources.entries.is_empty(),"empty income keeps ring")
	info.update_view(family,100)
	info.tabs.get_child(1).pressed.emit()
	check(info.consumed.visible and info.items.get_child(0).text == "곡물  0.25","daily consumption per person")
	var household_view = panel.navigation_state()
	var household_data = people.data
	info.items.get_child(0).pressed.emit()
	check(panel.tab == 1,"household opens market")
	household_view.scroll = 185
	for i in 20: family.consumed.append(family.consumed[0].duplicate())
	panel.restore_navigation(household_view)
	for i in 4: await process_frame
	people.update_view({"id":1,"households":[]})
	check(not panel.pending_scroll.is_empty(),"ignore stale household response")
	people.update_view(household_data)
	for i in 4: await process_frame
	check(panel.scroll.scroll_vertical == 185 and panel.pending_scroll.is_empty(),"restore delayed household scroll")
	check(panel.tab == 2 and people.expanded == "farmer" and people.selected_section()==1,"restore consumption view")
	var detail = people.rows.get_child(1)
	var investor = family.duplicate()
	investor.portfolio = [{"units":0,"share":0},{"id":59,"region":1,"name":"마을","type":"finance","units":2,"share":0.0003,"nav":1.2}]
	detail.update_view(investor,0.03)
	detail.select(2)
	check(detail.population.text.contains("<0.1%") and detail.portfolio.get_child(0).text.contains("<0.1%"),"small nonzero shares")
	detail.portfolio.get_child(0).pressed.emit()
	check(sent.pop_back()==["building",1,59,4] and panel.navigation_state().section==2,"household opens fund shares")
	detail.update_view(family,5)
	check(detail.section == 0 and not detail.tabs.get_child(2).visible,"hide empty portfolio")
	people.change_page(1)
	check(not ring.visible,"no population shares on wages")
	people.rows.get_child(1).pressed.emit()
	check(people.rows.get_child(2).text.contains("상승") and people.rows.get_child(1).text.contains("국영 —"),"regional wages")
	people.change_page(2)
	check(people.rows.get_child_count() == 0 and not ring.visible,"no school data yet")
	people.data.education = {"seats":4000,"courses":[
		{"id":"skilled","name":"기초 과정","done":1500,"share":0.03,"year":400,"jobs":900},
		{"id":"expert","name":"고등 과정","done":120,"share":0.0024,"year":50,"jobs":80}]}
	people.render()
	check(people.rows.get_child(0).text.contains("4,000") and people.rows.get_child(1).text.contains("3.00%")
		and people.rows.get_child(1).text.contains("400") and people.rows.get_child(3).text.contains("0.24%"),"regional schooling")
	preload("res://language.gd").select("en")
	people.render()
	check(people.rows.get_child(1).text.contains("Basic course") and people.rows.get_child(1).text.contains("graduates"),"schooling in English")
	preload("res://language.gd").select("ko")
	people.change_page(1)
	check(people.rows.get_child(1).text.contains("국영 —"),"back to wages")
	panel.set_tab(3)
	var facility := {"regionId":2,"id":7,"active":true,"canToggle":false,"editable":true,
		"list":[{"id":7,"name":"행정청","level":1,"owner":"왕실"}],
		"method":"a","methods":[{"id":"a","name":"기본","requires":null},{"id":"b","name":"개선","tech":"printing","requires":"인쇄술"}],
		"econ":{"employed":10,"jobs":20,"profitWeek":100,"owners":[],"dividendsWeek":0,
		"day":{"sales":10,"inputs":4,"wages":3,"profit":3}}}
	panel.industry.update_view(facility,cities)
	check(not panel.industry.change.visible,"method technology")
	check(panel.industry.staffing.get_meta("hint")[1].contains("10명 적습니다"),"unfilled jobs")
	facility.econ.employed = 25
	panel.industry.update_view(facility,cities)
	check(panel.industry.staffing.value == 100 and panel.industry.summary.get_meta("hint")[1].contains("5명 많습니다"),"above target employment")
	facility.econ.jobs = 0
	panel.industry.update_view(facility,cities)
	check(panel.industry.staffing.value == 0 and panel.industry.ledger_chart.chart.get_meta("hint")[1].contains("차액 ƒ3"),"zero positions and daily flow")
	facility.econ.jobs = 20
	facility.econ.employed = 10
	facility.econ.owners = [{"owner":"manor","regionId":1,"ownerBuildingId":42,"share":0.5,"levels":1,"dividendWeek":50}]
	panel.industry.update_view(facility,cities)
	var owner_link = panel.industry.ownership_links.get_child(0)
	owner_link.pressed.emit()
	check(sent.pop_back() == ["building",1,42] and owner_link.text.contains("ƒ50"),"owner dividend and navigation")
	check(not panel.industry.shares.visible,"partial ownership is not a full pie")
	facility.econ.owners.append({"owner":"state","share":0.5,"levels":1,"dividendWeek":0})
	panel.industry.update_view(facility,cities)
	var ownership = panel.industry.shares
	check(ownership.visible and ownership.total == 1.0,"multiple owners")
	ownership.selected.emit(ownership.entries[0].id)
	check(panel.industry.share_detail.text.contains("50.00%") and panel.industry.share_detail.text.contains("ƒ50"),"share separate from dividends")
	panel.industry.update_view({"regionId":2,"list":[]},cities)
	check(not ownership.visible and not panel.industry.share_detail.visible,"empty region clears owner detail")
	facility.econ.owners = []
	facility.holdings = [{"regionId":2,"id":71,"name":"소작지","kind":"rent","share":1}]
	panel.industry.update_view(facility,cities)
	owner_link.pressed.emit()
	check(sent.pop_back() == ["building",2,71] and owner_link.text.contains("지대"),"holding link refresh")
	check(not ownership.visible and not panel.industry.share_detail.visible,"clear previous ownership")
	for tier in [1,2]:
		facility.holdings = [{"type":"railway","tier":tier,"name":"역참" if tier==1 else "증기 철도","regionId":2,"id":72,"kind":"share","share":1}]
		panel.industry.update_view(facility,cities)
		check(owner_link.icon == Art.icon("b-railway" if tier==1 else "b-steam-rail") and owner_link.text.contains(facility.holdings[0].name),"rail holding tier "+str(tier))
	facility.holdings = null
	panel.industry.upgrades.get_child(0).pressed.emit()
	check(links.pop_back() == "printing","method technology link")
	check(not panel.industry.toggle.visible,"government building cannot stop")
	facility.methods[1].requires = null
	panel.industry.update_view(facility,cities)
	check(panel.industry.upgrades.get_child_count() == 0,"method unlocked")
	facility.actions = {"upgradeMax":1,"freeLevels":1,"queued":2,"shrinking":0}
	panel.industry.update_view(facility,cities)
	check(not panel.industry.change.disabled and panel.industry.count.max_value==1,"upgrade during expansion")
	panel.industry.change.pressed.emit()
	var upgrade = JSON.parse_string(sent.pop_back()[1])
	check(upgrade.type=="upgradeBuilding" and upgrade.buildingId==7 and upgrade.levels==1,"upgrade one level")
	facility.actions = {"typeId":"farm","regionId":1,"methodId":"sample","level":1,"queued":2,"freeLevels":1,"upgradeMax":1,"shrinking":0,"days":28,"limit":{"max":2,"reason":""},
		"salvage":[{"id":"timber","name":"목재","quantity":200}],"sale":null,"escrow":0,"cost":975}
	panel.industry.update_view(facility,cities)
	panel.industry.show_page(3)
	var facility_controls = panel.industry.actions
	check(facility_controls.salvage.get_child(0).get_child(0).texture != null,"salvage icon")
	check(facility_controls.build_buttons.get_child(1).disabled and not facility_controls.sale.visible,"facility limits")
	var five_levels = facility_controls.build_buttons.get_child(1)
	check(five_levels.get_meta("hint")[1].contains("최대 2레벨"),"disabled construction reason")
	facility.actions.limit.max = 5
	facility.actions.escrow = 400
	panel.industry.update_view(facility,cities)
	check(five_levels.get_meta("hint")[1].contains("4,875") and five_levels.get_meta("hint")[1].contains("2,000"),"five-level price and escrow")
	five_levels.pressed.emit()
	var order = JSON.parse_string(sent.pop_back()[1])
	check(order.type=="build" and order.typeId=="farm" and order.methodId=="sample" and order.regionId==1 and order.levels==5,"facility uses build command")
	facility_controls.remove.pressed.emit()
	check(facility_controls.confirm and facility_controls.remove.text.contains("마지막"),"last level confirmation")
	var before_language := sent.duplicate(true)
	preload("res://language.gd").select("en")
	panel.industry.update_view(facility,cities)
	check(facility_controls.confirm and facility_controls.remove.text.contains("last level") and five_levels.text == "Build 5" and sent == before_language,"translate facility confirmation without submitting demolition")
	preload("res://language.gd").select("ko")
	panel.industry.update_view(facility,cities)
	panel.industry.show_page(0)
	check(not facility_controls.confirm,"discard confirmation on leaving facilities")
	panel.industry.show_page(3)
	facility_controls.remove.pressed.emit()
	facility_controls.remove.pressed.emit()
	check(JSON.parse_string(sent.pop_back()[1]).type == "demolish","confirmed demolition")
	facility.actions.level = 4
	facility.actions.freeLevels = 2
	facility.actions.upgradeMax = 2
	facility.list.append({"id":8,"name":"행정청","tier":2,"level":2,"owner":"왕실"})
	panel.industry.update_view(facility,cities)
	check(panel.industry.members.visible and panel.industry.members.get_item_text(0).begins_with("T1") and panel.industry.members.get_item_text(1).begins_with("T2"),"distinct tier choices")
	check(facility_controls.removal_count.max_value==2 and panel.industry.count.max_value==2,"only free levels")
	facility_controls.removal_count.value = 2
	facility_controls.remove.pressed.emit()
	facility_controls.remove.pressed.emit()
	check(JSON.parse_string(sent.pop_back()[1]).levels == 2,"remove during construction")
	facility.actions.freeLevels = 0
	facility.actions.upgradeMax = 0
	panel.industry.update_view(facility,cities)
	check(panel.industry.change.disabled and panel.industry.change.text=="승급 예약 완료" and facility_controls.remove.disabled,"fully booked")
	facility.actions.shrinking = 1
	facility.actions.limit = {"max":0,"reason":"철거 대기 중"}
	panel.industry.update_view(facility,cities)
	check(facility_controls.remove.disabled and facility_controls.cancel.visible,"pending demolition")
	check(five_levels.get_meta("hint")[1] == "철거 대기 중","construction while shrinking")
	facility_controls.cancel.pressed.emit()
	check(JSON.parse_string(sent.pop_back()[1]).type == "cancelDemolish","cancel demolition")
	facility.production = {"inputs":[],"outputs":[{"id":"grain","name":"곡물","price":2,"amount":25,"capacity":50}],"points":null}
	facility.workers = [{"id":"farmer","name":"농부","size":40,"sol":3,"income":4,"spend":2,"basic":0.3,"food":1,"fulfillment":0.75}]
	panel.industry.show_page(2)
	var farmer = panel.industry.report.fields.farmer
	check(not farmer[1].visible and farmer[0].text.contains("수지 ƒ2"),"worker compact row")
	farmer[0].button_pressed = true
	check(farmer[1].visible and farmer[1].text.contains("75.0%"),"worker details")
	panel.industry.show_page(1)
	var crop = panel.industry.report.fields.outgrain
	check(crop[1].value == 50,"production gauge")
	crop[0].pressed.emit()
	check(panel.tab == 1 and panel.market.get_selected_metadata() == "grain","production opens commodity market")
	panel.restore_navigation({"tab":3,"facility":7,"page":0,"scroll":200})
	for i in 4: await process_frame
	facility.holdings = []
	for i in 22: facility.holdings.append({"regionId":2,"id":100+i,"name":"농장","kind":"share","share":0.5})
	panel.industry.update_view(facility,cities)
	for i in 4: await process_frame
	check(panel.scroll.scroll_vertical == 200 and panel.pending_scroll.is_empty(),"restore after late holdings")
	facility.holders = {"stats":{"nav":2.0,"weekly":0.05,"yield":0.025},"rows":[
		{"region":1,"prof":"farmer","name":"농부","weight":5},{"region":2,"prof":"farmer","name":"농부","weight":3},
		{"region":1,"prof":"expert","name":"전문가","weight":2}]}
	panel.industry.update_view(facility,cities)
	panel.industry.show_page(4)
	var holders = panel.industry.holders
	check(holders.ring.entries.size()==2 and holders.ring.total==10 and holders.ring.entries[0].size==8,"group holders across regions")
	holders.ring.selected.emit("expert")
	check(not holders.rows.get_child(0).visible and holders.rows.get_child(2).visible,"filter owner class")
	holders.rows.get_child(2).pressed.emit()
	check(sent.pop_back()==["household",1,"expert"],"inspect investor household")
	facility.holders = null
	panel.industry.update_view(facility,cities)
	check(panel.industry.page==0 and not holders.visible,"hide ownership tab on ordinary building")
	var office := preload("res://management.gd").new()
	root.add_child(office)
	office.reset([{"id":"a","name":"연구","cost":100,"requires":[],"unlocks":[]},
		{"id":"b","name":"후속","cost":120,"requires":["a"],"unlocks":["제지소 건설"]}],cities)
	office.locked = false
	office.open("research")
	office.update("research",{"known":[],"current":"a","available":["a"],"progress":{"a":20},"points":10,"higher":0.003})
	check(office.fields.progress.value == 20 and office.fields.points.text.contains("8주"),"research")
	check(office.fields.filters["완료"].disabled,"empty research filter")
	office.fields.filters["잠김"].pressed.emit()
	office.update("research",office.data)
	check(office.selected_tech == "b" and office.fields.list.item_count == 1,"locked techs")
	check(office.fields.effect.get_child(0).get_child(0).get_child(1).get_child(1).text == "제지소 건설","unlock visible without hover")
	office.fields["선행 기술"].get_child(0).pressed.emit()
	office.update("research",office.data)
	check(office.selected_tech == "a" and office.fields.list.item_count == 2,"prerequisite")
	office.fields["후속 기술"].get_child(0).pressed.emit()
	office.update("research",office.data)
	check(office.selected_tech == "b","successor")
	office.fields.active.pressed.emit()
	office.update("research",office.data)
	check(office.selected_tech == "a","return to current research")
	office.fields.search.input.text = "제지소"
	preload("res://language.gd").select("en")
	office.refresh_language()
	check(office.fields.search.input.text == "제지소" and office.fields.search.results.get_child_count() == 1 and office.fields.points.text.contains("8 weeks"),"research search and progress after translation")
	preload("res://language.gd").select("ko")
	office.refresh_language()
	var search = office.fields.search
	search.reset()
	search.refresh("없는 기술")
	check(search.results.get_child(0) is Label,"empty tech search")
	search.refresh("제지소건설")
	search.input.text_submitted.emit("제지소건설")
	office.update("research",office.data)
	check(office.selected_tech == "b" and office.data.current == "a","find by unlock without changing research")
	check(office.fields.path_summary.text.contains("200점") and office.fields.path_summary.text.contains("20주"),"research path estimate")
	office.data.progress.a = 50
	office.update("research",office.data)
	check(office.fields.path_summary.text.contains("170점"),"live path progress")
	office.reset([{"id":"a","name":"기초","cost":100,"requires":[],"unlocks":[]},
		{"id":"b","name":"첫째","cost":120,"requires":["a"],"unlocks":["항구 T2 · 상업항"],
			"rewards":[{"kind":"tier","tier":2,"title":"항구","titleEn":"Port","detail":"상업항","detailEn":"Merchant harbor","icon":"b-harbor"}]},
		{"id":"c","name":"둘째","cost":130,"requires":["a"],"unlocks":[]},
		{"id":"d","name":"목표","cost":140,"requires":["b","c"],"unlocks":[]}],cities)
	office.choose_tech("d")
	office.update("research",{"known":[],"current":"a","available":["a"],"progress":{"a":10},"points":0,"higher":0.003})
	check(office.fields.path == ["a","b","c","d"] and office.fields.path_summary.text.contains("480점"),"shared prerequisite counted once")
	office.fields.graph_button.pressed.emit()
	await process_frame
	var graph = office.fields.graph
	check(graph.tiers.size() == 3 and graph.path.size() == 4,"graph shared prerequisite")
	graph.nodes.b.pressed.emit()
	var reward = office.fields.effect.get_child(0).get_child(0).get_child(1)
	check(reward.get_child(0).text.contains("항구") and reward.get_child(1).text=="상업항","graph names unlocked tier and method")
	check(graph.nodes.b.get_child(1).text=="항구 T2","graph node previews result")
	var cards := GridContainer.new()
	var long_text := "증기 기관을 이용한 농업 기계화와 농산물 가공 시설"
	office.show_unlocks(cards,{"id":"test","unlocks":[long_text,long_text,long_text]})
	cards.size.x = 920
	office.fit_unlocks(cards)
	check(cards.columns == 3,"three columns on a wide research panel")
	cards.size.x = 340
	office.fit_unlocks(cards)
	check(cards.columns == 1 and cards.get_child(0).get_meta("hint")[1] == long_text,"narrow unlocks retain the full text")
	cards.free()
	check(graph.path.size() == 2 and office.selected_tech == "b" and office.data.current == "a","inspect graph without issuing a command")
	check(graph.nodes.a.get_node("Status").text=="연구 중" and graph.nodes.b.get_node("Status").text=="잠김","Active and locked labels")
	office.update("research",{"known":["a"],"current":"b","available":["b","c"],"progress":{"b":10},"points":5,"higher":0.3})
	graph = office.fields.graph
	graph.select_node("a")
	for id in ["a","b","c","d"]:
		var node: Button = graph.nodes[id]
		check(node.get_node("Status").text==office.tech_status(id),"Persistent research status "+id)
		check(node.get_theme_stylebox("normal").bg_color==node.get_theme_stylebox("pressed").bg_color,"Selection preserves status "+id)
	check(graph.nodes.a.get_theme_stylebox("normal").bg_color!=graph.nodes.c.get_theme_stylebox("normal").bg_color,"Completed and available fills differ")
	graph.size.x = 340
	graph.arrange()
	check(graph.compact and graph.nodes.b.get_node("Parents").text.contains("기초"),"Narrow tree shows prerequisites")
	graph.size.x = 920
	graph.arrange()
	check(not graph.compact and not graph.nodes.b.get_node("Parents").visible,"Wide tree restores connections")
	office.choose_tech("d")
	office.data.known = ["a"]
	office.data.current = null
	office.data.available = ["b","c"]
	office.update("research",office.data)
	check(office.fields.path == ["b","c","d"],"skip completed prerequisite")
	office.fields.path_links.c.pressed.emit()
	check(office.selected_tech == "c","open path technology")
	office.open("trends")
	var series := {"kind":"royal","topic":"royal","labels":["국고"],"units":["money"],
		"options":[{"id":"royal","name":"왕국 종합"},{"id":"good:grain","name":"상품 · 곡물"}],
		"ticks":[30,60],"realms":[{"id":1,"name":"나라","values":[[1],[2]]}]}
	office.update("trends",series)
	check(office.fields.chart.legend.get_child(0).text.ends_with("ƒ2"),"chart")
	var assets := series.duplicate(true)
	assets.merge({"topic":"royal:assets","labels":["민간 상회 현금","금융가 자산"],"units":["money","money"],
		"realms":[{"id":1,"name":"나라","values":[[-4,100],[-2,200]]},{"id":2,"name":"둘","values":[[2,100],[6,130]]}]},true)
	assets.options.append({"id":"royal:assets","name":"자산과 소유"})
	office.update("trends",assets)
	var negative = office.fields.chart.legend.get_child(0)
	check(negative.get_meta("bar") == Vector2(0.25,0) and negative.get_meta("hint")[1].contains("+ƒ2"),"signed bar and previous delta")
	check(office.fields.chart.selector.item_count == 2,"replace indicators within a category")
	assets.home = 2
	assets.owners = [{"id":42,"type":"manor","name":"도시","region":2,"realm":2,"count":3,"levels":7,"rent":1}]
	office.update("trends",assets)
	office.fields.chart.holdings.button_pressed = true
	var owner_list = office.fields.chart.owners
	check(owner_list.realm.get_selected_id() == 2 and owner_list.rows.get_child(0).text.contains("지대 1곳"),"home owner holdings")
	owner_list.realm.select(0)
	owner_list.render()
	check(owner_list.empty.visible and not owner_list.rows.get_child(0).visible,"empty kingdom clears owners")
	owner_list.realm.select(1)
	owner_list.render()
	office.action.connect(func(args): sent.append(args),CONNECT_ONE_SHOT)
	owner_list.rows.get_child(0).pressed.emit()
	check(sent.pop_back() == ["building",2,42],"open owner's industry")
	office.open("trends")
	var goods_series := series.duplicate(true)
	goods_series.merge({"kind":"good","topic":"good:grain","labels":["가격","공급"],"units":["percent","amount"],
		"realms":[{"id":0,"name":"대륙 전체","values":[[90,120],[110,111]]}]},true)
	office.update("trends",goods_series)
	check(office.fields.chart.legend.get_child(0).text.ends_with("110.0%"),"goods ratio")
	office.fields.chart.selector.select(1)
	office.fields.chart.redraw()
	check(office.fields.chart.legend.get_child(0).text.ends_with("111"),"goods supply")
	office.fields.chart.set_period(1)
	preload("res://language.gd").select("en")
	office.refresh_language()
	check(office.fields.chart.period == 1 and office.fields.chart.selector.selected == 1 and office.fields.chart.legend.get_child(0).text.contains("Continent"),"trend indicator and period survive translation")
	preload("res://language.gd").select("ko")
	office.refresh_language()
	var labor := series.duplicate(true)
	labor.merge({"kind":"labor","topic":"labor:farmer","labels":["평균 일당"],"units":["wage"],
		"realms":[{"id":1,"name":"왕국","values":[[0.5],[0.75]]}]},true)
	labor.options.append({"id":"labor:farmer","name":"노동 · 농부"})
	office.update("trends",labor)
	check(office.fields.chart.legend.get_child(0).text.ends_with("ƒ0.75"),"daily wage precision")
	check(office.fields.chart.topics.item_count == 1 and office.fields.chart.topics.text == "농부","filter trend topics by category")
	office.open("economy")
	var mill := {"id":"textile","name":"직물 공장","levels":4,"building":2,"workers":600,"filled":600,"slots":1200,"use":0.5,"profit":-30}
	var realm := {"id":1,"name":"하나","gdp":36000,"workers":3000,"value":500,"wageShare":0.2,"staffing":0.5,
		"sectors":[{"id":"subsistence","name":"소작","workers":2400,"slots":2400,"value":400,"profit":0,"levels":9,"types":[{"id":"subsistence","name":"소작지","levels":9,"building":0,"workers":2400,"slots":2400,"use":1,"profit":0}]},
			{"id":"processing","name":"가공","workers":600,"slots":1200,"value":100,"profit":-30,"levels":4,"types":[mill]}],
		"goods":[{"id":"grain","name":"곡물","supply":200,"demand":100,"price":0.5},{"id":"cloth","name":"의복","supply":20,"demand":100,"price":4.0}]}
	var other := realm.duplicate(true)
	other.merge({"id":2,"name":"둘"},true)
	office.update("economy",{"home":2,"realms":[realm,other]})
	var economy = office.fields.economy
	check(economy.selector.selected == 1 and economy.stats.wage.text == "20.0%","economy home kingdom")
	check(economy.workers.total == 3000 and economy.value.total == 500,"industry rings")
	check(economy.market.get_child(0) == economy.goods.cloth[0] and economy.goods.cloth[2].value == 20,"dearest goods first")
	check(not economy.rows.processing[3].visible,"industry closed")
	economy.workers.selected.emit("processing")
	check(economy.rows.processing[3].visible and economy.types.textile[2].value == 50 and economy.types.textile[0].text.contains("+2"),"industry buildings")
	office.update("economy",{"home":2,"realms":[realm,other]})
	check(economy.rows.processing[3].visible,"industry stays open")
	economy.goods.cloth[0].pressed.emit()
	check(office.page == "trends","goods trend link")
	office.open("politics")
	var group := {"id":"rural","name":"농민","status":"powerful","members":2300,
		"mood":"neutral","approval":1.0,"clout":0.5,"parts":{"stances":1,"change":0,"sol":0},
		"stance":{"tax":1,"invest":0,"welfare":0,"voting":0},"pending":-2}
	var politics := {"cap":20,"home":2,"realms":[
		{"id":1,"name":"하나","voting":"전제","groups":[group]},
		{"id":2,"name":"둘","voting":"과두","groups":[group]}]}
	office.update("politics",politics)
	var view = office.fields.politics
	check(view.selector.selected == 1,"politics home kingdom")
	check(not view.rows.rural[0].text.contains("\n") and view.rows.rural[3].text.contains("+1.0"),"compact political score")
	check(view.rows.rural[0].get_meta("hint")[1].contains("세법 +1.0"),"political breakdown on demand")
	check(view.members.total == 2300 and view.influence.total == 0.5,"membership and influence")
	view.members.selected.emit("rural")
	check(view.influence.active == "rural" and view.selected_summary.visible,"political ring selection")
	office.update("politics",politics)
	check(view.rows.rural[1].visible and view.rows.rural[1].text.contains("-2.0"),"pending approval")
	view.selector.select(0)
	view.selector.item_selected.emit(0)
	check(not view.rows.rural[1].visible and view.law.text.contains("전제"),"politics kingdom switch")
	check(view.rows.rural[2].value == 50,"clout bar")
	office.open("laws")
	var policies := {"financeRatio":0.25,"lawDays":180,"tax":{"current":"land","options":[
		{"id":"poll","threshold":0.35,"eligible":false,"reactions":[{"name":"농민","points":5}]}]},
		"invest":{"current":"nobles","options":[]},"welfare":{"current":"none","options":[]}}
	var trade_data := {}
	trade_data.imports = {"partners":[{"id":2,"name":"벨로니아"}],"goods":[{"id":"grain","name":"곡물","rate":0.1,"custom":false,"blocked":false,"partners":{}}]}
	policies.allocation = {"current":50,"goods":["곡물","의복"],"classes":[{"name":"농민","points":2.0}]}
	policies.priceBand = {"current":10,"pending":{"to":20,"startTick":0,"endTick":180}}
	policies.tick = 30
	trade_data.exports = {"defaultRate":0,"partners":trade_data.imports.partners,"goods":[{"id":"grain","name":"곡물","rate":0,"custom":false,"blocked":false,"partners":{"2":{"rate":0.15,"blocked":false}}}]}
	office.update("laws",policies)
	office.fields.allocation.header.pressed.emit()
	check(office.fields.allocation.form.visible and not office.fields.priceBand.form.visible,"separate allocation and price band drawers")
	office.fields.allocation.slider.value = 40
	check(office.fields.allocation.goods.text.contains("곡물, 의복") and office.fields.allocation.preview.text.contains("40"),"allocation goods and example")
	check(not office.fields.priceBand.goods.visible and not office.fields.priceBand.preview.visible,"price band has no goods or example")
	check(not office.fields.has("trade_form") and not office.fields.has("trade_header") and office.fields.has("priceBand"),"laws exclude trade rules")
	office.action.connect(func(args): sent.append(args),CONNECT_ONE_SHOT)
	office.fields.allocation.submit.pressed.emit()
	var share_order = JSON.parse_string(sent.pop_back()[1])
	check(share_order.type=="setAllocationLaw" and share_order.law.share==40,"allocation order "+str(share_order))
	check(office.fields.priceBand.pending.visible and office.fields.priceBand.pending.text.contains("150"),"price band pending days")
	office.fields.priceBand.slider.value = 5
	office.action.connect(func(args): sent.append(args),CONNECT_ONE_SHOT)
	office.fields.priceBand.submit.pressed.emit()
	var band_order = JSON.parse_string(sent.pop_back()[1])
	check(band_order.type=="setPriceBand" and band_order.band==5,"price band order "+str(band_order))
	var trade_window := preload("res://trade_policy.gd").new()
	root.add_child(trade_window)
	trade_window.open(0.875)
	trade_window.update_policy(trade_data)
	check(trade_window.grip.storage_key=="trade_policy" and trade_window.rules.get_child_count()==1,"dedicated trade window shows partner override")
	trade_window.rules.get_child(0).pressed.emit()
	check(trade_window.exporting and trade_window.fields.partners.selected==1 and trade_window.fields.rate.value==15,"edit listed export exception")
	trade_window.select_trade_side(false)
	trade_window.fields.partners.select(1)
	trade_window.read_import()
	trade_window.fields.rate.value = 25
	trade_window.fields.blocked.button_pressed = true
	trade_window.action.connect(func(args): sent.append(args),CONNECT_ONE_SHOT)
	trade_window.send_import(false)
	var tariff = JSON.parse_string(sent.pop_back()[1])
	check(tariff.type=="setImportRule" and tariff.good=="grain" and tariff.origin==2 and tariff.rule.percent==25 and tariff.rule.blocked,"origin import control "+str(tariff))
	trade_window.fields.directions[1].pressed.emit()
	check(trade_window.fields.rate.value==15 and not trade_window.fields.blocked.button_pressed and not trade_window.fields.restore.disabled,"destination export override")
	trade_window.fields.blocked.button_pressed = true
	trade_window.action.connect(func(args): sent.append(args),CONNECT_ONE_SHOT)
	trade_window.send_import(false)
	var sale = JSON.parse_string(sent.pop_back()[1])
	check(sale.type=="setExportRule" and sale.destination==2 and sale.rule.percent==15 and sale.rule.blocked,"export ban by destination")
	trade_window.action.connect(func(args): sent.append(args),CONNECT_ONE_SHOT)
	trade_window.send_import(true)
	check(JSON.parse_string(sent.pop_back()[1]).rule==null,"export reset")
	trade_window.fields.directions[0].pressed.emit()
	check(trade_window.fields.rate.value==10 and not trade_window.fields.blocked.button_pressed,"import rule preserved")
	trade_data.imports.goods[0].custom = true
	trade_data.imports.goods[0].blocked = true
	trade_window.update_policy(trade_data)
	check(trade_window.rules.get_child_count()==2 and trade_window.rules.get_child(0).text.contains("금지"),"global and partner rules")
	trade_window.rules.get_child(0).pressed.emit()
	check(not trade_window.exporting and trade_window.fields.partners.selected==0 and trade_window.fields.blocked.button_pressed,"edit global ban")
	preload("res://language.gd").select("en")
	trade_window.update_policy(trade_data)
	check(trade_window.title.text=="Trade rules" and trade_window.rules.get_child(0).text.contains("All countries"),"trade window English labels")
	preload("res://language.gd").select("ko")
	trade_window.close_button.pressed.emit()
	check(not trade_window.visible,"trade close")
	trade_window.queue_free()
	office.fields.law_tax.pressed.emit()
	var hint: String = office.fields.poll.get_meta("hint")[1]
	check(office.fields.poll.text == "인두세" and hint.contains("35%") and hint.contains("+5점   농민"),"law conditions and reactions on demand")
	check(office.fields.options_tax.visible and not office.fields.options_invest.visible,"law drawer")
	preload("res://language.gd").select("en")
	office.laws()
	var translated_hint: String = office.fields.poll.get_meta("hint")[1]
	check(office.fields.options_tax.visible and translated_hint.contains("35%") and translated_hint.contains("+5 pts") and translated_hint.contains("180 days"),"English law review keeps open section and thresholds")
	preload("res://language.gd").select("ko")
	office.laws()
	office.fields.law_invest.pressed.emit()
	check(not office.fields.options_tax.visible and office.fields.options_invest.visible,"switch law drawer")
	office.open("projects")
	var job := {"id":3,"type":"farm","name":"농장","region":1,"levels":1,"target":null,"paused":false,
		"progress":0.45,"days":2,"spent":500,"points":45,"required":100,"today":2,"dailyLimit":3.5,"capped":false,"escrow":75}
	office.update("projects",{"jobs":[job],"privateJobs":[],"royalPoints":20,"privatePoints":0,"limit":40})
	check(office.fields.bar0.value == 45 and office.fields.pct0.text == "45%","project progress bar")
	check(not office.fields[0].visible,"collapsed project detail")
	office.fields.details0.button_pressed = true
	office.fields.details0.pressed.emit()
	check(office.fields[0].visible and office.fields[0].text.contains("ƒ500"),"expanded project detail")
	check(office.fields.head0.get_meta("hint")[1].contains("한도 3.5점"),"construction daily cap")
	office.action.connect(func(args): sent.append(args))
	var before_cancel := sent.size()
	var cancel_button: Button = office.fields.cancel0
	var untouched := job.duplicate()
	untouched.merge({"spent":0,"points":0,"progress":0},true)
	var current_jobs := {"jobs":[untouched],"privateJobs":[],"royalPoints":0,"privatePoints":0,"limit":40}
	office.update("projects",current_jobs)
	cancel_button.pressed.emit()
	check(office.cancel_id == -1 and sent.size() == before_cancel+1,"untouched job cancels immediately")
	if sent.size() > before_cancel:
		var immediate = JSON.parse_string(sent.pop_back()[1])
		check(immediate.type=="cancelConstruction" and immediate.constructionId==3 and immediate.onlyIfUntouched,"guard immediate cancellation")
	for change in [{"spent":1},{"points":0.01}]:
		current_jobs.jobs = [untouched]
		office.update("projects",current_jobs)
		cancel_button = office.fields.cancel0
		current_jobs.jobs = [untouched.merged(change,true)]
		office.update("projects",current_jobs)
		cancel_button.pressed.emit()
		check(office.cancel_id == 3 and sent.size() == before_cancel,"latest spending or points require confirmation")
		office.confirm_project(-1)
	var second := job.duplicate()
	second.merge({"target":5,"id":7,"today":0,"progress":0.7},true)
	var works := {"jobs":[job,second],"privateJobs":[],"royalPoints":2,"privatePoints":0,"limit":40}
	office.update("projects",works)
	office.fields.sort.item_selected.emit(1)
	check(office.fields.pct0.text.contains("70%") and office.fields[1].visible and works.jobs[0].id == 3,"display sort preserves priority and expanded job")
	office.fields.filter.item_selected.emit(3)
	check(not office.fields.has("pct1") and office.fields.pct0.text.contains("대기"),"waiting projects")
	second.today = null
	office.update("projects",works)
	check(not office.fields.has("pct0"),"no record is not waiting")
	office.fields.filter.item_selected.emit(1)
	check(office.fields.has("pct1"),"both build jobs share one filter")
	check(office.fields.head0.get_meta("hint")[1].contains("기록이 없습니다"),"construction without daily record")
	office.confirm_project(7)
	check(office.fields[0].visible and office.fields[0].text.contains("ƒ500") and office.fields[0].text.contains("ƒ75"),"cancel keeps loss and escrow visible")
	office.switch_projects(false)
	office.open("news")
	var feed := {"tick":50,"filter":"all","query":"","unread":2,"total":0,"events":[],"pauseOnDanger":false}
	office.update("news",feed)
	var editor = office.fields.news_input
	editor.text = "농장"
	feed.unread = 3
	office.update("news",feed)
	check(office.fields.news_input == editor and editor.text == "농장","retain news draft")
	editor.text_submitted.emit(editor.text)
	check(sent.pop_back() == ["news","all",-1,40,"농장","all"],"news search")
	feed.query = "농장"
	office.update("news",feed)
	office.more_news()
	check(sent.pop_back() == ["news","all",-1,80,"농장","all"],"paginate search")
	office.fields.category.item_selected.emit(4)
	check(sent.pop_back() == ["news","all",-1,40,"농장","building"],"news category resets pagination")
	feed.category = "building"
	office.update("news",feed)
	office.filter_news("unread")
	check(sent.pop_back() == ["news","unread",-1,40,"농장","building"],"news category persists across filters")
	office.update("news",{"company":{"name":"상회","kingdom":"왕국","state":false,"cash":120,"debt":20,"profit":-5,
		"facilities":[{"id":4,"region":1,"name":"농장","level":2,"active":true}]}})
	check(office.fields.finance.text.contains("순자금 ƒ100"),"company net cash")
	office.fields.back.pressed.emit()
	check(sent.pop_back() == ["news_company",null],"return to filtered news")
	office.fields.facilities[0].pressed.emit()
	check(sent.pop_back() == ["building",1,4],"company facility navigation")
	test_budget_comparison(office,sent)
	office.open("budget")
	office.update("budget",{"detail":{"key":"wages","weekly":-125,"preview":-125,"lastWeek":-100,
		"alternate":false,"secondary":false,"items":[{"name":"행정청","buildingId":7,"regionId":2,
		"weekly":-125,"jobsBy":[{"name":"관료","employed":10,"perHead":1.8}]}]}})
	var budget = office.fields.detail
	check(budget.summary.text.contains("ƒ-100") and budget.summary.text.contains("ƒ-125"),"budget forecast and previous week")
	budget.rows.get_child(0).pressed.emit()
	check(sent.pop_back() == ["building",2,7],"budget building navigation")
	office.open("budget")
	office.update("budget",{"detail":{"key":"tax","weekly":120,"preview":120,"lastWeek":100,
		"collection":1,"law":"land","laws":[{"law":"land","weekly":120},{"law":"poll","weekly":140},{"law":"income","weekly":80}],
		"alternate":false,"secondary":false,"items":[{"name":"농부","regionId":1,
		"weekly":120,"payers":30,"rate":0.02,"base":"land"}]}})
	var taxes = office.fields.detail.tax_rows
	check(taxes.land[0].text.contains("토지세  ƒ120  ·  현행") and taxes.poll[0].text.contains("인두세  ƒ140  ·  +20") and taxes.income[0].text.contains("소득세  ƒ80  ·  -40"),"tax law comparison")
	check(taxes.poll[1].value == 100 and taxes.land[1].value < 100,"relative tax revenue")
	check(office.fields.detail.summary.get_meta("hint")[1].contains("행정력"),"tax collection help")
	for law in taxes:
		var law_hint = taxes[law][0].get_meta("hint")
		check(law_hint == taxes[law][1].get_meta("hint") and law_hint[1].contains(office.LAW_EFFECTS[law]),"tax help "+law)
	check(office.fields.detail.rows.get_child(0).get_meta("hint")[1].contains("납세 인구 30명"),"collapsed taxpayer details")
	office.fields.detail.expand.button_pressed = true
	check(office.fields.detail.rows.get_child(0).text.contains("납세 인구"),"tax disclosure")
	office.fields.detail.rows.get_child(0).pressed.emit()
	check(sent.pop_back() == ["pick",1,true],"budget region navigation")
	await process_frame
	print("Atlas UI failures: ",failures)
	quit(1 if failures else 0)

func test_budget_comparison(office, sent: Array):
	var count := sent.size()
	var preview := {"cash":500,"debt":200,"credit":1000,"net":100,"income":300,"expense":-200,
		"steps":{"tax":2,"wages":3,"welfare":1},"lines":[],
		"netByLevel":{"tax":[50,100,150,200,250],"wages":[140,120,100,80,60],"welfare":[100,60,20,-20,-60]}}
	office.open("budget")
	for key in office.BUDGET: preview.lines.append({"key":key,"weekly":-12345 if key == "stateFirms" else 12345})
	office.update("budget",preview)
	check(office.fields.expense.total == 12345 and office.fields.income.total == 8*12345,"state loss counts as spending")
	preview.lines[2].weekly = 12345
	office.update("budget",preview)
	check(office.fields.expense.total == 0 and office.fields.income.total == 9*12345,"state profit moves to revenue")
	office.fields.income.selected.emit("mint")
	check(sent.pop_back() == ["budget_detail","mint",false],"open budget slice")
	for item in preview.lines:
		var hint = office.fields["link_"+item.key].get_meta("hint")
		check(hint == office.fields["amount_"+item.key].get_meta("hint") and hint[0].contains("12,345"),"budget help "+item.key)
	check(office.fields.link_mint.get_meta("hint")[1].contains("화폐") and office.fields.amount_tariffs.get_meta("hint")[1].contains("수출 관세"),"mint and tariffs")
	var earlier_commands := sent.duplicate(true)
	preload("res://language.gd").select("en")
	office.budget()
	check(office.fields.link_mint.get_meta("hint")[1].contains("new money") and office.fields.amount_tariffs.get_meta("hint")[1].contains("export duties"),"English minting and tariff help")
	check(office.fields.income.total == 9*12345 and sent == earlier_commands,"language preserves budget without commands")
	preload("res://language.gd").select("ko")
	office.budget()
	office.fields.compare.pressed.emit()
	check(office.fields.treasury.text.contains("남은 한도 ƒ800"),"available credit")
	check(office.fields[1].text.contains("현재") and office.fields[4].text.contains("(+150)"),"tax comparison")
	office.fields.wages.pressed.emit()
	check(office.fields[2].text.contains("현재") and office.fields[4].text.contains("(-40)"),"wage comparison")
	office.fields.welfare.pressed.emit()
	preview.debt = 1100
	preview.netByLevel.welfare[4] = -90
	office.update("budget",preview)
	check(office.fields.treasury.text.contains("남은 한도 ƒ0") and office.fields[4].text.contains("ƒ-90"),"live welfare and credit")
	office.fields.back.pressed.emit()
	check(office.fields.tax[1].button_pressed and sent.size() == count,"read-only comparison and return")
