extends PanelContainer

signal action(args: Array)
signal page_requested(key: String)
const UI = preload("res://time_controls.gd")
const Art = preload("res://visuals.gd")
const PAGE_ICONS := {"research":"ev-research","projects":"ev-build","budget":"coin","economy":"b-workshop","laws":"ev-seize","politics":"crest","news":"bell","trends":"ev-price"}
const PAGE_HELP := {
	"research":"기술을 선택해 효과와 선행 연구를 확인합니다. 시작 버튼으로 연구를 지시합니다.",
	"projects":"왕실과 민간 공사의 진행률을 확인하고 왕실 사업 순서를 조정합니다.",
	"budget":"주간 수입과 지출, 정책 단계별 예상 순수지와 신용 한도를 확인합니다.",
	"economy":"왕국별 산업구조와 일손, 상품 수급을 한눈에 봅니다.",
	"laws":"현행 법을 눌러 세법, 투자법, 복지법의 개정 조건을 비교합니다.",
	"politics":"왕국별 이해집단의 영향력과 정책에 대한 승인도를 봅니다.",
	"news":"왕국 소식을 검색하고 위험 발생 시 자동 정지를 설정합니다.",
	"trends":"월별 왕국·직종·상품·건물·노동 통계를 기간별로 비교합니다."}
const PAGES := {"research":"연구","projects":"공사","budget":"예산","economy":"경제","laws":"법률","politics":"정치","news":"소식","trends":"통계"}
const HOTKEYS := {KEY_R:"research",KEY_C:"projects",KEY_B:"budget",KEY_E:"economy",KEY_L:"laws",KEY_P:"politics",KEY_N:"news",KEY_T:"trends"}
const LAW_NAMES := {"land":"토지세","poll":"인두세","income":"소득세","nobles":"귀족만","upper":"전문가까지","middle":"기술자까지","lower":"노동자·농부까지","none":"복지 없음","poor":"구빈법","wage":"임금 보조","universal":"보편 보장"}
const LAW_TYPES := {"tax":["세법","setTaxLaw"],"invest":["투자법","setInvestLaw"],"welfare":["복지법","setWelfareLaw"]}
const LAW_EFFECTS := {
	"land":"소작농에게 1인당 정액을 걷습니다.",
	"poll":"소작농을 제외한 주민에게 1인당 정액을 걷습니다.",
	"income":"소작농을 제외한 주민의 임금과 배당에 과세합니다. 자급 소득은 면세입니다.",
	"nobles":"상급·하급 귀족만 금융가 지분을 살 수 있습니다.",
	"upper":"귀족과 전문가가 금융가 지분을 살 수 있습니다.",
	"middle":"귀족, 전문가, 기술자가 금융가 지분을 살 수 있습니다.",
	"lower":"귀족, 전문가, 기술자, 노동자와 농부가 금융가 지분을 살 수 있습니다.",
	"none":"왕실이 복지 급여를 지급하지 않습니다.",
	"poor":"소작농과 실업자에게 부족한 소득을 보조합니다.",
	"wage":"임금 일자리에서 일하는 주민에게 부족한 소득을 보조합니다.",
	"universal":"소작농, 실업자와 임금 근로자에게 부족한 소득을 보조합니다."}
const BUDGET := {"tax":"세금","wages":"정부 임금","stateFirms":"국영 사업 손익","build":"왕실 공사","welfare":"복지","tariffs":"관세","mint":"주조","goods":"원료","interest":"국채 이자"}
const ACCOUNT_COLORS := {
	"tax":Color("77dcb9"),"mint":Color("f7ca71"),"tariffs":Color("88c4fa"),
	"wages":Color("e8ae67"),"stateFirms":Color("f18a79"),"build":Color("be9def"),
	"goods":Color("7ac7d8"),"welfare":Color("aed575"),"interest":Color("f098c4")
}
const ACCOUNT_HELP := {
	"tax":"현재 세법에 따라 주민에게 거두는 돈입니다. 세금 단계와 주민의 저축액, 징수율에 따라 달라집니다.",
	"wages":"행정청과 학교 직원에게 국고에서 지급하는 임금입니다. 건축사무소 임금은 국영 사업 손익에 포함됩니다.",
	"stateFirms":"왕실 소유 생산 건물과 건축사무소의 매출에서 원료비와 임금을 뺀 값입니다. 적자는 국고에서 메웁니다.",
	"build":"왕실이 공사를 맡기며 건축사무소에 내는 수수료입니다. 사무소가 받은 돈은 국영 사업 매출에도 잡힙니다.",
	"welfare":"복지법에 따라 대상 주민에게 지급하는 지원금입니다. 복지 단계로 지급 규모를 조절합니다.",
	"tariffs":"우리 왕국이 거둔 수입 관세와 수출 관세의 합계입니다. 양국은 같은 화물가에 각자의 세율을 적용해 자기 국고에 귀속합니다.",
	"mint":"왕실이 매주 새 화폐를 발행해 국고에 넣는 수입입니다. 기본 발행액에 왕국의 주간 총생산에 비례한 금액을 더합니다.",
	"goods":"행정청과 학교가 운영에 필요한 물품을 사는 비용입니다. 국영 생산 건물의 원료비는 국영 사업 손익에 포함됩니다.",
	"interest":"왕실이 국채로 빌린 돈에 대해 내는 이자입니다. 빚이 많거나 이율이 높을수록 지출이 늘어납니다."
}
var page := "research"
var loaded_page := ""
var last_closed := {}
const ACCOUNT_ICONS := {"tax":"coin","wages":"wages","stateFirms":"state-firms","build":"ev-build","welfare":"welfare","tariffs":"m-ship","goods":"materials","interest":"interest","mint":"mint"}
var tabs := {}
var scroll := ScrollContainer.new()
var research_top := VBoxContainer.new()
var body := VBoxContainer.new()
var research_notice := Label.new()
var needs_research := false
var data := {}
var cities := []
var techs := {}
var selected_tech := ""
var tech_filter := "전체"
var import_good := "grain"
var import_origin := 0
var exporting := false
var graph_open := false
var grip := preload("res://window_grip.gd").new()
var successors := {}
var locked := true
var fields := {}
var signature := ""
var cancel_id := -1
var private_projects := false
var project_filter := 0
var project_sort := 0
var project_details := {}
var compare_policy := ""
var expanded_law := ""
var last_read := -1
var news_limit := 40

func _ready():
	hide()
	theme = UI.panel_theme(14)
	add_theme_stylebox_override("panel",Art.window_frame())
	var column := VBoxContainer.new()
	add_child(column)
	var header := HBoxContainer.new()
	header.add_theme_constant_override("separation",2)
	column.add_child(header)
	for key in PAGES:
		var tab := button(header,PAGES[key],open.bind(key))
		Art.badge(tab,PAGE_ICONS[key],26)
		Art.hint(tab,PAGES[key]+"  ·  "+OS.get_keycode_string(HOTKEYS.find_key(key)),PAGE_HELP[key])
		tab.icon_alignment = HORIZONTAL_ALIGNMENT_CENTER
		tab.vertical_icon_alignment = VERTICAL_ALIGNMENT_TOP
		tab.add_theme_font_size_override("font_size",12)
		tab.custom_minimum_size = Vector2(30,54)
		tab.toggle_mode = true
		tab.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		tabs[key] = tab
	Art.window_button(button(header,"×",close))
	column.add_child(HSeparator.new())
	column.add_child(research_notice)
	research_notice.hide()
	research_notice.text = "연구 선택 필요  ·  시간 정지"
	Art.hint(research_notice,"연구","연구 선택 필요  ·  시간 정지\n기술을 고르고 ‘연구 시작’을 누르세요.")
	research_notice.add_theme_stylebox_override("normal",Art.box(Color("57341d"),9,6))
	research_notice.add_theme_color_override("font_color",Color("ffe29a"))
	research_notice.add_theme_font_size_override("font_size",16)
	research_notice.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	column.add_child(research_top)
	research_top.hide()
	column.add_child(scroll)
	scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	scroll.follow_focus = true
	scroll.mouse_force_pass_scroll_events = false
	scroll.add_child(body)
	body.add_theme_constant_override("separation",7)
	body.minimum_size_changed.connect(fit_body,CONNECT_DEFERRED)
	body.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	grip.attach(self,"management")

func button(parent: Control, caption: String, callback: Callable) -> Button:
	var b := Button.new()
	b.text = caption
	b.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	b.custom_minimum_size = Vector2(34,32)
	b.pressed.connect(callback)
	parent.add_child(b)
	return b

func line(text: String, px := 14) -> Label:
	var label := Label.new()
	label.text = text
	label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	label.add_theme_font_size_override("font_size",px)
	body.add_child(label)
	return label

func row() -> HBoxContainer:
	var group := HBoxContainer.new()
	group.add_theme_constant_override("separation",6)
	body.add_child(group)
	return group

func cell(group: Container, text: String) -> Label:
	var label := Label.new()
	label.text = text
	label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	group.add_child(label)
	return label

func fit_body():
	if visible and loaded_page == page and get_viewport_rect().size.x / scale.x >= 810:
		place(scale.x)

func place(density: float):
	scale = Vector2.ONE * density
	var area := get_viewport_rect().size / density
	if fields.has("graph_count"): fields.graph_count.visible = area.x >= 740
	var bottom := area.y - (116 if area.x <= 660 else 90)
	var graph := page == "research" and graph_open
	var span := clampf(bottom-124,115,610 if graph else 550)
	var height := span
	if area.x >= 810:
		span = clampf(bottom-124,115,Art.DESKTOP_WINDOW_HEIGHT)
		height = span
		if loaded_page == page:
			height = minf(span,get_combined_minimum_size().y+body.get_combined_minimum_size().y+6)
	size = Vector2(minf(968 if graph else 404,area.x-20),height)
	grip.place(Vector2(area.x-size.x-10 if area.x < 540 else area.x-size.x-84,bottom-span) * density)

func reset(catalog: Array, locations: Array):
	needs_research = false
	close()
	last_closed = {}
	cities = locations
	selected_tech = ""
	private_projects = false
	project_filter = 0
	project_sort = 0
	project_details.clear()
	tech_filter = "전체"
	graph_open = catalog.size()>5
	last_read = -1
	news_limit = 40
	techs.clear()
	successors.clear()
	for tech in catalog:
		techs[tech.id] = tech
		successors[tech.id] = []
	for tech in catalog:
		for id in tech.requires: successors[id].append(tech.id)

func close():
	if visible and loaded_page == page:
		last_closed = {"page":page,"signature":signature,"scroll":scroll.scroll_vertical}
	hide()
	page_requested.emit("")

func require_research():
	needs_research = true
	graph_open = true
	tech_filter = "가능"
	if page != "research" or selected_tech not in data.get("available",[]): selected_tech = ""
	open("research")

func open(key: String):
	if locked: return
	if visible or last_closed.get("page") != key: last_closed = {}
	research_notice.visible = key == "research" and needs_research
	loaded_page = ""
	if key != page: expanded_law = ""
	compare_policy = ""
	cancel_id = -1
	if key=="research" and page!=key and selected_tech.is_empty() and techs.size()>5: graph_open = true
	page = key
	place(scale.x)
	show()
	for id in tabs: tabs[id].set_pressed_no_signal(id == page)
	signature = ""
	scroll.scroll_vertical = 0
	page_requested.emit(page)

func order(cmd: Dictionary):
	if not locked and visible:
		action.emit(["royal",JSON.stringify(cmd)])

func jump(id: int):
	close()
	action.emit(["pick",id,true])

func clear(keep: Control = null):
	research_top.hide()
	for child in research_top.get_children():
		research_top.remove_child(child)
		child.queue_free()
	body.add_theme_constant_override("separation",7)
	fields.clear()
	for child in body.get_children():
		if child == keep: continue
		body.remove_child(child)
		child.queue_free()

func refresh_language():
	if not visible or page != loaded_page: return
	if page == "research":
		var query: String = fields.search.input.text if fields.has("search") else ""
		signature = ""
		research()
		if not query.is_empty() and fields.has("search"):
			fields.search.input.text = query
			fields.search.refresh(query)
	elif page in ["budget","economy","laws","politics","projects","news","trends"]:
		update(page,data)

func update(key: String, values: Dictionary):
	if not visible or page != key: return
	loaded_page = key
	data = values
	match page:
		"research": research()
		"projects": projects()
		"budget": budget()
		"laws": laws()
		"politics":
			if signature != "politics":
				clear()
				signature = "politics"
				fields.politics = preload("res://politics.gd").new()
				body.add_child(fields.politics)
			fields.politics.update_view(data)
		"news": news()
		"economy":
			if signature != "economy":
				clear()
				signature = "economy"
				fields.economy = preload("res://economy.gd").new()
				fields.economy.topic_requested.connect(show_trend)
				body.add_child(fields.economy)
			fields.economy.update_view(data)
		"trends":
			if signature != "trends":
				clear()
				signature = "trends"
				fields.chart = preload("res://trends.gd").new()
				fields.chart.requested.connect(func(topic): action.emit(["trend_topic",topic]))
				fields.chart.visit.connect(visit_building)
				body.add_child(fields.chart)
			fields.chart.set_history(data)
	if not last_closed.is_empty():
		var prior := last_closed
		last_closed = {}
		if prior.scroll > 0 and signature == prior.signature: restore_offset(prior)

func restore_offset(prior: Dictionary):
	await get_tree().process_frame
	await get_tree().process_frame
	if visible and page == prior.page and signature == prior.signature and scroll.scroll_vertical == 0:
		scroll.scroll_vertical = prior.scroll

func tech_status(id: String) -> String:
	if id in data.known: return "완료"
	if id == data.current: return "연구 중"
	return "가능" if id in data.available else "잠김"

func tech_links(title: String, ids: Array):
	if ids.is_empty(): return
	line(title)
	var links := HFlowContainer.new()
	body.add_child(links)
	fields[title] = links
	for id in ids:
		button(links,tr(techs[id].name) + " · " + tr(tech_status(id)),choose_tech.bind(id))

func filter_tech(key: String):
	tech_filter = key
	open("research")

func collect_path(id: String, path: Array):
	if id in data.known or id in path: return
	for required in techs[id].requires:
		collect_path(required,path)
	path.append(id)

func build_path():
	var path := []
	collect_path(selected_tech,path)
	if path.size() < 2: return
	fields.path = path
	fields.path_summary = line("",15)
	fields.path_links = {}
	for id in path:
		var link := button(body,"",choose_tech.bind(id))
		link.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		link.disabled = id == selected_tech
		link.add_theme_color_override("font_disabled_color",UI.GOLD)
		fields.path_links[id] = link

func update_path():
	if not fields.has("path"): return
	var remaining := 0.0
	for i in fields.path.size():
		var id: String = fields.path[i]
		var cost := maxf(0,techs[id].cost - data.progress.get(id,0))
		remaining += cost
		fields.path_links[id].text = tr("%d. %s · %s · %s점") % [i+1,tr(techs[id].name),tr(tech_status(id)),UI.number(cost)]
	fields.path_summary.text = tr("목표까지 남은 연구 %d개 · %s점") % [fields.path.size(),UI.number(remaining)]
	if data.points > 0:
		fields.path_summary.text += tr("\n지난주 속도로 약 %d주") % ceili(remaining/data.points)

func fit_unlocks(target: GridContainer):
	var count := target.get_child_count()
	var columns := clampi(floori(target.size.x / 284),1,3)
	# Keep four unlocks in two balanced rows instead of leaving one orphan.
	target.columns = mini(columns,2 if count == 4 else maxi(count,1))

func show_unlocks(target: GridContainer, tech: Dictionary):
	if not target.resized.is_connected(fit_unlocks.bind(target)):
		target.resized.connect(fit_unlocks.bind(target))
	var en := TranslationServer.get_locale() == "en"
	var key := str(tech.id) + TranslationServer.get_locale()
	if target.get_meta("selection","") == key: return
	target.set_meta("selection",key)
	for child in target.get_children():
		target.remove_child(child)
		child.queue_free()
	var items: Array = tech.get("rewards",[]).duplicate()
	if items.is_empty():
		for text in tech.unlocks:
			items.append({"kind":"other","title":tr(text),"icon":"ev-research"})
	if items.is_empty():
		for next in successors.get(tech.id,[]):
			items.append({"kind":"next","title":tr(techs[next].name),"icon":"ev-research"})
	if items.is_empty():
		cell(target,tr("추가 해금 없음"))
		return
	for item in items:
		var kind: String = item.kind
		var tint: Color = {"build":Art.MINT,"tier":Art.GOLD,"policy":Color("a7caff")}.get(kind,Art.SOFT)
		var card := PanelContainer.new()
		card.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		var style := Art.box(Color("17323a"),6,4)
		style.border_color = tint
		style.border_width_left = 3
		card.add_theme_stylebox_override("panel",style)
		target.add_child(card)
		var content := HBoxContainer.new()
		card.add_child(content)
		content.add_theme_constant_override("separation",8)
		var icon_key := Art.tier_key(item.icon,item.get("tier",1))
		content.add_child(Art.picture(icon_key if Art.icon(icon_key) else "ev-research",30))
		var lines := VBoxContainer.new()
		lines.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		lines.add_theme_constant_override("separation",1)
		content.add_child(lines)
		var title: String = item.get("titleEn",item.title) if en else item.title
		var detail: String = item.get("detailEn" if en else "detail","")
		var tag: String = {"build":tr("건설"),"tier":tr("승급"),"policy":tr("정책 해금"),"next":tr("후속 연구 조건"),"other":tr("연구 효과")}[kind]
		if item.has("tier"): tag += "  T%d" % item.tier
		var caption := cell(lines,tag + ("   ·   "+title if detail else ""))
		caption.add_theme_color_override("font_color",tint)
		caption.add_theme_font_size_override("font_size",13)
		var value := cell(lines,detail if detail else title)
		value.add_theme_font_size_override("font_size",16)
		for label in [caption,value]:
			label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			label.max_lines_visible = 2
			label.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
		Art.hint(card,tag+"  ·  "+title,detail if detail else title)
	fit_unlocks(target)

func graph_detail(id: String):
	selected_tech = id
	var tech: Dictionary = techs[id]
	var route := []
	collect_path(id,route)
	var remaining := 0.0
	for step in route: remaining += maxf(0,techs[step].cost-data.progress.get(step,0))
	fields.begin.text = tr("연구 변경" if data.current else "연구 시작") if id in data.available and id!=data.current else tr(tech_status(id))
	fields.begin.disabled = locked or id not in data.available or data.current==id
	show_unlocks(fields.effect,tech)
	fields.graph_name.text = tr(tech.name) + "  ·  " + tr(tech_status(id))
	fields.graph_cost.text = tr("목표까지 %s점") % UI.number(remaining)
	fields.graph_cost.visible = remaining > 0
	Art.hint(fields.graph_name,tech.name,"\n".join(tech.unlocks.map(func(t): return tr(t))) if tech.unlocks else tr("추가 해금 없음"))

func show_graph():
	graph_open = true
	place(scale.x)
	scroll.scroll_vertical = 0
	research()

func research_graph():
	var next := JSON.stringify(["graph",data.known,data.current,data.available])
	if signature != next:
		signature = next
		clear()
		var pinned := size.x >= 720 and size.y >= 490
		research_top.visible = pinned
		var host := research_top if pinned else body
		var header := HBoxContainer.new()
		host.add_child(header)
		fields.graph_name = cell(header,"")
		fields.graph_name.add_theme_font_size_override("font_size",17)
		fields.graph_name.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		fields.graph_name.max_lines_visible = 2
		fields.graph_name.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
		if pinned:
			var count := Label.new()
			count.text = "%s  %d / %d" % [tr("완료"),data.known.size(),techs.size()]
			count.add_theme_color_override("font_color",Art.MINT)
			count.add_theme_stylebox_override("normal",Art.box(Color("104c3d"),6,5))
			header.add_child(count)
			fields.graph_count = count
		fields.begin = button(header,"",func(): change_research(selected_tech))
		Art.primary(fields.begin)
		fields.effect = GridContainer.new()
		host.add_child(fields.effect)
		var back := button(header,tr("상세 보기"),func(): choose_tech(selected_tech))
		Art.hint(back,tr("기술 상세"),tr("선택한 기술의 연구 비용과 해금 효과를 봅니다."))
		fields.graph = preload("res://tech_graph.gd").new()
		body.add_child(fields.graph)
		var footer := row()
		fields.graph_cost = cell(footer,"")
		var guide := cell(footer,tr("경로 안내  ?"))
		guide.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
		Art.hint(guide,tr("기술 연결도"),tr("체크 표시는 연구 완료, 흰 테두리는 현재 선택한 기술입니다. 민트색 선은 완료한 선행 기술, 금색 선은 아직 완료하지 않은 기술입니다."))
		fields.graph.selected.connect(graph_detail)
		fields.graph.configure(techs,data,selected_tech)
		place.call_deferred(scale.x)
	else:
		graph_detail(selected_tech)

func research():
	if data.current or data.available.is_empty():
		needs_research = false
		research_notice.hide()
	if selected_tech.is_empty():
		selected_tech = data.current if data.current else (data.available[0] if data.available else techs.keys()[0])
	if graph_open:
		research_graph()
		return
	var next := JSON.stringify([data.known,data.current,data.available,selected_tech,tech_filter])
	if signature != next:
		var groups := {"전체":techs.keys(),"가능":[],"잠김":[],"완료":[]}
		for id in techs:
			var status := tech_status(id)
			if status in groups: groups[status].append(id)
		if groups[tech_filter].is_empty(): tech_filter = "전체"
		if selected_tech not in groups[tech_filter]: selected_tech = groups[tech_filter][0]
		signature = JSON.stringify([data.known,data.current,data.available,selected_tech,tech_filter])
		clear()
		var stats := row()
		fields.higher = Art.stat(stats,tr("고등 졸업자"),"b-school",Label.new(),tr("왕국 노동 인구 가운데 고등 과정을 마친 비율입니다. 높을수록 연구가 빠릅니다."))
		fields.known = Art.stat(stats,"완료","ev-research",Label.new(),tr("완료한 기술 수와 전체 기술 수입니다. 완료 필터로 해금한 기술을 확인하세요."))
		fields.rate = Art.stat(stats,tr("지난주"),"research-points",Label.new(),tr("지난주 획득한 연구점입니다. 남은 기간은 이 속도가 유지된다고 가정한 추정치입니다."))
		if data.current and data.current != selected_tech:
			fields.active = button(body,tr("진행 중  ·  ") + tr(techs[data.current].name),choose_tech.bind(data.current))
		fields.search = preload("res://catalog_search.gd").new()
		body.add_child(fields.search)
		var entries := []
		for id in techs:
			var entry: Dictionary = techs[id]
			entries.append({"id":id,"label":tr(entry.name) + " · " + tr(tech_status(id)),
				"text":entry.name+" "+preload("res://language.gd").translated(entry.name)+" "+" ".join(entry.unlocks+entry.get("unlocksEn",[]))})
		fields.search.configure(tr("전체 기술명·연구 효과 검색"),entries)
		fields.search.picked.connect(choose_tech)
		var filters := row()
		fields.filters = {}
		for key in groups:
			var b := button(filters,"%s %d" % [tr(key),groups[key].size()],filter_tech.bind(key))
			b.add_theme_font_size_override("font_size",12)
			b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			b.toggle_mode = true
			b.set_pressed_no_signal(key == tech_filter)
			b.disabled = groups[key].is_empty()
			fields.filters[key] = b
		var list := OptionButton.new()
		fields.list = list
		list.custom_minimum_size.y = 34
		list.get_popup().max_size = Vector2i(340,330)
		list.get_popup().add_theme_font_override("font",UI.FONT)
		list.fit_to_longest_item = false
		list.clip_text = true
		var picker := row()
		picker.add_child(list)
		list.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		fields.graph_button = button(picker,tr("연결도"),show_graph)
		Art.hint(fields.graph_button,tr("기술 연결도"),tr("전체 기술의 선행 조건과 후속 기술을 한눈에 확인합니다. 기술 선택만으로는 연구가 바뀌지 않습니다."))
		for id in groups[tech_filter]:
			list.add_item(tr(techs[id].name) + "  ·  " + tr(tech_status(id)))
			list.set_item_metadata(list.item_count-1,id)
			if id == selected_tech: list.select(list.item_count-1)
		list.item_selected.connect(func(i):
			selected_tech = list.get_item_metadata(i)
			open("research"))
		var tech: Dictionary = techs[selected_tech]
		Art.hint(list,tech.name,tr("연구 효과\n") + "\n".join(tech.unlocks.map(func(t): return tr(t))) if tech.unlocks else tr("필요 연구점 %s점") % UI.number(tech.cost))
		fields.progress = Art.meter(Art.MINT)
		fields.progress.max_value = tech.cost
		body.add_child(fields.progress)
		var controls := row()
		fields.points = cell(controls,"")
		fields.points.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		var active: bool = data.current == selected_tech
		var title := tr("연구 중단") if active else (tr("연구 변경") if data.current else tr("연구 시작"))
		var start := button(controls,title,change_research.bind(null if active else selected_tech))
		start.custom_minimum_size.x = 94
		if not active: Art.primary(start)
		start.disabled = not active and selected_tech not in data.available
		if start.disabled: start.text = tr(tech_status(selected_tech))
		Art.hint(start,tech.name,tr("현재까지 쌓은 연구점은 유지됩니다.") if active else (tr("선행 기술을 먼저 완료하세요.") if start.disabled and selected_tech not in data.known else title))
		fields.effect = GridContainer.new()
		body.add_child(fields.effect)
		show_unlocks(fields.effect,tech)
		tech_links("선행 기술",tech.requires)
		tech_links("후속 기술",successors[selected_tech])
		build_path()
	update_path()
	fields.higher.text = "%.2f%%" % (data.higher*100)
	fields.known.text = "%d / %d" % [data.known.size(),techs.size()]
	fields.rate.text = tr("%.1f점") % data.points
	var total: float = techs[selected_tech].cost
	var done: float = total if selected_tech in data.known else data.progress.get(selected_tech,0)
	fields.progress.value = done
	fields.points.text = UI.number(done) + " / " + UI.number(total) + tr("점")
	if data.current == selected_tech and data.points > 0:
		fields.points.text += tr("    ·    약 %d주 남음") % ceili((total-done)/data.points)

func change_research(id):
	tech_filter = "전체"
	order({"type":"setResearch","techId":id})

func choose_tech(id: String):
	graph_open = false
	tech_filter = "전체"
	selected_tech = id
	open("research")

func confirm_project(id: int):
	if locked or private_projects or loaded_page != "projects": return
	if id != -1:
		# Rows survive progress updates. Read the current job by ID on click.
		var index: int = data.jobs.find_custom(func(entry): return entry.id == id)
		if index < 0: return
		var job: Dictionary = data.jobs[index]
		if job.spent == 0 and job.points == 0:
			order({"type":"cancelConstruction","constructionId":id,"onlyIfUntouched":true})
			return
	cancel_id = id
	projects()

func cancel_project(id: int):
	if not locked and cancel_id == id:
		cancel_id = -1
		order({"type":"cancelConstruction","constructionId":id})

func switch_projects(is_private: bool):
	private_projects = is_private
	project_filter = 0
	cancel_id = -1
	scroll.scroll_vertical = 0
	projects()

func project_menu(parent: Control, choices: Array, selected: int, sorting: bool):
	var menu := OptionButton.new()
	menu.get_popup().add_theme_font_override("font",UI.FONT)
	menu.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	menu.custom_minimum_size.y = 30
	for title in choices: menu.add_item(title)
	menu.select(selected)
	menu.item_selected.connect(func(index):
		if sorting: project_sort = index
		else: project_filter = index
		cancel_id = -1
		scroll.scroll_vertical = 0
		projects())
	parent.add_child(menu)
	fields["sort" if sorting else "filter"] = menu
	Art.hint(menu,"표시 순서" if sorting else "공사 분류","목록만 바뀝니다. 왕실 공사의 우선순위를 바꾸려면 전체 공사와 배정순을 선택하세요.")

func shift_project(id: int, index: int, offset: int):
	var jump_end := Input.is_key_pressed(KEY_CTRL) or Input.is_key_pressed(KEY_SHIFT)
	var to: int = (0 if offset<0 else data.jobs.size()-1) if jump_end else index+offset
	order({"type":"moveConstruction","constructionId":id,"index":to})

func project_list() -> Array:
	var jobs: Array = data.privateJobs if private_projects else data.jobs
	match project_filter:
		1: jobs = jobs.filter(func(j): return not j.get("upgrade") and not j.get("demolition"))
		2: jobs = jobs.filter(func(j): return j.paused)
		3: jobs = jobs.filter(func(j): return not j.paused and j.today == 0)
		4: jobs = jobs.filter(func(j): return j.get("upgrade",false))
		5: jobs = jobs.filter(func(j): return j.get("demolition",false))
	if project_sort:
		var key: String = ["","progress","spent","days"][project_sort]
		jobs = jobs.duplicate()
		jobs.sort_custom(func(a,b): return a.id < b.id if a[key] == b[key] else a[key] > b[key])
	return jobs

func projects():
	var jobs := project_list()
	var ids := []
	for j in jobs: ids.append([j.id,j.paused,j.target])
	var next := JSON.stringify([TranslationServer.get_locale(),ids,cancel_id,private_projects,project_filter,project_sort])
	if signature != next:
		signature = next
		clear()
		var bar := row()
		fields.lanes = []
		for lane in [false,true]:
			var b := button(bar,"",switch_projects.bind(lane))
			b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			b.toggle_mode = true
			b.set_pressed_no_signal(lane == private_projects)
			fields.lanes.append(b)
		var menus := row()
		project_menu(menus,[tr("전체 공사"),tr("건설"),"중지",tr("배정 대기"),tr("승급"),tr("철거")],project_filter,false)
		project_menu(menus,[tr("배정순"),tr("진행률순"),tr("비용순"),tr("기간순")],project_sort,true)
		fields.received = line("",13)
		Art.hint(fields.received,tr("오늘 배정한 건설점"),tr("선택한 왕실 또는 민간 전체의 합계입니다. 오늘 완료한 공사와 필터로 숨긴 공사도 포함합니다."))
		if ids.is_empty():
			var empty := line(tr("공사 0건"))
			Art.empty_state(empty)
			Art.hint(empty,"공사",tr("조건에 맞는 공사가 없습니다.") if project_filter else (tr("진행 중인 민간 공사가 없습니다.") if private_projects else tr("자국 지역을 선택해 공사를 시작하세요.")))
		for i in ids.size():
			var j: Dictionary = jobs[i]
			body.add_child(HSeparator.new())
			var head := row()
			fields["head%d" % i] = head
			head.add_child(Art.picture(Art.tier_key("b-"+j.type,int(j.get("tier",1))),42))
			var name_label := cell(head,tr("%s  %d레벨\n%s · %s") % ["T%d " % int(j.get("tier",1))+tr(j.name),j.levels,tr(cities[int(j.region)-1].name),tr("철거") if j.get("demolition") else tr("승급") if j.get("upgrade") else tr("건설")])
			name_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			fields["pct%d" % i] = Label.new()
			head.add_child(fields["pct%d" % i])
			var details := button(head,tr("상세"),toggle_project.bind(i,j.id))
			details.toggle_mode = true
			details.set_pressed_no_signal(project_details.has(j.id))
			details.visible = cancel_id != j.id
			fields["details%d" % i] = details
			fields["bar%d" % i] = Art.meter(Art.GOLD if j.paused else Art.MINT)
			body.add_child(fields["bar%d" % i])
			fields[i] = line("")
			fields[i].visible = cancel_id == j.id or details.button_pressed
			fields[i].add_theme_color_override("font_color",Art.CORAL if cancel_id == j.id else Art.SOFT)
			var group := row()
			if private_projects:
				button(group,tr("지역 보기"),jump.bind(int(j.region)))
				if j.target: button(group,tr("건물 보기"),visit_building.bind(int(j.region),int(j.target)))
				continue
			if cancel_id == j.id:
				button(group,tr("공사 유지"),confirm_project.bind(-1))
				button(group,tr("공사 취소 확정"),cancel_project.bind(int(j.id)))
				continue
			if project_sort == 0 and project_filter == 0:
				for offset in [-1,1]:
					var move := button(group,"↑" if offset < 0 else "↓",shift_project.bind(j.id,i,offset))
					move.disabled = i+offset < 0 or i+offset >= ids.size()
					Art.hint(move,tr("배정 순서 변경"),tr("Ctrl 또는 Shift를 누른 채 ↑는 맨 앞, ↓는 맨 뒤로 보냅니다."))
			button(group,"재개" if j.paused else "중지",order.bind({"type":"pauseConstruction","constructionId":j.id,"paused":not j.paused}))
			if j.target: button(group,tr("건물"),visit_building.bind(int(j.region),int(j.target)))
			else: button(group,"지역",jump.bind(int(j.region)))
			fields["cancel"+str(i)] = button(group,"취소",confirm_project.bind(int(j.id)))
			for control in group.get_children(): control.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	fields.lanes[0].text = tr("왕실 %d / %d") % [data.jobs.size(),data.limit]
	fields.lanes[1].text = tr("민간 %d건") % data.privateJobs.size()
	var received = data.privatePoints if private_projects else data.royalPoints
	fields.received.text = tr("전체 배정  ·  기록 없음") if received == null else tr("오늘 전체 배정 %.1f점") % received
	if project_filter: fields.received.text += tr("    ·    표시 %d건") % jobs.size()
	for i in ids.size():
		var j: Dictionary = jobs[i]
		var status := tr("중지") if j.paused else (tr("한도 도달") if j.capped else (tr("대기") if j.today == 0 else ""))
		fields["bar%d" % i].value = j.progress*100
		fields["pct%d" % i].text = "%d%%" % floori(j.progress*100)
		if status: fields["pct%d" % i].text += "\n" + status
		fields[i].text = tr("%d일째  ·  ƒ%s  ·  %.1f / %.1f점") % [j.days,UI.number(j.spent),j.points,j.required]
		if j.today != null: fields[i].text += tr("  ·  오늘 +%.1f점") % j.today
		var hint: String = fields[i].text + tr("\n일일 한도 %.1f점  ·  남은 작업 %.1f점") % [j.dailyLimit,maxf(0,j.required-j.points)]
		if j.paused: hint += tr("\n재개할 때까지 새 건설점을 받지 않습니다.")
		elif j.capped: hint += tr("\n오늘 받을 수 있는 건설점을 모두 받았습니다.")
		elif j.today == null: hint += tr("\n오늘 배정 기록이 없습니다.")
		elif j.today == 0: hint += tr("\n오늘 받은 건설점이 없습니다. 공사 순서와 가용 건설점을 확인하세요.")
		for node in [fields["head%d" % i],fields["details%d" % i],fields["bar%d" % i]]:
			Art.hint(node,j.name,hint)
		if cancel_id == j.id:
			fields[i].text = tr("취소하면 투입한 ƒ%s를 잃습니다.") % UI.number(j.spent)
			if j.escrow > 0: fields[i].text += tr(" 예치금 ƒ%s는 반환됩니다.") % UI.number(j.escrow)

func toggle_project(index: int, id: int):
	fields[index].visible = fields["details%d" % index].button_pressed
	if fields[index].visible: project_details[id] = true
	else: project_details.erase(id)

func show_budget_detail(key: String, alternate := false):
	compare_policy = ""
	scroll.scroll_vertical = 0
	action.emit(["budget_detail",key,alternate])

func compare_budget(key: String):
	if locked or page != "budget" or signature not in ["budget","compare"]: return
	compare_policy = key
	scroll.scroll_vertical = 0
	budget()

func policy_preview():
	if signature != "compare":
		clear()
		body.add_theme_constant_override("separation",6)
		signature = "compare"
		fields.back = button(body,"예산 전체 보기",compare_budget.bind(""))
		var funds := row()
		fields.cash = Art.stat(funds,"현금","treasury")
		fields.debt = Art.stat(funds,"국채","debt")
		fields.treasury = line("",13)
		fields.credit_bar = Art.meter(Art.CORAL,Color("27444b"))
		body.add_child(fields.credit_bar)
		var tabs_row := row()
		for key in ["tax","wages","welfare"]:
			var b := button(tabs_row,BUDGET[key],compare_budget.bind(key))
			b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			b.toggle_mode = true
			fields[key] = b
		line(tr("주간 순수지  ·  현재 대비 증감  ·  비교 전용"),12).add_theme_color_override("font_color",Art.SOFT)
		for i in 5:
			fields[i] = line("")
			var bar := Control.new()
			bar.custom_minimum_size.y = 9
			bar.draw.connect(draw_net.bind(bar,i))
			body.add_child(bar)
			fields["net%d" % i] = bar
	fields.cash.text = "ƒ" + UI.number(data.cash)
	fields.debt.text = "ƒ" + UI.number(data.debt)
	Art.hint(fields.cash,tr("국고  ·  ƒ")+UI.full_number(data.cash),tr("현재 왕실이 보유한 현금입니다."))
	Art.hint(fields.debt,tr("국채  ·  ƒ")+UI.full_number(data.debt),tr("왕실이 빌린 돈 중 아직 갚지 않은 금액입니다."))
	Art.hint(fields.treasury,tr("순자금  ·  ƒ")+UI.full_number(data.cash-data.debt),tr("국고에서 국채를 뺀 금액입니다.\n신용 한도 ƒ%s 중 ƒ%s를 더 빌릴 수 있습니다.") % [UI.full_number(data.credit),UI.full_number(maxf(0,data.credit-data.debt))])
	fields.credit_bar.value = 100.0*data.debt/maxf(1,data.credit)
	fields.treasury.text = tr("순자금 ƒ%s\n신용 한도 ƒ%s  ·  남은 한도 ƒ%s") % [
		UI.number(data.cash-data.debt),UI.number(data.credit),UI.number(maxf(0,data.credit-data.debt))]
	for key in ["tax","wages","welfare"]: fields[key].set_pressed_no_signal(key == compare_policy)
	for i in 5:
		var net: float = data.netByLevel[compare_policy][i]
		var change: float = net - data.net
		var active: bool = int(data.steps[compare_policy]) == i+1
		fields[i].text = tr("%d단계  ·  ƒ%s") % [i+1,UI.number(net)]
		fields[i].text += tr("  ·  현재") if active else "  (%s%s)" % ["+" if change>0 else "",UI.number(change)]
		fields[i].add_theme_color_override("font_color",UI.GOLD if active else UI.TEXT)
		fields["net%d" % i].queue_redraw()

func draw_net(bar: Control, index: int):
	if signature != "compare" or compare_policy.is_empty(): return
	var values: Array = data.netByLevel[compare_policy]
	var lo := minf(0,values.min())
	var hi := maxf(0,values.max())
	var scale_x := bar.size.x / maxf(1,hi-lo)
	var zero := -lo*scale_x
	var x: float = (values[index]-lo)*scale_x
	bar.draw_rect(Rect2(0,1,bar.size.x,7),Color("233d45"))
	bar.draw_rect(Rect2(minf(zero,x),1,absf(x-zero),7),Art.MINT if values[index] >= 0 else Art.CORAL)
	bar.draw_line(Vector2(zero,0),Vector2(zero,9),Color.WHITE,1)

func budget():
	if data.has("detail"):
		if signature != "budget_detail":
			clear()
			signature = "budget_detail"
			fields.detail = preload("res://budget_detail.gd").new()
			fields.detail.requested.connect(show_budget_detail)
			fields.detail.building.connect(visit_building)
			fields.detail.region.connect(jump)
			body.add_child(fields.detail)
		fields.detail.update_view(data.detail,tr(BUDGET[data.detail.key]),LAW_EFFECTS)
		var explanation: String = tr(ACCOUNT_HELP[data.detail.key])
		if data.detail.key == "tax":
			explanation = tr("징수율은 부과한 세금 중 실제로 걷을 수 있는 비율입니다. 인구에 비해 행정력이 높을수록 올라갑니다.")
		Art.hint(fields.detail.summary,tr(BUDGET[data.detail.key]),explanation+tr("\n주간 예상 ƒ%s  ·  세부 합계 ƒ%s") % [UI.full_number(data.detail.preview),UI.full_number(data.detail.weekly)])
		return
	if compare_policy:
		policy_preview()
		return
	if signature != "budget":
		signature = "budget"
		clear()
		var net := row()
		net.add_child(Art.picture("treasury",38))
		fields.total = cell(net,"")
		fields.total.add_theme_font_size_override("font_size",17)
		fields.total.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		fields.compare = button(net,tr("단계 비교·한도"),compare_budget.bind("tax"))
		Art.hint(fields.compare,tr("예산 비교"),tr("정책을 바꾸지 않고 5단계 예상 수지와 남은 신용 한도를 봅니다."))
		var flow := row()
		for side in ["income","expense"]:
			var ring := preload("res://share_ring.gd").new()
			ring.palette = ACCOUNT_COLORS
			ring.caption = "주간 수입" if side == "income" else "주간 지출"
			ring.selected.connect(show_budget_detail)
			flow.add_child(ring)
			fields[side] = ring
		fields.balance = Art.meter(Art.MINT,Art.CORAL)
		body.add_child(fields.balance)
		line(tr("정책 단계  ·  선택 즉시 적용"),12).add_theme_color_override("font_color",Art.SOFT)
		for key in ["tax","wages","welfare"]:
			var group := row()
			Art.hint(cell(group,BUDGET[key]),BUDGET[key],ACCOUNT_HELP[key])
			fields[key] = []
			for n in range(1,6):
				var b := button(group,str(n),order.bind({"type":"setBudget","item":key,"value":n}))
				b.toggle_mode = true
				fields[key].append(b)
		body.add_child(HSeparator.new())
		for item in data.lines:
			var group := row()
			var swatch := ColorRect.new()
			swatch.color = ACCOUNT_COLORS[item.key]
			swatch.custom_minimum_size = Vector2(8,8)
			swatch.size_flags_vertical = Control.SIZE_SHRINK_CENTER
			group.add_child(swatch)
			fields["swatch_"+item.key] = swatch
			var link := button(group,BUDGET[item.key],show_budget_detail.bind(item.key))
			fields["link_"+item.key] = link
			Art.badge(link,ACCOUNT_ICONS[item.key],24)
			link.alignment = HORIZONTAL_ALIGNMENT_LEFT
			link.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			var amount := button(group,"",show_budget_detail.bind(item.key))
			amount.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			amount.alignment = HORIZONTAL_ALIGNMENT_RIGHT
			fields["amount_"+item.key] = amount
	fields.total.text = tr("예상 순수지\nƒ") + UI.number(data.net)
	var net_hint := tr("현재 세부 내역을 합산한 주간 예상 순수지입니다.")
	if data.has("lastNet"): net_hint += tr("\n지난주 실적 ƒ") + UI.full_number(data.lastNet)
	Art.hint(fields.total,tr("주간 예상 순수지  ·  ƒ")+UI.full_number(data.net),net_hint)
	fields.total.add_theme_color_override("font_color",Art.MINT if data.net >= 0 else Art.CORAL)
	var slices := {"income":[],"expense":[]}
	for item in data.lines:
		if item.weekly == 0: continue
		var side := "income" if item.weekly > 0 else "expense"
		slices[side].append({"id":item.key,"name":tr(BUDGET[item.key]),"size":absf(item.weekly),
			"short":tr("국영 손익") if item.key == "stateFirms" else tr(BUDGET[item.key]),
			"value":"ƒ"+UI.full_number(item.weekly),"explanation":tr(ACCOUNT_HELP[item.key])})
	for side in slices:
		var amount := absf(data[side])
		var ring = fields[side]
		ring.total_text = "ƒ"+UI.number(amount)
		ring.summary = "ƒ"+UI.full_number(amount)+"\n"+(tr("이번 주에 국고로 들어올 예상 금액입니다.") if side == "income" else tr("이번 주에 국고에서 나갈 예상 금액입니다."))
		ring.update_view(slices[side],"")
	fields.balance.value = 100.0*data.income/maxf(0.001,data.income+absf(data.expense))
	for key in data.steps:
		for i in 5:
			var b: Button = fields[key][i]
			b.set_pressed_no_signal(i+1 == int(data.steps[key]))
			var estimate: float = data.netByLevel[key][i]
			var diff := estimate - float(data.net)
			Art.hint(b,tr("%s %d단계") % [tr(BUDGET[key]),i+1],tr("주간 순수지 ƒ%s\n현재 대비 %sƒ%s\n선택하면 바로 적용됩니다.") % [
				UI.full_number(estimate),"+" if diff>0 else "",UI.full_number(diff)])
	for item in data.lines:
		var amount: Button = fields["amount_"+item.key]
		fields["swatch_"+item.key].modulate.a = 0.2 if item.weekly == 0 else 1.0
		amount.text = "ƒ" + UI.number(item.weekly)
		for control in [fields["link_"+item.key],amount]:
			Art.hint(control,tr(BUDGET[item.key])+tr("  ·  주간 ƒ")+UI.full_number(item.weekly),tr(ACCOUNT_HELP[item.key])+tr("\n누르면 세부 내역을 봅니다."))
		amount.add_theme_color_override("font_color",Color("f7af90") if item.weekly < 0 else Color("a6e2bb"))

func toggle_law(key: String):
	expanded_law = "" if expanded_law == key else key
	if fields.has("trade_form"):
		fields.trade_form.visible = expanded_law=="imports"
		fields.trade_header.set_pressed_no_signal(expanded_law=="imports")
	for id in LAW_TYPES:
		if not fields.has("options_"+id): continue
		fields["options_"+id].visible = expanded_law == id
		fields["law_"+id].set_pressed_no_signal(expanded_law == id)
	for id in ["allocation","priceBand"]:
		if fields.has(id): fields[id].set_expanded(expanded_law == id)

func law_hint(key: String, policy: Dictionary, opt: Dictionary) -> String:
	var text: String = tr(LAW_EFFECTS[opt.id])
	if key == "welfare" and opt.id != "none":
		text += tr(" 귀족과 자본가는 제외됩니다.")
	var pending = policy.get("pending")
	if policy.current == opt.id:
		return text + (tr("\n취소하면 심의 중인 개정안을 철회합니다.") if pending else "")
	var active: bool = pending != null and pending.to == opt.id
	if not active:
		text += tr("\n심의 기간 %d일") % data.lawDays
		if pending: text += tr(" · 기존 안건을 교체합니다.")
	if opt.get("tech") and not opt.unlocked: text += tr("\n필요 기술 · ") + tr(techs[opt.tech].name)
	if opt.threshold != null:
		text += tr("\n금융가 자산 비율 %.0f%% 이상 필요") % (opt.threshold*100)
	var groups := {}
	for reaction in opt.reactions:
		var points: int = reaction.points
		if not groups.has(points): groups[points] = []
		groups[points].append(tr(reaction.name))
	if not groups.is_empty():
		text += tr("\n\n심의 중인 안의 승인도 영향") if active else tr("\n\n제안 시 승인도 영향")
		for points in groups:
			text += tr("\n%+d점   %s") % [points," · ".join(groups[points])]
	return text

func import_form():
	var en := TranslationServer.get_locale()=="en"
	fields.trade_header = button(body,"Trade tariffs & restrictions" if en else "수출입 관세 · 거래 제한",toggle_law.bind("imports"))
	fields.trade_header.toggle_mode = true
	fields.trade_header.set_pressed_no_signal(expanded_law=="imports")
	Art.badge(fields.trade_header,"m-ship",29)
	var box := VBoxContainer.new()
	fields.trade_form = box
	body.add_child(box)
	box.visible = expanded_law=="imports"
	var directions := HBoxContainer.new()
	box.add_child(directions)
	fields.directions = []
	for outgoing in [false,true]:
		var title := ("Exports" if en else "수출") if outgoing else ("Imports" if en else "수입")
		var tab := button(directions,title,select_trade_side.bind(outgoing))
		tab.toggle_mode = true
		tab.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		tab.disabled = outgoing and not data.has("exports")
		fields.directions.append(tab)
	var picks := HBoxContainer.new()
	box.add_child(picks)
	for key in ["goods","partners"]:
		var menu := OptionButton.new()
		fields[key] = menu
		picks.add_child(menu)
		menu.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		menu.fit_to_longest_item = false
		menu.clip_text = true
		menu.custom_minimum_size.y = 32
		menu.get_popup().add_theme_font_override("font",UI.FONT)
		menu.get_popup().max_size = Vector2i(310,320)
		var choices: Array = data.imports[key].duplicate()
		if key=="partners": choices.push_front({"id":0,"name":"All origins" if en else "전체 국가 기본값"})
		for item in choices:
			menu.add_item(tr(item.name))
			menu.set_item_metadata(menu.item_count-1,item.id)
			if item.id==(import_good if key=="goods" else import_origin): menu.select(menu.item_count-1)
		menu.item_selected.connect(func(_i): read_import())
	fields.applied = cell(box,"")
	fields.applied.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	var controls := HBoxContainer.new()
	box.add_child(controls)
	var block := CheckButton.new()
	fields.blocked = block
	block.text = "Ban imports" if en else "수입 금지"
	controls.add_child(block)
	var rate := SpinBox.new()
	fields.rate = rate
	rate.min_value = 0
	rate.max_value = 100
	rate.suffix = "%"
	rate.prefix = "Duty" if en else "관세"
	rate.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	controls.add_child(rate)
	block.toggled.connect(func(value): rate.editable = not value)
	var actions := HBoxContainer.new()
	box.add_child(actions)
	var apply := button(actions,"Apply" if en else "적용",send_import.bind(false))
	Art.primary(apply)
	fields.restore = button(actions,"Reset" if en else "기본값 복원",send_import.bind(true))
	Art.hint(apply,tr("수출입 관세 · 거래 제한"),"Country rules override defaults. Both duties apply to the cargo value. Either ban stops foreign purchases by land or sea. Domestic trade is exempt." if en else "상대국별 설정이 기본값보다 우선합니다. 국경을 넘는 새 거래에는 양국의 관세를 합산합니다. 한쪽이 금지하면 육로·해상 모두 거래할 수 없습니다. 국내 거래는 제외합니다.")
	select_trade_side(exporting and data.has("exports"))

func select_trade_side(outgoing: bool):
	exporting = outgoing
	var en := TranslationServer.get_locale()=="en"
	fields.directions[0].set_pressed_no_signal(not exporting)
	fields.directions[1].set_pressed_no_signal(exporting)
	fields.blocked.text = ("Ban exports" if en else "수출 금지") if exporting else ("Ban imports" if en else "수입 금지")
	var all := ("All destinations" if en else "전체 수출 대상국") if exporting else ("All origins" if en else "전체 수입 원산국")
	fields.partners.set_item_text(0,all)
	read_import()

func read_import():
	var en := TranslationServer.get_locale()=="en"
	var policy: Dictionary = data.exports if exporting else data.imports
	var item: Dictionary = policy.goods[fields.goods.selected]
	import_good = item.id
	import_origin = int(fields.partners.get_selected_metadata())
	var key := str(import_origin)
	var rule: Dictionary = item.partners.get(key,item)
	fields.rate.value = roundi(rule.rate*100)
	fields.blocked.button_pressed = rule.blocked
	fields.rate.editable = not rule.blocked
	fields.restore.disabled = not (item.custom if not import_origin else item.partners.has(key))
	var status: String = fields.blocked.text if rule.blocked else ("Duty %d%%" if en else "관세 %d%%") % fields.rate.value
	if import_origin:
		status += (" · Override" if en else " · 개별 설정") if item.partners.has(key) else (" · Default" if en else " · 기본값")
	else:
		status += (" · %d exceptions" if en else " · 국가별 예외 %d건") % item.partners.size()
	fields.applied.text = ("Current · " if en else "현재 적용 중  ·  ")+status
	fields.restore.text = ("Use default" if en else "기본값 사용") if import_origin else (("Reset to %d%%" if en else "기본 %d%% 복원") % roundi(policy.get("defaultRate",0.1)*100))

func send_import(reset_rule: bool):
	if fields.rate.get_line_edit().has_focus(): fields.rate.apply()
	var rule = null if reset_rule else {"percent":int(fields.rate.value),"blocked":fields.blocked.button_pressed}
	if exporting:
		order({"type":"setExportRule","good":import_good,"destination":import_origin,"rule":rule})
	else:
		order({"type":"setImportRule","good":import_good,"origin":import_origin,"rule":rule})

func laws():
	var states := [TranslationServer.get_locale(),data.get("allocation"),data.get("priceBand"),data.get("imports"),data.get("exports")]
	for key in LAW_TYPES:
		var policy: Dictionary = data[key]
		states.append([policy.current,policy.get("pending")])
		for option in policy.options:
			states.append([option.eligible,option.get("unlocked")])
	var next := JSON.stringify(states)
	if signature != next:
		signature = next
		clear()
		var assets := row()
		assets.add_child(Art.picture("b-finance",38))
		fields.ratio = cell(assets,"")
		Art.hint(fields.ratio,tr("금융가 자산 비율"),tr("저택과 금융가의 자산 합계 중 금융가의 몫입니다. 세법 변경과 투자 대상 확대 시 심의가 끝나는 날에도 조건을 충족해야 합니다."))
		fields.asset_bar = Art.meter(Art.GOLD)
		body.add_child(fields.asset_bar)
		if data.has("imports"): import_form()
		for id in ["allocation","priceBand"]:
			if not data.has(id): continue
			var law := preload("res://allocation_law.gd").new()
			fields[id] = law
			body.add_child(law)
			law.toggled.connect(toggle_law.bind(id))
			law.requested.connect(order)
			law.configure(data[id],data.lawDays,expanded_law == id,id)
		for key in LAW_TYPES:
			var policy: Dictionary = data[key]
			var pending = policy.get("pending")
			var header := button(body,tr(LAW_TYPES[key][0]) + "    ·    " + tr(LAW_NAMES[policy.current]),toggle_law.bind(key))
			Art.badge(header,{"tax":"coin","invest":"private-purse","welfare":"welfare"}[key],36)
			header.alignment = HORIZONTAL_ALIGNMENT_LEFT
			header.toggle_mode = true
			header.set_pressed_no_signal(key == expanded_law)
			Art.hint(header,tr(LAW_NAMES[policy.current]),tr(LAW_EFFECTS[policy.current]) + tr("\n누르면 개정안을 비교할 수 있습니다."))
			fields["law_"+key] = header
			if pending: fields[key] = line("")
			var options := VBoxContainer.new()
			fields["options_"+key] = options
			body.add_child(options)
			options.visible = expanded_law == key
			for opt in policy.options:
				var group := HBoxContainer.new()
				options.add_child(group)
				var id: String = opt.id
				var current: bool = id == policy.current
				var active: bool = pending != null and pending.to == id
				var caption: String = tr(LAW_NAMES[id])
				fields[id] = cell(group,caption)
				fields[id].autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
				var explanation := law_hint(key,policy,opt)
				Art.hint(fields[id],caption,explanation)
				if opt.get("tech") and not opt.unlocked:
					var tech_button := button(group,techs[opt.tech].name,choose_tech.bind(opt.tech))
					Art.hint(tech_button,caption,explanation + tr("\n누르면 연구 화면으로 이동합니다."))
				else:
					var title := tr("개정 중") if active else ("취소" if current and pending else ("현행" if current else (tr("개정") if opt.eligible else "잠김")))
					var b := button(group,title,order.bind({"type":LAW_TYPES[key][1],"law":id}))
					Art.hint(b,caption,explanation)
					b.disabled = active or (current and not pending) or not opt.eligible
	fields.ratio.text = tr("금융가 자산 비율 %.1f%%") % (data.financeRatio*100)
	fields.asset_bar.value = data.financeRatio*100
	for id in ["allocation","priceBand"]:
		if fields.has(id): fields[id].update_days(data.tick)
	for key in LAW_TYPES:
		var policy: Dictionary = data[key]
		if policy.has("pending"):
			var remaining := maxi(0,int(policy.pending.endTick - data.tick))
			fields[key].text = tr("%s 개정까지 %d일%s") % [tr(LAW_NAMES[policy.pending.to]),remaining,"" if policy.get("pendingOk",true) else tr(" · 조건 미달")]
	for opt in data.welfare.options:
		fields[opt.id].text = tr(LAW_NAMES[opt.id]) + tr("  ·  주 ƒ") + UI.number(absf(opt.weekly))

const NEWS_TYPES := {"all":"모든 유형","research":"연구","laws":"법률","budget":"예산","building":"건물","region":"지역","company":"회사","other":"기타"}

func request_news(changes := {}):
	if not changes.is_empty():
		news_limit = 40
		scroll.scroll_vertical = 0
	action.emit(["news",changes.get("filter",data.filter),last_read,news_limit,changes.get("query",data.query),changes.get("category",data.get("category","all"))])

func search_news(query: String):
	request_news({"query":query.strip_edges()})

func filter_news(key: String):
	request_news({"filter":key})

func mark_read():
	last_read = int(data.tick)
	request_news()

func more_news():
	news_limit += 40
	request_news()

func show_trend(topic: String):
	open("trends")
	action.emit(["trend_topic",topic])

func visit_building(region: int, id: int):
	close()
	action.emit(["building",region,id])

func show_company(id):
	scroll.scroll_vertical = 0
	action.emit(["news_company",id])

func company_view(company):
	var next := "company:" + TranslationServer.get_locale() + JSON.stringify(company.facilities if company else null)
	if signature != next:
		signature = next
		clear()
		fields.back = button(body,tr("소식 목록으로"),show_company.bind(null))
		if not company:
			line(tr("이 회사의 현재 정보를 찾을 수 없습니다."))
			return
		fields.company = line("",16)
		fields.finance = line("")
		line(tr("운영 시설 %d곳") % company.facilities.size())
		fields.facilities = []
		for item in company.facilities:
			var b := button(body,tr("%s #%d  ·  %d레벨%s") % [preload("res://language.gd").compound(item.name),item.id,item.level,"" if item.active else tr("  ·  중지")],
				visit_building.bind(int(item.region),int(item.id)))
			b.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			fields.facilities.append(b)
	if company:
		fields.company.text = tr("%s  ·  %s 왕국 %s") % [company.get("nameEn",company.name) if TranslationServer.get_locale() == "en" else company.name,tr(company.kingdom),tr("국영") if company.state else tr("민간")]
		fields.finance.text = tr("현금 ƒ%s  ·  부채 ƒ%s\n순자금 ƒ%s  ·  지난주 손익 ƒ%s") % [
			UI.number(company.cash),UI.number(company.debt),UI.number(company.cash-company.debt),UI.number(company.profit)]

func news():
	if data.has("company"):
		company_view(data.company)
		return
	var category: String = data.get("category","all")
	var next := JSON.stringify([TranslationServer.get_locale(),data.filter,category,data.query,data.unread,data.total,data.events,data.pauseOnDanger])
	if signature == next: return
	var search_bar: HBoxContainer
	if fields.has("news_input"):
		search_bar = fields.news_input.get_parent()
		if fields.applied != data.query: fields.news_input.text = data.query
	signature = next
	clear(search_bar)
	if not search_bar:
		search_bar = row()
		var input := LineEdit.new()
		input.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		input.placeholder_text = "소식 내용 검색"
		input.text = data.query
		input.text_submitted.connect(search_news)
		search_bar.add_child(input)
		button(search_bar,"검색",func(): search_news(input.text))
		button(search_bar,"초기화",func():
			input.clear()
			search_news(""))
	fields.news_input = search_bar.get_child(0)
	fields.applied = data.query
	var head := row()
	var pause := button(head,tr("위험 시 정지"),toggle_danger_pause)
	Art.badge(pause,"bell",20)
	pause.toggle_mode = true
	pause.set_pressed_no_signal(data.pauseOnDanger)
	cell(head,tr("미확인 %d") % data.unread)
	var mark := button(head,tr("모두 읽음"),mark_read)
	mark.disabled = data.unread == 0
	Art.hint(mark,tr("자국 소식 모두 읽음"),tr("검색과 분류로 숨겨진 자국 소식까지 현재 날짜를 기준으로 읽음 처리합니다."))
	Art.hint(pause,tr("왕실 위험 시 자동 정지"),tr("왕실에 위험 소식이 오면 시간을 멈춥니다. 연구 완료 시에는 항상 정지합니다."))
	var filters := {"mine":"자국","unread":tr("안 읽음"),"alerts":tr("경보"),"all":"전체"}
	var bar := row()
	for key in filters:
		var b := button(bar,filters[key],filter_news.bind(key))
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		b.toggle_mode = true
		b.set_pressed_no_signal(data.filter == key)
	var types := row()
	var menu := OptionButton.new()
	menu.get_popup().add_theme_font_override("font",UI.FONT)
	menu.custom_minimum_size = Vector2(135,32)
	for key in NEWS_TYPES:
		menu.add_item(NEWS_TYPES[key])
		if key == category: menu.select(menu.item_count-1)
	menu.item_selected.connect(func(index): request_news({"category":NEWS_TYPES.keys()[index]}))
	types.add_child(menu)
	fields.category = menu
	Art.hint(menu,tr("소식 유형"),tr("소식에서 이동할 수 있는 화면을 기준으로 분류합니다. 이동할 화면이 없는 소식은 기타에서 볼 수 있습니다."))
	var count := cell(types,tr("%d건") % data.total)
	count.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	if data.query: Art.hint(count,tr("검색 결과"),tr("‘%s’에 해당하는 소식입니다.") % data.query)
	if data.events.is_empty(): Art.empty_state(line(tr("소식 0건")))
	for event in data.events:
		body.add_child(HSeparator.new())
		var tick := int(event.tick)
		var stamp := tr("%d년 %d월 %d일") % [1+floori(tick/360.0),1+floori(tick%360/30.0),1+tick%30]
		var group := row()
		var link = event.destination
		var symbol: String = {"building":"ev-build","research":"ev-research","company":"private-purse","state":"ev-seize"}.get(link.kind if link else "","bell")
		group.add_child(Art.picture(symbol,26))
		var date := cell(group,stamp + (tr("  ·  새 소식") if event.unread else ""))
		date.add_theme_color_override("font_color",Art.GOLD if event.unread else Art.SOFT)
		date.add_theme_font_size_override("font_size",12)
		if link:
			match link.kind:
				"company": button(group,tr("회사 보기"),show_company.bind(int(link.id)))
				"region": button(group,"지역 보기",jump.bind(int(link.id)))
				"building": button(group,"건물 보기",visit_building.bind(int(link.regionId),int(link.id)))
				"research": button(group,"연구",open.bind("research"))
				"state": button(group,PAGES[link.tab],open.bind(link.tab))
		var message := line(event.get("textEn",event.text) if TranslationServer.get_locale() == "en" else event.text)
		if event.kind != "info": message.add_theme_color_override("font_color",Color("f7af90"))
	if data.events.size() < data.total:
		button(body,tr("더 보기  ·  %d / %d") % [data.events.size(),data.total],more_news)

func toggle_danger_pause():
	action.emit(["danger_pause",not data.pauseOnDanger])
