extends PanelContainer

signal switch_scope(national: bool)
signal imports_requested
signal changed
signal build(id: String, method: String)
signal tier_changed(id: String, method: String)
const UI = preload("res://time_controls.gd")
const Art = preload("res://visuals.gd")
var imports := Button.new()
var local := Button.new()
var national := Button.new()
var product := OptionButton.new()
var info := Label.new()
var offer := HBoxContainer.new()
var good := "grain"
var signature := ""

func _ready():
	theme = UI.panel_theme(14)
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
	row.add_child(imports)
	imports.pressed.connect(imports_requested.emit)
	imports.custom_minimum_size = Vector2(94,32)
	row.add_child(product)
	product.item_selected.connect(func(i):
		good = product.get_item_metadata(i)
		changed.emit())
	row.add_child(info)
	box.add_child(offer)

func sync(mode: int, countries: bool, state: Dictionary, chosen: int, density: float, ground: ShaderMaterial, locked: bool, selected_type := "", selected_method := ""):
	visible = mode in [2,3] and not state.is_empty()
	if not visible: return
	var en := TranslationServer.get_locale()=="en"
	local.text = "Regional trade" if en else "지역별 교역"
	national.text = "National trade" if en else "나라별 교역"
	imports.text = "Trade rules" if en else "수출입 정책"
	imports.visible = mode==2
	imports.disabled = locked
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
		if info.has_meta("hint"): info.remove_meta("hint")
		for r in state.regions:
			var m: Dictionary = r.market.get(good,{})
			if m.is_empty(): continue
			var delta: float = m.demand-m.supply
			gaps[int(r.id)-1] = delta/maxf(0.001,maxf(m.demand,m.supply))
			if r.id==chosen:
				var pattern := "Demand %s   Supply %s   Gap %s" if en else "수요 %s   공급 %s   차이 %s"
				var sign_text := "+" if delta>=0.05 else ""
				info.text = pattern % [UI.quantity(m.demand),UI.quantity(m.supply),sign_text+UI.quantity(delta if absf(delta)>=0.05 else 0.0)]
				Art.hint(info,"Demand − supply · 7-day avg" if en else "수요 − 공급 · 7일 평균",pattern % [UI.full_number(m.demand),UI.full_number(m.supply),UI.full_number(delta)])
		ground.set_shader_parameter("shortage",gaps)
		if chosen:
			var entries := []
			var domestic: bool = state.regions[chosen-1].realm==state.realm
			for b in state.buildings:
				if not domestic or good not in b.get("products",[]): continue
				var limit: Dictionary = b.get("capacity",{}).get(str(chosen),{})
				var reason: String = limit.get("reason","")
				entries.append([b.id,tr(b.name),limit.get("max",0)>0,reason,b.get("cost"),b.get("methods",[]),selected_method if b.id==selected_type else ""])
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
					b.text = entry[1]
					if entry[2]:
						b.text += " +1" if en else " 1레벨 건설"
						if entry[4]!=null:
							b.text += " · ƒ"+UI.number(entry[4])
							Art.hint(b,entry[1],("Estimated cost ƒ" if en else "예상 공사비 ƒ")+UI.full_number(entry[4]))
					else:
						b.text += "  "+tr(entry[3])
					b.custom_minimum_size.y = 32
					b.disabled = locked or not entry[2]
					if entry[2]: Art.primary(b)
					offer.add_child(b)
					var picker := preload("res://build_tier.gd").new()
					offer.add_child(picker)
					picker.configure(entry[5],entry[6])
					picker.disabled = locked
					picker.custom_minimum_size.x = 155
					picker.item_selected.connect(func(_i): tier_changed.emit(entry[0],picker.method_id()))
					b.pressed.connect(func():
						if not b.disabled and picker.method_id(): build.emit(entry[0],picker.method_id()))
	scale = Vector2.ONE*density
	reset_size()
	position = Vector2((get_viewport_rect().size.x-size.x*density)*0.5,72*density)
