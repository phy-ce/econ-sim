extends CanvasLayer

const Art = preload("res://visuals.gd")
const UI = preload("res://time_controls.gd")
const DELAY := 0.42
var key: Button
var card := PanelContainer.new()
var heading := Label.new()
var copy := Label.new()
var target: Control
var map_hint := Callable()
var over_map := false
var elapsed := 0.0
var inspecting := false
var pinned := false
var pressed := false
var anchor := Vector2.ZERO
var last_mouse := Vector2.ZERO
var keyboard := false
var click_position := Vector2.INF
var held_touches := {}

func _ready():
	layer = 10
	card.theme = UI.panel_theme(13)
	var style := Art.box(Color("0b1b22fa"),12,8)
	style.border_color = UI.GOLD
	style.set_border_width_all(1)
	style.shadow_color = Color("00000066")
	style.shadow_size = 6
	card.add_theme_stylebox_override("panel",style)
	add_child(card)
	var body := VBoxContainer.new()
	card.add_child(body)
	body.add_theme_constant_override("separation",6)
	for label in [heading,copy]:
		label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		label.add_theme_constant_override("line_spacing",4)
		body.add_child(label)
	heading.add_theme_color_override("font_color",Art.GOLD)
	heading.add_theme_font_size_override("font_size",15)
	for node in [card,body,heading,copy]: node.mouse_filter = Control.MOUSE_FILTER_IGNORE
	card.hide()

func lookup(node: Control) -> Control:
	while node:
		if node.has_meta("hint"): return node
		node = node.get_parent_control()
	return null

func dismiss():
	over_map = false
	if is_instance_valid(key): key.set_pressed_no_signal(false)
	card.hide()
	target = null
	elapsed = 0
	inspecting = false
	pinned = false

func toggle():
	if inspecting or pinned:
		dismiss()
		return
	inspecting = true
	key.set_pressed_no_signal(true)
	present("도움말","궁금한 항목을 누르세요. 설명을 읽는 동안 명령은 실행되지 않습니다.",key.get_global_rect().get_center())

func present(title: String, text: String, at: Vector2):
	var viewport := get_viewport().get_visible_rect().size
	var density := key.size.y / 40.0
	card.scale = Vector2.ONE*density
	var width := minf(292,viewport.x/density-20)
	for label in [heading,copy]: label.size.x = width-26
	var parts := title.split("  ·  ")
	for i in parts.size(): parts[i] = tr(parts[i])
	heading.text = "  ·  ".join(parts)
	copy.text = tr(text)
	card.size = Vector2(width,0)
	card.show()
	anchor = at
	position_card()
	position_card.call_deferred()

func position_card():
	var viewport := get_viewport().get_visible_rect().size
	var extent := card.size*card.scale
	var gap := 18*card.scale.y
	var x := clampf(anchor.x-extent.x/2,8,maxf(8,viewport.x-extent.x-8))
	var y := anchor.y+gap
	if is_instance_valid(target) and target.has_meta("hotkey") and not over_map:
		var button_rect := target.get_global_rect()
		x = maxf(8,button_rect.end.x-164*card.scale.x-extent.x)
		y = button_rect.get_center().y-extent.y*0.5
	if y+extent.y > viewport.y-8: y = anchor.y-extent.y-gap
	card.position = Vector2(x,clampf(y,8,maxf(8,viewport.y-extent.y-8))).round()

func _input(event: InputEvent):
	if not is_instance_valid(key): return
	# Web sends native touch as well as emulated mouse events to buttons.
	if event is InputEventScreenTouch:
		if event.pressed and (inspecting or pinned or pressed):
			held_touches[event.index] = true
		if held_touches.has(event.index):
			get_viewport().set_input_as_handled()
			if not event.pressed: held_touches.erase(event.index)
		return
	if event is InputEventScreenDrag and held_touches.has(event.index):
		get_viewport().set_input_as_handled()
		return
	if event is InputEventKey and event.pressed:
		keyboard = true
		if event.keycode == KEY_F1 and not event.echo:
			toggle()
			get_viewport().set_input_as_handled()
		elif event.keycode == KEY_ESCAPE and (inspecting or pinned):
			dismiss()
			get_viewport().set_input_as_handled()
		elif inspecting or pinned:
			get_viewport().set_input_as_handled()
	elif event is InputEventMouseMotion:
		keyboard = false
		if event.position.distance_to(click_position) > 7: click_position = Vector2.INF
	elif event is InputEventMouseButton:
		keyboard = false
		click_position = event.position
		if event.button_index == MOUSE_BUTTON_LEFT and (pressed or inspecting or pinned):
			get_viewport().set_input_as_handled()
			pressed = event.pressed
			if not event.pressed: return
			if pinned or key.get_global_rect().has_point(event.position):
				dismiss()
				return
			var control := get_viewport().gui_get_hovered_control()
			var hover := lookup(control)
			over_map = not control and map_hint.is_valid()
			var hint: Array = []
			if hover and hover.get_global_rect().has_point(event.position):
				hint = hover.get_meta("hint")
			elif over_map:
				hint = map_hint.call(event.position)
			if not hint.is_empty():
				present(hint[0],hint[1],event.position)
			else:
				present("도움말","이 항목에는 추가 설명이 없습니다.",event.position)
			inspecting = false
			pinned = true
		elif not inspecting and not pinned:
			elapsed = 0
			card.hide()

func _process(delta: float):
	if card.visible and card.size.y != card.get_combined_minimum_size().y:
		card.size.y = 0
		position_card()
	if not is_instance_valid(key) or inspecting or pinned: return
	if not keyboard and click_position.is_finite(): return
	var view := get_viewport()
	var mouse := view.get_mouse_position()
	var control := view.gui_get_focus_owner() if keyboard else view.gui_get_hovered_control()
	var node := lookup(control)
	var on_map := not keyboard and not control and map_hint.is_valid()
	if on_map != over_map or (not on_map and (not node or not is_instance_valid(target) or node != target)) or Input.is_mouse_button_pressed(MOUSE_BUTTON_LEFT) or (not keyboard and mouse.distance_to(last_mouse) > 7):
		card.hide()
		over_map = on_map
		target = node
		last_mouse = mouse
		elapsed = 0
		return
	elapsed += delta
	if elapsed < DELAY: return
	var hint: Array = map_hint.call(mouse) if over_map else target.get_meta("hint")
	if hint.is_empty():
		card.hide()
		return
	if not card.visible or heading.text != hint[0] or copy.text != hint[1]:
		present(hint[0],hint[1],target.get_global_rect().get_center() if keyboard else mouse)
