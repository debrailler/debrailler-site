// English is the source text. Keep the three other interface languages in
// native order here and never feed recognized content through this lookup.
const translations = {
  "Reader saved. Adding optional acceleration…": [
    "Сканер сохранён. Устанавливаем дополнительное ускорение…",
    "Scanner gespeichert. Optionale Beschleunigung wird eingerichtet…",
    "阅读器已保存。正在添加可选加速功能…",
  ],
  "Back to translation": ["К переводу", "Zurück zur Übersetzung", "返回翻译"],
  "This browser can’t run the reader. Try another browser.": [
    "Сканер не работает в этом браузере. Попробуйте другой.",
    "Dieser Browser unterstützt den Scanner nicht. Versuche einen anderen Browser.",
    "此浏览器无法运行阅读器。请换用其他浏览器。",
  ],
  "The reader stopped responding. Try again.": [
    "Сканер не отвечает. Повторите попытку.",
    "Der Scanner reagiert nicht. Versuche es erneut.",
    "阅读器未响应。请重试。",
  ],
  "Reader files saved. Finish setup on this device.": [
    "Файлы сохранены. Завершите настройку на устройстве.",
    "Dateien gespeichert. Schließe die Einrichtung auf diesem Gerät ab.",
    "文件已保存。请在此设备上完成设置。",
  ],
  "Finish setup": ["Завершить настройку", "Einrichtung abschließen", "完成设置"],
  "Finish setup & translate": [
    "Настроить и перевести",
    "Einrichten und übersetzen",
    "完成设置并翻译",
  ],
  "Reconnect to download.": [
    "Для загрузки нужен интернет.",
    "Zum Laden wieder verbinden.",
    "请联网下载。",
  ],
  "Live camera unavailable. Check camera access or import a photo.": [
    "Камера недоступна. Проверьте разрешения или выберите фото.",
    "Kamera nicht verfügbar. Prüfe den Kamerazugriff oder importiere ein Foto.",
    "相机不可用。请检查权限或导入照片。",
  ],
  "Full photo selected.": ["Выбрано всё фото.", "Ganzes Foto ausgewählt.", "已选择完整照片。"],
  "Selected area will be read.": [
    "Будет прочитана выбранная область.",
    "Der markierte Bereich wird gelesen.",
    "将读取选定区域。",
  ],
  "Adjusting corners manually.": [
    "Ручная настройка углов.",
    "Ecken manuell anpassen.",
    "正在手动调整四角。",
  ],
  "Suggested outline. Check all four corners.": [
    "Предложенный контур. Проверьте все углы.",
    "Vorgeschlagener Rahmen. Prüfe alle vier Ecken.",
    "这是建议的轮廓，请检查四个角。",
  ],
  "Uncertain outline. Check every edge.": [
    "Контур неточный. Проверьте все края.",
    "Unsicherer Rahmen. Prüfe alle Kanten.",
    "轮廓不确定，请逐边检查。",
  ],
  "Multiple outlines found. Check which page is marked.": [
    "Найдено несколько контуров. Проверьте, какой лист выделен.",
    "Mehrere Konturen erkannt. Prüfe, welche Seite markiert ist.",
    "检测到多个轮廓，请确认标记的是哪一页。",
  ],
  "One corner is estimated. Check it carefully.": [
    "Один угол определён приблизительно. Проверьте его.",
    "Eine Ecke wurde geschätzt. Prüfe sie genau.",
    "一个角的位置是估算的，请仔细检查。",
  ],
  "A corner is outside the photo. Check the fitted outline.": [
    "Один угол за пределами кадра. Проверьте предложенный контур.",
    "Eine Ecke liegt außerhalb des Fotos. Prüfe den angepassten Rahmen.",
    "有一个角在照片外，请检查拟合的轮廓。",
  ],
  "Check the outline.": ["Проверьте контур.", "Prüfe den Rahmen.", "请核对轮廓。"],
  "{corner} is out of frame.": [
    "{corner} угол вне кадра.",
    "{corner} außerhalb des Fotos.",
    "{corner}角在画面外。",
  ],
  "{corner} is estimated.": [
    "{corner} угол неточен.",
    "{corner} geschätzt.",
    "{corner}角为估计位置。",
  ],
  "{corner} is out of frame. Check the edge or retake.": [
    "{corner} угол вне кадра. Проверьте край или переснимите лист.",
    "{corner} außerhalb des Fotos. Prüfe die Kante oder fotografiere erneut.",
    "{corner}角在画面外。请检查边缘或重新拍照。",
  ],
  "{corner} is estimated. Check this corner.": [
    "{corner} угол неточен. Проверьте его.",
    "{corner} geschätzt. Prüfe diese Ecke.",
    "{corner}角为估计位置。请检查该角。",
  ],
  "Outline found. Full photo selected.": [
    "Найден контур. Выбрано всё фото.",
    "Rahmen gefunden. Ganzes Foto ausgewählt.",
    "已找到轮廓，当前选择完整照片。",
  ],
  "Looking for page edges…": ["Поиск краёв страницы…", "Seitenränder suchen…", "正在查找页面边缘…"],
  "No clear outline. Use the full photo or adjust corners.": [
    "Нет контура. Прочтите всё фото или задайте углы.",
    "Kein Rahmen. Ganzes Foto lesen oder Ecken anpassen.",
    "未找到清晰轮廓。可读取整张照片或调整四角。",
  ],
  "Set corners here or retake with all four in view.": [
    "Укажите углы вручную или переснимите лист так, чтобы были видны все четыре угла.",
    "Setze die Ecken hier oder nimm ein Foto mit allen vier Ecken auf.",
    "请手动调整四角，或重新拍照，确保四个角都在画面内。",
  ],
  "Couldn’t check edges. Set corners manually.": [
    "Проверка прервана. Задайте углы вручную.",
    "Prüfung fehlgeschlagen. Ecken von Hand setzen.",
    "无法检测边缘，请手动调整四角。",
  ],
  "No clear outline. Set the corners manually.": [
    "Края не видны чётко. Укажите углы вручную.",
    "Kein klarer Rahmen. Setze die Ecken von Hand.",
    "轮廓不清晰，请手动调整四角。",
  ],
  Apply: ["Применить", "Anwenden", "应用"],
  "Keep original": ["Оставить фото", "Original behalten", "保留原图"],
  "Preview outline": ["Показать контур", "Rahmen anzeigen", "预览轮廓"],
  "Small markers show a suggested outline. A dashed line and diamonds mean it’s uncertain. Open Adjust corners to check the edges. Choose Apply to use the outline or Keep original to read the full photo.":
    [
      "Метки показывают предложенный контур. Пунктир и ромбы означают, что он неточный. Откройте «Углы страницы» и проверьте края. Нажмите «Применить», чтобы использовать контур, или «Оставить фото», чтобы прочитать весь снимок.",
      "Kleine Markierungen zeigen den vorgeschlagenen Rahmen. Eine gestrichelte Linie und Rauten weisen auf Unsicherheit hin. Prüfe den Rahmen unter „Ecken anpassen“. Mit „Anwenden“ übernimmst du ihn. „Original behalten“ liest das ganze Foto.",
      "小标记显示建议的页面轮廓。虚线和菱形表示轮廓不确定。点按“调整四角”核对边缘。选择“应用”以使用该轮廓，或选“保留原图”以读取完整照片。",
    ],
  "If no outline appears, set the corners manually or retake the photo with all four corners in view.":
    [
      "Если контур не появился, укажите углы вручную или переснимите лист так, чтобы все четыре угла попали в кадр.",
      "Fehlt der Rahmen, setze die Ecken von Hand oder fotografiere die Seite erneut mit allen vier Ecken im Bild.",
      "如果没有出现轮廓，请手动调整四角，或重新拍照，确保四个角都在画面内。",
    ],
  "Scan guide": ["Как сканировать", "Scan-Anleitung", "扫描指南"],
  "Set up the page": ["Подготовьте лист", "Seite vorbereiten", "摆好纸张"],
  "Lay the page flat on a dark surface. Aim a lamp from the top edge so the raised dots cast small shadows. Keep the phone flash off.":
    [
      "Положите лист на тёмную ровную поверхность. Направьте свет от верхнего края листа, чтобы от выпуклых точек падали короткие тени. Отключите вспышку.",
      "Lege das Blatt flach auf eine dunkle Fläche. Beleuchte es von der Oberkante her, damit die Punkte kleine Schatten werfen. Lass den Blitz aus.",
      "把纸平放在深色桌面上。让灯光从纸张上沿照过来，使凸点投下细小的阴影。关闭手机闪光灯。",
    ],
  "Frame all four corners": [
    "Включите в кадр все четыре угла",
    "Alle vier Ecken erfassen",
    "拍全四个角",
  ],
  "Choose Document and hold the phone parallel to the page. Take or import a photo. Rotate it upright, then use Adjust corners if the edges look skewed.":
    [
      "Выберите «Документ». Держите телефон параллельно листу. Сделайте или выберите фото. Если нужно, поверните фото и выровняйте края кнопкой «Углы страницы».",
      "Wähle „Dokument“ und halte das Handy parallel zum Blatt. Nimm ein Foto auf oder wähle eines aus. Drehe es richtig herum und korrigiere schräge Kanten mit „Ecken anpassen“.",
      "选择“文档”，让手机与纸面平行。拍照或导入照片，旋转到正向。若纸张边缘倾斜，可用“调整四角”校正。",
    ],
  "Drag a corner to see a magnified view. For smaller steps, open Fine adjustments.": [
    "Потяните за угол, чтобы рассмотреть его под увеличением. Для небольших перемещений откройте «Точная настройка».",
    "Ziehe an einer Ecke, um sie vergrößert zu sehen. Für kleinere Schritte öffne „Feineinstellung“.",
    "拖动角点可查看放大图。要小幅移动，请打开“微调”。",
  ],
  "Document starts with Single-sided unless you’ve saved a different page type in Settings. For dots on both sides, choose Double-sided and photograph each side separately. If you’re unsure, choose Not set.":
    [
      "По умолчанию тип страницы в режиме «Документ» — «Односторонняя», если в настройках не выбран другой тип. Если точки есть с обеих сторон, выберите «Двусторонняя» и сфотографируйте каждую сторону отдельно. Если не уверены, выберите «Не задан».",
      "Im Modus „Dokument“ ist „Einseitig“ voreingestellt, sofern du in den Einstellungen keinen anderen Seitentyp gespeichert hast. Bei beidseitiger Prägung wähle „Doppelseitig“ und fotografiere jede Seite einzeln. Wenn du unsicher bist, wähle „Nicht festgelegt“.",
      "“文档”默认使用“单面”，除非你在设置中保存了其他页面类型。如果纸张两面都有凸点，请选择“双面”，分别拍摄每一面。不确定时，请选择“未设置”。",
    ],
  "Scan a sign or package": [
    "Снимите вывеску или упаковку",
    "Schild oder Verpackung aufnehmen",
    "扫描标牌或包装",
  ],
  "Choose Signs. Face the dots straight on and move close enough to see them clearly. Keep the entire line in the frame.":
    [
      "Выберите «Вывески». Направьте камеру прямо на точки. Приблизьтесь так, чтобы они были в фокусе и вся строка помещалась в кадр.",
      "Wähle „Schilder“. Richte die Kamera gerade auf die Punkte und gehe näher heran, bis sie scharf sind. Die ganze Zeile sollte im Bild bleiben.",
      "选择“标牌”。让相机正对盲文，靠近到能清晰看见每个点，同时拍全整行。",
    ],
  "Check the translation": ["Проверьте перевод", "Übersetzung prüfen", "核对翻译"],
  "The whole scan uses the selected Braille code. If another code looks likely, you can switch or dismiss the suggestion. Changing the code translates the same cells again.":
    [
      "Для всего текста используется выбранная система Брайля. Если подойдёт другая система, можно принять или отклонить подсказку. При смене системы те же ячейки переводятся заново.",
      "Der gewählte Braillecode gilt für den ganzen Scan. Wenn ein anderer Code besser passt, kannst du den Vorschlag annehmen oder ausblenden. Beim Wechsel werden dieselben Zeichen erneut übersetzt.",
      "整次扫描都使用所选的盲文方案。如果其他方案可能更合适，你可以切换或忽略建议。切换方案会重新翻译同一组盲文点字。",
    ],
  "Open Raw Braille to compare the cells. You can copy the text or the Braille separately.": [
    "Откройте «Брайлевские ячейки» для сверки. Текст и Брайль можно скопировать по отдельности.",
    "Öffne „Braillezeichen“, um die Zeichen zu vergleichen. Text und Braille lassen sich getrennt kopieren.",
    "展开“原始盲文”核对点字。你可以分别复制文字和盲文。",
  ],
  "Before going offline, download the readers you need in Settings. Photos stay on this device.": [
    "Перед работой без интернета скачайте нужные сканеры в настройках. Фото остаются на устройстве.",
    "Lade vor der Offline-Nutzung die benötigten Scanner in den Einstellungen herunter. Deine Fotos bleiben auf diesem Gerät.",
    "离线使用前，请在设置中下载所需的阅读器。照片只保留在本设备上。",
  ],
  "Frame the whole page. Aim a lamp from the top edge and keep the flash off.": [
    "Снимите лист целиком. Направьте свет от верхнего края листа и отключите вспышку.",
    "Erfasse das ganze Blatt. Beleuchte es von der Oberkante her und lass den Blitz aus.",
    "拍全整页。让灯光从纸张上沿照过来，并关闭闪光灯。",
  ],
  "It’s dark. Aim a lamp from the top edge.": [
    "Темно. Направьте свет от верхнего края.",
    "Zu dunkel. Beleuchte das Blatt von oben.",
    "光线较暗。请从上沿补光。",
  ],
  "Dismiss suggestion": ["Скрыть подсказку", "Vorschlag ausblenden", "忽略建议"],
  "Switch to {code}": ["Перейти на «{code}»", "Zu „{code}“ wechseln", "切换到“{code}”"],
  "Document page type": ["Тип страницы документа", "Seitentyp für Dokumente", "文档页面类型"],
  "Page type": ["Тип страницы", "Seitentyp", "页面类型"],
  "Not set": ["Не задан", "Nicht festgelegt", "未设置"],
  "Single-sided": ["Односторонняя", "Einseitig", "单面"],
  "Double-sided": ["Двусторонняя", "Doppelseitig", "双面"],
  "Privacy and Support require an internet connection.": [
    "Для просмотра разделов «Конфиденциальность» и «Поддержка» нужен интернет.",
    "Datenschutz und Support benötigen eine Internetverbindung.",
    "查看隐私和支持页面需要联网。",
  ],
  "Braille reader · Debrailler": [
    "Чтение Брайля · Debrailler",
    "Brailleschrift lesen · Debrailler",
    "盲文阅读器 · Debrailler",
  ],
  "Skip to reader": ["Перейти к сканеру", "Zum Scanner springen", "跳到阅读器"],
  "Return to the home page?": [
    "Вернуться на главную?",
    "Zur Startseite zurückkehren?",
    "返回主页？",
  ],
  "Leaving clears the photo and translation from the reader and stops any work in progress.": [
    "При выходе сканер очистит фото и перевод и остановит текущую работу.",
    "Beim Verlassen werden Foto und Übersetzung aus dem Scanner entfernt und laufende Vorgänge gestoppt.",
    "离开后，阅读器会清除照片和译文，并停止正在进行的操作。",
  ],
  "The home page is unavailable. Check your connection and try again.": [
    "Главная страница недоступна. Проверьте подключение и попробуйте ещё раз.",
    "Die Startseite ist nicht erreichbar. Prüfe deine Verbindung und versuche es erneut.",
    "无法打开主页。请检查网络连接后重试。",
  ],
  "Stay in reader": ["Остаться", "Im Scanner bleiben", "留在阅读器"],
  "Leave reader": ["Выйти", "Scanner verlassen", "离开阅读器"],
  "Debrailler home": ["Главная Debrailler", "Debrailler-Startseite", "Debrailler 主页"],
  Install: ["Установить", "Installieren", "安装"],
  "Read Braille": ["Чтение Брайля", "Braille lesen", "阅读盲文"],
  "Check your photo": ["Проверьте фото", "Foto prüfen", "检查照片"],
  Translation: ["Перевод", "Übersetzung", "翻译结果"],
  "Choose a reader": ["Выберите сканер", "Scanner auswählen", "选择阅读器"],
  Document: ["Документ", "Dokument", "文档"],
  Signs: ["Вывески", "Schilder", "标牌"],
  Rotate: ["Повернуть", "Drehen", "旋转"],
  "Adjust corners": ["Углы страницы", "Ecken anpassen", "调整四角"],
  "Drag the corners to the page edges.": [
    "Перетащите маркеры к углам страницы.",
    "Ziehe die Markierungen an die Seitenecken.",
    "拖动标记，对齐纸张四角。",
  ],
  Cancel: ["Отмена", "Abbrechen", "取消"],
  Reset: ["Сбросить", "Zurücksetzen", "重置"],
  Done: ["Готово", "Fertig", "完成"],
  "Fine adjustments": ["Точная настройка", "Feineinstellung", "微调"],
  "Page corner": ["Угол страницы", "Seitenecke", "页面角点"],
  "Top left": ["Верхний левый", "Oben links", "左上"],
  "Top right": ["Верхний правый", "Oben rechts", "右上"],
  "Bottom left": ["Нижний левый", "Unten links", "左下"],
  "Bottom right": ["Нижний правый", "Unten rechts", "右下"],
  "Top left corner": ["Верхний левый угол", "Ecke oben links", "左上角"],
  "Top right corner": ["Верхний правый угол", "Ecke oben rechts", "右上角"],
  "Bottom left corner": ["Нижний левый угол", "Ecke unten links", "左下角"],
  "Bottom right corner": ["Нижний правый угол", "Ecke unten rechts", "右下角"],
  "Move left": ["Сдвинуть влево", "Nach links", "向左移动"],
  "Move up": ["Сдвинуть вверх", "Nach oben", "向上移动"],
  "Move down": ["Сдвинуть вниз", "Nach unten", "向下移动"],
  "Move right": ["Сдвинуть вправо", "Nach rechts", "向右移动"],
  "Use arrow keys or open Fine adjustments for step controls.": [
    "Используйте стрелки на клавиатуре или кнопки в разделе «Точная настройка».",
    "Verwende die Pfeiltasten oder die Schaltflächen unter „Feineinstellung“.",
    "使用方向键，或打开“微调”逐步移动。",
  ],
  "{corner} at {x}% across, {y}% down": [
    "{corner}, слева {x}%, сверху {y}%",
    "{corner}, {x} % von links, {y} % von oben",
    "{corner}，距左侧 {x}%，距顶部 {y}%",
  ],
  "Keep the corners apart and in order.": [
    "Не совмещайте углы и не меняйте их местами.",
    "Halte die Ecken auseinander und in der richtigen Reihenfolge.",
    "请保持角点间距和顺序。",
  ],
  "Photo preview, rotated {angle}° clockwise": [
    "Предпросмотр фото, поворот на {angle}° по часовой стрелке",
    "Vorschau, um {angle}° im Uhrzeigersinn gedreht",
    "照片预览，顺时针旋转 {angle}°",
  ],
  "Move close to the sign or packaging. Keep the whole line of dots in focus.": [
    "Поднесите камеру к вывеске или упаковке. Вся строка должна быть в фокусе.",
    "Geh nah an das Schild oder die Verpackung heran. Die ganze Punktzeile sollte scharf sein.",
    "靠近标牌或包装，确保整行盲文清晰对焦。",
  ],
  "Take photo": ["Сделать фото", "Foto aufnehmen", "拍照"],
  "Import photo": ["Выбрать фото", "Foto auswählen", "导入照片"],
  "Open live camera": ["Открыть камеру", "Kamera öffnen", "打开实时相机"],
  "Braille code": ["Система Брайля", "Braillecode", "盲文方案"],
  "Translate page": ["Перевести страницу", "Seite übersetzen", "翻译页面"],
  "Translate sign": ["Перевести вывеску", "Schild übersetzen", "翻译标牌"],
  Translate: ["Перевести", "Übersetzen", "翻译"],
  "Download & translate": ["Скачать и перевести", "Laden und übersetzen", "下载并翻译"],
  Download: ["Скачать", "Laden", "下载"],
  Remove: ["Удалить", "Entfernen", "移除"],
  Retry: ["Повторить", "Erneut versuchen", "重试"],
  "Retake or import another photo": [
    "Сделать или выбрать другое фото",
    "Anderes Foto aufnehmen oder auswählen",
    "重拍或导入其他照片",
  ],
  "Copy text": ["Копировать текст", "Text kopieren", "复制文字"],
  "Share text": ["Поделиться текстом", "Text teilen", "分享文字"],
  "Raw Braille": ["Брайлевские ячейки", "Braillezeichen", "原始盲文"],
  "Copy Braille": ["Копировать Брайль", "Braille kopieren", "复制盲文"],
  "Share Braille": ["Поделиться Брайлем", "Braille teilen", "分享盲文"],
  "Review photo": ["Проверить фото", "Foto prüfen", "查看照片"],
  "New scan": ["Новый снимок", "Neuer Scan", "重新扫描"],
  "Photos stay on this device. No account needed.": [
    "Фото остаются на устройстве. Аккаунт не нужен.",
    "Fotos bleiben auf diesem Gerät. Kein Konto nötig.",
    "照片保留在此设备上，无需账号。",
  ],
  Licenses: ["Лицензии", "Lizenzen", "许可"],
  Settings: ["Настройки", "Einstellungen", "设置"],
  "Back to reader": ["Вернуться к сканеру", "Zurück zum Scanner", "返回阅读器"],
  "Browser storage is unavailable. Changes apply to this tab only.": [
    "Хранилище браузера недоступно. Настройки действуют только в этой вкладке.",
    "Der Browserspeicher ist nicht verfügbar. Änderungen gelten nur für diesen Tab.",
    "浏览器存储不可用，更改仅在当前标签页生效。",
  ],
  "New scans": ["Новые снимки", "Neue Scans", "新扫描"],
  "Default reader": ["Сканер по умолчанию", "Standardscanner", "默认阅读器"],
  "Default Braille code": ["Система Брайля по умолчанию", "Standard-Braillecode", "默认盲文方案"],
  "Changing the code on a result applies only to that scan.": [
    "Выбор системы на экране результата действует только для этого снимка.",
    "Wenn du den Code im Ergebnis änderst, gilt er nur für diesen Scan.",
    "在结果中更改盲文方案时，仅对本次扫描生效。",
  ],
  Appearance: ["Оформление", "Darstellung", "外观"],
  Theme: ["Тема", "Design", "主题"],
  System: ["Система", "System", "跟随系统"],
  Light: ["Светлая", "Hell", "浅色"],
  Dark: ["Тёмная", "Dunkel", "深色"],
  "Interface language": ["Язык интерфейса", "Sprache der Oberfläche", "界面语言"],
  "Reduce motion": ["Уменьшить движение", "Bewegung reduzieren", "减少动态效果"],
  "Offline readers": ["Сканеры офлайн", "Offline-Scanner", "离线阅读器"],
  "Both readers share files. Sizes show the remaining download.": [
    "Часть файлов общая для обоих сканеров. Указано, сколько осталось скачать.",
    "Beide Scanner nutzen gemeinsame Dateien. Die Größen zeigen den verbleibenden Download.",
    "两个阅读器共用部分文件。显示的大小为还需下载的数据量。",
  ],
  "Finish your scan to manage downloads.": [
    "Завершите сканирование, чтобы управлять загрузками.",
    "Schließe den Scan ab, um Downloads zu verwalten.",
    "完成扫描后即可管理下载。",
  ],
  "About Debrailler": ["О Debrailler", "Über Debrailler", "关于 Debrailler"],
  "Your preferences and offline readers stay in this browser. Debrailler keeps no scan history.": [
    "Настройки и сканеры сохраняются в этом браузере. Debrailler не хранит историю снимков.",
    "Einstellungen und Scanner bleiben in diesem Browser. Debrailler speichert keinen Scanverlauf.",
    "偏好设置和离线阅读器保留在此浏览器中。Debrailler 不保存扫描历史。",
  ],
  "Credits and licenses": ["Благодарности и лицензии", "Mitwirkende und Lizenzen", "致谢与许可"],
  Privacy: ["Конфиденциальность", "Datenschutz", "隐私"],
  Support: ["Поддержка", "Hilfe", "支持"],
  "Opens in a new tab.": [
    "Откроется в новой вкладке.",
    "Öffnet sich in einem neuen Tab.",
    "在新标签页中打开。",
  ],
  "Reader progress": ["Ход выполнения", "Fortschritt", "扫描进度"],
  "Keep this tab open. Large pages can take a few minutes.": [
    "Не закрывайте вкладку. Чтение большой страницы может занять несколько минут.",
    "Lass diesen Tab geöffnet. Große Seiten können einige Minuten dauern.",
    "请保持此标签页打开。大页面可能需要几分钟。",
  ],
  "Remove {name} reader?": [
    "Удалить сканер «{name}»?",
    "Scanner „{name}“ entfernen?",
    "移除“{name}”阅读器？",
  ],
  "You’ll need to download this reader again before using it offline.": [
    "Для работы офлайн понадобится скачать этот сканер заново.",
    "Für die Offline-Nutzung musst du diesen Scanner erneut laden.",
    "如需离线使用，请重新下载此阅读器。",
  ],
  "Keep reader": ["Оставить", "Behalten", "保留阅读器"],
  "Remove reader": ["Удалить сканер", "Scanner entfernen", "移除阅读器"],
  "Add Debrailler to your Home Screen": [
    "Добавить Debrailler на экран «Домой»",
    "Debrailler zum Startbildschirm hinzufügen",
    "将 Debrailler 添加到主屏幕",
  ],
  "After installation, open Debrailler from its new icon. To use both readers offline, download Document and Signs in Settings there.":
    [
      "После установки откройте Debrailler с нового значка. Чтобы пользоваться обоими сканерами без интернета, загрузите «Документ» и «Вывески» в настройках приложения.",
      "Öffne Debrailler nach der Installation über das neue Symbol. Lade dort in den Einstellungen „Dokument“ und „Schilder“ herunter, um beide Scanner offline zu verwenden.",
      "安装后，轻点新图标打开 Debrailler。如需离线使用两种阅读器，请在应用的设置中下载“文档”和“标牌”。",
    ],
  "Got it": ["Понятно", "Verstanden", "知道了"],
  "In Safari, tap Share, choose Add to Home Screen, then tap Add.": [
    "В Safari нажмите «Поделиться», выберите «На экран „Домой“», затем «Добавить».",
    "Tippe in Safari auf „Teilen“, dann auf „Zum Home-Bildschirm“ und „Hinzufügen“.",
    "在 Safari 中轻点“分享”，选择“添加到主屏幕”，再轻点“添加”。",
  ],
  "Open the browser menu and choose Install app or Add to Home Screen.": [
    "Откройте меню браузера и выберите «Установить приложение» или «Добавить на главный экран».",
    "Wähle im Browsermenü „App installieren“ oder „Zum Startbildschirm hinzufügen“.",
    "打开浏览器菜单，选择“安装应用”或“添加到主屏幕”。",
  ],
  "Live camera": ["Камера", "Kamera", "实时相机"],
  "Camera preview": ["Предпросмотр камеры", "Kameravorschau", "相机预览"],
  "Hold the camera parallel. Frame all four corners.": [
    "Держите камеру ровно. Снимите все углы.",
    "Kamera parallel halten. Alle vier Ecken erfassen.",
    "保持相机与纸张平行，拍全四个角。",
  ],
  "Move closer. Keep the whole line of dots in focus.": [
    "Подойдите ближе. Вся строка в фокусе.",
    "Geh näher heran. Stelle die ganze Punktzeile scharf.",
    "靠近一些，让整行盲文点都清晰对焦。",
  ],
  "Try moving the light to reduce glare.": [
    "Переместите источник света, чтобы убрать блики.",
    "Bewege die Lichtquelle, um Spiegelungen zu vermeiden.",
    "请移动光源以减少反光。",
  ],
  "Waiting for camera access…": [
    "Ожидание доступа к камере…",
    "Warte auf Kamerazugriff…",
    "正在等待相机权限…",
  ],
  "Taking photo…": ["Съёмка…", "Foto wird aufgenommen…", "正在拍照…"],
  "Using {code}": ["Выбрано «{code}»", "„{code}“ gewählt", "已选择“{code}”"],
  "{name} reader": ["Сканер «{name}»", "Scanner „{name}“", "{name}阅读器"],
  "{name} reader ready offline": [
    "Сканер «{name}» готов к работе офлайн",
    "Scanner „{name}“ offline bereit",
    "{name}阅读器可离线使用",
  ],
  "{name} reader needs a connection to download.": [
    "Для загрузки сканера «{name}» нужен интернет.",
    "Zum Laden des Scanners „{name}“ ist eine Verbindung nötig.",
    "下载{name}阅读器需要联网。",
  ],
  "Use a secure connection and allow browser storage.": [
    "Используйте защищённое соединение и разрешите хранение данных.",
    "Verwende eine sichere Verbindung und erlaube Browserspeicher.",
    "请使用安全连接并允许浏览器存储。",
  ],
  "Update waiting. Finish your scans and close other reader tabs.": [
    "Обновление ожидает установки. Завершите сканирование и закройте другие вкладки сканера.",
    "Ein Update wartet. Beende deine Scans und schließe die anderen Scanner-Tabs.",
    "更新正在等待。请完成扫描并关闭其他阅读器标签页。",
  ],
  "Couldn’t check the reader. Retry or reopen the app.": [
    "Не удалось проверить сканер. Повторите попытку или откройте приложение заново.",
    "Der Scanner konnte nicht geprüft werden. Versuche es erneut oder öffne die App neu.",
    "无法检查阅读器。请重试或重新打开应用。",
  ],
  "Checking reader…": ["Проверка сканера…", "Scanner wird geprüft…", "正在检查阅读器…"],
  "Downloading reader…": ["Загрузка сканера…", "Scanner wird heruntergeladen…", "正在下载阅读器…"],
  "Preparing reader…": ["Подготовка сканера…", "Scanner wird vorbereitet…", "正在准备阅读器…"],
  "Loading reader…": ["Запуск сканера…", "Scanner wird gestartet…", "正在加载阅读器…"],
  "Reading Braille cells…": [
    "Чтение ячеек Брайля…",
    "Braillezeichen werden gelesen…",
    "正在读取盲文方…",
  ],
  "Translating…": ["Перевод…", "Übersetzung läuft…", "正在翻译…"],
  "Finding raised dots…": [
    "Поиск рельефных точек…",
    "Erhabene Punkte werden gesucht…",
    "正在查找凸点…",
  ],
  "Reading photo…": ["Чтение фото…", "Foto wird gelesen…", "正在读取照片…"],
  "There isn’t enough space. Free some storage or remove the other reader and retry.": [
    "Недостаточно места. Освободите память или удалите другой сканер и повторите попытку.",
    "Zu wenig Speicher. Gib Speicher frei oder entferne den anderen Scanner und versuche es erneut.",
    "空间不足，请释放存储空间或移除另一个阅读器后重试。",
  ],
  "Cancelled.": ["Отменено.", "Abgebrochen.", "已取消。"],
  "Cancelling…": ["Отмена…", "Abbruch läuft…", "正在取消…"],
  "Opening photo…": ["Открываем фото…", "Foto wird geöffnet…", "正在打开照片…"],
  "Couldn’t open this photo. Try a JPEG or PNG.": [
    "Не удалось открыть фото. Выберите JPEG или PNG.",
    "Foto konnte nicht geöffnet werden. Versuche es mit JPEG oder PNG.",
    "无法打开此照片，请尝试 JPEG 或 PNG。",
  ],
  "No print translation. Try another Braille code or copy the raw cells.": [
    "Нет перевода. Выберите другую систему или скопируйте ячейки Брайля.",
    "Keine Übersetzung verfügbar. Wähle einen anderen Code oder kopiere die Braillezeichen.",
    "无法翻译为文字，请尝试其他盲文方案或复制原始盲文。",
  ],
  "No Braille found. Check the reader, rotation and lighting, then try again.": [
    "Брайль не найден. Проверьте выбор сканера, поворот и освещение.",
    "Keine Brailleschrift erkannt. Prüfe Scanner, Ausrichtung und Licht und versuche es erneut.",
    "未找到盲文，请检查阅读器、方向和光线后重试。",
  ],
  "Couldn’t load the reader. Check your connection and storage, then retry.": [
    "Не удалось запустить сканер. Проверьте сеть и свободное место.",
    "Scanner konnte nicht geladen werden. Prüfe Verbindung und Speicherplatz.",
    "无法加载阅读器，请检查网络和存储空间后重试。",
  ],
  "Couldn’t read this photo. Check the framing or try a smaller photo.": [
    "Не удалось прочитать фото. Проверьте границы или выберите фото поменьше.",
    "Foto nicht lesbar. Prüfe den Ausschnitt oder versuche es mit einem kleineren Foto.",
    "无法读取此照片，请调整取景或尝试更小的照片。",
  ],
  "Translated using {code}.": [
    "Система перевода «{code}».",
    "Übersetzt mit „{code}“.",
    "已使用“{code}”翻译。",
  ],
  "Text copied.": ["Текст скопирован.", "Text kopiert.", "文字已复制。"],
  "Braille copied.": ["Брайль скопирован.", "Braille kopiert.", "盲文已复制。"],
  "Shared.": ["Отправлено.", "Geteilt.", "已分享。"],
  "Couldn’t share. Try copying instead.": [
    "Не удалось отправить. Попробуйте скопировать.",
    "Teilen fehlgeschlagen. Versuche es mit Kopieren.",
    "无法分享，请尝试复制。",
  ],
  "Text selected. Use your device’s Copy command.": [
    "Текст выделен. Выберите «Копировать» на устройстве.",
    "Text markiert. Verwende die Kopierfunktion deines Geräts.",
    "文字已选中，请使用设备的复制命令。",
  ],
  "Couldn’t download the reader. Check your connection and available storage, then retry.": [
    "Не удалось скачать сканер. Проверьте сеть и свободное место.",
    "Download fehlgeschlagen. Prüfe Verbindung und freien Speicher und versuche es erneut.",
    "无法下载阅读器，请检查网络和可用存储空间后重试。",
  ],
  "Removing reader…": ["Удаление сканера…", "Scanner wird entfernt…", "正在移除阅读器…"],
  "Couldn’t remove the reader. Try again.": [
    "Не удалось удалить сканер. Повторите попытку.",
    "Scanner konnte nicht entfernt werden. Versuche es erneut.",
    "无法移除阅读器，请重试。",
  ],
  "Choose a photo under 32 MB, such as a JPEG or PNG.": [
    "Выберите фото меньше 32 МБ, например JPEG или PNG.",
    "Wähle ein Foto unter 32 MB, etwa JPEG oder PNG.",
    "请选取小于 32 MB 的照片，例如 JPEG 或 PNG。",
  ],
  "This photo is too large. Try a smaller copy.": [
    "Фото слишком большое. Попробуйте уменьшенную копию.",
    "Das Foto ist zu groß. Versuche es mit einer kleineren Kopie.",
    "此照片过大，请尝试较小的副本。",
  ],
  "Try a smaller photo of up to 16 megapixels.": [
    "Выберите фото до 16 мегапикселей.",
    "Wähle ein kleineres Foto mit bis zu 16 Megapixeln.",
    "请尝试不超过 1600 万像素的照片。",
  ],
  Unavailable: ["Недоступен", "Nicht verfügbar", "不可用"],
  "Update acceleration ({size})": [
    "Обновить ускорение ({size})",
    "Beschleunigung aktualisieren ({size})",
    "更新硬件加速（{size}）",
  ],
  "Couldn’t update acceleration. Check the connection and try again.": [
    "Не удалось обновить ускорение. Проверьте подключение и повторите попытку.",
    "Beschleunigung konnte nicht aktualisiert werden. Prüfe die Verbindung und versuche es erneut.",
    "无法更新硬件加速。请检查网络连接后重试。",
  ],
  "Ready offline": ["Доступен офлайн", "Offline bereit", "可离线使用"],
  "{size} remaining": ["Осталось {size}", "Noch {size}", "还需下载 {size}"],
  Russian: ["Русский", "Russisch", "俄语"],
  "English (uncontracted)": ["Английский (полный)", "Englisch (Vollschrift)", "英语（非缩写）"],
  "English (contracted)": ["Английский (краткопись)", "Englisch (Kurzschrift)", "英语（缩写）"],
  "French (contracted)": ["Французский (краткопись)", "Französisch (Kurzschrift)", "法语（缩写）"],
  "French (uncontracted)": ["Французский (полный)", "Französisch (Vollschrift)", "法语（非缩写）"],
  "German (uncontracted)": ["Немецкий (полный)", "Deutsch (Basisschrift)", "德语（非缩写）"],
  "German (partially contracted)": [
    "Немецкий (частичные сокращения)",
    "Deutsch (Vollschrift)",
    "德语（部分缩写）",
  ],
  Spanish: ["Испанский", "Spanisch", "西班牙语"],
  "Chinese (Pinyin)": ["Китайский (пиньинь)", "Chinesisch (Pinyin)", "中文（拼音）"],
  "Chinese (Simplified unavailable, Pinyin fallback)": [
    "Китайский (пиньинь вместо иероглифов)",
    "Chinesisch (Pinyin statt Kurzzeichen)",
    "中文（暂以拼音替代简体字）",
  ],
  "Chinese two-cell (Pinyin)": [
    "Китайский, две ячейки (пиньинь)",
    "Chinesisch, zweizellig (Pinyin)",
    "中文双拼（拼音）",
  ],
  "Chinese two-cell (Simplified unavailable, Pinyin fallback)": [
    "Китайский, две ячейки (пиньинь вместо иероглифов)",
    "Chinesisch, zweizellig (Pinyin statt Kurzzeichen)",
    "中文双拼（暂以拼音替代简体字）",
  ],
};
const locales = ["ru", "de", "zh"];
let index = -1;
export const locale = () => locales[index] || "en";
export function t(key, values = {}) {
  return (translations[key]?.[index] || key).replace(/\{(\w+)\}/g, (_, name) => values[name]);
}

// Bind labels once while the static shell and code options are the only
// content in the DOM. Retain text nodes so focus, selection and SVGs survive.
let bindings;
function labels() {
  const nodes = [];
  const walker = document.createTreeWalker(document, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    // HTML formatting can wrap a paragraph over several source lines.
    const key = node.data.trim().replace(/\s+/gu, " ");
    if (Object.hasOwn(translations, key))
      nodes.push(() => {
        node.data = t(key);
      });
  }
  for (const element of document.querySelectorAll("[aria-label]")) {
    const key = element.getAttribute("aria-label");
    if (Object.hasOwn(translations, key))
      nodes.push(() => element.setAttribute("aria-label", t(key)));
  }
  return nodes;
}
export function setLanguage(language) {
  const active = language === "system" ? navigator.language.split("-")[0] : language;
  index = locales.indexOf(active);
  document.documentElement.lang = locale() === "zh" ? "zh-Hans" : locale();
  bindings ??= labels();
  for (const update of bindings) update();
  document.dispatchEvent(new Event("languagechange-ui"));
}
