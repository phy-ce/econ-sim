extends VBoxContainer

signal changed(cmd: Dictionary)
const UI = preload("res://time_controls.gd")
const Art = preload("res://visuals.gd")
var selected := 0
var locked := true
var data := {}
var confirm := false
var status := Label.new()
var build_buttons := HBoxContainer.new()
var estimate := Label.new()
var sale := Button.new()
var sale_note := Label.new()
var recovery := Label.new()
var salvage := HFlowContainer.new()
var remove := Button.new()
var removal_count := SpinBox.new()
var keep := Button.new()
var cancel := Button.new()

func _ready():
	add_theme_constant_override("separation",8)
	for node in [status,build_buttons,estimate,sale,sale_note,HSeparator.new(),recovery,salvage,removal_count,remove,keep,cancel]:
		add_child(node)
		if node is Label: node.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		if node is Button: node.custom_minimum_size.y = 32
	Art.badge(sale,"private-purse",26)
	Art.badge(remove,"demolish",28)
	removal_count.min_value = 1
	removal_count.value_changed.connect(func(_value): clear_confirmation())
	remove.add_theme_color_override("font_color",Art.CORAL)
	estimate.add_theme_color_override("font_color",Art.GOLD)
	recovery.add_theme_font_size_override("font_size",12)
	recovery.add_theme_color_override("font_color",Art.SOFT)
	for count in [1,5]:
		var b := Button.new()
		b.text = tr("%d레벨 건설") % count
		Art.badge(b,"ev-build",24)
		b.custom_minimum_size.y = 32
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		b.pressed.connect(order_build.bind(count))
		build_buttons.add_child(b)
	sale.pressed.connect(func():
		if not sale.disabled and data.sale:
			changed.emit({"type":"setPrivatize","buildingId":selected,"on":not data.sale.on}))
	remove.pressed.connect(request_removal)
	keep.text = "철거하지 않기"
	keep.pressed.connect(clear_confirmation)
	cancel.text = "철거 대기 전체 취소"
	Art.hint(cancel,"철거 대기 취소","아직 철거하지 않은 예약을 모두 취소합니다. 이미 철거한 레벨은 복구되지 않습니다.")
	cancel.pressed.connect(func():
		if not cancel.disabled:
			clear_confirmation()
			changed.emit({"type":"cancelDemolish","buildingId":selected}))
	visibility_changed.connect(func():
		if not is_visible_in_tree(): clear_confirmation())

func set_locked(value: bool):
	if locked == value: return
	locked = value
	clear_confirmation()

func clear_confirmation():
	confirm = false
	render()

func order_build(count: int):
	if locked or data.is_empty() or count > data.limit.max: return
	clear_confirmation()
	changed.emit({"type":"build","regionId":data.regionId,"typeId":data.typeId,"methodId":data.methodId,"levels":count})

func request_removal():
	if locked or data.is_empty() or remove.disabled or removal_count.value > data.freeLevels: return
	if not confirm:
		confirm = true
		render()
		return
	clear_confirmation()
	changed.emit({"type":"demolish","buildingId":selected,"levels":int(removal_count.value)})

func update_view(id: int, values: Dictionary):
	if selected != id or data.is_empty() or values.level != data.level or values.shrinking != data.shrinking or values.freeLevels != data.freeLevels or values.get("full",false):
		confirm = false
	if selected != id: removal_count.set_value_no_signal(1)
	selected = id
	data = values
	render()

func render():
	if data.is_empty(): return
	status.text = tr("현재 %d레벨") % data.level
	if data.queued: status.text += tr("  ·  건설 %d") % data.queued
	if data.get("upgrading",0): status.text += tr("  ·  승급 %d") % data.upgrading
	var pending := int(data.shrinking)+int(data.get("demolishing",0))
	if pending: status.text += tr("  ·  철거 대기 %d") % pending
	var limit: String = tr(data.limit.reason)
	if data.limit.max > 0:
		limit = tr("최대 %d레벨") % data.limit.max
		if data.limit.get("binding",""): limit += "  ·  "+tr(data.limit.binding)
	Art.hint(status,tr("건설 한도"),limit+tr("\n현재 %d레벨  ·  건설 대기 %d레벨") % [data.level,data.queued])
	for i in 2:
		var count := 1 if i == 0 else 5
		var button := build_buttons.get_child(i)
		button.text = tr("%d레벨 건설") % count
		button.disabled = locked or data.limit.max < count
		var info := limit
		if data.limit.max >= count:
			info += tr("\n완공 후 %d레벨") % (data.level+data.queued+count)
			if data.get("cost") != null: info += tr("\n예상 공사비 ƒ")+UI.full_number(data.cost*count)
			if data.escrow: info += tr("\n별도 예치금 ƒ")+UI.full_number(data.escrow*count)
			info += tr("\n누르면 바로 발주합니다.")
		Art.hint(button,button.text,info)
	estimate.text = tr(data.limit.reason)
	if data.limit.max > 0:
		estimate.text = tr("레벨당 예상 공사비 ƒ") + UI.number(data.cost) if data.get("cost") != null else "공사비 산정 대기"
		if data.escrow: estimate.text += tr("\n별도 예치금 ƒ") + UI.number(data.escrow)
	sale.visible = data.sale != null
	sale_note.visible = sale.visible
	sale.disabled = locked or not sale.visible
	if data.sale:
		sale.text = tr("민영화 중단") if data.sale.on else tr("민영화 허용")
		sale_note.text = tr("레벨당 매각가 ƒ%s") % UI.number(data.sale.price)
		for control in [sale,sale_note]:
			Art.hint(control,tr("민영화  ·  레벨당 ƒ")+UI.full_number(data.sale.price),tr("왕실 지분을 민간에 팔 수 있도록 허용합니다. 매주 최대 1레벨씩 매각될 수 있습니다. 중단해도 이미 팔린 지분은 돌아오지 않습니다."))
	var maximum := mini(int(data.freeLevels),int(data.get("projectMax",data.freeLevels)))
	removal_count.visible = maximum > 1
	removal_count.editable = not locked and not data.get("full",false)
	removal_count.max_value = maxi(1,maximum)
	var levels := int(removal_count.value)
	recovery.text = tr("철거 공사 완료 후  ·  회수 자재 %d일간 판매") % data.days
	while salvage.get_child_count() < data.salvage.size():
		var chip := HBoxContainer.new()
		chip.add_child(Art.picture("",28))
		chip.add_child(Label.new())
		salvage.add_child(chip)
	for i in salvage.get_child_count():
		var chip := salvage.get_child(i)
		chip.visible = i < data.salvage.size()
		if chip.visible:
			var item: Dictionary = data.salvage[i]
			chip.get_child(0).texture = Art.icon(item.get("id",""))
			chip.get_child(1).text = "%s %s" % [tr(item.name),UI.number(item.quantity*levels)]
	remove.disabled = locked or maximum == 0 or data.get("full",false)
	remove.text = tr("%d레벨 철거 예약") % levels
	if confirm:
		remove.text = tr("마지막 레벨 철거 확정") if levels == data.level else tr("%d레벨 철거 확정") % levels
	var warning := tr("공사 대기열에 등록됩니다. Ctrl 또는 Shift로 맨 앞에 넣습니다. 이미 철거한 레벨은 되돌릴 수 없습니다.")
	if maximum == 0: remove.text = tr("철거 대기 중") if pending else tr("승급 예약 완료")
	elif data.get("full",false): remove.text = tr("동시 공사 한도 도달")
	if remove.disabled: warning = remove.text
	elif levels == data.level: warning = tr("마지막 레벨을 철거하면 건물이 사라집니다.\n")+warning
	Art.hint(remove,remove.text,warning)
	keep.visible = confirm
	cancel.visible = data.shrinking > 0
	cancel.disabled = locked or data.shrinking == 0
