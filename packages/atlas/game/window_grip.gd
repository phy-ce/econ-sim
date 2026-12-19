extends Control

const Art = preload("res://visuals.gd")
var panel: PanelContainer
var custom := false
var default_position := Vector2.ZERO
var dragging := false
var offset := Vector2.ZERO

func attach(target: PanelContainer):
	panel = target
	# Skip PanelContainer's automatic child sizing but inherit its transform.
	var overlay := Node2D.new()
	panel.add_child(overlay)
	overlay.add_child(self)
	mouse_default_cursor_shape = Control.CURSOR_MOVE
	focus_mode = Control.FOCUS_ALL
	Art.hint(self,"창 이동","끌거나 방향키로 위치를 조절합니다. 두 번 클릭하거나 Home을 누르면 원래 위치로 돌아갑니다.")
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
	else: move_to(panel.position)
	arrange()

func move_to(point: Vector2):
	var area := get_viewport_rect().size
	var padding := Vector2(8,72)*panel.scale
	var limit := area-panel.size*panel.scale-padding
	if area.x/panel.scale.x >= 1040: limit.x -= 72*panel.scale.x
	panel.position = point.clamp(padding,limit.max(padding)).round()

func reset_position():
	custom = false
	dragging = false
	panel.position = default_position
	queue_redraw()

func _gui_input(event: InputEvent):
	if event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT:
		if event.double_click:
			reset_position()
			return
		dragging = event.pressed
		offset = get_global_mouse_position()-panel.position
		queue_redraw()
	elif event is InputEventMouseMotion and dragging:
		if not event.button_mask & MOUSE_BUTTON_MASK_LEFT:
			dragging = false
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
			accept_event()

func _draw():
	var active := dragging or has_focus() or get_viewport().gui_get_hovered_control() == self
	var center := size*0.5
	for y in [-2,2]:
		draw_line(center+Vector2(-26,y),center+Vector2(26,y),Art.GOLD if active else Color("52717a"),1.5,true)
