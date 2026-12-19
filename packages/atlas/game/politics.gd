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

func _ready():
	add_theme_constant_override("separation",8)
	add_child(selector)
	selector.custom_minimum_size.y = 32
	selector.get_popup().add_theme_font_override("font",UI.FONT)
	selector.item_selected.connect(func(_index):
		expanded = ""
		refresh())
	add_child(law)
	law.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART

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
			Art.badge(entry,PORTRAITS[group.id],34)
			entry.custom_minimum_size.y = 46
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
			var bar := Art.bottom_bar(entry,Art.MINT)
			var details := Label.new()
			details.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			details.add_theme_font_size_override("font_size",13)
			add_child(details)
			rows[group.id] = [entry,details,bar,score]
	refresh()

func toggle(id: String):
	expanded = "" if expanded == id else id
	refresh()

func refresh():
	var realm: Dictionary = data.realms[selector.selected]
	law.text = "투표법  ·  %s" % realm.voting
	Art.hint(law,"영향력과 승인도","막대는 왕국 내 정치적 영향력입니다. 오른쪽 점수는 정부에 대한 승인도이며 범위는 ±%d점입니다." % data.cap)
	for g in realm.groups:
		var entry: Button = rows[g.id][0]
		var details: Label = rows[g.id][1]
		var active: bool = expanded == g.id
		entry.set_pressed_no_signal(active)
		entry.text = "%s    %.1f%%" % [g.name,100*g.clout]
		var score: Label = rows[g.id][3]
		score.text = "%s  %+.1f" % [MOOD[g.mood],g.approval]
		var tint := Art.SOFT if g.mood == "neutral" else (Art.CORAL if g.approval < 0 else Art.MINT)
		score.add_theme_color_override("font_color",UI.INK if active else tint)
		rows[g.id][2].value = 100*g.clout
		details.visible = active
		details.text = "현행법 %+.1f    개정 %+.1f    생활수준 %+.1f" % [g.parts.stances,g.parts.change,g.parts.sol]
		if g.pending != 0:
			details.text += "\n개정 점수에 반영된 심의안 %+.1f" % g.pending
		var title := "%s  ·  %s  ·  %s명" % [g.name,STATUS[g.status],UI.number(g.members)]
		var reason := "영향력 %.1f%%    승인도 %+.1f / ±%d\n%s\n\n현행법별 점수\n세법 %+.1f    투자법 %+.1f\n복지법 %+.1f    투표법 %+.1f" % [100*g.clout,g.approval,data.cap,details.text,g.stance.tax,g.stance.invest,g.stance.welfare,g.stance.voting]
		Art.hint(entry,title,reason)
		Art.hint(details,title,reason)
