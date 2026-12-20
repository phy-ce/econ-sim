extends Control

const UI = preload("res://time_controls.gd")
const PALE := Color("ffebbc")
const DARK := Color("102128")
var mode := 0
var show_hint := true
var kingdoms := {}
var tints := []

func _ready():
	mouse_filter = Control.MOUSE_FILTER_IGNORE

func set_world(cities: Array, colors: Array):
	tints = colors
	kingdoms.clear()
	for city in cities:
		kingdoms[int(city.realm)] = city.kingdom
	queue_redraw()

func sync(next: int, hint: bool):
	if next != mode or show_hint != hint:
		mode = next
		show_hint = hint
		queue_redraw()

func text_at(pos: Vector2, text: String, px: int, color := PALE):
	draw_string(UI.FONT,pos+Vector2(1,2),text,HORIZONTAL_ALIGNMENT_LEFT,-1,px,DARK)
	draw_string(UI.FONT,pos,text,HORIZONTAL_ALIGNMENT_LEFT,-1,px,color)

func _draw():
	if size.x <= 1000 or size.y < 520: return
	draw_set_transform(Vector2(29,24))
	var crown := PackedVector2Array([Vector2(5,11),Vector2(16,21),Vector2(25,6),Vector2(34,21),Vector2(45,11),Vector2(39,33),Vector2(11,33),Vector2(5,11)])
	draw_colored_polygon(crown.slice(0,7),Color("102128cc"))
	draw_polyline(crown,PALE,1.6,true)
	draw_line(Vector2(11,37),Vector2(39,37),PALE,2,true)
	draw_colored_polygon(PackedVector2Array([Vector2(25,17),Vector2(29,24),Vector2(25,30),Vector2(21,24)]),UI.GOLD)
	text_at(Vector2(58,25),tr("에스테라"),25)
	text_at(Vector2(59,43),"E S T E R A   A T L A S",11,UI.GOLD)

	draw_set_transform(Vector2(size.x-70,67))
	draw_circle(Vector2.ZERO,26,Color("102128bb"))
	for r in [23,26]:
		draw_circle(Vector2.ZERO,r,PALE,false,1.2,true)
	for i in 4:
		var axis := Vector2.UP.rotated(i*PI/2)
		var side := axis.orthogonal()
		var tip := axis*34
		for sign_value in [-1,1]:
			var base: Vector2 = (axis + side*sign_value)*6
			draw_colored_polygon(PackedVector2Array([tip,base,Vector2.ZERO]),PALE if sign_value>0 else DARK)
			draw_line(tip,base,PALE,1,true)
	text_at(Vector2(-5,-38),"N",13)

	if not show_hint: return
	var text := "드래그 이동     ·     휠 확대/축소     ·     지역 선택"
	if mode == 2: text = "길 굵기는 운송량   ·   교역로를 클릭하면 상세 보기"
	text = tr(text)
	var width := UI.FONT.get_string_size(text,HORIZONTAL_ALIGNMENT_LEFT,-1,13).x + 32
	if mode == 1: width = kingdoms.size()*108
	draw_set_transform(Vector2(roundf((size.x-width)*0.5),size.y-118))
	var rect := Rect2(0,0,width,32)
	draw_rect(rect,Color("102128ee"))
	draw_rect(rect,UI.GOLD,false,1)
	if mode == 1:
		var x := 14
		for id in kingdoms:
			draw_rect(Rect2(x,10,10,12),tints[id])
			text_at(Vector2(x+16,21),tr(kingdoms[id]),13)
			x += 108
	else:
		text_at(Vector2(16,21),text,13)
