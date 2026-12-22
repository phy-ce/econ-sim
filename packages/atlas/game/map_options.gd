extends PanelContainer

signal switch_scope(national: bool)
signal changed
signal build(id: String)
const Art = preload("res://visuals.gd")
var local := Button.new()
var national := Button.new()
var product := OptionButton.new()
var info := Label.new()
var offer := HBoxContainer.new()
var good := "grain"
var signature := ""

func _ready():
	theme = preload("res://time_controls.gd").panel_theme(14)
	add_theme_stylebox_override("panel",Art.box(Color("10232af7"),5,6))
	var box := VBoxContainer.new()
	add_child(box)
	var row := HBoxContainer.new()
	box.add_child(row)
	for b in [local,national]:
		row.add_child(b)
		b.custom_minimum_size = Vector2(110,32)
		b.toggle_mode = true
		b.add_theme_stylebox_override("pressed",Art.box(Color("476658"),3,4))
		b.pressed.connect(switch_scope.emit.bind(b==national))
	row.add_child(product)
	product.item_selected.connect(func(i):
		good = product.get_item_metadata(i)
		changed.emit())
	row.add_child(info)
	box.add_child(offer)

func sync(mode: int, countries: bool, state: Dictionary, chosen: int, density: float, ground: ShaderMaterial, locked: bool):
	visible = mode in [2,3] and not state.is_empty()
	if not visible: return
	var en := TranslationServer.get_locale()=="en"
	local.text = "Regional trade" if en else "지역별 교역"
	national.text = "National trade" if en else "나라별 교역"
	local.visible = mode==2
	national.visible = mode==2
	local.set_pressed_no_signal(not countries)
	national.set_pressed_no_signal(countries)
	product.visible = mode==3
	info.visible = mode==3
	offer.visible = mode==3 and chosen>0
	if mode==3:
		if product.item_count!=state.goods.size() or product.get_meta("en",null)!=en:
			product.clear()
			product.set_meta("en",en)
			for g in state.goods:
				product.add_item(tr(g.name))
				product.set_item_metadata(product.item_count-1,g.id)
				if g.id==good: product.select(product.item_count-1)
		var gaps := PackedFloat32Array()
		gaps.resize(16)
		info.text = "Red · deficit   Gray · balanced   Blue · surplus" if en else "빨강 부족   ·   회색 균형   ·   파랑 잉여"
		for r in state.regions:
			var m: Dictionary = r.market.get(good,{})
			if m.is_empty(): continue
			var delta: float = m.demand-m.supply
			gaps[int(r.id)-1] = delta/maxf(0.001,maxf(m.demand,m.supply))
			if r.id==chosen:
				info.text = ("Demand %.1f   Supply %.1f   Gap %+.1f" if en else "수요 %.1f   공급 %.1f   차이 %+.1f") % [m.demand,m.supply,delta]
		ground.set_shader_parameter("shortage",gaps)
		if chosen:
			var entries := []
			var domestic: bool = state.regions[chosen-1].realm==state.realm
			for b in state.buildings:
				if not domestic or good not in b.get("products",[]): continue
				var limit: Dictionary = b.get("capacity",{}).get(str(chosen),{})
				var reason: String = limit.get("reason","")
				entries.append([b.id,tr(b.name),limit.get("max",0)>0,reason,roundi(b.get("cost",0))])
			var key := JSON.stringify([entries,chosen,good,locked,en,domestic])
			if signature!=key:
				signature = key
				for node in offer.get_children():
					offer.remove_child(node)
					node.queue_free()
				if entries.is_empty():
					var note := Label.new()
					note.text = ("No direct producer" if en else "직접 건설 가능한 생산 시설 없음") if domestic else ("Foreign region" if en else "다른 나라의 지역입니다")
					offer.add_child(note)
				for entry in entries:
					var b := Button.new()
					b.text = entry[1]+(((" +1 · ƒ%.0f" if en else " 1레벨 건설 · ƒ%.0f") % entry[4]) if entry[2] else ("  "+tr(entry[3])))
					b.custom_minimum_size.y = 32
					b.disabled = locked or not entry[2]
					if entry[2]: Art.primary(b)
					b.pressed.connect(build.emit.bind(entry[0]))
					offer.add_child(b)
	scale = Vector2.ONE*density
	reset_size()
	position = Vector2((get_viewport_rect().size.x-size.x*density)*0.5,72*density)
