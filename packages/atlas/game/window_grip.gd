extends Control

const Art = preload("res://visuals.gd")
var panel: PanelContainer
var custom := false
var default_position := Vector2.ZERO
var dragging := false
var offset := Vector2.ZERO
var relative := Vector2.ZERO
var storage_key := ""

func restore(value: Variant):
	if not value is Array or value.size() != 2: return
	for n in value:
		if typeof(n) not in [TYPE_INT,TYPE_FLOAT] or not is_finite(n) or n < 0 or n > 1: return
	relative = Vector2(value[0],value[1])
	custom = true

func remember():
	if not OS.has_feature("web") or storage_key.is_empty(): return
	var value := JSON.stringify([relative.x,relative.y]) if custom else ""
	JavaScriptBridge.get_interface("window").atlasSavePosition(storage_key,value)

func attach(target: PanelContainer, key: String):
	panel = target
	storage_key = key
	if OS.has_feature("web"):
		var saved: String = JavaScriptBridge.get_interface("window").atlasReadPosition(key)
		if not saved.is_empty(): restore(JSON.parse_string(saved))
	# Skip PanelContainer's automatic child sizing but inherit its transform.
	var overlay := Node2D.new()
	panel.add_child(overlay)
	overlay.add_child(self)
	mouse_default_cursor_shape = Control.CURSOR_MOVE
	focus_mode = Control.FOCUS_ALL
	Art.hint(self,"창 이동","끌거나 방향키로 옮기면 이 브라우저에 위치가 저장됩니다. 두 번 클릭하거나 Home을 누르면 원래 위치로 돌아갑니다.")
	panel.resized.connect(arrange)
	panel.visibility_changed.connect(func(): dragging = false)
	for event in [mouse_entered,mouse_exited,focus_entered,focus_exited]:
		event.connect(queue_redraw)
	arrange()

func arrange():
	size = Vector2(maxf(1,panel.size.x-18),13)
	position = Vector2(9,1)

func place(home: Vector2):
	default_position = home
	var wide := get_viewport_rect().size.x / panel.scale.x >= 810
	visible = wide
	if not wide or not custom: panel.position = home
	else: panel.position = (Vector2(8,72)*panel.scale+relative*travel()).round()
	arrange()

func travel() -> Vector2:
	var area := get_viewport_rect().size
	var padding := Vector2(8,72)*panel.scale
	var limit := area-panel.size*panel.scale-padding
	if area.x/panel.scale.x >= 1040: limit.x -= 72*panel.scale.x
	return (limit-padding).max(Vector2.ZERO)

func move_to(point: Vector2):
	var padding := Vector2(8,72)*panel.scale
	var span := travel()
	var delta := (point-padding).clamp(Vector2.ZERO,span)
	if span.x > 0: relative.x = delta.x/span.x
	if span.y > 0: relative.y = delta.y/span.y
	panel.position = (padding+delta).round()

func reset_position():
	custom = false
	dragging = false
	panel.position = default_position
	remember()
	queue_redraw()

func _gui_input(event: InputEvent):
	if event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT:
		if event.double_click:
			reset_position()
			return
		if dragging and not event.pressed: remember()
		dragging = event.pressed
		offset = get_global_mouse_position()-panel.position
		queue_redraw()
	elif event is InputEventMouseMotion and dragging:
		if not event.button_mask & MOUSE_BUTTON_MASK_LEFT:
			dragging = false
			remember()
			return
		custom = true
		move_to(get_global_mouse_position()-offset)
	elif event is InputEventKey and event.pressed:
		if event.keycode == KEY_HOME:
			reset_position()
			accept_event()
		var directions := {KEY_LEFT:Vector2.LEFT,KEY_RIGHT:Vector2.RIGHT,KEY_UP:Vector2.UP,KEY_DOWN:Vector2.DOWN}
		if directions.has(event.keycode):
			custom = true
			move_to(panel.position+directions[event.keycode]*20*panel.scale)
			remember()
			accept_event()

func _draw():
	var active := dragging or has_focus() or get_viewport().gui_get_hovered_control() == self
	var center := size*0.5
	for y in [-2,2]:
		draw_line(center+Vector2(-26,y),center+Vector2(26,y),Art.GOLD if active else Color("52717a"),1.5,true)
