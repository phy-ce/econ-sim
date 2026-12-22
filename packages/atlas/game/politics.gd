extends VBoxContainer

const UI = preload("res://time_controls.gd")
const Art = preload("res://visuals.gd")
const PORTRAITS := {"landowners":"aristocrat","industrialists":"capitalist","petite":"gentry","rural":"farmer","unions":"unskilled","intelligentsia":"expert"}
const MOOD := {"angry":"격노","unhappy":"불만","neutral":"중립","happy":"만족","loyal":"충성"}
const STATUS := {"powerful":"강력","marginal":"소외","influential":"유력"}
var selector := OptionButton.new()
var law := Label.new()
var rows := {}
var expanded := ""
var data := {}
const Ring = preload("res://share_ring.gd")
const COLORS := {"landowners":Color("e9b260"),"industrialists":Color("e78579"),"petite":Color("c6a2f1"),"rural":Color("acda7c"),"unions":Color("7ec5ed"),"intelligentsia":Color("6fdbb9")}
var members := Ring.new()
var influence := Ring.new()
var selected_summary := Label.new()

func _ready():
	add_theme_constant_override("separation",4)
	var header := HBoxContainer.new()
	add_child(header)
	header.add_child(selector)
	selector.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	selector.custom_minimum_size.y = 32
	selector.get_popup().add_theme_font_override("font",UI.FONT)
	selector.item_selected.connect(func(_index):
		expanded = ""
		refresh())
	header.add_child(law)
	var charts := HBoxContainer.new()
	add_child(charts)
	for ring in [members,influence]:
		ring.palette = COLORS
		ring.selected.connect(toggle)
		charts.add_child(ring)
	members.caption = "구성원"
	influence.caption = "영향력"
	add_child(selected_summary)
	selected_summary.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	selected_summary.hide()

func update_view(values: Dictionary):
	data = values
	if not selector.item_count:
		for realm in data.realms:
			selector.add_item(realm.name + " 왕국")
			if realm.id == data.home: selector.select(selector.item_count-1)
		for group in data.realms[0].groups:
			var entry := Button.new()
			entry.toggle_mode = true
			entry.alignment = HORIZONTAL_ALIGNMENT_LEFT
			Art.badge(entry,PORTRAITS[group.id],26)
			entry.custom_minimum_size.y = 34
			entry.add_theme_font_size_override("font_size",13)
			entry.pressed.connect(toggle.bind(group.id))
			add_child(entry)
			var score := Label.new()
			score.mouse_filter = Control.MOUSE_FILTER_IGNORE
			entry.add_child(score)
			score.set_anchors_and_offsets_preset(Control.PRESET_CENTER_RIGHT)
			score.offset_right = -12
			score.offset_left = -105
			score.offset_top = -14
			score.offset_bottom = 10
			score.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
			score.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
			score.add_theme_font_size_override("font_size",13)
			var bar := Art.bottom_bar(entry,COLORS[group.id])
			var details := Label.new()
			details.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			details.add_theme_font_size_override("font_size",13)
			selected_summary.add_sibling(details)
			rows[group.id] = [entry,details,bar,score]
	refresh()

func toggle(id: String):
	expanded = "" if expanded == id else id
	refresh()

func refresh():
	for i in data.realms.size():
		var label := tr("%s 왕국") % tr(data.realms[i].name)
		if selector.get_item_text(i) != label: selector.set_item_text(i,label)
	var realm: Dictionary = data.realms[selector.selected]
	law.text = tr("투표법  ·  %s") % tr(realm.voting)
	Art.hint(law,tr("영향력과 승인도"),tr("구성원의 재산과 투표법에 따라 정치적 영향력이 달라집니다. 오른쪽 점수는 정부에 대한 승인도이며 범위는 ±%d점입니다.") % data.cap)
	var people := []
	var shares := []
	var population := 0.0
	var power := 0.0
	selected_summary.visible = not expanded.is_empty()
	for g in realm.groups:
		population += g.members
		power += g.clout
		var count := UI.full_number(g.members)+tr("명")
		var score_text := tr("승인도 %+.1f  ·  %s") % [g.approval,tr(MOOD[g.mood])]
		if g.members > 0:
			people.append({"id":g.id,"name":tr(g.name),"size":g.members,"value":count,
				"explanation":tr("영향력 %.1f%%\n%s") % [100*g.clout,score_text]})
		if g.clout > 0:
			shares.append({"id":g.id,"name":tr(g.name),"size":g.clout,"value":tr("영향력"),
				"explanation":tr("구성원 %s\n%s") % [count,score_text]})
		var entry: Button = rows[g.id][0]
		var details: Label = rows[g.id][1]
		var active: bool = expanded == g.id
		entry.set_pressed_no_signal(active)
		entry.text = "%s    %.1f%%" % [tr(g.name),100*g.clout]
		var score: Label = rows[g.id][3]
		score.text = "%s  %+.1f" % [tr(MOOD[g.mood]),g.approval]
		var tint := Art.SOFT if g.mood == "neutral" else (Art.CORAL if g.approval < 0 else Art.MINT)
		score.add_theme_color_override("font_color",UI.INK if active else tint)
		rows[g.id][2].value = 100*g.clout
		details.visible = active
		if active:
			selected_summary.text = "%s  ·  %s  ·  %s" % [tr(g.name),count,score_text]
			selected_summary.add_theme_color_override("font_color",COLORS[g.id])
		details.text = tr("현행법 %+.1f    개정 %+.1f    생활수준 %+.1f") % [g.parts.stances,g.parts.change,g.parts.sol]
		if g.pending != 0:
			details.text += tr("\n개정 점수에 반영된 심의안 %+.1f") % g.pending
		var title := "%s  ·  %s  ·  %s" % [tr(g.name),tr(STATUS[g.status]),count]
		var reason := tr("영향력 %.1f%%    승인도 %+.1f / ±%d\n%s\n\n현행법별 점수\n세법 %+.1f    투자법 %+.1f\n복지법 %+.1f    투표법 %+.1f") % [100*g.clout,g.approval,data.cap,details.text,g.stance.tax,g.stance.invest,g.stance.welfare,g.stance.voting]
		Art.hint(entry,title,reason)
		Art.hint(details,title,reason)
	members.total_text = UI.number(population)
	members.summary = tr("이해집단별 구성원 수입니다. 전체 %s명입니다.") % UI.full_number(population)
	influence.total_text = "%.0f%%" % (100*power)
	influence.summary = tr("재산과 투표법을 반영한 정치적 영향력입니다. 같은 색의 조각을 비교해 보세요.")
	members.update_view(people,expanded)
	influence.update_view(shares,expanded)
