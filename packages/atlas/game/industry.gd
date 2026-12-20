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
var buildings := OptionButton.new()
var method := OptionButton.new()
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
	for picker in [buildings,method]:
		picker.clip_text = true
		picker.fit_to_longest_item = false
		picker.custom_minimum_size.y = 30
		picker.get_popup().max_size = Vector2i(330,320)
		picker.get_popup().add_theme_font_override("font",UI.FONT)
	add_child(building_header)
	building_header.add_child(picture)
	building_header.add_child(buildings)
	buildings.size_flags_horizontal = Control.SIZE_EXPAND_FILL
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
	operations.add_child(method)
	operations.add_child(change)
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
	buildings.item_selected.connect(func(i):
		selected = int(buildings.get_item_metadata(i))
		current = {}
		update_actions()
		requested.emit(region,selected))
	method.item_selected.connect(func(_i): update_actions())
	change.pressed.connect(func():
		if not change.disabled:
			changed.emit({"type":"setMethod","buildingId":selected,"methodId":method.get_selected_metadata()}))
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
	for picker in [buildings,method]: picker.get_popup().hide()
	requested.emit(id,facility)

func set_locked(value: bool):
	locked = value
	if locked:
		for picker in [buildings,method]: picker.get_popup().hide()
	update_actions()

func update_actions():
	actions.set_locked(locked or current.is_empty())
	buildings.disabled = locked
	method.disabled = locked or current.is_empty() or not current.editable
	change.disabled = method.disabled or method.get_selected_metadata() == current.method
	toggle.disabled = locked or current.is_empty() or not current.canToggle
	for link in upgrades.get_children(): link.disabled = locked or current.is_empty()
	for link in ownership_links.get_children(): link.disabled = locked or current.is_empty()

func update_view(data: Dictionary, cities: Array):
	if data.regionId != region or not region: return
	if current.get("id") != data.get("id"): more.button_pressed = false
	for node in [building_header,staffing,kpis,more]: node.visible = not data.list.is_empty()
	current = data
	show()
	if data.list.is_empty():
		holders.hide()
		actions.hide()
		page = 0
		tabs.hide()
		report.hide()
		operations.show()
		summary.text = tr("이 지역에는 건물이 없습니다.")
		if summary.has_meta("hint"): summary.remove_meta("hint")
		for node in [buildings,method,change,toggle,owners,upgrades,ownership_links,shares,share_detail]: node.hide()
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
	var key := JSON.stringify([TranslationServer.get_locale(),data.list])
	if key != list_key:
		list_key = key
		buildings.clear()
		for b in data.list:
			buildings.add_item(tr("%s · %s %d레벨 #%d") % [tr(b.owner),tr(b.name),b.level,b.id])
			buildings.set_item_metadata(buildings.item_count-1,b.id)
	for i in data.list.size():
		if data.list[i].id == data.id:
			buildings.select(i)
			var selected_entry: Dictionary = data.list[i]
			var label := tr(selected_entry.name)
			var level := tr("%d레벨") % selected_entry.level
			buildings.text = label + "  ·  " + level
			var font := buildings.get_theme_font("font")
			var px := 14
			while px > 11 and font.get_string_size(buildings.text,HORIZONTAL_ALIGNMENT_LEFT,-1,px).x > 177:
				px -= 1
			buildings.add_theme_font_size_override("font_size",px)
			Art.hint(buildings,label+" #%d" % data.id,tr(selected_entry.owner)+"  ·  "+level)
			picture.texture = Art.icon("b-" + data.list[i].get("type",""))
			break
	if selected != int(data.id):
		selected = int(data.id)
		requested.emit(region,selected)
	var econ: Dictionary = data.econ
	var ledger: Dictionary = econ.day
	summary.text = tr("%s  ·  고용 %s / %s명") % [tr("가동") if data.active else tr("중지"),UI.number(econ.employed),UI.number(econ.jobs)]
	var gap := float(econ.employed)-float(econ.jobs)
	var heading := tr("고용 %s명  ·  현재 일자리 %s개") % [UI.full_number(econ.employed),UI.full_number(econ.jobs)]
	var note := tr("생산 방식과 레벨, 가동률에 따라 필요한 인원이 달라집니다.")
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
	method.visible = data.editable and data.methods.size() > 1
	change.visible = method.visible
	upgrades.visible = method.visible
	if signature != method_key:
		method_key = signature
		method.clear()
		for link in upgrades.get_children():
			upgrades.remove_child(link)
			link.queue_free()
		for item in data.methods:
			var suffix := tr(" · %s 필요") % tr(item.requires) if item.requires and data.editable else ""
			method.add_item(tr(item.name) + suffix)
			var i := method.item_count-1
			method.set_item_metadata(i,item.id)
			method.set_item_disabled(i,item.requires != null)
			if item.id == data.method: method.select(i)
			if item.requires and data.editable:
				var link := Button.new()
				link.text = tr("%s → %s 연구") % [tr(item.name),tr(item.requires)]
				link.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
				link.custom_minimum_size.y = 30
				link.pressed.connect(research.emit.bind(item.tech))
				upgrades.add_child(link)
	if not method.visible: summary.text += tr("\n생산 방식 · ") + method.get_item_text(method.selected)
	if data.has("utilization"): ledger_detail.text = tr("자동 가동률 %.1f%%") % (100*data.utilization)
	change.text = tr("방식 변경 · 경험치 절반 감소")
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
		var detail := tr("%d레벨 · %.2f%% · ƒ%s") % [owner.levels,owner.share*100,UI.number(owner.dividendWeek)]
		var name_text := tr("국가")
		if owner.owner == "state":
			owners.text += tr("\n국가  ") + detail
		else:
			name_text = tr(cities[int(owner.regionId)-1].name) + (tr(" 저택") if owner.owner == "manor" else tr(" 금융가"))
			links.append([owner.regionId,owner.ownerBuildingId,name_text + "\n" + detail])
		if owner.share <= 0: continue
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
		owners.text += tr("\n보유 지분·지대 %d건") % data.holdings.size()
		for item in data.holdings:
			var share := tr("지대") if item.kind == "rent" else "%.2f%%" % (item.share*100)
			links.append([item.regionId,item.id,"%s · %s #%d\n%s" % [tr(cities[int(item.regionId)-1].name),tr(item.name),item.id,share]])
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
