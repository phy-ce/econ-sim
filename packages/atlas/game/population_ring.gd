extends Control

signal selected(id: String)
const UI = preload("res://time_controls.gd")
const Art = preload("res://visuals.gd")
const PALETTE := {"unskilled":Color("76ddbd"),"farmer":Color("f7ca71"),"skilled":Color("87b9ff"),"expert":Color("f28f78"),"gentry":Color("c2a0ef"),"peasant":Color("aed575"),"capitalist":Color("ef98c0"),"aristocrat":Color("72cdda")}
const RADIUS := 63.0
var entries := []
var total := 0.0
var hovered := -1
var active := ""

func _ready():
	custom_minimum_size.y = 144
	mouse_filter = MOUSE_FILTER_PASS
	mouse_exited.connect(point_at.bind(Vector2.INF))

func update_view(items: Array, expanded: String):
	entries = items
	active = expanded
	total = 0.0
	for item in entries: total += item.size
	visible = total > 0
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
	return "%s명  ·  %.1f%%\n생활수준 %.1f  ·  1인 소득 ƒ%.2f" % [UI.full_number(item.size),100.0*item.size/total,item.sol,item.income]

func point_at(point: Vector2):
	hovered = sector(point)
	mouse_default_cursor_shape = CURSOR_POINTING_HAND if hovered >= 0 else CURSOR_ARROW
	if hovered >= 0:
		Art.hint(self,entries[hovered].name,description(hovered)+"\n누르면 가계 내역을 엽니다.")
	else:
		Art.hint(self,"계층별 인구",UI.full_number(total)+"명  ·  아래 목록에서도 계층을 선택할 수 있습니다.")
	queue_redraw()

func _gui_input(event: InputEvent):
	if event is InputEventMouseMotion: point_at(event.position)
	if event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT and event.pressed:
		var i := sector(event.position)
		if i >= 0:
			selected.emit(entries[i].id)
			accept_event()

func _draw():
	if total <= 0: return
	var center := size*0.5
	var start := -PI/2
	for i in entries.size():
		var item: Dictionary = entries[i]
		var arc: float = TAU*item.size/total
		var gap := minf(0.014,arc*0.1) if entries.size()>1 else 0.0
		var color: Color = PALETTE.get(item.id,Art.SOFT)
		var focus: bool = hovered == i if hovered >= 0 else active == item.id
		draw_arc(center,RADIUS-12,start+gap,start+arc-gap,maxi(4,ceili(arc*24)),color.lightened(0.15) if focus else color,32 if focus else 24,true)
		start += arc
	var title: String = entries[hovered].name if hovered >= 0 else "총인구"
	var value: String = "%.1f%%" % (100*entries[hovered].size/total) if hovered >= 0 else UI.number(total)
	draw_string(UI.FONT,center+Vector2(-38,-3),title,HORIZONTAL_ALIGNMENT_CENTER,76,12,Art.SOFT)
	draw_string(UI.FONT,center+Vector2(-38,16),value,HORIZONTAL_ALIGNMENT_CENTER,76,15,Art.GOLD)
