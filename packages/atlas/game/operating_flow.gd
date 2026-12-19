extends VBoxContainer

const UI = preload("res://time_controls.gd")
const Art = preload("res://visuals.gd")
const WAGE := Color("81baf3")
var sales := Label.new()
var materials := Label.new()
var wages := Label.new()
var chart := Control.new()
var amounts := Vector3.ZERO

func _ready():
	add_theme_constant_override("separation",4)
	sales.add_theme_color_override("font_color",Art.MINT)
	add_child(sales)
	chart.custom_minimum_size.y = 21
	add_child(chart)
	chart.draw.connect(draw_flow)
	var costs := HFlowContainer.new()
	costs.add_theme_constant_override("h_separation",12)
	add_child(costs)
	for item in [materials,wages]:
		costs.add_child(item)
		item.add_theme_font_size_override("font_size",12)
	materials.add_theme_color_override("font_color",Art.GOLD)
	wages.add_theme_color_override("font_color",WAGE)

func update(revenue: float, inputs: float, pay: float):
	amounts = Vector3(revenue,inputs,pay)
	sales.text = "일 매출 ƒ" + UI.number(revenue)
	materials.text = "원료 ƒ" + UI.number(inputs)
	wages.text = "임금 ƒ" + UI.number(pay)
	chart.queue_redraw()

func draw_flow():
	var unit := chart.size.x / maxf(0.001,maxf(amounts.x,amounts.y+amounts.z))
	for y in [0,12]: chart.draw_rect(Rect2(0,y,chart.size.x,8),Color("0a1920"))
	chart.draw_rect(Rect2(0,0,unit*amounts.x,8),Art.MINT)
	chart.draw_rect(Rect2(0,12,unit*amounts.y,8),Art.GOLD)
	chart.draw_rect(Rect2(unit*amounts.y,12,unit*amounts.z,8),WAGE)
