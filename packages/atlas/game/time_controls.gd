extends CanvasLayer

signal requested(rate: int)

const RATES := [0, 1, 2, 3, 4, 10, -1]
var last_rate := 1
const WIDTH := 276.0
const HEIGHT := 54.0
const INK := Color("102128")
const GOLD := Color("dfc182")
const TEXT := Color("fae6b3")

var panel := Panel.new()
var buttons: Array[Button] = []
var locked := true
const FONT = preload("res://fonts/NanumGothic-Bold.ttf")
const Art = preload("res://visuals.gd")
var calendar := Label.new()
var treasury := Label.new()
var summary := Panel.new()

static func panel_theme(px: int) -> Theme:
	var theme := Theme.new()
	theme.default_font = FONT
	theme.default_font_size = px
	theme.set_color("font_color","Label",Color("e0eaea"))
	for state in ["normal","read_only","focus"]:
		var edit := preload("res://visuals.gd").box(Color("0a1920"),7)
		edit.border_color = GOLD if state == "focus" else Color("304b53")
		edit.set_border_width_all(1)
		theme.set_stylebox(state,"LineEdit",edit)
	theme.set_color("font_placeholder_color","LineEdit",Color("8fadb3"))
	var focus := Art.box(Color.TRANSPARENT,0,4)
	focus.border_color = Color("a8eaff")
	focus.set_border_width_all(2)
	focus.set_expand_margin_all(1)
	for control in ["Button","OptionButton","CheckButton","CheckBox","LineEdit"]:
		theme.set_stylebox("focus",control,focus)
	for type in ["Button","OptionButton"]:
		for state in ["normal","hover","pressed","hover_pressed","disabled"]:
			var active: bool = state in ["pressed","hover_pressed"]
			var box := StyleBoxFlat.new()
			box.bg_color = GOLD if active else (Color("344541") if state == "hover" else Color("1b343d"))
			if state == "disabled": box.bg_color = Color("14262e")
			box.border_color = GOLD if active or state == "hover" else (Color("263a41") if state == "disabled" else Color("40626d"))
			box.set_border_width_all(1)
			box.set_corner_radius_all(4)
			box.set_content_margin_all(4)
			theme.set_stylebox(state,type,box)
			var key: String = "font_color" if state == "normal" else "font_"+state+"_color"
			theme.set_color(key,type,INK if active else (Color("92a9ad") if state == "disabled" else TEXT))
	theme.set_stylebox("separator","HSeparator",Art.box(Color("35515a"),0,0))
	theme.set_constant("separation","HSeparator",2)
	return theme

func style(fill: Color, border: Color = Color.TRANSPARENT) -> StyleBoxFlat:
	var box := StyleBoxFlat.new()
	box.bg_color = fill
	box.border_color = border
	box.set_border_width_all(1)
	box.set_corner_radius_all(5)
	return box

func _ready():
	# Nanum Gothic lacks the florin sign used by the simulation.
	FONT.set_fallbacks([ThemeDB.fallback_font])
	visible = false
	add_child(summary)
	summary.add_theme_stylebox_override("panel",style(INK,Color("c9ac71")))
	summary.mouse_force_pass_scroll_events = false
	for line in [calendar, treasury]:
		add_child(line)
		line.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		line.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		line.clip_text = true
		line.add_theme_font_override("font", FONT)
		line.add_theme_color_override("font_color", TEXT if line == calendar else Color("e2cd9e"))
	add_child(panel)
	panel.mouse_force_pass_scroll_events = false
	panel.size = Vector2(WIDTH, HEIGHT)
	panel.add_theme_stylebox_override("panel", style(INK, Color("c9ac71")))
	for i in RATES.size():
		var rate: int = RATES[i]
		var button := Button.new()
		panel.add_child(button)
		button.mouse_force_pass_scroll_events = false
		var stride := (WIDTH-12)/RATES.size()
		button.position = Vector2(roundf(6 + stride*i), 7)
		button.size = Vector2(roundf(6+stride*(i+1))-button.position.x,40)
		button.focus_mode = Control.FOCUS_NONE # Keyboard focus stays in browser tab order.
		button.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
		button.add_theme_font_size_override("font_size", 15)
		button.add_theme_stylebox_override("normal", style(Color.TRANSPARENT))
		button.add_theme_stylebox_override("hover", style(Color("344541")))
		button.add_theme_stylebox_override("pressed", style(GOLD))
		button.add_theme_stylebox_override("hover_pressed", style(Color("f7d99e")))
		button.add_theme_stylebox_override("disabled", style(Color.TRANSPARENT))
		button.add_theme_color_override("font_color", TEXT)
		button.add_theme_color_override("font_pressed_color", INK)
		button.add_theme_color_override("font_hover_pressed_color", INK)
		button.toggle_mode = rate >= 0
		if rate > 0:
			button.text = str(rate) + "×"
		else:
			button.draw.connect(draw_symbol.bind(button,rate))
		button.pressed.connect(choose.bind(rate))
		var shortcut := "Space" if rate == 0 else ("." if rate < 0 else str(i))
		Art.hint(button,"시간 조절  ·  "+shortcut,"하루 진행 후 정지합니다." if rate < 0 else ("시간을 멈춥니다. Space를 다시 누르면 이전 배속으로 돌아갑니다." if rate == 0 else "%d배속으로 진행합니다." % rate))
		buttons.append(button)
	set_rate(0)
	Art.hint(calendar,"왕국 달력","한 달은 30일, 1년은 360일입니다. 예산은 주간 단위로 집계됩니다.")
	Art.hint(treasury,"왕실 현금","현재 국고 잔액입니다. 국채와 신용 한도는 왕실의 예산 탭에서 확인하세요.")
	set_locked(true)

func draw_symbol(button: Button, rate: int):
	button.draw_set_transform(Vector2((button.size.x-44)/2,0))
	var color := INK if button.button_pressed or button.is_pressed() else TEXT
	if locked: color = Color("968e79")
	if rate == 0:
		for x in [15, 24]:
			button.draw_rect(Rect2(x,12,5,16),color)
	else:
		button.draw_rect(Rect2(10,10,24,22),color,false,1.5)
		button.draw_line(Vector2(10,15),Vector2(34,15),color,1.5)
		for x in [16,28]:
			button.draw_line(Vector2(x,7),Vector2(x,12),color,2)
		button.draw_string(ThemeDB.fallback_font,Vector2(10,28),"+1",HORIZONTAL_ALIGNMENT_CENTER,24,13,color)

func set_locked(value: bool):
	locked = value
	for button in buttons:
		button.disabled = value

func set_rate(rate: int):
	if rate > 0: last_rate = rate
	for i in RATES.size()-1:
		buttons[i].set_pressed_no_signal(RATES[i] == rate)

func shortcut(key: int) -> bool:
	if locked: return false
	if key == KEY_SPACE: choose(last_rate if buttons[0].button_pressed else 0)
	elif key == KEY_PERIOD: choose(-1)
	elif key >= KEY_1 and key <= KEY_5: choose(RATES[key-KEY_1+1])
	else: return false
	return true

func choose(rate: int):
	if not locked and rate in RATES:
		requested.emit(rate)

func place_summary(rect: Rect2):
	summary.position = rect.position.round()
	summary.size = rect.size.round()
	var split := rect.size.y * 0.53
	place_line(calendar,Rect2(rect.position,Vector2(rect.size.x,split)))
	place_line(treasury,Rect2(rect.position + Vector2(0,split),Vector2(rect.size.x,rect.size.y-split)))

func place(rect: Rect2):
	panel.position = rect.position.round()
	panel.scale = rect.size / Vector2(WIDTH, HEIGHT)
	visible = true

func place_line(line: Label, rect: Rect2):
	line.position = rect.position.floor()
	line.size = rect.end.ceil() - line.position
	fit_line(line)

func fit_line(line: Label):
	var px := 14 if line == calendar else 12
	var width := FONT.get_string_size(line.text, HORIZONTAL_ALIGNMENT_LEFT, -1, px).x
	var ratio := minf(panel.scale.y, (line.size.x - 8) / maxf(1, width))
	line.add_theme_font_size_override("font_size", maxi(1, floori(px * ratio)))

var last_tick := 0
var last_hour := 0

func set_calendar(tick: int, hour: int) -> String:
	last_tick = tick
	last_hour = hour
	var pattern := "Y%d M%d D%d  %02d:00" if TranslationServer.get_locale() == "en" else "%d년 %d월 %d일 %02d시"
	calendar.text = pattern % [1 + floori(tick / 360.0), 1 + floori(tick % 360 / 30.0), 1 + tick % 30, hour]
	fit_line(calendar)
	return calendar.text

static func percent(value: float) -> String:
	if value > 0 and value < 0.1: return "<0.1%"
	if value > 99.9 and value < 100: return ">99.9%"
	return "%.1f%%" % value

static func number(value: float) -> String:
	if value != 0 and absf(value) < 1: return quantity(value,2)
	if absf(value) < 999.5: return full_number(value)
	var scaled := absf(value)
	var unit := -1
	var suffixes := ["k","M","B","T"]
	while unit < suffixes.size()-1 and (unit < 0 or scaled >= 999.95):
		scaled /= 1000.0
		unit += 1
	return ("-" if value < 0 else "") + "%.1f" % (roundf(scaled*10.0)/10.0) + suffixes[unit]

# Quantities keep their local precision below the shared compact-unit threshold.
static func quantity(value: float, decimals := 1) -> String:
	if absf(value) >= 999.5: return number(value)
	if decimals == 2 and value != 0 and absf(value) < 0.01:
		return "<0.01" if value > 0 else ">-0.01"
	return "%.*f" % [decimals,value]

static func full_number(value: float) -> String:
	# Match JavaScript Math.round, including negative half values.
	var amount := floori(value + 0.5)
	var digits := str(absi(amount))
	for i in range(digits.length() - 3, 0, -3):
		digits = digits.insert(i, ",")
	return ("-" if amount < 0 else "") + digits

func set_treasury(realm: String, cash: float) -> String:
	treasury.text = tr(realm) + "  ·  ƒ" + number(cash)
	Art.hint(treasury,"왕실 현금  ·  ƒ"+full_number(cash),"국채와 신용 한도는 왕실의 예산 탭에서 확인하세요.\nk = 천  ·  M = 백만  ·  B = 십억  ·  T = 조")
	fit_line(treasury)
	return treasury.text
