extends PanelContainer

signal action(args: Array)
signal closed
const Art = preload("res://visuals.gd")
const UI = preload("res://time_controls.gd")
var grip := preload("res://window_grip.gd").new()
var body := VBoxContainer.new()
var fields := {}
var data := {}
var exporting := false
var import_good := "grain"
var import_origin := 0
var signature := ""
var locked := false
var rules := VBoxContainer.new()
var scroll := ScrollContainer.new()
var title := Label.new()
var close_button := Button.new()

func _ready():
	hide()
	theme = UI.panel_theme(14)
	add_theme_stylebox_override("panel",Art.window_frame())
	add_child(body)
	body.add_theme_constant_override("separation",7)
	var header := HBoxContainer.new()
	body.add_child(header)
	header.add_child(Art.picture("m-ship",34))
	header.add_child(title)
	title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	title.add_theme_font_size_override("font_size",18)
	title.add_theme_color_override("font_color",Art.GOLD)
	header.add_child(close_button)
	close_button.text = "×"
	Art.window_button(close_button)
	close_button.pressed.connect(close)
	body.add_child(HSeparator.new())
	grip.attach(self,"trade_policy")

func open(density: float):
	signature = ""
	show()
	place(density)

func close():
	if not visible: return
	hide()
	closed.emit()

func place(density: float):
	scale = Vector2.ONE*density
	var area := get_viewport_rect().size/density
	size = Vector2(404,0)
	grip.place(Vector2(area.x-488,area.y-90-Art.DESKTOP_WINDOW_HEIGHT)*density)

func update_policy(values: Dictionary):
	if not visible: return
	var key := JSON.stringify([TranslationServer.get_locale(),values,locked])
	if signature == key: return
	signature = key
	data = values
	title.text = tr("수출입 정책")
	if fields.has("trade_form"):
		body.remove_child(fields.trade_form)
		fields.trade_form.queue_free()
		fields.clear()
	import_form()
	place(scale.x)

func set_locked(value: bool):
	locked = value
	if fields.has("apply"):
		fields.apply.disabled = locked
		read_import()

func order(cmd: Dictionary):
	if visible and not locked:
		action.emit(["royal",JSON.stringify(cmd)])

func button(parent: Control, caption: String, callback: Callable) -> Button:
	var b := Button.new()
	b.text = caption
	b.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	b.custom_minimum_size = Vector2(34,32)
	b.pressed.connect(callback)
	parent.add_child(b)
	return b

func cell(group: Container, text: String) -> Label:
	var label := Label.new()
	label.text = text
	label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	group.add_child(label)
	return label

func import_form():
	var en := TranslationServer.get_locale()=="en"
	var box := VBoxContainer.new()
	fields.trade_form = box
	body.add_child(box)
	box.add_theme_constant_override("separation",7)
	var directions := HBoxContainer.new()
	box.add_child(directions)
	fields.directions = []
	for outgoing in [false,true]:
		var caption := ("Exports" if en else "수출") if outgoing else ("Imports" if en else "수입")
		var tab := button(directions,caption,select_trade_side.bind(outgoing))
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
	fields.apply = apply
	apply.disabled = locked
	apply.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	Art.primary(apply)
	fields.restore = button(actions,"Reset" if en else "기본값 복원",send_import.bind(true))
	Art.hint(apply,tr("수출입 관세 · 거래 제한"),"Country rules override defaults. Both duties apply to the cargo value. Either ban stops foreign purchases by land or sea. Domestic trade is exempt." if en else "상대국별 설정이 기본값보다 우선합니다. 국경을 넘는 새 거래에는 양국의 관세를 합산합니다. 한쪽이 금지하면 육로·해상 모두 거래할 수 없습니다. 국내 거래는 제외합니다.")
	list_rules(box)
	select_trade_side(exporting)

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
	fields.restore.disabled = locked or not (item.custom if not import_origin else item.partners.has(key))
	var status: String = fields.blocked.text if rule.blocked else ("Duty %d%%" if en else "관세 %d%%") % fields.rate.value
	if import_origin:
		status += (" · Override" if en else " · 개별 설정") if item.partners.has(key) else (" · Default" if en else " · 기본값")
	else:
		status += (" · %d exceptions" if en else " · 국가별 예외 %d건") % item.partners.size()
	fields.applied.text = ("Current · " if en else "현재 적용 중  ·  ")+status
	fields.restore.text = ("Use default" if en else "기본값 사용") if import_origin else (("Reset to %d%%" if en else "기본 %d%% 복원") % roundi(policy.get("defaultRate",0.1)*100))

	for link in rules.get_children():
		link.set_pressed_no_signal(link.get_meta("selection") == [exporting,fields.goods.selected,fields.partners.selected])

func send_import(reset_rule: bool):
	if fields.rate.get_line_edit().has_focus(): fields.rate.apply()
	var rule = null if reset_rule else {"percent":int(fields.rate.value),"blocked":fields.blocked.button_pressed}
	if exporting:
		order({"type":"setExportRule","good":import_good,"destination":import_origin,"rule":rule})
	else:
		order({"type":"setImportRule","good":import_good,"origin":import_origin,"rule":rule})


func list_rules(box: VBoxContainer):
	box.add_child(HSeparator.new())
	var heading := cell(box,"")
	heading.add_theme_color_override("font_color",Art.GOLD)
	scroll = ScrollContainer.new()
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	scroll.mouse_force_pass_scroll_events = false
	scroll.follow_focus = true
	box.add_child(scroll)
	rules = VBoxContainer.new()
	rules.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	scroll.add_child(rules)
	for outgoing in [false,true]:
		var policy: Dictionary = data.exports if outgoing else data.imports
		for i in policy.goods.size():
			var good: Dictionary = policy.goods[i]
			if good.custom and (good.blocked or not is_equal_approx(good.rate,policy.get("defaultRate",0.1))):
				add_rule(outgoing,i,0,good,tr("전체 국가"),good)
			for key in good.partners:
				var index: int = policy.partners.find_custom(func(p): return int(p.id)==int(key))
				if index < 0: continue
				var rule: Dictionary = good.partners[key]
				if rule.blocked == good.blocked and is_equal_approx(rule.rate,good.rate): continue
				add_rule(outgoing,i,index+1,good,tr(policy.partners[index].name),rule)
	var count := rules.get_child_count()
	heading.text = tr("별도 설정 %d건") % count
	scroll.visible = count > 0
	scroll.custom_minimum_size.y = mini(9,count)*38

func add_rule(outgoing: bool, good_index: int, partner_index: int, good: Dictionary, partner: String, rule: Dictionary):
	var side := tr("수출") if outgoing else tr("수입")
	var rate := tr("금지") if rule.blocked else "%d%%" % roundi(rule.rate*100)
	var label := "%s  ·  %s  ·  %s  ·  %s" % [side,tr(good.name),partner,rate]
	var link := button(rules,label,edit_rule.bind(outgoing,good_index,partner_index))
	link.alignment = HORIZONTAL_ALIGNMENT_LEFT
	link.custom_minimum_size.y = 34
	link.clip_text = true
	link.toggle_mode = true
	link.set_meta("selection",[outgoing,good_index,partner_index])
	if rule.blocked: link.add_theme_color_override("font_color",Art.CORAL)
	Art.hint(link,side,label)

func edit_rule(outgoing: bool, good_index: int, partner_index: int):
	fields.goods.select(good_index)
	fields.partners.select(partner_index)
	select_trade_side(outgoing)
	fields.goods.grab_focus()
