extends PanelContainer

signal action(args: Array)
signal page_requested(key: String)
const UI = preload("res://time_controls.gd")
const Art = preload("res://visuals.gd")
const PAGE_ICONS := {"research":"ev-research","projects":"ev-build","budget":"coin","laws":"ev-seize","politics":"crest","news":"bell","trends":"ev-price"}
const PAGE_HELP := {
	"research":"기술을 선택해 효과와 선행 연구를 확인합니다. 시작 버튼으로 연구를 지시합니다.",
	"projects":"왕실과 민간 공사의 진행률을 확인하고 왕실 사업 순서를 조정합니다.",
	"budget":"주간 수입과 지출, 정책 단계별 예상 순수지와 신용 한도를 확인합니다.",
	"laws":"현행 법을 눌러 세법, 투자법, 복지법의 개정 조건을 비교합니다.",
	"politics":"왕국별 이해집단의 영향력과 정책에 대한 승인도를 봅니다.",
	"news":"왕국 소식을 검색하고 위험 발생 시 자동 정지를 설정합니다.",
	"trends":"매달 말 기록한 왕국·직종·상품 통계를 기간별로 비교합니다."}
const PAGES := {"research":"연구","projects":"공사","budget":"예산","laws":"법률","politics":"정치","news":"소식","trends":"통계"}
const LAW_NAMES := {"land":"토지세","poll":"인두세","income":"소득세","nobles":"귀족만","upper":"전문가까지","middle":"기술자까지","lower":"노동자·농부까지","none":"복지 없음","poor":"구빈법","wage":"임금 보조","universal":"보편 보장"}
const LAW_TYPES := {"tax":["세법","setTaxLaw"],"invest":["투자법","setInvestLaw"],"welfare":["복지법","setWelfareLaw"]}
const BUDGET := {"tax":"세금","wages":"정부 임금","stateFirms":"국영 사업 손익","build":"왕실 공사","welfare":"복지","tariffs":"관세","mint":"주조","goods":"원료","interest":"국채 이자"}
var page := "research"
const ACCOUNT_ICONS := {"tax":"coin","wages":"expert","stateFirms":"b-admin","build":"ev-build","welfare":"ev-famine","tariffs":"m-ship","goods":"tools","interest":"ev-seize","mint":"private-purse"}
var tabs := {}
var scroll := ScrollContainer.new()
var body := VBoxContainer.new()
var data := {}
var cities := []
var techs := {}
var selected_tech := ""
var tech_filter := "전체"
var successors := {}
var locked := true
var fields := {}
var signature := ""
var cancel_id := -1
var private_projects := false
var compare_policy := ""
var expanded_law := ""
var last_read := -1
var news_limit := 40

func _ready():
	hide()
	theme = UI.panel_theme(14)
	var box := StyleBoxFlat.new()
	box.bg_color = UI.INK
	box.border_color = UI.GOLD
	box.set_corner_radius_all(7)
	box.set_border_width_all(1)
	box.set_content_margin_all(14)
	add_theme_stylebox_override("panel",box)
	var column := VBoxContainer.new()
	add_child(column)
	var header := HBoxContainer.new()
	header.add_theme_constant_override("separation",2)
	column.add_child(header)
	for key in PAGES:
		var tab := button(header,PAGES[key],open.bind(key))
		Art.badge(tab,PAGE_ICONS[key],26)
		Art.hint(tab,PAGES[key],PAGE_HELP[key])
		tab.icon_alignment = HORIZONTAL_ALIGNMENT_CENTER
		tab.vertical_icon_alignment = VERTICAL_ALIGNMENT_TOP
		tab.add_theme_font_size_override("font_size",12)
		tab.custom_minimum_size = Vector2(30,54)
		tab.toggle_mode = true
		tab.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		tabs[key] = tab
	button(header,"×",close).custom_minimum_size.x = 26
	column.add_child(HSeparator.new())
	column.add_child(scroll)
	scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	scroll.follow_focus = true
	scroll.mouse_force_pass_scroll_events = false
	scroll.add_child(body)
	body.add_theme_constant_override("separation",10)
	body.size_flags_horizontal = Control.SIZE_EXPAND_FILL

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

func cell(group: HBoxContainer, text: String) -> Label:
	var label := Label.new()
	label.text = text
	label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	group.add_child(label)
	return label

func place(density: float):
	scale = Vector2.ONE * density
	var area := get_viewport_rect().size / density
	var bottom := area.y - (116 if area.x <= 660 else 90)
	size = Vector2(minf(404,area.x-20),clampf(bottom-124,115,550))
	position = Vector2(area.x-size.x-10 if area.x < 540 else area.x-size.x-84,bottom-size.y) * density

func reset(catalog: Array, locations: Array):
	close()
	cities = locations
	selected_tech = ""
	private_projects = false
	tech_filter = "전체"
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
	hide()
	page_requested.emit("")

func open(key: String):
	if locked: return
	if key != page: expanded_law = ""
	compare_policy = ""
	cancel_id = -1
	page = key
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
	body.add_theme_constant_override("separation",10)
	fields.clear()
	for child in body.get_children():
		if child == keep: continue
		body.remove_child(child)
		child.queue_free()

func update(key: String, values: Dictionary):
	if not visible or page != key: return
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
		"trends":
			if signature != "trends":
				clear()
				signature = "trends"
				fields.chart = preload("res://trends.gd").new()
				fields.chart.requested.connect(func(topic): action.emit(["trend_topic",topic]))
				body.add_child(fields.chart)
			fields.chart.set_history(data)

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
		button(links,techs[id].name + " · " + tech_status(id),choose_tech.bind(id))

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
		fields.path_links[id].text = "%d. %s · %s · %s점" % [i+1,techs[id].name,tech_status(id),UI.number(cost)]
	fields.path_summary.text = "목표까지 남은 연구 %d개 · %s점" % [fields.path.size(),UI.number(remaining)]
	if data.points > 0:
		fields.path_summary.text += "\n지난주 속도로 약 %d주" % ceili(remaining/data.points)

func research():
	if selected_tech.is_empty():
		selected_tech = data.current if data.current else (data.available[0] if data.available else techs.keys()[0])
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
		fields.literacy = Art.stat(stats,"문해력","b-school",Label.new(),"인구수를 반영한 왕국의 평균 문해력입니다.")
		fields.known = Art.stat(stats,"완료","ev-research",Label.new(),"완료한 기술 수와 전체 기술 수입니다. 완료 필터로 해금한 기술을 확인하세요.")
		fields.rate = Art.stat(stats,"지난주","expert",Label.new(),"지난주 획득한 연구점입니다. 남은 기간은 이 속도가 유지된다고 가정한 추정치입니다.")
		if data.current and data.current != selected_tech:
			fields.active = button(body,"진행 중  ·  " + techs[data.current].name,choose_tech.bind(data.current))
		fields.search = preload("res://catalog_search.gd").new()
		body.add_child(fields.search)
		var entries := []
		for id in techs:
			var entry: Dictionary = techs[id]
			entries.append({"id":id,"label":entry.name + " · " + tech_status(id),
				"text":entry.name + " " + " ".join(entry.unlocks)})
		fields.search.configure("전체 기술명·연구 효과 검색",entries)
		fields.search.picked.connect(choose_tech)
		var filters := row()
		fields.filters = {}
		for key in groups:
			var b := button(filters,"%s %d" % [key,groups[key].size()],filter_tech.bind(key))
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
		body.add_child(list)
		for id in groups[tech_filter]:
			list.add_item(techs[id].name + "  ·  " + tech_status(id))
			list.set_item_metadata(list.item_count-1,id)
			if id == selected_tech: list.select(list.item_count-1)
		list.item_selected.connect(func(i):
			selected_tech = list.get_item_metadata(i)
			open("research"))
		var tech: Dictionary = techs[selected_tech]
		Art.hint(list,tech.name,"연구 효과\n" + "\n".join(tech.unlocks) if tech.unlocks else "필요 연구점 %s점" % UI.number(tech.cost))
		fields.progress = Art.meter(Art.MINT)
		fields.progress.max_value = tech.cost
		body.add_child(fields.progress)
		var controls := row()
		fields.points = cell(controls,"")
		fields.points.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		var active: bool = data.current == selected_tech
		var title := "연구 중단" if active else ("연구 변경" if data.current else "연구 시작")
		var start := button(controls,title,change_research.bind(null if active else selected_tech))
		start.custom_minimum_size.x = 94
		if not active: Art.primary(start)
		start.disabled = not active and selected_tech not in data.available
		if start.disabled: start.text = tech_status(selected_tech)
		Art.hint(start,tech.name,"현재까지 쌓은 연구점은 유지됩니다." if active else ("선행 기술을 먼저 완료하세요." if start.disabled and selected_tech not in data.known else title))
		if tech.unlocks.size():
			var rewards := HFlowContainer.new()
			body.add_child(rewards)
			for i in tech.unlocks.size():
				var chip := PanelContainer.new()
				chip.add_theme_stylebox_override("panel",Art.box(Color("203c40"),4))
				Art.hint(chip,tech.name,tech.unlocks[i])
				rewards.add_child(chip)
				var content := HBoxContainer.new()
				chip.add_child(content)
				content.add_child(Art.picture(tech.icons[i] if tech.has("icons") else "ev-research",36))
		tech_links("선행 기술",tech.requires)
		tech_links("후속 기술",successors[selected_tech])
		build_path()
	update_path()
	fields.literacy.text = "%.1f%%" % (data.literacy*100)
	fields.known.text = "%d / %d" % [data.known.size(),techs.size()]
	fields.rate.text = "%.1f점" % data.points
	var total: float = techs[selected_tech].cost
	var done: float = total if selected_tech in data.known else data.progress.get(selected_tech,0)
	fields.progress.value = done
	fields.points.text = UI.number(done) + " / " + UI.number(total) + "점"
	if data.current == selected_tech and data.points > 0:
		fields.points.text += "    ·    약 %d주 남음" % ceili((total-done)/data.points)

func change_research(id):
	tech_filter = "전체"
	order({"type":"setResearch","techId":id})

func choose_tech(id: String):
	tech_filter = "전체"
	selected_tech = id
	open("research")

func confirm_project(id: int):
	cancel_id = id
	projects()

func cancel_project(id: int):
	if not locked and cancel_id == id:
		cancel_id = -1
		order({"type":"cancelConstruction","constructionId":id})

func switch_projects(is_private: bool):
	private_projects = is_private
	cancel_id = -1
	scroll.scroll_vertical = 0
	projects()

func projects():
	var jobs: Array = data.privateJobs if private_projects else data.jobs
	var ids := []
	for j in jobs: ids.append([j.id,j.paused,j.target])
	var next := JSON.stringify([ids,cancel_id,private_projects])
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
		fields.received = line("")
		if ids.is_empty(): line("진행 중인 민간 공사가 없습니다." if private_projects else "자국 지역을 선택해 공사를 시작하세요.")
		for i in ids.size():
			var j: Dictionary = jobs[i]
			body.add_child(HSeparator.new())
			var head := row()
			head.add_child(Art.picture("b-"+j.type,42))
			var name_label := cell(head,"%s  %d레벨\n%s · %s" % [j.name,j.levels,cities[int(j.region)-1].name,"증축" if j.target else "신축"])
			name_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			fields["pct%d" % i] = Label.new()
			head.add_child(fields["pct%d" % i])
			var details := button(head,"상세",toggle_project.bind(i))
			details.toggle_mode = true
			details.visible = cancel_id != j.id
			fields["details%d" % i] = details
			fields["bar%d" % i] = Art.meter(Art.GOLD if j.paused else Art.MINT)
			body.add_child(fields["bar%d" % i])
			fields[i] = line("")
			fields[i].visible = cancel_id == j.id
			fields[i].add_theme_color_override("font_color",Art.CORAL if cancel_id == j.id else Art.SOFT)
			var group := row()
			if private_projects:
				button(group,"지역 보기",jump.bind(int(j.region)))
				if j.target: button(group,"건물 보기",visit_building.bind(int(j.region),int(j.target)))
				continue
			if cancel_id == j.id:
				button(group,"유지",confirm_project.bind(-1))
				button(group,"공사 취소 확정",cancel_project.bind(int(j.id)))
				continue
			button(group,"↑",order.bind({"type":"moveConstruction","constructionId":j.id,"index":i-1})).disabled = i == 0
			button(group,"↓",order.bind({"type":"moveConstruction","constructionId":j.id,"index":i+1})).disabled = i+1 == ids.size()
			button(group,"재개" if j.paused else "중지",order.bind({"type":"pauseConstruction","constructionId":j.id,"paused":not j.paused}))
			if j.target: button(group,"건물",visit_building.bind(int(j.region),int(j.target)))
			else: button(group,"지역",jump.bind(int(j.region)))
			button(group,"취소",confirm_project.bind(int(j.id)))
			for control in group.get_children(): control.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	fields.lanes[0].text = "왕실 %d / %d" % [data.jobs.size(),data.limit]
	fields.lanes[1].text = "민간 %d건" % data.privateJobs.size()
	var received = data.privatePoints if private_projects else data.royalPoints
	fields.received.text = "오늘 배정  ·  기록 없음" if received == null else "오늘 배정 %.1f점  ·  완료 공사 포함" % received
	for i in ids.size():
		var j: Dictionary = jobs[i]
		var status := "중지됨" if j.paused else ("일일 한도 도달" if j.capped else ("배정 대기" if j.today == 0 else ""))
		fields["bar%d" % i].value = j.progress*100
		fields["pct%d" % i].text = "%d%%" % floori(j.progress*100)
		if status: fields["pct%d" % i].text += "\n" + status
		fields[i].text = "%d일째  ·  ƒ%s  ·  %.1f / %.1f점" % [j.days,UI.number(j.spent),j.points,j.required]
		if j.today != null: fields[i].text += "  ·  오늘 +%.1f점" % j.today
		if cancel_id == j.id:
			fields[i].text = "취소하면 투입한 ƒ%s를 잃습니다." % UI.number(j.spent)
			if j.escrow > 0: fields[i].text += " 예치금 ƒ%s는 반환됩니다." % UI.number(j.escrow)

func toggle_project(index: int):
	fields[index].visible = fields["details%d" % index].button_pressed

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
		fields.cash = Art.stat(funds,"현금","private-purse")
		fields.debt = Art.stat(funds,"국채","ev-seize")
		fields.treasury = line("",13)
		fields.credit_bar = Art.meter(Art.CORAL,Color("27444b"))
		body.add_child(fields.credit_bar)
		var tabs_row := row()
		for key in ["tax","wages","welfare"]:
			var b := button(tabs_row,BUDGET[key],compare_budget.bind(key))
			b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			b.toggle_mode = true
			fields[key] = b
		line("주간 순수지  ·  현재 대비 증감  ·  비교 전용",12).add_theme_color_override("font_color",Art.SOFT)
		for i in 5:
			fields[i] = line("")
			var bar := Control.new()
			bar.custom_minimum_size.y = 9
			bar.draw.connect(draw_net.bind(bar,i))
			body.add_child(bar)
			fields["net%d" % i] = bar
	fields.cash.text = "ƒ" + UI.number(data.cash)
	fields.debt.text = "ƒ" + UI.number(data.debt)
	fields.credit_bar.value = 100.0*data.debt/maxf(1,data.credit)
	fields.treasury.text = "순자금 ƒ%s\n신용 한도 ƒ%s  ·  남은 한도 ƒ%s" % [
		UI.number(data.cash-data.debt),UI.number(data.credit),UI.number(maxf(0,data.credit-data.debt))]
	for key in ["tax","wages","welfare"]: fields[key].set_pressed_no_signal(key == compare_policy)
	for i in 5:
		var net: float = data.netByLevel[compare_policy][i]
		var change: float = net - data.net
		var active: bool = int(data.steps[compare_policy]) == i+1
		fields[i].text = "%d단계  ·  ƒ%s" % [i+1,UI.number(net)]
		fields[i].text += "  ·  현재" if active else "  (%s%s)" % ["+" if change>0 else "",UI.number(change)]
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
		fields.detail.update_view(data.detail,BUDGET[data.detail.key])
		return
	if compare_policy:
		policy_preview()
		return
	if signature != "budget":
		signature = "budget"
		clear()
		var net := row()
		net.add_child(Art.picture("private-purse",38))
		fields.total = cell(net,"")
		fields.total.add_theme_font_size_override("font_size",17)
		fields.total.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		fields.compare = button(net,"단계 비교·한도",compare_budget.bind("tax"))
		Art.hint(fields.compare,"예산 비교","정책을 바꾸지 않고 5단계 예상 수지와 남은 신용 한도를 봅니다.")
		Art.hint(fields.total,"주간 예상 순수지","주간 수입에서 지출을 뺀 값입니다. 항목별 반올림으로 실제 장부와 차이가 날 수 있습니다.")
		var flow := row()
		fields.income = Art.stat(flow,"주간 수입","coin")
		fields.expense = Art.stat(flow,"주간 지출","ev-price")
		fields.income.add_theme_color_override("font_color",Art.MINT)
		fields.expense.add_theme_color_override("font_color",Art.CORAL)
		fields.balance = Art.meter(Art.MINT,Art.CORAL)
		body.add_child(fields.balance)
		line("정책 단계  ·  선택 즉시 적용",12).add_theme_color_override("font_color",Art.SOFT)
		for key in ["tax","wages","welfare"]:
			var group := row()
			cell(group,BUDGET[key])
			fields[key] = []
			for n in range(1,6):
				var b := button(group,str(n),order.bind({"type":"setBudget","item":key,"value":n}))
				b.toggle_mode = true
				fields[key].append(b)
		body.add_child(HSeparator.new())
		for item in data.lines:
			var group := row()
			var link := button(group,BUDGET[item.key],show_budget_detail.bind(item.key))
			Art.badge(link,ACCOUNT_ICONS[item.key],24)
			link.alignment = HORIZONTAL_ALIGNMENT_LEFT
			link.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			var amount := button(group,"",show_budget_detail.bind(item.key))
			amount.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			amount.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
			fields["amount_"+item.key] = amount
	fields.total.text = "예상 순수지\nƒ" + UI.number(data.net)
	fields.total.add_theme_color_override("font_color",Art.MINT if data.net >= 0 else Art.CORAL)
	fields.income.text = "ƒ" + UI.number(data.income)
	fields.expense.text = "ƒ" + UI.number(absf(data.expense))
	fields.balance.value = 100.0*data.income/maxf(0.001,data.income+absf(data.expense))
	for key in data.steps:
		for i in 5:
			var b: Button = fields[key][i]
			b.set_pressed_no_signal(i+1 == int(data.steps[key]))
			var estimate: float = data.netByLevel[key][i]
			var diff := estimate - float(data.net)
			Art.hint(b,"%s %d단계" % [BUDGET[key],i+1],"주간 순수지 ƒ%s\n현재 대비 %sƒ%s\n선택하면 바로 적용됩니다." % [
				UI.number(estimate),"+" if diff>0 else "",UI.number(diff)])
	for item in data.lines:
		var amount: Button = fields["amount_"+item.key]
		amount.text = "ƒ" + UI.number(item.weekly)
		amount.add_theme_color_override("font_color",Color("f7af90") if item.weekly < 0 else Color("a6e2bb"))

func toggle_law(key: String):
	expanded_law = "" if expanded_law == key else key
	for id in LAW_TYPES:
		fields["options_"+id].visible = expanded_law == id
		fields["law_"+id].set_pressed_no_signal(expanded_law == id)

func laws():
	var states := []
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
		fields.asset_bar = Art.meter(Art.GOLD)
		body.add_child(fields.asset_bar)
		for key in LAW_TYPES:
			var policy: Dictionary = data[key]
			var pending = policy.get("pending")
			var header := button(body,LAW_TYPES[key][0] + "    ·    " + LAW_NAMES[policy.current],toggle_law.bind(key))
			Art.badge(header,{"tax":"coin","invest":"private-purse","welfare":"ev-famine"}[key],36)
			header.alignment = HORIZONTAL_ALIGNMENT_LEFT
			header.toggle_mode = true
			header.set_pressed_no_signal(key == expanded_law)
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
				var caption: String = LAW_NAMES[id]
				if opt.threshold != null: caption += "  ·  %.0f%%" % (opt.threshold*100)
				fields[id] = cell(group,caption)
				fields[id].autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
				if opt.get("tech") and not opt.unlocked:
					button(group,techs[opt.tech].name,choose_tech.bind(opt.tech))
				else:
					var title := "개정 중" if active else ("취소" if current and pending else ("현행" if current else ("개정" if opt.eligible else "잠김")))
					var b := button(group,title,order.bind({"type":LAW_TYPES[key][1],"law":id}))
					b.disabled = active or (current and not pending) or not opt.eligible
	fields.ratio.text = "금융가 자산 비율 %.1f%%" % (data.financeRatio*100)
	fields.asset_bar.value = data.financeRatio*100
	for key in LAW_TYPES:
		var policy: Dictionary = data[key]
		if policy.has("pending"):
			var remaining := maxi(0,int(policy.pending.endTick - data.tick))
			fields[key].text = "%s 개정까지 %d일%s" % [LAW_NAMES[policy.pending.to],remaining,"" if policy.get("pendingOk",true) else " · 조건 미달"]
	for opt in data.welfare.options:
		fields[opt.id].text = LAW_NAMES[opt.id] + "  ·  주 ƒ" + UI.number(absf(opt.weekly))

func search_news(query: String):
	news_limit = 40
	scroll.scroll_vertical = 0
	action.emit(["news",data.filter,last_read,news_limit,query.strip_edges()])

func filter_news(key: String):
	news_limit = 40
	scroll.scroll_vertical = 0
	action.emit(["news",key,last_read,news_limit,data.query])

func mark_read():
	last_read = int(data.tick)
	action.emit(["news",data.filter,last_read,news_limit,data.query])

func more_news():
	news_limit += 40
	action.emit(["news",data.filter,last_read,news_limit,data.query])

func visit_building(region: int, id: int):
	close()
	action.emit(["building",region,id])

func show_company(id):
	scroll.scroll_vertical = 0
	action.emit(["news_company",id])

func company_view(company):
	var next := "company:" + JSON.stringify(company.facilities if company else null)
	if signature != next:
		signature = next
		clear()
		fields.back = button(body,"소식 목록으로",show_company.bind(null))
		if not company:
			line("이 회사의 현재 정보를 찾을 수 없습니다.")
			return
		fields.company = line("",16)
		fields.finance = line("")
		line("운영 시설 %d곳" % company.facilities.size())
		fields.facilities = []
		for item in company.facilities:
			var b := button(body,"%s #%d  ·  %d레벨%s" % [item.name,item.id,item.level,"" if item.active else "  ·  중지"],
				visit_building.bind(int(item.region),int(item.id)))
			b.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			fields.facilities.append(b)
	if company:
		fields.company.text = "%s  ·  %s 왕국 %s" % [company.name,company.kingdom,"국영" if company.state else "민간"]
		fields.finance.text = "현금 ƒ%s  ·  부채 ƒ%s\n순자금 ƒ%s  ·  지난주 손익 ƒ%s" % [
			UI.number(company.cash),UI.number(company.debt),UI.number(company.cash-company.debt),UI.number(company.profit)]

func news():
	if data.has("company"):
		company_view(data.company)
		return
	var next := JSON.stringify([data.filter,data.query,data.unread,data.total,data.events,data.pauseOnDanger])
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
	var pause := button(head,"위험 시 정지",toggle_danger_pause)
	Art.badge(pause,"bell",20)
	pause.toggle_mode = true
	pause.set_pressed_no_signal(data.pauseOnDanger)
	cell(head,"미확인 %d" % data.unread)
	button(head,"모두 읽음",mark_read).disabled = data.unread == 0
	Art.hint(pause,"왕실 위험 시 자동 정지","왕실에 위험 소식이 오면 시간을 멈춥니다. 연구 완료 시에는 항상 정지합니다.")
	var filters := {"mine":"자국","unread":"안 읽음","alerts":"경보","all":"전체"}
	var bar := row()
	for key in filters:
		var b := button(bar,filters[key],filter_news.bind(key))
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		b.toggle_mode = true
		b.set_pressed_no_signal(data.filter == key)
	if data.query: line("‘%s’ 검색 결과 %d건" % [data.query,data.total])
	if data.events.is_empty(): line("해당하는 소식이 없습니다.")
	for event in data.events:
		body.add_child(HSeparator.new())
		var tick := int(event.tick)
		var stamp := "%d년 %d월 %d일" % [1+floori(tick/360.0),1+floori(tick%360/30.0),1+tick%30]
		var group := row()
		var link = event.destination
		var symbol: String = {"building":"ev-build","research":"ev-research","company":"private-purse","state":"ev-seize"}.get(link.kind if link else "","bell")
		group.add_child(Art.picture(symbol,26))
		var date := cell(group,stamp + ("  ·  새 소식" if event.unread else ""))
		date.add_theme_color_override("font_color",Art.GOLD if event.unread else Art.SOFT)
		date.add_theme_font_size_override("font_size",12)
		if link:
			match link.kind:
				"company": button(group,"회사 보기",show_company.bind(int(link.id)))
				"region": button(group,"지역 보기",jump.bind(int(link.id)))
				"building": button(group,"건물 보기",visit_building.bind(int(link.regionId),int(link.id)))
				"research": button(group,"연구",open.bind("research"))
				"state": button(group,PAGES[link.tab],open.bind(link.tab))
		var message := line(event.text)
		if event.kind != "info": message.add_theme_color_override("font_color",Color("f7af90"))
	if data.events.size() < data.total:
		button(body,"더 보기  ·  %d / %d" % [data.events.size(),data.total],more_news)

func toggle_danger_pause():
	action.emit(["danger_pause",not data.pauseOnDanger])
