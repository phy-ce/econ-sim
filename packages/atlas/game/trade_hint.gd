extends RefCounted

const UI = preload("res://time_controls.gd")

static func nearest(paths: Array, point: Vector2, radius: float) -> int:
	var best := -1
	for i in paths.size():
		var distance := point.distance_to(paths[i].get_point_position(0) if paths[i].point_count==1 else paths[i].get_closest_point(point))
		if distance < radius:
			best = i
			radius = distance
	return best

static func amount(q: float) -> String:
	return "<1" if q > 0 and q < 1 else UI.number(q)

static func cargo(route: Dictionary, state: Dictionary) -> Array:
	var transit: Dictionary = state.get("transit",{})
	var a := int(route.a)
	var b := int(route.b)
	return [transit.get("%d:%d" % [a,b],{}),transit.get("%d:%d" % [b,a],{})]

static func volume(flows: Array) -> float:
	return float(flows[0].get("quantity",0)) + float(flows[1].get("quantity",0))

static func width(quantity: float, factor: float) -> float:
	return (1.6 + minf(6.0,log(1.0+quantity)*0.68))*sqrt(factor)

static func name_for(id: String, state: Dictionary) -> String:
	for good in state.get("goods",[]):
		if good.id == id: return String(TranslationServer.translate(good.name))
	return id

static func endpoint(id: int, cities: Array, state: Dictionary) -> String:
	if id>0: return TranslationServer.translate(cities[id-1].name)
	if not state.get("twin",false): return TranslationServer.translate("에스테라양 시장")
	return TranslationServer.translate("서해양 시장" if id==0 else "동해양 시장")

static func kind_label(route: Dictionary) -> String:
	var en := TranslationServer.get_locale() == "en"
	if route.get("kind")=="ocean": return "Ocean crossing" if en else "시장 간 항로"
	if route.get("kind") == "national": return "International" if en else "국가 간 교역"
	if route.get("kind") == "sea": return "Port" if en else "항구"
	return "Land" if en else "육로"

static func describe(route: Dictionary, cities: Array, state: Dictionary) -> Array:
	var a := int(route.a)
	var b := int(route.b)
	var en := TranslationServer.get_locale() == "en"
	var title := "%s ↔ %s" % [endpoint(a,cities,state),endpoint(b,cities,state)]
	var lines := PackedStringArray()
	for pair in [[a,b],[b,a]]:
		var flow = state.get("transit",{}).get("%d:%d" % pair)
		if not flow: continue
		var ids: Array = flow.goods.keys()
		ids.sort_custom(func(x,y): return flow.goods[x] > flow.goods[y])
		var items := PackedStringArray()
		for id in ids.slice(0,3):
			items.append("%s %s" % [name_for(id,state),amount(flow.goods[id])])
		if ids.size() > 3: items.append(("+%d more" if en else "외 %d종") % (ids.size()-3))
		lines.append(("→ %s  ·  %s\n%s" if en else "→ %s행  ·  %s\n%s") % [endpoint(pair[1],cities,state),amount(flow.quantity),"  /  ".join(items)])
	if lines.is_empty(): lines.append("No cargo in transit." if en else "운송 중인 화물이 없습니다.")
	lines.append(kind_label(route)+("  ·  Click for route details" if en else "  ·  클릭하여 교역로 상세 보기"))
	return [title,"\n\n".join(lines)]
