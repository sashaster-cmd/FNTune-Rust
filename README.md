# FNTune Rust

Настройка графики, профили, сборки ютуберов, лаборатория A/B и параметры запуска для **Rust** на Windows 10/11.

- Только `client.cfg`, белый список параметров, бэкап и откат в один клик.
- **Лаборатория A/B**: применить вариант A, записать FPS, применить B, записать FPS — и получить честный вердикт по замеру.
- **Сторож настроек**: замечает, когда игра сбросила `client.cfg`, показывает, что слетело, и возвращает настройки в один клик.
- Windows: оптимизация системы (план питания, приоритет, HAGS, Game Mode, Game DVR, полноэкранный режим) и отдельный разгон с рисками (питание, буст CPU, PCIe, USB).
- Без читов, макросов, чтения памяти, DLL и Reshade.
- Поддержка обычного Rust (Unity) и беты нового движка `new-engine`.

## Сборка и проверка

```bash
npm install
npm run typecheck
npm run smoke       # 24 проверки бэкенда на фикстурах и виртуальных reg.exe/powercfg
npm run build
npm run package     # портативный zip для Windows в release/
```

## Структура

- `shared/` — белый список параметров, профили, сборки, параметры запуска, твики Windows (`tweaks.json`).
- `electron/lib/` — поиск Rust, парсер `client.cfg`, бэкапы, журнал, действия, `win-tweaks.cjs` (оптимизация и разгон Windows), `rust-lab.cjs` (лаборатория A/B), `settings-watch.cjs` (сторож настроек).
- `src/` — интерфейс (React + Vite).
- `scripts/smoke-backend.cjs` — smoke-тест бэкенда.
- `scripts/publish-update.mjs` — публикация релиза на GitHub.

Подробности релиза — в [RELEASE.md](RELEASE.md).
