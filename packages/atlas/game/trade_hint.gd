extends RefCounted

const UI = preload("res://time_controls.gd")

static func nearest(paths: Array, point: Vector2, radius: float) -> int:
	var best := -1
	for i in paths.size():
		var distance := point.distance_to(paths[i].get_closest_point(point))
		if distance < radius:
			best = i
			radius = distance
	return best

static func amount(q: float) -> String:
	return "<1" if q > 0 and q < 1 else UI.number(q)

static func describe(route: Dictionary, cities: Array, state: Dictionary) -> Array:
	var a := int(route.a)
	var b := int(route.b)
	var title := "%s ↔ %s" % [cities[a-1].name,cities[b-1].name]
	var lines := PackedStringArray()
	for pair in [[a,b],[b,a]]:
		var flow = state.get("transit",{}).get("%d:%d" % pair)
		if not flow: continue
		var ids: Array = flow.goods.keys()
		ids.sort_custom(func(x,y): return flow.goods[x] > flow.goods[y])
		var items := PackedStringArray()
		for id in ids.slice(0,3):
			var label: String = id
			for good in state.get("goods",[]):
				if good.id == id:
					label = good.name
					break
			items.append("%s %s" % [label,amount(flow.goods[id])])
		if ids.size() > 3: items.append("외 %d종" % (ids.size()-3))
		lines.append("→ %s행  ·  %s\n%s" % [cities[pair[1]-1].name,amount(flow.quantity),"  /  ".join(items)])
	if lines.is_empty(): return [title,"운송 중인 화물이 없습니다."]
	return [title,"\n\n".join(lines)+"\n도착 후 재판매 중인 물량은 제외합니다."]
