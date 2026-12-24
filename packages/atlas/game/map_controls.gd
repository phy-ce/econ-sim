extends CanvasLayer

# Godot positions the controls and exposes their rectangles for keyboard focus.
signal action(args: Array)
const UI = preload("res://time_controls.gd")
const Art = preload("res://visuals.gd")
const Language = preload("res://language.gd")
const INK := UI.INK
const GOLD := UI.GOLD
const TEXT := UI.TEXT
var slots := {}
var countries := false
var modes := {}
var rail := Rect2()
var slide := 0.0
var expanded := false
var keep_rail_compact := false
var locked: Array[Button] = []
var density := 1.0
const DESKTOP_UI_SCALE := 0.875
var legend := preload("res://map_legend.gd").new()
var destinations := PopupMenu.new()
var shortcuts := {}
var unread_badge: Label
var pending_news := -1
var saves := PopupMenu.new()
const SAVE_KEYS := ["manual","monthly","legacy"]
const REALMS := [Color.WHITE, Color("63d390"), Color("f17856"), Color("5eaff5")]

func box(fill: Color, border := Color.TRANSPARENT) -> StyleBoxFlat:
	var style := StyleBoxFlat.new()
	style.bg_color = fill
	style.border_color = border
	style.set_border_width_all(1)
	style.set_corner_radius_all(5)
	return style

func register(key: String, node: Control, px: int):
	slots[key] = node
	add_child(node)
	node.hide()
	node.mouse_force_pass_scroll_events = false
	node.add_theme_font_override("font", UI.FONT)
	node.set_meta("px", px)
	node.add_theme_color_override("font_color", TEXT)

func button(key: String, title: String, args: Array, px := 14) -> Button:
	var b := Button.new()
	register(key,b,px)
	b.text = title
	b.clip_text = true
	b.focus_mode = Control.FOCUS_NONE
	b.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	b.add_theme_stylebox_override("normal",box(INK,Color("c9ac71")))
	b.add_theme_stylebox_override("disabled",box(INK,Color("786a51")))
	b.add_theme_stylebox_override("hover",box(Color("39433a"),GOLD))
	b.add_theme_stylebox_override("pressed",box(GOLD))
	b.add_theme_stylebox_override("hover_pressed",box(TEXT))
	for state in ["pressed","hover_pressed"]:
		b.add_theme_color_override("font_"+state+"_color",INK)
	b.pressed.connect(func(): action.emit(args))
	return b

func label(key: String, px: int):
	var line := Label.new()
	register(key,line,px)
	line.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	line.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	line.add_theme_stylebox_override("normal",box(INK,GOLD))
	line.clip_text = true
	line.mouse_filter = Control.MOUSE_FILTER_STOP
	if key != "zoom":
		line.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART

func _ready():
	layer = 2
	add_child(legend)
	locked.append(button("save","저장",["save"],13))
	locked.append(button("restore","불러오기",["restore"],13))
	for index in [0,2,3]:
		var title := "영토" if index == 0 else ("교역" if index==2 else "수급·건설")
		var b := button("mode"+str(index),title,["mode",index])
		b.toggle_mode = true
		modes[index] = b
	var war := button("war","전쟁",[])
	war.disabled = true
	war.mouse_default_cursor_shape = Control.CURSOR_ARROW
	war.add_theme_color_override("font_disabled_color",Art.SOFT)
	Art.hint(war,"전쟁","준비 중")
	button("plus","+",["zoom",1.3],22)
	label("zoom",12)
	button("minus","−",["zoom",1.0/1.3],22)
	button("reset","전체",["reset"],13)
	locked.append(button("regions","지역",["regions"],13))
	add_child(destinations)
	add_child(saves)
	for menu in [saves,destinations]:
		menu.add_theme_font_override("font",UI.FONT)
		menu.add_theme_stylebox_override("panel",Art.window_frame())
		menu.add_theme_stylebox_override("hover",Art.box(Color("284747"),0,4))
		menu.add_theme_color_override("font_color",TEXT)
		menu.add_theme_color_override("font_hover_color",Art.MINT)
		menu.add_theme_color_override("font_disabled_color",Art.SOFT)
	saves.id_pressed.connect(func(id):
		if id == 3: action.emit(["monthly",not saves.is_item_checked(saves.get_item_index(id))])
		elif id >= 0 and id < SAVE_KEYS.size(): action.emit(["load_slot",SAVE_KEYS[id]]))
	destinations.id_pressed.connect(func(id):
		if id >= 100: action.emit(["navigate",id == 101])
		else: action.emit(["pick",id,true]))
	locked.append(button("newGame","새 게임",["newGame"],13))
	button("help","?",["help"],18).toggle_mode = true
	button("language","EN",["language"],13)
	set_language(JavaScriptBridge.get_interface("window").atlasLanguage() if OS.has_feature("web") else "ko")
	Art.hint(slots.help,"도움말","마우스를 항목 위에 잠시 두세요. 터치 화면에서는 ?를 누르고 항목을 선택하세요. 다시 누르면 닫힙니다.")
	Art.hint(slots.mode0,"영토","왕국별 색으로 영토를 구분합니다. 도시의 방패 색은 소속 왕국을 뜻합니다.")
	Art.hint(slots.mode2,"교역","화살표는 운송 방향을, 길 굵기는 양방향 운송량을 나타냅니다. 교역로를 클릭하면 상품별 내역을 볼 수 있습니다.")
	Art.hint(slots.regions,"지역 이동","도시로 이동하거나 이전 지도 위치로 돌아갑니다.")
	Art.hint(slots.reset,"전체 지도","선택을 해제하고 처음 위치와 배율로 돌아갑니다.")
	Art.hint(slots.plus,"확대","지도 중심을 기준으로 확대합니다.")
	Art.hint(slots.minus,"축소","지도 중심을 기준으로 축소합니다.")
	Art.hint(slots.save,"수동 저장","현재 브라우저의 저장 슬롯 하나를 덮어씁니다.")
	Art.hint(slots.restore,"불러오기","시간을 멈추고 저장 목록을 엽니다. 월별 자동 저장은 수동 저장과 별개입니다. 이전 웹 게임의 원본은 그대로 유지됩니다.")
	set_locked(true)
	label("notice",13)
	label("status",14)

func set_language(code: String):
	Language.select(code)
	slots.war.tooltip_text = tr("준비 중")
	if pending_news >= 0:
		var unread := pending_news
		pending_news = -1
		update_unread(unread)
	slots.language.text = "한" if code == "en" else "EN"
	Art.hint(slots.language,"한국어" if code == "en" else "English","한국어로 전환합니다." if code == "en" else "Switch to English. Some details are still in Korean.")

func set_locked(value: bool):
	if value:
		destinations.hide()
		saves.hide()
	for b in locked:
		b.disabled = value

func install_shortcuts(office: Control):
	office.visibility_changed.connect(func(): keep_rail_compact = office.visible)
	keep_rail_compact = office.visible
	for key in office.PAGES:
		var link := button("quick_"+key,"",["shortcut",key])
		shortcuts[key] = link
		locked.append(link)
		link.toggle_mode = true
		link.icon_alignment = HORIZONTAL_ALIGNMENT_LEFT
		link.set_meta("caption",office.PAGES[key])
		link.set_meta("hotkey",OS.get_keycode_string(office.HOTKEYS.find_key(key)))
		link.draw.connect(draw_shortcut.bind(link))
		link.set_meta("art",office.PAGE_ICONS[key])
		Art.hint(link,office.PAGES[key]+"  ·  "+OS.get_keycode_string(office.HOTKEYS.find_key(key)),office.PAGE_HELP[key])
	var news: Button = shortcuts.news
	unread_badge = Label.new()
	news.clip_text = false
	news.add_child(unread_badge)
	unread_badge.mouse_filter = Control.MOUSE_FILTER_IGNORE
	unread_badge.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	unread_badge.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	unread_badge.add_theme_font_override("font",UI.FONT)
	unread_badge.add_theme_color_override("font_color",Color.WHITE)
	var fill := box(Color("ad442b"),TEXT)
	fill.set_corner_radius_all(9)
	unread_badge.add_theme_stylebox_override("normal",fill)
	unread_badge.hide()

func update_unread(count: int):
	if count == pending_news: return
	pending_news = count
	unread_badge.visible = count > 0
	unread_badge.text = "99+" if count > 99 else str(count)
	Art.hint(shortcuts.news,"소식  ·  N",tr("미확인 자국 소식 %d건") % count + "\n" + tr("왕국 소식을 검색하고 위험 발생 시 자동 정지를 설정합니다."))

func draw_shortcut(link: Button):
	if slide < 0.9: return
	var ink := INK if link.button_pressed else TEXT
	var y := link.size.y/2+5*density
	link.draw_string(UI.FONT,Vector2(44*density,y),tr(link.get_meta("caption")),HORIZONTAL_ALIGNMENT_LEFT,-1,roundi(14*density),ink)
	link.draw_string(UI.FONT,Vector2(link.size.x-23*density,y),link.get_meta("hotkey"),HORIZONTAL_ALIGNMENT_LEFT,-1,roundi(12*density),ink)

func _process(delta:float):
	if not rail.has_area(): return
	var pointer := get_viewport().get_mouse_position()/density
	var hot := rail.grow_individual(112 if expanded else 0,2,6,2)
	expanded = not keep_rail_compact and hot.has_point(pointer)
	var next := move_toward(slide,1.0 if expanded else 0.0,delta*8)
	if slide == next: return
	slide = next
	for link in shortcuts.values():
		link.position.x = roundf((rail.position.x-110*slide)*density)
		link.size.x = roundf((rail.size.x+110*slide)*density)
		link.queue_redraw()

func sync_shortcuts(active_page: String, viewport_width: float):
	# On narrow screens management.place() uses the space reserved for the rail.
	var show_rail := active_page.is_empty() or viewport_width / density >= 540
	for key in shortcuts:
		shortcuts[key].visible = show_rail
		shortcuts[key].set_pressed_no_signal(active_page == key)

func layout_shortcuts(area: Vector2, _x: float, bottom: float, result: Dictionary):
	if shortcuts.is_empty(): return
	var x := area.x-46
	var top := 116.0 if bottom>=375 else 88.0
	var stride := minf(47,maxf(26,(bottom-top-6)/shortcuts.size()))
	if top+stride*shortcuts.size()>bottom:
		x -= 50
	rail = Rect2(x,top,42,stride*shortcuts.size())
	slide = 0.0
	expanded = false
	var i := 0
	for key in shortcuts:
		var link: Button = shortcuts[key]
		link.visible = true
		var pos := Vector2(x,roundf(top+i*stride))
		var height := minf(41,stride-5)
		link.position = (pos*density).round()
		var icon_size := roundi((height-9)*density)
		Art.badge(link,link.get_meta("art"),icon_size)
		for state in ["normal","hover","pressed","hover_pressed","disabled"]:
			link.get_theme_stylebox(state).content_margin_left = (42*density-icon_size)*0.5
		link.size = (Vector2(42,height)*density).round()
		result["quick_"+key] = [pos.x,pos.y,42,height]
		i += 1
	unread_badge.add_theme_font_size_override("font_size",roundi(11*density))
	unread_badge.position = (Vector2(19,-5)*density).round()
	unread_badge.size = (Vector2(24,18)*density).round()

func open_saves(data: Dictionary):
	saves.clear()
	var titles := ["수동 저장","월별 자동 저장","이전 웹 게임"]
	for i in SAVE_KEYS.size():
		var snapshot = data.slots[i]
		var stamp := "비어 있음"
		if snapshot and snapshot.get("error",false): stamp = "읽기 실패"
		elif snapshot:
			var tick := int(snapshot.tick)
			var pattern := "Y%d M%d D%d" if TranslationServer.get_locale() == "en" else "%d년 %d월 %d일"
			stamp = pattern % [1+floori(tick/360.0),1+floori(tick%360/30.0),1+tick%30]
		saves.add_item(tr(titles[i])+"   ·   "+tr(stamp),i)
		saves.set_item_disabled(i,not snapshot or snapshot.get("error",false))
	saves.add_separator()
	saves.add_check_item("매달 별도 슬롯에 자동 저장",3)
	saves.set_item_checked(saves.get_item_index(3),data.monthly)
	saves.add_item("닫기",4)
	saves.add_theme_font_size_override("font_size",roundi(14*density))
	saves.add_theme_constant_override("v_separation",roundi(14*density))
	saves.add_theme_constant_override("h_separation",roundi(12*density))
	saves.popup_centered()

func open_regions(can_back: bool, can_forward: bool):
	if slots.regions.disabled: return
	destinations.set_item_disabled(destinations.get_item_index(100),not can_back)
	destinations.set_item_disabled(destinations.get_item_index(101),not can_forward)
	var anchor: Button = slots.regions
	var width := roundi(222*density)
	destinations.add_theme_font_size_override("font_size",roundi(14*density))
	destinations.add_theme_constant_override("v_separation",roundi(12*density))
	destinations.max_size = Vector2i(width,roundi(minf(300*density,get_viewport().get_visible_rect().size.y-16*density)))
	destinations.popup(Rect2i(roundi(anchor.position.x-width-6*density),roundi(maxf(8*density,anchor.position.y-145*density)),width,0))

func sync(mode: int, factor: float, seed_value: int):
	for i in modes:
		modes[i].set_pressed_no_signal(i == mode)
	slots.zoom.text = "%d%%" % roundi(factor * 100)
	Art.hint(slots.newGame,tr("새 게임 · 시드 %d") % seed_value,"새 지도를 생성합니다. 저장하지 않은 진행 상황은 사라집니다.")

func show_message(key: String, message: String):
	slots[key].text = message
	slots[key].visible = not message.is_empty()

func layout(viewport: Vector2, logical_width: float, clock: UI) -> Dictionary:
	# Keep narrow touch layouts at their original size. Scale HUD and panels
	# independently of the camera and the browser's backing pixel ratio.
	var ui_scale := lerpf(1.0,DESKTOP_UI_SCALE,clampf((logical_width-660.0)/364.0,0.0,1.0))
	density = viewport.x / maxf(logical_width,1) * ui_scale
	destinations.hide()
	saves.hide()
	var area := viewport / density
	legend.scale = Vector2.ONE * density
	legend.size = area
	var narrow := area.x <= 660
	var top := 24.0 if area.y >= 520 else 6.0
	var nav_w := clampf((area.x-130)/4.0-4,38,98)
	var start := 6.0 if area.x < 540 else roundf((area.x-4*nav_w-12)*0.5)
	var bottom := area.y - (5 if narrow else 15)
	var clock_x := roundf((area.x-276)/2) if narrow else roundf((area.x-586)/2)+184
	var row_x := roundf((area.x-302)/2) if narrow else clock_x-184
	var row_y := bottom - (102 if narrow else 54)
	var row_h := 44 if narrow else 54
	var save_x := row_x+182 if narrow else clock_x+282
	var zoom_x := area.x - (52 if area.x <= 1000 else 67)
	var zoom_y := maxf(104,area.y - (263 if narrow else (240 if area.x <= 1000 else 174)))
	var text_w := minf(360,area.x-16)
	var rects := {
		"newGame":Rect2(area.x-(260 if area.x > 1000 else 116),top,66,40),
		"help":Rect2(area.x-(190 if area.x > 1000 else 46),top,36,40),
		"save":Rect2(save_x,row_y,46,row_h),
		"restore":Rect2(save_x+50,row_y,70,row_h),
		"plus":Rect2(zoom_x,zoom_y,42,38),
		"zoom":Rect2(zoom_x,zoom_y+42,42,24),
		"minus":Rect2(zoom_x,zoom_y+70,42,38),
		"reset":Rect2(zoom_x,zoom_y+112,42,clampf(row_y-zoom_y-116,26,38) if area.x <= 1000 else 38),
		"regions":Rect2(zoom_x,zoom_y-42,42,38),
		"notice":Rect2((area.x-text_w)/2,top+57,text_w,36),
		"status":Rect2((area.x-text_w)/2,area.y*0.45,text_w,54)
	}
	for i in 4:
		var key: String = ["mode0","mode2","mode3","war"][i]
		rects[key] = Rect2(start+i*(nav_w+4),top,nav_w,52 if nav_w < 68 else 40)
		var tab: Button = slots[key]
		Art.badge(tab,["crest","m-ship","supply-build","war"][i],roundi((26 if nav_w < 80 else 30)*density))
		tab.icon_alignment = HORIZONTAL_ALIGNMENT_CENTER if nav_w < 68 else HORIZONTAL_ALIGNMENT_LEFT
		tab.vertical_icon_alignment = VERTICAL_ALIGNMENT_TOP if nav_w < 68 else VERTICAL_ALIGNMENT_CENTER
		tab.set_meta("px",12 if nav_w < 68 else 14)
	var result := {}
	slots.language.visible = area.x > 1000
	if slots.language.visible: rects.language = Rect2(area.x-150,top,42,40)
	layout_shortcuts(area,zoom_x,zoom_y-42,result)
	for key in rects:
		var node: Control = slots[key]
		var rect: Rect2 = rects[key]
		node.position = (rect.position*density).round()
		node.add_theme_font_size_override("font_size",maxi(1,roundi(node.get_meta("px") * density)))
		node.size = (rect.size*density).round()
		node.visible = not node.text.is_empty() if key in ["notice","status"] else true
		result[key] = [rect.position.x,rect.position.y,rect.size.x,rect.size.y]
	clock.place(Rect2(Vector2(clock_x,bottom-54)*density, Vector2(276,54)*density))
	clock.place_summary(Rect2(Vector2(row_x,row_y)*density,Vector2(178,row_h)*density))
	result.controls = [clock_x,bottom-54,276,54]
	# atlasLayout expects CSS pixels, not the virtual HUD coordinate system.
	for bounds in result.values():
		for i in 4: bounds[i] *= ui_scale
	return result

func install_cities(cities: Array):
	var en := TranslationServer.get_locale() == "en"
	for key in slots:
		if str(key).begins_with("city"): slots[key].hide()
	destinations.clear()
	for city in cities:
		destinations.add_item(("%s  ·  %s" if en else "%s  ·  %s 왕국") % [tr(city.name),tr(city.kingdom)],int(city.id))
	destinations.add_separator()
	destinations.add_item("이전 위치",100)
	destinations.add_item("다음 위치",101)
	legend.set_world(cities,REALMS)
	for city in cities:
		var key := "city%d" % int(city.id)
		var b: Button = slots.get(key)
		if not b:
			b = button(key,"",["city",int(city.id)])
			move_child(b,0)
			b.toggle_mode = true
			b.add_theme_stylebox_override("pressed",box(Color("624b28"),TEXT))
			b.add_theme_stylebox_override("hover_pressed",box(Color("705234"),TEXT))
			b.add_theme_color_override("font_pressed_color",TEXT)
			b.add_theme_color_override("font_hover_pressed_color",TEXT)
			b.draw.connect(draw_shield.bind(b))
		b.text = "      " + tr(city.name)
		b.show()
		var lines := PackedStringArray()
		for bonus in city.get("bonuses",[]):
			lines.append("%s  +%d%%" % [bonus.nameEn if en else bonus.name,int(bonus.percent)])
		var title := "%s  ·  %s" % [tr(city.name),tr(city.kingdom)]
		if not lines.is_empty():
			lines.insert(0,"Local output bonus" if en else "지역 생산량 보너스")
		if city.has("terrain"):
			var t: Dictionary = city.terrain
			var traits := PackedStringArray()
			traits.append(("Inland" if en else "내륙") if t.inland else ("Coastal" if en else "해안"))
			if t.river: traits.append("River" if en else "강 인접")
			if t.mountain: traits.append("Mountains" if en else "산지")
			if t.forest: traits.append("Forest" if en else "삼림")
			traits.append(("Borders %d" if en else "접경 %d곳") % int(t.adjacent))
			lines.insert(0," · ".join(traits))
		lines.append("Click to inspect region" if en else "클릭하여 지역 보기")
		Art.hint(b,title,"\n".join(lines))
		b.set_meta("realm",int(city.realm))
		b.queue_redraw()

func draw_shield(b: Button):
	var tint: Color = REALMS[b.get_meta("realm")]
	b.draw_set_transform(Vector2(9*density,b.size.y/2),0,Vector2.ONE*density)
	b.draw_colored_polygon(PackedVector2Array([Vector2(0,-7),Vector2(13,-7),Vector2(12,3),Vector2(6,8),Vector2(1,3)]),tint)
	b.draw_line(Vector2(0,-7),Vector2(13,-7),GOLD,2)

func fit_city_label(rect: Rect2, point: Vector2, panels: Array[Rect2], right: float) -> Rect2:
	# Keep the label near its visible marker when a window clips one side.
	var candidate := rect
	for bounds in panels:
		if not candidate.intersects(bounds): continue
		if point.x < bounds.position.x:
			candidate.position.x = floorf(bounds.position.x - candidate.size.x - 4*density)
		elif point.x >= bounds.end.x:
			candidate.position.x = ceilf(bounds.end.x + 4*density)
		else: return rect
	if candidate.position.x < 5*density or candidate.end.x > right: return rect
	if absf(candidate.position.x-rect.position.x) > rect.size.x: return rect
	return candidate

func place_cities(cities: Array, origin: Vector2, zoom: float, viewport: Vector2, chosen: int, hover: int, projected := PackedVector2Array()) -> Array:
	var layout := []
	var panels: Array[Rect2] = []
	for panel in legend.windows:
		if panel.visible: panels.append(panel.get_global_rect())
	var narrow := viewport.x / density <= 960
	var bottom := viewport.y - (112 if viewport.x / density <= 660 else 76) * density
	var occupied: Array[Rect2] = []
	for city in cities:
		var id := int(city.id)
		var b: Button = slots["city%d" % id]
		if countries and not city.get("capital",false):
			b.hide()
			layout.append([id,0,0,0,0])
			continue
		var caption := tr(city.kingdom)+" · "+tr(city.name) if countries else tr(city.name)
		if city.get("capital",false): caption = ("Capital · " if TranslationServer.get_locale()=="en" else "수도 · ")+caption
		b.text = "      "+caption
		var point := origin + Vector2(city.x,city.y) * zoom
		if projected.size(): point = projected[id-1]
		var px := roundi((12 if narrow else 14) * density)
		b.add_theme_font_size_override("font_size",px)
		var width := UI.FONT.get_string_size(caption,HORIZONTAL_ALIGNMENT_LEFT,-1,px).x + 42*density
		var extent := Vector2(width,(29 if narrow else 36)*density).ceil()
		var right := viewport.x - 5*density
		if point.y + 20*density + extent.y > slots.regions.position.y:
			right = slots.plus.position.x - 5*density
		var pos := Vector2(clampf(point.x - width/2,5*density,maxf(5*density,right-extent.x)),point.y+20*density)
		if pos.y + extent.y > bottom:
			pos.y = point.y - extent.y - 18*density
		var rect := Rect2(pos.round(),extent)
		var initial := rect.position
		for offset in [0,-1,1,-2,2,-3,3]:
			rect.position = initial+Vector2(0,offset*(extent.y+3*density))
			if rect.position.y < 86*density or rect.end.y > bottom: continue
			rect = fit_city_label(rect,point,panels,right)
			if not occupied.any(func(other): return rect.intersects(other)): break
		if occupied.any(func(other): return rect.intersects(other)): rect.position.y = -100
		b.visible = Rect2(Vector2.ZERO,viewport).has_point(point) and rect.position.y >= 86*density and rect.end.y <= bottom
		if not b.visible:
			layout.append([id,0,0,0,0])
			continue
		occupied.append(rect)
		b.position = rect.position
		b.size = extent
		b.set_pressed_no_signal(id == chosen or id == hover)
		var p := b.position / viewport * 100
		var s := b.size / viewport * 100
		layout.append([id,p.x,p.y,s.x,s.y])
	return layout
