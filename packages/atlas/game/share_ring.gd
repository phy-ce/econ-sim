extends Control

signal selected(id: String)
const UI = preload("res://time_controls.gd")
const Art = preload("res://visuals.gd")
var caption := ""
var total_text := ""
var summary := ""
var palette := {}
const RADIUS := 63.0
var entries := []
var total := 0.0
var hovered := -1
var active := ""

func _ready():
	custom_minimum_size.y = 144
	size_flags_horizontal = SIZE_EXPAND_FILL
	mouse_filter = MOUSE_FILTER_PASS
	mouse_exited.connect(point_at.bind(Vector2.INF))

func update_view(items: Array, expanded: String):
	entries = items
	active = expanded
	total = 0.0
	for item in entries: total += item.size
	visible = total > 0 or not total_text.is_empty()
	point_at(get_local_mouse_position())
	queue_redraw()

func sector(point: Vector2) -> int:
	var offset := point-size*0.5
	if total <= 0 or offset.length() < 37 or offset.length() > 68: return -1
	var remaining := fposmod(offset.angle()+PI/2,TAU)*total/TAU
	for i in entries.size():
		remaining -= entries[i].size
		if remaining < 0: return i
	return -1

func description(i: int) -> String:
	var item: Dictionary = entries[i]
	return "%s  ·  %s\n%s" % [item.value,UI.percent(100.0*item.size/total),item.explanation]

func point_at(point: Vector2):
	hovered = sector(point)
	mouse_default_cursor_shape = CURSOR_POINTING_HAND if hovered >= 0 else CURSOR_ARROW
	if hovered >= 0:
		Art.hint(self,entries[hovered].name,description(hovered)+tr("\n누르면 세부 내역을 엽니다."))
	else:
		Art.hint(self,caption,summary)
	queue_redraw()

func _gui_input(event: InputEvent):
	if event is InputEventMouseMotion: point_at(event.position)
	if event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT and event.pressed:
		var i := sector(event.position)
		if i >= 0:
			selected.emit(entries[i].id)
			accept_event()

func _draw():
	var center := size*0.5
	var start := -PI/2
	if total <= 0: draw_arc(center,RADIUS-12,0,TAU,100,Color("2c454b"),24,true)
	for i in entries.size():
		var item: Dictionary = entries[i]
		if item.size <= 0: continue
		var arc: float = TAU*item.size/total
		var gap := minf(0.014,arc*0.1) if entries.size()>1 else 0.0
		var color: Color = palette.get(item.id,Art.SOFT)
		var focus: bool = hovered == i if hovered >= 0 else active == item.id
		draw_arc(center,RADIUS-12,start+gap,start+arc-gap,maxi(4,ceili(arc*24)),color.lightened(0.15) if focus else color,32 if focus else 24,true)
		start += arc
	var title: String = entries[hovered].get("short",entries[hovered].name) if hovered >= 0 else caption
	var value: String = UI.percent(100*entries[hovered].size/total) if hovered >= 0 else total_text
	title = tr(title)
	var px := 12
	while px > 9 and UI.FONT.get_string_size(title,HORIZONTAL_ALIGNMENT_LEFT,-1,px).x > 76: px -= 1
	draw_string(UI.FONT,center+Vector2(-38,-3),title,HORIZONTAL_ALIGNMENT_CENTER,76,px,Art.SOFT)
	draw_string(UI.FONT,center+Vector2(-38,16),value,HORIZONTAL_ALIGNMENT_CENTER,76,13 if value.length()>6 else 15,Art.GOLD)
