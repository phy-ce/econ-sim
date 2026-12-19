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
			Art.badge(entry,PORTRAITS[group.id],42)
			entry.custom_minimum_size.y = 55
			entry.add_theme_font_size_override("font_size",13)
			entry.pressed.connect(toggle.bind(group.id))
			add_child(entry)
			var bar := Art.bottom_bar(entry,Art.MINT)
			var details := Label.new()
			details.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			details.add_theme_font_size_override("font_size",13)
			add_child(details)
			rows[group.id] = [entry,details,bar]
	refresh()

func toggle(id: String):
	expanded = "" if expanded == id else id
	refresh()

func refresh():
	var realm: Dictionary = data.realms[selector.selected]
	law.text = "투표법  ·  %s" % realm.voting
	for g in realm.groups:
		var entry: Button = rows[g.id][0]
		var details: Label = rows[g.id][1]
		var active: bool = expanded == g.id
		entry.set_pressed_no_signal(active)
		entry.text = "%s    %s  %+.1f\n영향력 %.1f%%  ·  %s" % [g.name,MOOD[g.mood],g.approval,100*g.clout,STATUS[g.status]]
		rows[g.id][2].value = 100*g.clout
		details.visible = active
		if not active: continue
		details.text = "%s명  ·  승인 범위 ±%d\n" % [UI.number(g.members),data.cap]
		details.text += "법 입장 %+.1f   개정 영향 %+.1f\n생활수준 %+.1f\n세법 %+.1f   투자법 %+.1f\n복지법 %+.1f   투표법 %+.1f" % [g.parts.stances,g.parts.change,g.parts.sol,g.stance.tax,g.stance.invest,g.stance.welfare,g.stance.voting]
		if g.pending != 0:
			details.text += "\n개정 영향 중 심의 중인 법안 %+.1f" % g.pending
