extends VBoxContainer

const UI = preload("res://time_controls.gd")
const Art = preload("res://visuals.gd")
const COLORS := [Color("70d8b3"),Color("efbf70"),Color("7bb8f6"),Color("ef927e"),Color("c8a1eb"),Color("9bacb4")]
var charts := HBoxContainer.new()
var sides := []
var rows := []
var selected := 0

func _ready():
	add_theme_constant_override("separation",5)
	add_child(charts)
	for i in 2:
		var button := Button.new()
		button.toggle_mode = true
		button.custom_minimum_size.y = 102
		button.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		button.pressed.connect(select.bind(i))
		button.draw.connect(draw_share.bind(button,i))
		charts.add_child(button)
	for i in COLORS.size():
		var row := HBoxContainer.new()
		add_child(row)
		var swatch := ColorRect.new()
		swatch.color = COLORS[i]
		swatch.custom_minimum_size = Vector2(9,9)
		swatch.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		row.add_child(swatch)
		var title := Label.new()
		title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		title.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		row.add_child(title)
		var value := Label.new()
		row.add_child(value)
		var ratio := Label.new()
		ratio.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
		ratio.custom_minimum_size.x = 55
		ratio.add_theme_color_override("font_color",COLORS[i])
		row.add_child(ratio)
		rows.append([row,title,value,ratio])

func update_view(supply: Dictionary, demand: Dictionary):
	sides = [supply,demand]
	select(selected)

func amount(value: float) -> String:
	return UI.full_number(value) if value >= 1 or value == 0 else UI.quantity(value,2)

func basis(side: Dictionary) -> String:
	if side.has("days"): return tr("최근 %d일간의 하루 평균입니다.") % int(side.days)
	if side.get("mixed",false): return tr("이동평균이 없는 지역은 오늘 수량을 합산합니다.")
	return tr("최근 수량에 더 큰 비중을 두는 이동평균입니다. 오늘 수급과 다를 수 있습니다.") if side.averaged else tr("이동평균 기록이 없어 오늘 수량을 표시합니다.")

func source_name(label: String) -> String:
	for suffix in [" 소비"," 원료"," 생산"]:
		if label.ends_with(suffix): return tr("%s"+suffix) % tr(label.trim_suffix(suffix))
	return tr(label)

func select(index: int):
	selected = index
	for i in 2:
		var button: Button = charts.get_child(i)
		button.set_pressed_no_signal(i == selected)
		button.queue_redraw()
		var info: Dictionary = sides[i]
		var lines := PackedStringArray([basis(info)])
		if info.total > 0:
			for source in info.rows:
				lines.append("%s  ·  %.1f%%" % [source_name(source.label),100.0*source.value/info.total])
		else: lines.append(tr("집계된 물량이 없습니다."))
		Art.hint(button,(tr("공급") if i == 0 else tr("수요"))+"  ·  "+amount(info.total),"\n".join(lines))
	var side: Dictionary = sides[index]
	for i in rows.size():
		var row: Array = rows[i]
		row[0].visible = i < side.rows.size() and side.total > 0
		if row[0].visible:
			var item: Dictionary = side.rows[i]
			row[1].text = source_name(item.label)
			row[2].text = UI.number(item.value) if item.value >= 1 else UI.quantity(item.value,2)
			row[3].text = "%.1f%%" % (100.0*item.value/side.total)
			var detail := PackedStringArray([basis(side)])
			var items: Array = item.get("items",[])
			for part in items.slice(0,8):
				detail.append("%s  ·  %s" % [source_name(part.label),amount(part.value)])
			if items.size() > 8: detail.append(tr("외 %d개") % (items.size()-8))
			Art.hint(row[0],source_name(item.label)+"  ·  "+amount(item.value),"\n".join(detail))
			row[0].get_child(0).mouse_filter = Control.MOUSE_FILTER_IGNORE

func draw_share(button: Button, index: int):
	if sides.is_empty(): return
	var side: Dictionary = sides[index]
	var center := Vector2(button.size.x/2,41)
	button.draw_circle(center,36,UI.INK,true,-1,true)
	var angle := -PI/2
	if side.total > 0:
		for i in side.rows.size():
			var sweep: float = TAU*side.rows[i].value/side.total
			var gap := minf(0.035,sweep*0.1) if side.rows.size() > 1 else 0.0
			button.draw_arc(center,30,angle+gap,angle+sweep-gap,80,COLORS[i],8,true)
			angle += sweep
	button.draw_string(UI.FONT,Vector2(0,46),[tr("공급"),tr("수요")][index],HORIZONTAL_ALIGNMENT_CENTER,button.size.x,14,UI.TEXT)
	var total := UI.number(side.total) if side.total == 0 or side.total >= 1 else UI.quantity(side.total,2)
	var caption := (tr("혼합 ") if side.get("mixed",false) else (tr("평균 ") if side.averaged else tr("오늘 "))) + total
	button.draw_string(UI.FONT,Vector2(0,93),caption,HORIZONTAL_ALIGNMENT_CENTER,button.size.x,12,UI.INK if index == selected else UI.TEXT)
