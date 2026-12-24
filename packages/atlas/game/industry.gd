extends VBoxContainer

signal requested(region_id: int, building_id: int)
signal changed(cmd: Dictionary)
signal research(id: String)
signal visit(region_id: int, building_id: int)
signal content_ready
const UI = preload("res://time_controls.gd")
const Art = preload("res://visuals.gd")
var picture := Art.picture("",47)
var building_header := HBoxContainer.new()
var kpis := HBoxContainer.new()
var daily: Label
var weekly: Label
var staffing := Art.meter(Art.MINT)
var more := Button.new()
var ledger_detail := Label.new()
var ledger_chart := preload("res://operating_flow.gd").new()
var members := OptionButton.new()
var buildings := OptionButton.new()
var count := SpinBox.new()
var next_tier := Label.new()
var change := Button.new()
var upgrades := VBoxContainer.new()
var toggle := Button.new()
var summary := Label.new()
var owners := Label.new()
var shares := preload("res://share_ring.gd").new()
var share_detail := Label.new()
var owner_id := ""
const SHARE_COLORS := [Art.MINT,Art.GOLD,Color("8dbcf5"),Color("dc91ae"),Color("a9d77a"),Color("bda1f6"),Art.CORAL]
var ownership_links := VBoxContainer.new()
var tabs := HBoxContainer.new()
var operations := VBoxContainer.new()
var report := preload("res://industry_report.gd").new()
var actions := preload("res://facility_actions.gd").new()
var holders := preload("res://owner_groups.gd").new()
var page := 0
var region := 0
var selected := 0
var locked := true
var current := {}
var list_key := ""
var method_key := ""

func _ready():
	hide()
	add_theme_constant_override("separation",8)
	for picker in [members,buildings]:
		picker.clip_text = true
		picker.fit_to_longest_item = false
		picker.custom_minimum_size.y = 30
		picker.get_popup().max_size = Vector2i(330,320)
		picker.get_popup().add_theme_font_override("font",UI.FONT)
	add_child(building_header)
	building_header.add_child(picture)
	building_header.add_child(buildings)
	buildings.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	add_child(members)
	add_child(tabs)
	for title in ["운영","생산","종사자","시설","지분"]:
		var tab := Button.new()
		tab.text = title
		tab.toggle_mode = true
		tab.custom_minimum_size.y = 30
		tab.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		tab.pressed.connect(show_page.bind(tabs.get_child_count()))
		tabs.add_child(tab)
	add_child(operations)
	operations.add_theme_constant_override("separation",8)
	operations.add_child(summary)
	summary.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	operations.add_child(staffing)
	operations.add_child(kpis)
	daily = Art.stat(kpis,"일 이익","coin")
	weekly = Art.stat(kpis,"주간 추정","private-purse")
	operations.add_child(more)
	more.toggle_mode = true
	more.text = "매출 · 비용 보기"
	more.custom_minimum_size.y = 30
	more.toggled.connect(func(value):
		ledger_detail.visible = value
		ledger_chart.visible = value
		more.text = "매출 · 비용 닫기" if value else "매출 · 비용 보기")
	operations.add_child(ledger_chart)
	ledger_chart.hide()
	operations.add_child(ledger_detail)
	ledger_detail.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	ledger_detail.hide()
	operations.add_child(next_tier)
	next_tier.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	var controls := HBoxContainer.new()
	operations.add_child(controls)
	controls.add_child(count)
	count.min_value = 1
	count.step = 1
	count.suffix = "레벨"
	count.custom_minimum_size.x = 110
	controls.add_child(change)
	change.size_flags_horizontal = SIZE_EXPAND_FILL
	operations.add_child(upgrades)
	operations.add_child(toggle)
	owners.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	operations.add_child(owners)
	operations.add_child(shares)
	shares.caption = "소유 지분"
	shares.selected.connect(func(id):
		owner_id = "" if owner_id == id else id
		display_share())
	operations.add_child(share_detail)
	share_detail.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	operations.add_child(ownership_links)
	add_child(report)
	add_child(actions)
	add_child(holders)
	actions.changed.connect(changed.emit)
	for picker in [buildings,members]: picker.item_selected.connect(func(i):
		selected = int(picker.get_item_metadata(i))
		current = {}
		update_actions()
		requested.emit(region,selected))
	change.pressed.connect(func():
		if not change.disabled:
			changed.emit({"type":"upgradeBuilding","buildingId":selected,"levels":int(count.value)}))
	toggle.pressed.connect(func():
		if not toggle.disabled:
			changed.emit({"type":"setActive","buildingId":selected,"active":not current.active}))

func select_region(id: int, facility := 0):
	if region == id and not facility: return
	region = id
	if not id or facility: page = 0
	hide()
	current = {}
	selected = facility
	list_key = ""
	method_key = ""
	for picker in [members,buildings]: picker.get_popup().hide()
	requested.emit(id,facility)

func set_locked(value: bool):
	locked = value
	if locked:
		for picker in [members,buildings]: picker.get_popup().hide()
	update_actions()

func update_actions():
	actions.set_locked(locked or current.is_empty())
	members.disabled = locked
	buildings.disabled = locked
	change.disabled = locked or not change.visible or not current.get("actions") or current.actions.upgradeMax <= 0
	count.editable = not change.disabled
	toggle.disabled = locked or current.is_empty() or not current.canToggle
	for link in upgrades.get_children(): link.disabled = locked or current.is_empty()
	for link in ownership_links.get_children(): link.disabled = locked or current.is_empty()

func update_view(data: Dictionary, cities: Array):
	if data.regionId != region or not region: return
	if current.get("id") != data.get("id"): more.button_pressed = false
	for node in [building_header,staffing,kpis,more]: node.visible = not data.list.is_empty()
	current = data
	show()
	Art.empty_state(summary,data.list.is_empty())
	if data.list.is_empty():
		holders.hide()
		actions.hide()
		page = 0
		tabs.hide()
		report.hide()
		operations.show()
		summary.text = tr("건물 0개")
		if summary.has_meta("hint"): summary.remove_meta("hint")
		for node in [next_tier,count,members,buildings,change,toggle,owners,upgrades,ownership_links,shares,share_detail]: node.hide()
		owner_id = ""
		list_key = ""
		method_key = ""
		current = {}
		content_ready.emit()
		return
	buildings.show()
	tabs.show()
	tabs.get_child(3).visible = data.get("actions") != null
	tabs.get_child(4).visible = data.get("holders") != null
	if not tabs.get_child(4).visible and page == 4: page = 0
	holders.cities = cities
	if not tabs.get_child(3).visible and page == 3: page = 0
	owners.show()
	var key := JSON.stringify([TranslationServer.get_locale(),data.list,data.id])
	if key != list_key:
		list_key = key
		buildings.clear()
		members.clear()
		var groups := {}
		for b in data.list:
			var family: String = {"tailor":"textile","cabinet":"furniture"}.get(b.get("type",""),b.get("type",b.name))
			if not groups.has(family): groups[family] = []
			groups[family].append(b)
		for family in groups:
			var group: Array = groups[family]
			var total := 0
			var active := false
			for b in group:
				total += int(b.level)
				if b.id==data.id: active = true
			var label := tr({"textile":"의복","furniture":"가구"}.get(family,group[0].name))
			var level := tr("%d레벨") % total
			buildings.add_item(label+"  ·  "+level)
			buildings.set_item_metadata(buildings.item_count-1,group[0].id)
			if not active: continue
			buildings.select(buildings.item_count-1)
			Art.hint(buildings,label,level)
			for item in group:
				members.add_item("T%d · %s · %s · %s #%d" % [item.get("tier",1),tr(item.name),tr(item.owner),tr("%d레벨") % item.level,item.id])
				members.set_item_metadata(members.item_count-1,item.id)
				if item.id==data.id:
					members.select(members.item_count-1)
					picture.texture = Art.icon(Art.tier_key("b-"+item.get("type",""),item.get("tier",1)))
		members.visible = members.item_count>1
	if selected != int(data.id):
		selected = int(data.id)
		requested.emit(region,selected)
	var econ: Dictionary = data.econ
	var ledger: Dictionary = econ.day
	summary.text = tr("%s  ·  고용 %s / %s명") % [tr("가동") if data.active else tr("중지"),UI.number(econ.employed),UI.number(econ.jobs)]
	var gap := float(econ.employed)-float(econ.jobs)
	var heading := tr("고용 %s명  ·  현재 일자리 %s개") % [UI.full_number(econ.employed),UI.full_number(econ.jobs)]
	var note := tr("시설 티어와 레벨, 가동률에 따라 필요한 인원이 달라집니다.")
	if gap >= 0.5:
		note += tr("\n현재 고용 인원이 필요한 인원보다 %s명 많습니다.") % UI.full_number(gap)
	elif gap <= -0.5:
		note += tr("\n고용 인원이 필요한 인원보다 %s명 적습니다.") % UI.full_number(-gap)
	if data.has("utilization"): note += tr("\n자동 가동률 %.1f%%") % (100*data.utilization)
	for control in [summary,staffing]: Art.hint(control,heading,note+tr("\n종사자 탭에서 직종별 내역을 봅니다."))
	staffing.value = clampf(100.0*econ.employed/econ.jobs,0,100) if econ.jobs > 0 else 0.0
	daily.text = "ƒ" + UI.number(ledger.profit)
	weekly.text = "ƒ" + UI.number(econ.profitWeek)
	Art.hint(daily,tr("일 이익  ·  ƒ")+UI.full_number(ledger.profit),tr("하루 매출에서 원료비와 임금을 뺀 금액입니다.\n매출 ƒ%s\n원료 ƒ%s  ·  임금 ƒ%s") % [UI.full_number(ledger.sales),UI.full_number(ledger.inputs),UI.full_number(ledger.wages)])
	Art.hint(weekly,tr("주간 추정 이익  ·  ƒ")+UI.full_number(econ.profitWeek),tr("최근 일 이익의 이동평균을 7일치로 환산합니다. 오늘 흑자여도 최근에 손실이 컸다면 음수로 보일 수 있습니다."))
	daily.add_theme_color_override("font_color",Art.MINT if ledger.profit >= 0 else Art.CORAL)
	weekly.add_theme_color_override("font_color",Art.MINT if econ.profitWeek >= 0 else Art.CORAL)
	ledger_chart.update(ledger.sales,ledger.inputs,ledger.wages)
	ledger_detail.text = ""
	var signature := JSON.stringify([TranslationServer.get_locale(),data.id,data.method,data.methods])
	var tier := int(data.get("tier",1))
	var target: Dictionary = data.methods[tier] if tier<data.methods.size() else {}
	summary.text += "\nT%d  ·  %s" % [tier,tr(data.methods[tier-1].name)]
	if data.get("freightOwner"):
		summary.text += "  ·  "+tr(data.freightOwner)
		summary.text += "\n"+tr("일 운송료 수입 ƒ%s") % UI.number(ledger.sales)
		Art.hint(summary,tr("운송료 정산"),tr("무역회사는 화물 50개당 구간별 운송 1단위를 구매합니다. 국영 시설의 운송료는 국고에 들어갑니다."))
	if data.has("utilization"): ledger_detail.text = tr("자동 가동률 %.1f%%") % (100*data.utilization)
	if signature != method_key:
		method_key = signature
		count.value = 1
		for link in upgrades.get_children():
			upgrades.remove_child(link)
			link.queue_free()
		if data.editable and target.get("requires"):
			var link := Button.new()
			link.text = tr("%s → %s 연구") % [tr(target.name),tr(target.requires)]
			link.pressed.connect(research.emit.bind(target.tech))
			upgrades.add_child(link)
	upgrades.visible = data.editable and target.get("requires")!=null
	next_tier.visible = data.editable and not target.is_empty()
	change.visible = next_tier.visible and not upgrades.visible
	var maximum := int(data.actions.upgradeMax) if data.get("actions") else 0
	count.visible = change.visible and maximum > 0
	if next_tier.visible:
		var people := 0
		for n in target.get("workers",{}).values(): people += int(n)
		next_tier.text = "T%d  →  T%d  %s  ·  %d명/레벨" % [tier,tier+1,tr(target.name),people]
		for output in target.get("products",[]): next_tier.text += "  ·  %s %s" % [tr(output.name),UI.number(output.quantity)]
		change.text = tr("승급 공사")+"  ·  50%"
		Art.hint(change,tr("승급 공사"),"선택한 수량만 다음 티어로 교체합니다. 같은 수량을 건설할 때 필요한 건설점의 절반을 사용합니다. Ctrl 또는 Shift를 누르면 대기열 맨 앞에 넣습니다.")
		count.min_value = mini(1,maximum)
		count.max_value = maximum
		if change.visible and maximum == 0 and data.get("actions"):
			var a: Dictionary = data.actions
			if a.shrinking or (not a.freeLevels and a.get("demolishing",0)): change.text = tr("철거 대기 중")
			elif not a.freeLevels: change.text = tr("승급 예약 완료")
			elif a.get("full",false): change.text = tr("동시 공사 한도 도달")
			else: change.text = tr("건축사무소 필요")
			Art.hint(change,tr("승급 공사"),change.text)
	toggle.visible = data.canToggle
	toggle.text = tr("가동 중지") if data.active else tr("가동 재개")
	update_ownership(data,cities)
	update_actions()
	show_page(page)
	content_ready.emit()

func display_share():
	share_detail.hide()
	for item in shares.entries:
		if item.id == owner_id:
			share_detail.text = "%s  ·  %.2f%%\n%s" % [item.name,item.size*100,item.explanation]
			share_detail.show()
			break
	if not share_detail.visible: owner_id = ""
	shares.active = owner_id
	shares.queue_redraw()

func update_ownership(data: Dictionary, cities: Array):
	var econ: Dictionary = data.econ
	var links := []
	var slices := []
	var total := 0.0
	var explanation := tr("지난주 소유주에게 지급한 금액입니다. 지분은 건물 전체 레벨 중 소유한 레벨의 비율입니다.")
	shares.palette = {}
	owners.text = tr("지난주 배당 ƒ") + UI.number(econ.dividendsWeek)
	if econ.get("hasReserve",false):
		owners.text += tr("\n유보 자산 ƒ%s / ƒ%s") % [UI.number(econ.reserve),UI.number(econ.reserveCap)]
		explanation += tr("\n유보 자산은 건물이 배당하지 않고 남겨 둔 돈입니다.\nƒ%s / ƒ%s  ·  지난주 증감 ƒ%s") % [UI.full_number(econ.reserve),UI.full_number(econ.reserveCap),UI.full_number(econ.reserveWeek)]
	Art.hint(owners,tr("지난주 배당  ·  ƒ")+UI.full_number(econ.dividendsWeek),explanation)
	for owner in econ.owners:
		if owner.share <= 0: continue
		var detail := tr("%d레벨 · %.2f%% · ƒ%s") % [owner.levels,owner.share*100,UI.number(owner.dividendWeek)]
		var name_text := tr("국가")
		if owner.owner == "state":
			owners.text += tr("\n국가  ") + detail
		else:
			name_text = tr(cities[int(owner.regionId)-1].name) + (" "+tr("무역회사") if owner.owner == "trading_post" else (tr(" 저택") if owner.owner == "manor" else tr(" 금융가")))
			links.append([owner.regionId,owner.ownerBuildingId,name_text + "\n" + detail])
		var key := "%d:%d" % [data.id,owner.get("ownerBuildingId",0)]
		shares.palette[key] = SHARE_COLORS[slices.size()%SHARE_COLORS.size()]
		total += owner.share
		slices.append({"id":key,"name":name_text,"short":name_text.get_slice(" ",name_text.count(" ")),
			"size":owner.share,"value":tr("지분"),"explanation":tr("%d레벨  ·  지난주 배당 ƒ%s") % [owner.levels,UI.full_number(owner.dividendWeek)]})
	shares.summary = tr("현재 소유한 건물 레벨을 기준으로 계산합니다.")
	shares.total_text = tr("%d곳") % slices.size() if slices.size() > 1 and is_equal_approx(total,1.0) else ""
	shares.update_view(slices if shares.total_text else [],owner_id)
	display_share()
	for id in econ.get("ownerless",{}):
		owners.text += tr("\n기타 배당 ƒ") + UI.number(econ.ownerless[id])
	if data.get("holdings") != null:
		var holdings: Array = data.holdings.filter(func(item): return item.kind == "rent" or item.share > 0)
		if not holdings.is_empty(): owners.text += tr("\n보유 지분·지대 %d건") % holdings.size()
		for item in holdings:
			var share := tr("지대") if item.kind == "rent" else "%.2f%%" % (item.share*100)
			var symbol := Art.tier_key("b-"+item.type,int(item.get("tier",1))) if item.has("type") else ""
			links.append([item.regionId,item.id,"%s · %s #%d\n%s" % [tr(cities[int(item.regionId)-1].name),tr(item.name),item.id,share],symbol])
	ownership_links.visible = not links.is_empty()
	while ownership_links.get_child_count() < links.size():
		var b := Button.new()
		b.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		b.pressed.connect(func(): visit.emit(b.get_meta("region"),b.get_meta("facility")))
		ownership_links.add_child(b)
	for i in ownership_links.get_child_count():
		var b: Button = ownership_links.get_child(i)
		b.visible = i < links.size()
		if b.visible:
			b.set_meta("region",int(links[i][0]))
			b.set_meta("facility",int(links[i][1]))
			b.text = links[i][2]
			if links[i].size() > 3 and links[i][3]: Art.badge(b,links[i][3],28)
			else: b.icon = null
			Art.hint(b,b.text.get_slice("\n",0),tr("소유·보유 관계를 따라 해당 건물로 이동합니다.\n")+b.text.get_slice("\n",1))

func show_page(index: int):
	page = index
	for i in tabs.get_child_count(): tabs.get_child(i).set_pressed_no_signal(i == page)
	operations.visible = page == 0
	report.visible = page in [1,2]
	actions.visible = page == 3
	holders.visible = page == 4
	if page == 0 or current.is_empty(): return
	if page == 4:
		holders.update_view(current.id,current.holders)
		return
	if page == 3:
		actions.update_view(int(current.id),current.actions)
		return
	if page == 2: report.workers(current)
	else: report.production(current)
